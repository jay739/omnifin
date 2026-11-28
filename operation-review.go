package main

import (
	"github.com/gin-gonic/gin"
	"strings"
)

func (app *appContext) notificationRoutes(id string) []string {
	routes := []string{}
	if value, ok := app.storage.GetEmailsKey(id); ok && emailEnabled && value.Contact && strings.TrimSpace(value.Addr) != "" {
		routes = append(routes, "Email")
	}
	if value, ok := app.storage.GetTelegramKey(id); ok && telegramEnabled && value.Contact && value.ChatID != 0 {
		routes = append(routes, "Telegram")
	}
	if value, ok := app.storage.GetDiscordKey(id); ok && discordEnabled && value.Contact && value.ChannelID != "" {
		routes = append(routes, "Discord")
	}
	if value, ok := app.storage.GetMatrixKey(id); ok && matrixEnabled && value.Contact && value.RoomID != "" {
		routes = append(routes, "Matrix")
	}
	return routes
}
func (app *appContext) ReviewOperation(gc *gin.Context) {
	var req struct {
		Users     []string `json:"users"`
		Operation string   `json:"operation"`
	}
	if gc.ShouldBindJSON(&req) != nil || len(req.Users) == 0 {
		respondAPIError(400, "No accounts selected", "REVIEW_EMPTY", "Select accounts before reviewing an operation.", gc)
		return
	}
	users, _, err := app.savedUserDirectory()
	if err != nil {
		respondBool(500, false, gc)
		return
	}
	names := map[string]string{}
	for _, user := range users {
		names[user.ID] = user.Name
	}
	seen := map[string]bool{}
	recipients := []gin.H{}
	reachable := 0
	for _, id := range req.Users {
		if seen[id] {
			continue
		}
		seen[id] = true
		routes := app.notificationRoutes(id)
		if len(routes) > 0 {
			reachable++
		}
		name := names[id]
		if name == "" {
			name = "Account " + id
		}
		recipients = append(recipients, gin.H{"id": id, "name": name, "channels": routes})
	}
	gc.JSON(200, gin.H{"recipients": recipients, "count": len(recipients), "reachable": reachable, "unreachable": len(recipients) - reachable, "operation": req.Operation, "note": "Routes reflect configured contact preferences. They do not guarantee provider acceptance or inbox delivery."})
}
