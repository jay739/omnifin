package main

import (
	"github.com/gin-gonic/gin"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestAccountOverviewWorksWithoutJellyfin(t *testing.T) {
	app, _ := newAnnouncementDeliveryFixture(t)
	app.jf.MediaBrowser = nil
	now := time.Now()
	if err := app.storage.db.Upsert(savedUserDirectoryKey, SavedUserDirectory{SyncedAt: now, Users: []SavedUser{{ID: "saved-user", Name: "Saved account", LastLogin: now.AddDate(0, -7, 0)}}}); err != nil {
		t.Fatal(err)
	}
	if err := app.storage.db.Insert("creation", Activity{ID: "creation", Type: ActivityCreation, UserID: "saved-user", InviteCode: "original-invite", Time: now.AddDate(0, -8, 0)}); err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.GET("/users/:id/overview", app.AccountOverview)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest("GET", "/users/saved-user/overview", nil))
	if response.Code != 200 || !strings.Contains(response.Body.String(), "original-invite") || !strings.Contains(response.Body.String(), "Saved account") {
		t.Fatal(response.Code, response.Body.String())
	}
}
