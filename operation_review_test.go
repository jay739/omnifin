package main

import (
	"encoding/json"
	"github.com/gin-gonic/gin"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestOperationReviewReportsContactPreferencesWithoutSending(t *testing.T) {
	app, capture := newAnnouncementDeliveryFixture(t)
	app.storage.SetEmailsKey("no-route", EmailAddress{Addr: "not-contacted@example.invalid", Contact: false})
	router := gin.New()
	router.POST("/users/operation-review", app.ReviewOperation)
	request := httptest.NewRequest("POST", "/users/operation-review", strings.NewReader(`{"users":["00000000000000000000000000000001","no-route","no-route"],"operation":"announcement"}`))
	request.Header.Set("Content-Type", "application/json")
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != 200 {
		t.Fatal(response.Code, response.Body.String())
	}
	var result struct {
		Count       int `json:"count"`
		Reachable   int `json:"reachable"`
		Unreachable int `json:"unreachable"`
	}
	json.Unmarshal(response.Body.Bytes(), &result)
	if result.Count != 2 || result.Reachable != 1 || result.Unreachable != 1 {
		t.Fatal(result)
	}
	if len(capture.messages) > 0 {
		t.Fatal("review sent a message")
	}
}
