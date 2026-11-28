package main

import (
	"bytes"
	"encoding/json"
	"github.com/gin-gonic/gin"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMessageDocumentsRevisionAndConflict(t *testing.T) {
	app, _ := newAnnouncementDeliveryFixture(t)
	router := gin.New()
	router.POST("/messages/documents", app.SaveMessageDocument)
	router.GET("/messages/documents", app.ListMessageDocuments)
	call := func(document MessageDocument) *httptest.ResponseRecorder {
		body, _ := json.Marshal(document)
		response := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodPost, "/messages/documents", bytes.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(response, request)
		return response
	}
	response := call(MessageDocument{Kind: "draft", MessageRevision: MessageRevision{Name: "Weekly", Subject: "First", Message: "Hello"}})
	if response.Code != 200 {
		t.Fatal(response.Code, response.Body.String())
	}
	var document MessageDocument
	json.Unmarshal(response.Body.Bytes(), &document)
	if document.ID == "" || document.Revision != 1 {
		t.Fatal(document)
	}
	stale := document
	document.Subject = "Second"
	response = call(document)
	if response.Code != 200 {
		t.Fatal(response.Body.String())
	}
	json.Unmarshal(response.Body.Bytes(), &document)
	if document.Revision != 2 || len(document.Revisions) != 1 || document.Revisions[0].Subject != "First" {
		t.Fatal(document)
	}
	if response = call(stale); response.Code != 409 {
		t.Fatalf("stale save = %d", response.Code)
	}
	list := httptest.NewRecorder()
	router.ServeHTTP(list, httptest.NewRequest("GET", "/messages/documents", nil))
	if list.Code != 200 || !strings.Contains(list.Body.String(), "Second") {
		t.Fatal(list.Code, list.Body.String())
	}
}
func TestMessagePreviewUsesRecipientWithoutSending(t *testing.T) {
	app, capture := newAnnouncementDeliveryFixture(t)
	router := gin.New()
	router.POST("/messages/preview", app.PreviewMessage)
	body := `{"subject":"Hello {username}","message":"Last login: {last_login}","user_id":"00000000000000000000000000000001"}`
	response := httptest.NewRecorder()
	request := httptest.NewRequest("POST", "/messages/preview", strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(response, request)
	if response.Code != 200 || !strings.Contains(response.Body.String(), "Alice") || !strings.Contains(response.Body.String(), "2026") {
		t.Fatal(response.Code, response.Body.String())
	}
	if len(capture.messages) != 0 {
		t.Fatal("preview sent a message")
	}
}
