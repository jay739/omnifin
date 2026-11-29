package main

import (
	"errors"
	"fmt"
	"sort"
	"strings"

	"github.com/gin-gonic/gin"
)

const outageEmailKind = "outage-email"

type outageRecipient struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Eligible bool   `json:"eligible"`
}

// Review and delivery both use the local directory and the stored contact preference.
func (app *appContext) outageAddress(id string) string {
	email, ok := app.storage.GetEmailsKey(id)
	if !ok || !emailEnabled || !email.Contact {
		return ""
	}
	return strings.TrimSpace(email.Addr)
}

func (app *appContext) OutageRecipients(gc *gin.Context) {
	users, observed, err := app.savedUserDirectory()
	if err != nil {
		respondBool(500, false, gc)
		return
	}
	recipients := make([]outageRecipient, 0, len(users))
	for _, user := range users {
		recipients = append(recipients, outageRecipient{user.ID, user.Name, app.outageAddress(user.ID) != ""})
	}
	sort.Slice(recipients, func(i, j int) bool { return recipients[i].Name < recipients[j].Name })
	gc.JSON(200, gin.H{"recipients": recipients, "email_enabled": emailEnabled, "synced_at": observed})
}

func (app *appContext) deliverRecordedAnnouncement(job *ScheduledAnnouncement) error {
	if job.Kind != outageEmailKind {
		subject, message := app.expandAnnouncementGlobals(job.Subject, job.Message)
		return app.sendScheduledAnnouncement(subject, message, job)
	}
	users, observed, err := app.savedUserDirectory()
	if err != nil {
		return err
	}
	saved := make(map[string]map[string]any, len(users))
	for _, user := range users {
		values := announcementRecipientValues(user)
		if observed.IsZero() {
			values["last_login"] = "Unavailable until Jellyfin has been synced"
		}
		saved[user.ID] = values
	}
	if job.RecipientErrors == nil {
		job.RecipientErrors = map[string]string{}
	}
	var failures []error
	for _, id := range job.Users {
		if job.DeliveryStates[id+":email"] == scheduledDeliverySent {
			continue
		}
		values, known := saved[id]
		address := app.outageAddress(id)
		err := ErrNoContactMethod
		if known && address != "" {
			var msg *Message
			msg, err = app.email.construct(AnnouncementCustomContent(job.Subject), CustomContent{Enabled: true, Content: job.Message}, values)
			if err == nil {
				err = app.sendScheduledTargets(job, id, []scheduledDeliveryTarget{{"email", func() error { return app.email.send(msg, address) }}})
			}
		}
		if err != nil {
			job.RecipientErrors[id] = err.Error()
			failures = append(failures, fmt.Errorf("%s: %w", id, err))
			if errors.Is(err, errScheduledDeliveryUncertain) {
				break
			}
		} else {
			delete(job.RecipientErrors, id)
		}
	}
	return errors.Join(failures...)
}
