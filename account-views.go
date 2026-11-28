package main

import (
	"github.com/gin-gonic/gin"
	"github.com/lithammer/shortuuid/v3"
	"github.com/timshannon/badgerhold/v4"
	"strings"
	"time"
)

type SavedAccountView struct {
	ID        string    `json:"id"`
	Owner     string    `json:"-"`
	Name      string    `json:"name"`
	Columns   []string  `json:"columns"`
	Density   string    `json:"density"`
	Search    string    `json:"search"`
	SortField string    `json:"sort_field"`
	Ascending bool      `json:"ascending"`
	UpdatedAt time.Time `json:"updated_at"`
}

func viewOwner(gc *gin.Context) string {
	if id := gc.GetString("jfId"); id != "" {
		return "jellyfin:" + id
	}
	return "local-administrator"
}
func (app *appContext) ListAccountViews(gc *gin.Context) {
	views := []SavedAccountView{}
	if err := app.storage.db.Find(&views, badgerhold.Where("Owner").Eq(viewOwner(gc)).SortBy("Name")); err != nil {
		respondBool(500, false, gc)
		return
	}
	gc.JSON(200, gin.H{"views": views})
}
func (app *appContext) SaveAccountView(gc *gin.Context) {
	var req SavedAccountView
	if gc.ShouldBindJSON(&req) != nil || strings.TrimSpace(req.Name) == "" || len(req.Name) > 160 || (req.Density != "compact" && req.Density != "comfortable") {
		respondAPIError(400, "Invalid account view", "VIEW_INVALID", "Enter a name and choose compact or comfortable spacing.", gc)
		return
	}
	if req.ID != "" {
		var old SavedAccountView
		if app.storage.db.Get(req.ID, &old) != nil || old.Owner != viewOwner(gc) {
			respondBool(404, false, gc)
			return
		}
	} else {
		req.ID = shortuuid.New()
	}
	req.Owner = viewOwner(gc)
	req.Name = strings.TrimSpace(req.Name)
	req.UpdatedAt = time.Now().UTC()
	if err := app.storage.db.Upsert(req.ID, req); err != nil {
		respondBool(500, false, gc)
		return
	}
	gc.JSON(200, req)
}
func (app *appContext) DeleteAccountView(gc *gin.Context) {
	var view SavedAccountView
	if app.storage.db.Get(gc.Param("id"), &view) != nil || view.Owner != viewOwner(gc) {
		respondBool(404, false, gc)
		return
	}
	if err := app.storage.db.Delete(view.ID, SavedAccountView{}); err != nil {
		respondBool(500, false, gc)
		return
	}
	respondBool(200, true, gc)
}
