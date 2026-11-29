package main

import (
	"github.com/gin-gonic/gin"
	"github.com/lithammer/shortuuid/v3"
	"github.com/timshannon/badgerhold/v4"
	"sort"
	"strings"
	"time"
)

type SavedAudience struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Kind      string    `json:"kind"`
	Basis     string    `json:"basis"`
	Months    int       `json:"months"`
	Days      int       `json:"days"`
	UpdatedAt time.Time `json:"updated_at"`
}

func calendarMonthsBefore(now time.Time, months int) time.Time {
	first := time.Date(now.Year(), now.Month(), 1, now.Hour(), now.Minute(), now.Second(), now.Nanosecond(), now.Location()).AddDate(0, -months, 0)
	day := now.Day()
	last := first.AddDate(0, 1, -1).Day()
	if day > last {
		day = last
	}
	return time.Date(first.Year(), first.Month(), day, now.Hour(), now.Minute(), now.Second(), now.Nanosecond(), now.Location())
}
func validAudience(a SavedAudience) bool {
	switch a.Kind {
	case "never_logged_in":
		return true
	case "inactive":
		return (a.Basis == "last_login" || a.Basis == "last_active") && ((a.Months > 0 && a.Months <= 120 && a.Days == 0) || (a.Days > 0 && a.Days <= 3650 && a.Months == 0))
	case "expiring":
		return a.Days > 0 && a.Days <= 365
	default:
		return false
	}
}
func audienceCutoff(a SavedAudience, now time.Time) time.Time {
	if a.Kind == "expiring" {
		return now.AddDate(0, 0, a.Days)
	}
	if a.Months > 0 {
		return calendarMonthsBefore(now, a.Months)
	}
	return now.AddDate(0, 0, -a.Days)
}
func audienceMatches(a SavedAudience, user SavedUser, expiry, now time.Time) bool {
	if a.Kind == "never_logged_in" {
		return user.LastLogin.IsZero()
	}
	cutoff := audienceCutoff(a, now)
	if a.Kind == "expiring" {
		return !expiry.IsZero() && !expiry.Before(now) && !expiry.After(cutoff)
	}
	last := user.LastActivity
	if a.Basis == "last_login" {
		last = user.LastLogin
	}
	return !last.IsZero() && !last.After(cutoff)
}
func (app *appContext) ListAudiences(gc *gin.Context) {
	values := []SavedAudience{}
	if err := app.storage.db.Find(&values, &badgerhold.Query{}); err != nil {
		respondBool(500, false, gc)
		return
	}
	sort.Slice(values, func(i, j int) bool { return values[i].Name < values[j].Name })
	gc.JSON(200, gin.H{"audiences": values})
}
func (app *appContext) SaveAudience(gc *gin.Context) {
	var req SavedAudience
	if gc.ShouldBindJSON(&req) != nil || !validAudience(req) || strings.TrimSpace(req.Name) == "" || len(req.Name) > 160 {
		respondAPIError(400, "Invalid audience", "AUDIENCE_INVALID", "Enter a name and choose a valid inactivity or expiry period.", gc)
		return
	}
	if req.ID == "" {
		req.ID = shortuuid.New()
	}
	req.Name = strings.TrimSpace(req.Name)
	req.UpdatedAt = time.Now().UTC()
	if err := app.storage.db.Upsert(req.ID, req); err != nil {
		respondBool(500, false, gc)
		return
	}
	gc.JSON(200, req)
}
func (app *appContext) DeleteAudience(gc *gin.Context) {
	if err := app.storage.db.Delete(gc.Param("id"), SavedAudience{}); err != nil {
		if err == badgerhold.ErrNotFound {
			respondBool(404, false, gc)
		} else {
			respondBool(500, false, gc)
		}
		return
	}
	respondBool(200, true, gc)
}
func (app *appContext) ResolveAudience(gc *gin.Context) {
	var req SavedAudience
	if gc.ShouldBindJSON(&req) != nil {
		respondBool(400, false, gc)
		return
	}
	if req.ID != "" {
		if err := app.storage.db.Get(req.ID, &req); err != nil {
			respondBool(404, false, gc)
			return
		}
	}
	if !validAudience(req) {
		respondAPIError(400, "Invalid audience criteria", "AUDIENCE_INVALID", "Choose calendar months or days and a valid activity basis.", gc)
		return
	}
	source := "jellyfin"
	observed := time.Now()
	users, err := app.safeGetUsers(false)
	if err == nil {
		if err = app.saveUserDirectory(users); err != nil {
			respondBool(500, false, gc)
			return
		}
	} else {
		source = "saved"
		users, observed, err = app.savedUserDirectory()
		if err != nil || observed.IsZero() {
			respondAPIError(503, "Directory dates are unavailable", "AUDIENCE_DIRECTORY", "Connect Jellyfin and synchronize its user directory before evaluating inactivity.", gc)
			return
		}
	}
	now := time.Now()
	members := []gin.H{}
	unknown := []string{}
	unix := func(value time.Time) int64 {
		if value.IsZero() {
			return 0
		}
		return value.Unix()
	}
	for _, u := range users {
		user := SavedUser{ID: u.ID, Name: u.Name, LastLogin: u.LastLoginDate.Time, LastActivity: u.LastActivityDate.Time}
		if req.Kind == "inactive" && req.Basis == "last_login" && user.LastLogin.IsZero() {
			unknown = append(unknown, user.Name)
		}
		expiry, _ := app.storage.GetUserExpiryKey(u.ID)
		if audienceMatches(req, user, expiry.Expiry, now) {
			members = append(members, gin.H{"id": user.ID, "name": user.Name, "last_login": unix(user.LastLogin), "last_active": unix(user.LastActivity), "expiry": unix(expiry.Expiry)})
		}
	}
	sort.Slice(members, func(i, j int) bool { return members[i]["name"].(string) < members[j]["name"].(string) })
	gc.JSON(200, gin.H{"audience": req, "members": members, "unknown_login": unknown, "source": source, "directory_observed_at": observed, "evaluated_at": now, "cutoff": audienceCutoff(req, now)})
}
