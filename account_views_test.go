package main

import (
	"encoding/json"
	"github.com/gin-gonic/gin"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAccountViewsSaveAndRemainPersonal(t *testing.T) {
	app, _ := newAnnouncementDeliveryFixture(t)
	router := gin.New()
	router.Use(func(gc *gin.Context) { gc.Set("jfId", gc.GetHeader("X-Test-Account")); gc.Next() })
	router.POST("/accounts/views", app.SaveAccountView)
	router.GET("/accounts/views", app.ListAccountViews)
	router.DELETE("/accounts/views/:id", app.DeleteAccountView)
	request := httptest.NewRequest("POST", "/accounts/views", strings.NewReader(`{"name":"Inactive accounts","columns":["username","last-login"],"density":"compact","search":"disabled:true","sort_field":"last_login","ascending":false}`))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Test-Account", "first")
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != 200 {
		t.Fatal(response.Code, response.Body.String())
	}
	var saved SavedAccountView
	json.Unmarshal(response.Body.Bytes(), &saved)
	if saved.Search != "disabled:true" || saved.SortField != "last_login" {
		t.Fatal(saved)
	}
	other := httptest.NewRequest("GET", "/accounts/views", nil)
	other.Header.Set("X-Test-Account", "second")
	result := httptest.NewRecorder()
	router.ServeHTTP(result, other)
	if result.Code != 200 || !strings.Contains(result.Body.String(), `"views":[]`) {
		t.Fatal(result.Code, result.Body.String())
	}
	remove := httptest.NewRequest("DELETE", "/accounts/views/"+saved.ID, nil)
	remove.Header.Set("X-Test-Account", "second")
	result = httptest.NewRecorder()
	router.ServeHTTP(result, remove)
	if result.Code != 404 {
		t.Fatal(result.Code)
	}
}
func TestLastLoginSortUsesDate(t *testing.T) {
	compare := SortUsersBy("last_login")
	if compare(&respUser{Name: "Z", LastLogin: 10}, &respUser{Name: "A", LastLogin: 20}) >= 0 {
		t.Fatal("last-login sorting did not compare timestamps")
	}
}
