package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"github.com/gin-gonic/gin"
	"net/http/httptest"
	"sync"
	"testing"
	"time"
)

const deliveryAlice = "00000000000000000000000000000001"
const deliveryBob = "00000000000000000000000000000002"

func deliveryRequest(t *testing.T, router *gin.Engine, method, path string, data any) *httptest.ResponseRecorder {
	t.Helper()
	body, err := json.Marshal(data)
	if err != nil {
		t.Fatal(err)
	}
	response := httptest.NewRecorder()
	request := httptest.NewRequest(method, path, bytes.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(response, request)
	return response
}
func deliveryRouter(app *appContext) *gin.Engine {
	router := gin.New()
	router.POST("/announce", app.Announce)
	router.POST("/schedule", app.CreateScheduledAnnouncement)
	router.GET("/messages/deliveries", app.ListDeliveries)
	router.POST("/messages/deliveries/:id/retry", app.RetryDelivery)
	router.POST("/messages/deliveries/:id/cancel", app.CancelDelivery)
	return router
}
func TestDeliveryRequestRepetitionDoesNotResend(t *testing.T) {
	app, capture := newAnnouncementDeliveryFixture(t)
	router := deliveryRouter(app)
	req := announcementDTO{RequestID: "fixture-request-01", Users: []string{deliveryAlice}, Subject: "Hello", Message: "Notice"}
	for i := 0; i < 2; i++ {
		response := deliveryRequest(t, router, "POST", "/announce", req)
		if response.Code != 200 {
			t.Fatalf("request %d status %d: %s", i, response.Code, response.Body)
		}
	}
	if len(capture.messages) != 1 {
		t.Fatalf("sent %d copies", len(capture.messages))
	}
	req.Message = "Different message"
	if response := deliveryRequest(t, router, "POST", "/announce", req); response.Code != 409 {
		t.Fatalf("changed request status %d", response.Code)
	}
	req.RequestID = "bad"
	if response := deliveryRequest(t, router, "POST", "/announce", req); response.Code != 400 {
		t.Fatalf("invalid identifier status %d", response.Code)
	}
	if len(capture.messages) != 1 {
		t.Fatal("conflict sent a message")
	}
	response := deliveryRequest(t, router, "GET", "/messages/deliveries?id=fixture-request-01", nil)
	var result struct{ Deliveries []DeliveryRecord }
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if len(result.Deliveries) != 1 || result.Deliveries[0].State != "Sent to provider" {
		t.Fatalf("receipt missing: %s", response.Body)
	}
}

type partialDeliverySender struct {
	mu       sync.Mutex
	attempts map[string]int
}

func (s *partialDeliverySender) Send(_, _ string, _ *Message, addresses ...string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, address := range addresses {
		s.attempts[address]++
		if address == "bob@example.invalid" && s.attempts[address] == 1 {
			return errors.New("fixture provider rejected Bob")
		}
	}
	return nil
}
func TestDeliveryRetrySkipsSuccessfulRecipients(t *testing.T) {
	app, _ := newAnnouncementDeliveryFixture(t)
	sender := &partialDeliverySender{attempts: map[string]int{}}
	app.email.sender = sender
	router := deliveryRouter(app)
	req := announcementDTO{RequestID: "fixture-partial-01", Users: []string{deliveryAlice, deliveryBob}, Subject: "Hello", Message: "Notice"}
	response := deliveryRequest(t, router, "POST", "/announce", req)
	if response.Code != 500 {
		t.Fatalf("partial status %d: %s", response.Code, response.Body)
	}
	var job ScheduledAnnouncement
	if err := app.storage.db.Get(req.RequestID, &job); err != nil {
		t.Fatal(err)
	}
	if deliveryRecord(job).State != "Partially sent" || !deliveryRecord(job).CanRetry {
		t.Fatal("partial outcome cannot be reviewed and retried")
	}
	response = deliveryRequest(t, router, "POST", "/messages/deliveries/"+req.RequestID+"/retry", nil)
	if response.Code != 202 {
		t.Fatalf("retry status %d: %s", response.Code, response.Body)
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		job = ScheduledAnnouncement{}
		if err := app.storage.db.Get(req.RequestID, &job); err != nil {
			t.Fatal(err)
		}
		if job.Sent {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("retry did not finish: %+v", job)
		}
		time.Sleep(5 * time.Millisecond)
	}
	sender.mu.Lock()
	defer sender.mu.Unlock()
	if sender.attempts["alice@example.invalid"] != 1 || sender.attempts["bob@example.invalid"] != 2 {
		t.Fatalf("unexpected attempts: %v", sender.attempts)
	}
	if len(job.RecipientErrors) != 0 {
		t.Fatalf("stale recipient errors retained: %v", job.RecipientErrors)
	}
}
func TestDeliveryCancellationRetainsHistory(t *testing.T) {
	app, capture := newAnnouncementDeliveryFixture(t)
	router := deliveryRouter(app)
	req := scheduledAnnouncementDTO{RequestID: "fixture-schedule-01", Users: []string{deliveryAlice}, Subject: "Later", Message: "Notice", SendAt: time.Now().Add(time.Hour)}
	for i := 0; i < 2; i++ {
		response := deliveryRequest(t, router, "POST", "/schedule", req)
		if response.Code != 200 {
			t.Fatalf("schedule status %d: %s", response.Code, response.Body)
		}
	}
	response := deliveryRequest(t, router, "POST", "/messages/deliveries/"+req.RequestID+"/cancel", nil)
	if response.Code != 200 {
		t.Fatalf("cancel status %d: %s", response.Code, response.Body)
	}
	var job ScheduledAnnouncement
	if err := app.storage.db.Get(req.RequestID, &job); err != nil {
		t.Fatal(err)
	}
	job.SendAt = time.Now().Add(-time.Hour)
	if err := app.storage.db.Update(job.ID, job); err != nil {
		t.Fatal(err)
	}
	scheduledAnnounceJob(app)
	if len(capture.messages) != 0 {
		t.Fatal("canceled message sent")
	}
	if deliveryRecord(job).State != "Canceled" {
		t.Fatal("cancellation history missing")
	}
	response = deliveryRequest(t, router, "POST", "/messages/deliveries/"+req.RequestID+"/retry", nil)
	if response.Code != 409 {
		t.Fatal("canceled job accepted retry")
	}
	response = deliveryRequest(t, router, "GET", "/messages/deliveries?page=9223372036854775807", nil)
	if response.Code != 200 {
		t.Fatal("large page number failed")
	}
}
func TestDeliveryUnconfirmedStateCannotRetry(t *testing.T) {
	job := ScheduledAnnouncement{Kind: "immediate", Failed: true, DeliveryStates: map[string]string{deliveryAlice + ":email": scheduledDeliverySending}}
	record := deliveryRecord(job)
	if record.State != "Needs review" || record.CanRetry {
		t.Fatal("unconfirmed outcome can be replayed")
	}
}
func TestDeliveryAccountOperationsReportUnconfirmedFailures(t *testing.T) {
	app, capture := newAnnouncementDeliveryFixture(t)
	router := deliveryRouter(app)
	router.POST("/operation", func(gc *gin.Context) {
		defer app.recordAccountOperation(gc, "Change account expiry", []string{deliveryAlice})
		gc.Status(500)
	})
	deliveryRequest(t, router, "POST", "/operation", nil)
	response := deliveryRequest(t, router, "GET", "/messages/deliveries?filter=operations", nil)
	var result struct{ Deliveries []DeliveryRecord }
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if len(result.Deliveries) != 1 || result.Deliveries[0].State != "Needs review" || result.Deliveries[0].CanRetry {
		t.Fatalf("misleading operation result: %s", response.Body)
	}
	if len(capture.messages) != 0 {
		t.Fatal("operation logging sent a message")
	}
}
