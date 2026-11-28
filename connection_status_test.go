package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"github.com/gin-gonic/gin"
	sMail "github.com/xhit/go-simple-mail/v2"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestConnectionsKeepOmnifinOnlineWhenJellyfinFails(t *testing.T) {
	app, capture := newAnnouncementDeliveryFixture(t)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(503) }))
	defer upstream.Close()
	app.config.Section("jellyfin").Key("server").SetValue(upstream.URL)
	router := gin.New()
	router.GET("/system/connections", app.ConnectionStatus)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest("GET", "/system/connections", nil))
	var result struct {
		Services []ConnectionStatus `json:"services"`
	}
	json.Unmarshal(response.Body.Bytes(), &result)
	if response.Code != 200 || len(result.Services) != 3 || result.Services[0].State != "online" || result.Services[1].State != "unavailable" {
		t.Fatal(response.Code, response.Body.String())
	}
	if len(capture.messages) > 0 {
		t.Fatal("connection listing sent mail")
	}
}
func TestEmailConnectionCheckDoesNotSendMail(t *testing.T) {
	app, _ := newAnnouncementDeliveryFixture(t)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	commands := make(chan []string, 1)
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			commands <- nil
			return
		}
		defer conn.Close()
		fmt.Fprint(conn, "220 fixture SMTP\r\n")
		reader := bufio.NewReader(conn)
		seen := []string{}
		for {
			line, err := reader.ReadString('\n')
			if err != nil {
				commands <- seen
				return
			}
			seen = append(seen, line)
			if strings.HasPrefix(line, "EHLO") || strings.HasPrefix(line, "HELO") {
				fmt.Fprint(conn, "250 fixture\r\n")
			} else {
				fmt.Fprint(conn, "250 OK\r\n")
			}
		}
	}()
	server := sMail.NewSMTPClient()
	server.Host = "127.0.0.1"
	server.Port = listener.Addr().(*net.TCPAddr).Port
	server.Encryption = sMail.EncryptionNone
	server.Helo = "localhost"
	app.email.sender = &SMTP{Client: server}
	router := gin.New()
	router.POST("/system/connections/email/check", app.CheckEmailConnection)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest("POST", "/system/connections/email/check", nil))
	if response.Code != 200 || !strings.Contains(response.Body.String(), `"state":"online"`) {
		t.Fatal(response.Code, response.Body.String())
	}
	for _, command := range <-commands {
		if strings.HasPrefix(command, "MAIL") || strings.HasPrefix(command, "RCPT") || strings.HasPrefix(command, "DATA") {
			t.Fatal("connection probe attempted email delivery")
		}
	}
}
