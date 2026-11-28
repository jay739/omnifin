package main

import (
	"github.com/gin-gonic/gin"
	"github.com/lithammer/shortuuid/v3"
	"github.com/timshannon/badgerhold/v4"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

type MessageRevision struct {
	Revision  uint64    `json:"revision"`
	Name      string    `json:"name"`
	Category  string    `json:"category"`
	Subject   string    `json:"subject"`
	Message   string    `json:"message"`
	UpdatedAt time.Time `json:"updated_at"`
}
type MessageDocument struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	MessageRevision
	Revisions []MessageRevision `json:"revisions"`
}

var messageDocumentsMu sync.Mutex

func (app *appContext) ListMessageDocuments(gc *gin.Context) {
	docs := []MessageDocument{}
	if err := app.storage.db.Find(&docs, &badgerhold.Query{}); err != nil {
		respondAPIError(500, "Could not load messages", "MESSAGE_STORAGE", "Retry when message storage is available.", gc)
		return
	}
	sort.Slice(docs, func(i, j int) bool { return docs[i].UpdatedAt.After(docs[j].UpdatedAt) })
	gc.JSON(http.StatusOK, gin.H{"documents": docs})
}
func (app *appContext) SaveMessageDocument(gc *gin.Context) {
	var req MessageDocument
	if gc.ShouldBindJSON(&req) != nil || strings.TrimSpace(req.Name) == "" || len(req.Name) > 160 || len(req.Category) > 80 || (req.Kind != "draft" && req.Kind != "template") {
		respondAPIError(400, "Invalid message document", "MESSAGE_INVALID", "Provide a name of up to 160 characters, a category of up to 80 characters, and a draft or template kind.", gc)
		return
	}
	messageDocumentsMu.Lock()
	defer messageDocumentsMu.Unlock()
	if req.ID == "" {
		req.ID = shortuuid.New()
		req.Revision = 0
		req.Revisions = nil
	} else {
		var old MessageDocument
		if err := app.storage.db.Get(req.ID, &old); err != nil {
			if err == badgerhold.ErrNotFound {
				respondBool(404, false, gc)
			} else {
				respondBool(500, false, gc)
			}
			return
		}
		if req.Revision != old.Revision {
			respondAPIError(409, "Message changed elsewhere", "MESSAGE_CONFLICT", "Reload this document before saving. Your unsaved text is still available.", gc)
			return
		}
		req.Revisions = append(old.Revisions, old.MessageRevision)
		if len(req.Revisions) > 20 {
			req.Revisions = req.Revisions[len(req.Revisions)-20:]
		}
	}
	req.Name = strings.TrimSpace(req.Name)
	req.Category = strings.TrimSpace(req.Category)
	req.Revision++
	req.UpdatedAt = time.Now().UTC()
	if err := app.storage.db.Upsert(req.ID, req); err != nil {
		respondAPIError(500, "Message was not saved", "MESSAGE_STORAGE", "Retry saving. Your draft has not been discarded.", gc)
		return
	}
	gc.JSON(200, req)
}
func (app *appContext) DeleteMessageDocument(gc *gin.Context) {
	messageDocumentsMu.Lock()
	defer messageDocumentsMu.Unlock()
	if err := app.storage.db.Delete(gc.Param("id"), MessageDocument{}); err != nil {
		if err == badgerhold.ErrNotFound {
			respondBool(404, false, gc)
		} else {
			respondBool(500, false, gc)
		}
		return
	}
	respondBool(200, true, gc)
}
func (app *appContext) PreviewMessage(gc *gin.Context) {
	var req struct {
		Subject string `json:"subject"`
		Message string `json:"message"`
		UserID  string `json:"user_id"`
	}
	if gc.ShouldBindJSON(&req) != nil {
		respondBool(400, false, gc)
		return
	}
	subject, message := app.expandAnnouncementGlobals(req.Subject, req.Message)
	unresolved := announceVarPattern.FindAllString(subject+"\n"+message, -1)
	if len(unresolved) > 0 {
		gc.JSON(422, gin.H{"error": "Unresolved message variables", "hint": "Check these variables before sending: " + strings.Join(unresolved, ", "), "unresolved": unresolved})
		return
	}
	values := map[string]any{"username": "Example recipient", "last_login": "No login recorded"}
	if req.UserID != "" {
		directory, err := app.announcementDirectory()
		if err != nil {
			respondAPIError(503, "Could not load the preview recipient", "RECIPIENT_LOOKUP", "Refresh the directory and retry.", gc)
			return
		}
		var ok bool
		values, ok = directory[req.UserID]
		if !ok {
			respondBool(404, false, gc)
			return
		}
	}
	result, err := app.email.construct(AnnouncementCustomContent(subject), CustomContent{Enabled: true, Content: message}, values)
	if err != nil {
		respondAPIError(422, "Could not render this message", "MESSAGE_PREVIEW", err.Error(), gc)
		return
	}
	gc.JSON(200, result)
}
