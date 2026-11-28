package main

import (
	"github.com/gin-gonic/gin"
	"github.com/timshannon/badgerhold/v4"
	"strings"
	"time"
)

func (app *appContext) AccountOverview(gc *gin.Context) {
	id := gc.Param("id")
	users, synced, err := app.savedUserDirectory()
	if err != nil {
		respondBool(500, false, gc)
		return
	}
	var selected *SavedUser
	names := map[string]string{}
	for _, user := range users {
		names[user.ID] = user.Name
		if user.ID == id {
			selected = &SavedUser{ID: user.ID, Name: user.Name, LastLogin: user.LastLoginDate.Time, LastActivity: user.LastActivityDate.Time, Admin: user.Policy.IsAdministrator, Disabled: user.Policy.IsDisabled}
		}
	}
	if selected == nil {
		respondAPIError(404, "Account is not in the saved directory", "ACCOUNT_NOT_FOUND", "Refresh the user directory and retry.", gc)
		return
	}
	expiry, _ := app.storage.GetUserExpiryKey(id)
	unix := func(value time.Time) int64 {
		if value.IsZero() {
			return 0
		}
		return value.Unix()
	}
	activities := []Activity{}
	if err = app.storage.db.Find(&activities, badgerhold.Where("UserID").Eq(id).SortBy("Time").Reverse().Limit(50)); err != nil {
		respondBool(500, false, gc)
		return
	}
	timeline := []gin.H{}
	for _, activity := range activities {
		actor := names[activity.Source]
		if actor == "" && activity.SourceType == ActivityDaemon {
			actor = "Automatic task"
		}
		if actor == "" && activity.SourceType == ActivityAdmin {
			actor = "Local administrator"
		}
		timeline = append(timeline, gin.H{"type": activityTypeToString(activity.Type), "time": activity.Time.Unix(), "source_username": actor, "username": selected.Name, "value": activity.Value})
	}
	origin := "Not recorded"
	creation := []Activity{}
	if err = app.storage.db.Find(&creation, badgerhold.Where("UserID").Eq(id).And("Type").Eq(ActivityCreation).SortBy("Time").Limit(1)); err != nil {
		respondBool(500, false, gc)
		return
	}
	if len(creation) > 0 && creation[0].InviteCode != "" {
		origin = creation[0].InviteCode
	}
	jobs := []ScheduledAnnouncement{}
	if err = app.storage.db.Find(&jobs, &badgerhold.Query{}); err != nil {
		respondBool(500, false, gc)
		return
	}
	history := []gin.H{}
	for _, job := range jobs {
		contains := false
		for _, userID := range job.Users {
			if userID == id {
				contains = true
				break
			}
		}
		if !contains {
			continue
		}
		state := "Queued"
		if job.Sent {
			state = "Sent"
		} else if job.Failed {
			state = "Failed"
		}
		outcomes := []string{}
		for key, value := range job.DeliveryStates {
			if strings.HasPrefix(key, id+":") {
				outcomes = append(outcomes, strings.TrimPrefix(key, id+":")+": "+value)
			}
		}
		history = append(history, gin.H{"subject": job.Subject, "state": state, "time": job.SendAt, "outcomes": outcomes})
	}
	gc.JSON(200, gin.H{"id": id, "name": selected.Name, "last_login": unix(selected.LastLogin), "last_active": unix(selected.LastActivity), "disabled": selected.Disabled, "expiry": unix(expiry.Expiry), "invitation_origin": origin, "channels": app.notificationRoutes(id), "directory_observed_at": synced, "timeline": timeline, "messages": history})
}
