package main

import (
	"errors"
	"fmt"
	"github.com/gin-gonic/gin"
	"github.com/lithammer/shortuuid/v3"
	"github.com/timshannon/badgerhold/v4"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
)

var deliveryRequestPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{8,128}$`)

var errDeliveryRequest = errors.New("invalid delivery request identifier")

var errDeliveryConflict = errors.New("this request already belongs to a different delivery")

func (app *appContext) trackImmediateAnnouncement(req announcementDTO, kind string, deliver func(*ScheduledAnnouncement) error) (ScheduledAnnouncement, bool, error) {
	if req.RequestID != "" && !deliveryRequestPattern.MatchString(req.RequestID) {
		return ScheduledAnnouncement{}, false, errDeliveryRequest
	}
	id := req.RequestID
	if id == "" {
		id = shortuuid.New()
	}
	lock := app.scheduledAnnouncementLock(id)
	lock.Lock()
	defer lock.Unlock()
	var prior ScheduledAnnouncement
	if err := app.storage.db.Get(id, &prior); err == nil {
		if prior.Kind != kind || prior.Subject != req.Subject || prior.Message != req.Message || !slices.Equal(prior.Users, req.Users) {
			return prior, false, errDeliveryConflict
		}
		if prior.Sent {
			return prior, false, nil
		}
		return prior, false, errors.New("This delivery attempt is already recorded. Review its outcomes before retrying.")
	} else if err != badgerhold.ErrNotFound {
		return ScheduledAnnouncement{}, false, err
	}
	job := ScheduledAnnouncement{ID: id, Kind: kind, Users: req.Users, Subject: req.Subject, Message: req.Message, CreatedAt: time.Now().UTC(), SendAt: time.Now().UTC(), Attempts: 1, Failed: true, LastError: "The delivery attempt did not finish. Review its channel outcomes before retrying."}
	job.RecipientNames = map[string]string{}
	if directory, _, readErr := app.savedUserDirectory(); readErr == nil {
		for _, user := range directory {
			if slices.Contains(req.Users, user.ID) {
				job.RecipientNames[user.ID] = user.Name
			}
		}
	}
	if kind == "test" {
		job.RecipientNames["local-administrator"] = "Local administrator"
	}
	if err := app.storage.db.Insert(id, job); err != nil {
		return ScheduledAnnouncement{}, false, err
	}
	deliveryErr := deliver(&job)
	if deliveryErr != nil {
		job.Failed = true
		job.LastError = deliveryErr.Error()
	} else {
		job.Sent = true
		job.Failed = false
		job.LastError = ""
		job.SentAt = time.Now().UTC()
	}
	if err := app.storage.db.Update(id, job); err != nil {
		return job, false, fmt.Errorf("could not record the final delivery outcome: %w", err)
	}
	return job, deliveryErr == nil, deliveryErr
}
func recipientDeliveryComplete(job ScheduledAnnouncement, id string) bool {
	if job.RecipientErrors[id] != "" {
		return false
	}
	found := false
	for key, state := range job.DeliveryStates {
		if strings.HasPrefix(key, id+":") {
			found = true
			if state != scheduledDeliverySent {
				return false
			}
		}
	}
	return found
}

type AccountOperationRecord struct {
	Names     map[string]string
	ID        string `badgerhold:"key"`
	Action    string
	Users     []string
	CreatedAt time.Time
	Status    int
	Outcomes  map[string]string
}

func (app *appContext) recordAccountOperation(gc *gin.Context, action string, users []string) {
	if len(users) == 0 || app.storage == nil || app.storage.db == nil {
		return
	}
	record := AccountOperationRecord{ID: shortuuid.New(), Action: action, Users: append([]string(nil), users...), CreatedAt: time.Now().UTC(), Status: gc.Writer.Status(), Outcomes: map[string]string{}}
	record.Names = map[string]string{}
	if directory, _, readErr := app.savedUserDirectory(); readErr == nil {
		for _, user := range directory {
			if slices.Contains(users, user.ID) {
				record.Names[user.ID] = user.Name
			}
		}
	}
	for _, id := range users {
		value := "request completed"
		if record.Status >= 400 {
			value = "outcome unconfirmed; inspect the account before retrying"
		}
		record.Outcomes[id+":account"] = value
	}
	if err := app.storage.db.Insert(record.ID, record); err != nil && app.err != nil {
		app.err.Printf("Could not record account operation %s: %v", record.ID, err)
	}
}

type DeliveryRecord struct {
	RecipientNames  map[string]string `json:"recipient_names"`
	ID              string            `json:"id"`
	Kind            string            `json:"kind"`
	Subject         string            `json:"subject"`
	Users           []string          `json:"users"`
	CreatedAt       time.Time         `json:"created_at"`
	SendAt          time.Time         `json:"send_at"`
	SentAt          time.Time         `json:"sent_at"`
	State           string            `json:"state"`
	Attempts        int               `json:"attempts"`
	NextAttempt     time.Time         `json:"next_attempt"`
	LastError       string            `json:"last_error"`
	Outcomes        map[string]string `json:"outcomes"`
	RecipientErrors map[string]string `json:"recipient_errors"`
	CanCancel       bool              `json:"can_cancel"`
	CanRetry        bool              `json:"can_retry"`
}

func deliveryRecord(job ScheduledAnnouncement) DeliveryRecord {
	kind := job.Kind
	if kind == "" {
		kind = "scheduled"
	}
	state := "Queued"
	sending := false
	sent := 0
	for _, value := range job.DeliveryStates {
		if value == scheduledDeliverySending {
			sending = true
		}
		if value == scheduledDeliverySent {
			sent++
		}
	}
	if job.Canceled {
		state = "Canceled"
	} else if job.Sent {
		state = "Sent to provider"
	} else if job.Failed {
		state = "Failed"
		if sending {
			state = "Needs review"
		} else if sent > 0 {
			state = "Partially sent"
		}
	} else if sending {
		state = "Sending"
	} else if job.Attempts > 0 {
		state = "Retry queued"
	}
	return DeliveryRecord{RecipientNames: job.RecipientNames, ID: job.ID, Kind: kind, Subject: job.Subject, Users: job.Users, CreatedAt: job.CreatedAt, SendAt: job.SendAt, SentAt: job.SentAt, State: state, Attempts: job.Attempts, NextAttempt: job.NextAttempt, LastError: job.LastError, Outcomes: job.DeliveryStates, RecipientErrors: job.RecipientErrors, CanCancel: (kind == "scheduled") && !job.Sent && !job.Failed && !sending && !job.Canceled, CanRetry: job.Failed && !sending && !job.Canceled && kind != "test" && job.Attempts < scheduledDeliveryMaxAttempts}
}
func (app *appContext) ListDeliveries(gc *gin.Context) {
	jobs := []ScheduledAnnouncement{}
	operations := []AccountOperationRecord{}
	if app.storage.db.Find(&jobs, &badgerhold.Query{}) != nil || app.storage.db.Find(&operations, &badgerhold.Query{}) != nil {
		respondBool(500, false, gc)
		return
	}
	records := []DeliveryRecord{}
	for _, job := range jobs {
		record := deliveryRecord(job)
		if record.CreatedAt.IsZero() {
			record.CreatedAt = job.SendAt
		}
		records = append(records, record)
	}
	for _, operation := range operations {
		state := "Request completed"
		lastError := ""
		if operation.Status >= 400 {
			state = "Needs review"
			lastError = fmt.Sprintf("Request returned HTTP %d. Some changes may have completed; inspect affected accounts before retrying.", operation.Status)
		}
		records = append(records, DeliveryRecord{RecipientNames: operation.Names, ID: operation.ID, Kind: "account operation", Subject: operation.Action, Users: operation.Users, CreatedAt: operation.CreatedAt, SentAt: operation.CreatedAt, State: state, Outcomes: operation.Outcomes, LastError: lastError})
	}
	sort.Slice(records, func(i, j int) bool { return records[i].CreatedAt.After(records[j].CreatedAt) })
	filter, query := gc.Query("filter"), strings.ToLower(gc.Query("search"))
	selectedID := gc.Query("id")
	filtered := records[:0]
	for _, record := range records {
		if selectedID != "" && record.ID != selectedID {
			continue
		}
		if query != "" && !strings.Contains(strings.ToLower(record.Subject), query) {
			continue
		}
		if filter == "pending" && record.State != "Queued" && record.State != "Retry queued" && record.State != "Sending" {
			continue
		}
		if filter == "review" && record.State != "Failed" && record.State != "Partially sent" && record.State != "Needs review" {
			continue
		}
		if filter == "operations" && record.Kind != "account operation" {
			continue
		}
		filtered = append(filtered, record)
	}
	page, _ := strconv.Atoi(gc.DefaultQuery("page", "0"))
	if page < 0 {
		page = 0
	}
	limit := 25
	start := len(filtered)
	if page <= len(filtered)/limit {
		start = page * limit
	}
	end := start + limit
	if end > len(filtered) {
		end = len(filtered)
	}
	gc.JSON(200, gin.H{"deliveries": filtered[start:end], "total": len(filtered), "has_more": end < len(filtered)})
}
func (app *appContext) CancelDelivery(gc *gin.Context) {
	id := gc.Param("id")
	lock := app.scheduledAnnouncementLock(id)
	if !lock.TryLock() {
		respondAPIError(409, "Delivery is in progress", "DELIVERY_BUSY", "Wait for this attempt to finish before canceling.", gc)
		return
	}
	defer lock.Unlock()
	var job ScheduledAnnouncement
	if app.storage.db.Get(id, &job) != nil {
		respondBool(404, false, gc)
		return
	}
	record := deliveryRecord(job)
	if !record.CanCancel {
		respondAPIError(409, "Delivery cannot be canceled", "DELIVERY_STATE", "Review the existing outcomes. Messages already sent cannot be recalled.", gc)
		return
	}
	job.Canceled = true
	job.Failed = true
	job.NextAttempt = time.Time{}
	job.LastError = "Remaining delivery canceled by an administrator."
	if app.storage.db.Update(id, job) != nil {
		respondBool(500, false, gc)
		return
	}
	gc.JSON(200, deliveryRecord(job))
}
func (app *appContext) RetryDelivery(gc *gin.Context) {
	id := gc.Param("id")
	lock := app.scheduledAnnouncementLock(id)
	if !lock.TryLock() {
		respondBool(409, false, gc)
		return
	}
	var job ScheduledAnnouncement
	if app.storage.db.Get(id, &job) != nil {
		lock.Unlock()
		respondBool(404, false, gc)
		return
	}
	if !deliveryRecord(job).CanRetry {
		lock.Unlock()
		respondAPIError(409, "This delivery needs manual review", "DELIVERY_STATE", "Only confirmed failed routes below the retry limit can be retried. Unconfirmed outcomes are not replayed.", gc)
		return
	}
	job.Failed = false
	job.NextAttempt = time.Now()
	job.LastError = ""
	if app.storage.db.Update(id, job) != nil {
		lock.Unlock()
		respondBool(500, false, gc)
		return
	}
	lock.Unlock()
	go dispatchScheduledAnnouncement(app, id)
	gc.JSON(202, gin.H{"success": true, "id": id, "state": "Retry queued"})
}
