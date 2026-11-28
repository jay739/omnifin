package main

import (
	"bytes"
	"encoding/json"
	"github.com/gin-gonic/gin"
	"net/http/httptest"
	"testing"
	"time"
)

func TestCalendarMonthAudienceBoundaries(t *testing.T) {
	now := time.Date(2024, 8, 31, 12, 30, 0, 0, time.UTC)
	want := time.Date(2024, 2, 29, 12, 30, 0, 0, time.UTC)
	if got := calendarMonthsBefore(now, 6); !got.Equal(want) {
		t.Fatalf("six months before August31 = %v, want %v", got, want)
	}
	audience := SavedAudience{Kind: "inactive", Basis: "last_login", Months: 6}
	if audienceMatches(audience, SavedUser{}, time.Time{}, now) {
		t.Fatal("unknown dates must not join the inactivity audience")
	}
	if !audienceMatches(audience, SavedUser{LastLogin: want}, time.Time{}, now) {
		t.Fatal("cutoff boundary should match")
	}
	if audienceMatches(audience, SavedUser{LastLogin: want.Add(time.Second)}, time.Time{}, now) {
		t.Fatal("a newer login must not match")
	}
	if !audienceMatches(SavedAudience{Kind: "never_logged_in"}, SavedUser{}, time.Time{}, now) {
		t.Fatal("never logged in is a separate audience")
	}
	if validAudience(SavedAudience{Kind: "inactive", Basis: "last_login", Months: 6, Days: 180}) {
		t.Fatal("ambiguous duration should fail")
	}
}

func TestAudienceUsesSavedDatesDuringJellyfinOutage(t *testing.T) {
	app, _ := newAnnouncementDeliveryFixture(t)
	now := time.Now()
	directory := SavedUserDirectory{SyncedAt: now.Add(-time.Hour), Users: []SavedUser{{ID: "old", Name: "Older account", LastLogin: now.AddDate(0, -8, 0)}, {ID: "new", Name: "Recent account", LastLogin: now.AddDate(0, -1, 0)}, {ID: "never", Name: "No login"}}}
	if err := app.storage.db.Upsert(savedUserDirectoryKey, directory); err != nil {
		t.Fatal(err)
	}
	app.jf.MediaBrowser = nil
	router := gin.New()
	router.POST("/audiences/resolve", app.ResolveAudience)
	body, _ := json.Marshal(SavedAudience{Kind: "inactive", Basis: "last_login", Months: 6})
	response := httptest.NewRecorder()
	request := httptest.NewRequest("POST", "/audiences/resolve", bytes.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(response, request)
	if response.Code != 200 {
		t.Fatal(response.Code, response.Body.String())
	}
	var result struct {
		Source  string `json:"source"`
		Members []struct {
			ID string `json:"id"`
		} `json:"members"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.Source != "saved" || len(result.Members) != 1 || result.Members[0].ID != "old" {
		t.Fatalf("unexpected audience: %s", response.Body.String())
	}
}
