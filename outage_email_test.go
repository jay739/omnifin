package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net"
	"net/http/httptest"
	"net/textproto"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	mail "github.com/xhit/go-simple-mail/v2"
)

// Accept one local SMTP transaction and expose its envelope and rendered header.
func acceptOutageMail(listener net.Listener, received chan<- string) {
	conn, err := listener.Accept()
	if err != nil {
		return
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(10 * time.Second))
	smtp := textproto.NewConn(conn)
	smtp.PrintfLine("220 localhost")
	var envelope string
	for {
		line, err := smtp.ReadLine()
		if err != nil {
			return
		}
		switch {
		case strings.HasPrefix(line, "RCPT TO:"):
			envelope += line
		case line == "DATA":
			smtp.PrintfLine("354 ready")
			data, err := smtp.ReadDotBytes()
			if err != nil {
				return
			}
			received <- envelope + "\n" + string(data)
		case line == "QUIT":
			smtp.PrintfLine("221 bye")
			return
		}
		smtp.PrintfLine("250 OK")
	}
}

func TestOutageEmailReviewAndOfflineDelivery(t *testing.T) {
	app, _ := newAnnouncementDeliveryFixture(t)
	app.jf.MediaBrowser = nil
	alice, bob, charlie := "00000000000000000000000000000001", "00000000000000000000000000000002", "00000000000000000000000000000003"
	directory := SavedUserDirectory{SyncedAt: time.Now(), Users: []SavedUser{{ID: alice, Name: "Alice"}, {ID: bob, Name: "Bob"}, {ID: charlie, Name: "Charlie"}, {ID: "missing", Name: "No address"}}}
	if err := app.storage.db.Upsert(savedUserDirectoryKey, directory); err != nil {
		t.Fatal(err)
	}
	app.storage.SetEmailsKey(charlie, EmailAddress{Addr: "optout@example.invalid", Contact: false})
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	received := make(chan string, 4)
	go func() {
		for i := 0; i < 2; i++ {
			acceptOutageMail(listener, received)
		}
	}()
	smtp := mail.NewSMTPClient()
	smtp.Host = "127.0.0.1"
	smtp.Port = listener.Addr().(*net.TCPAddr).Port
	smtp.Helo = "localhost"
	smtp.Encryption = mail.EncryptionNone
	smtp.ConnectTimeout = time.Second
	smtp.SendTimeout = 2 * time.Second
	app.email.sender = &SMTP{Client: smtp}
	app.email.fromAddr = "admin@example.invalid"
	app.email.fromName = "Administrator"
	router := gin.New()
	router.GET("/review", app.OutageRecipients)
	router.POST("/send", app.Announce)
	review := httptest.NewRecorder()
	router.ServeHTTP(review, httptest.NewRequest("GET", "/review", nil))
	var result struct{ Recipients []outageRecipient }
	if review.Code != 200 || json.Unmarshal(review.Body.Bytes(), &result) != nil || len(result.Recipients) != 4 {
		t.Fatal(review.Body.String())
	}
	var ids []string
	for _, r := range result.Recipients {
		if r.Eligible {
			ids = append(ids, r.ID)
		}
	}
	if len(ids) != 2 || ids[0] != alice || ids[1] != bob {
		t.Fatal(ids)
	}
	send := func(id string, users []string) int {
		payload, _ := json.Marshal(announcementDTO{RequestID: id, EmailOnly: true, Users: users, Subject: "Outage for {username}", Message: "Service is unavailable."})
		response := httptest.NewRecorder()
		router.ServeHTTP(response, httptest.NewRequest("POST", "/send", bytes.NewReader(payload)))
		return response.Code
	}
	for i := 0; i < 2; i++ {
		if code := send("outage-001", ids); code != 200 {
			t.Fatalf("send %d returned %d", i, code)
		}
	}
	for _, recipient := range []string{"Alice", "Bob"} {
		select {
		case data := <-received:
			if !strings.Contains(strings.ToLower(data), "rcpt to:<"+strings.ToLower(recipient)+"@example.invalid>") || !strings.Contains(data, "Subject: Outage for "+recipient) {
				t.Fatal(fmt.Sprintf("wrong envelope or subject for %s: %s", recipient, data))
			}
		case <-time.After(time.Second):
			t.Fatal("missing SMTP delivery")
		}
	}
	app.storage.SetEmailsKey(bob, EmailAddress{Addr: "bob@example.invalid", Contact: false})
	if send("outage-002", []string{bob}) == 200 {
		t.Fatal("contact preference changed after review but send succeeded")
	}
	var job ScheduledAnnouncement
	if err := app.storage.db.Get("outage-001", &job); err != nil || job.Kind != outageEmailKind || !job.Sent || len(job.DeliveryStates) != 2 {
		t.Fatal(job, err)
	}
}
