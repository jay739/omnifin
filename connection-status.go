package main

import (
	"encoding/json"
	"github.com/gin-gonic/gin"
	"io"
	"net/http"
	"strings"
	"time"
)

type ConnectionStatus struct {
	Service   string    `json:"service"`
	State     string    `json:"state"`
	Message   string    `json:"message"`
	CheckedAt time.Time `json:"checked_at"`
	LatencyMS int64     `json:"latency_ms"`
}

func (app *appContext) ConnectionStatus(gc *gin.Context) {
	now := time.Now().UTC()
	services := []ConnectionStatus{{Service: "Omnifin", State: "online", Message: "Administrator tools are available.", CheckedAt: now}}
	jf := ConnectionStatus{Service: "Jellyfin", State: "unavailable", Message: "Cannot reach Jellyfin. Check its address, availability and network connection.", CheckedAt: now}
	start := time.Now()
	request, err := http.NewRequestWithContext(gc.Request.Context(), "GET", strings.TrimRight(app.config.Section("jellyfin").Key("server").String(), "/")+"/System/Info/Public", nil)
	if err == nil {
		client := &http.Client{Timeout: 4 * time.Second}
		if app.config.proxyTransport != nil {
			client.Transport = app.config.proxyTransport
		}
		response, requestErr := client.Do(request)
		if requestErr == nil {
			var info struct {
				ServerName string
				ID         string
			}
			if response.StatusCode == 200 && json.NewDecoder(io.LimitReader(response.Body, 65536)).Decode(&info) == nil && (info.ServerName != "" || info.ID != "") {
				jf.State = "online"
				jf.Message = "Jellyfin is reachable."
			}
			response.Body.Close()
		}
	}
	jf.LatencyMS = time.Since(start).Milliseconds()
	services = append(services, jf)
	email := ConnectionStatus{Service: "Email", State: "not_configured", Message: "Enable and configure an email provider in Settings."}
	if emailEnabled {
		email.State = "configured"
		email.Message = "Provider configured. Connection and delivery have not been checked."
		var saved ConnectionStatus
		if app.storage.db.Get("email-connection-status", &saved) == nil {
			email = saved
		}
	}
	services = append(services, email)
	var syncedAt *time.Time
	if jf.State != "online" {
		var directory SavedUserDirectory
		if app.storage.db.Get(savedUserDirectoryKey, &directory) == nil && !directory.SyncedAt.IsZero() {
			syncedAt = &directory.SyncedAt
		}
	}
	gc.JSON(200, gin.H{"directory_synced_at": syncedAt, "services": services, "independent": []string{"Local administrator sign-in", "Invitation creation", "Saved user directory", "Email when its provider is reachable"}, "requires_jellyfin": []string{"Jellyfin account creation", "Jellyfin password changes", "Account enable and disable", "Fresh playback statistics"}})
}
func (app *appContext) CheckEmailConnection(gc *gin.Context) {
	result := ConnectionStatus{Service: "Email", State: "not_configured", Message: "Enable and configure email delivery first.", CheckedAt: time.Now().UTC()}
	if !emailEnabled {
		gc.JSON(200, result)
		return
	}
	sender, ok := app.email.sender.(*SMTP)
	if !ok || sender.Client == nil {
		result.State = "configured"
		result.Message = "This provider does not support a connection-only check. Use Send test to verify delivery."
		gc.JSON(200, result)
		return
	}
	server := *sender.Client
	if server.CustomConn != nil {
		result.State = "configured"
		result.Message = "This custom email transport requires a test message to verify delivery."
		gc.JSON(200, result)
		return
	}
	server.ConnectTimeout = 4 * time.Second
	server.SendTimeout = 4 * time.Second
	start := time.Now()
	client, err := server.Connect()
	if err == nil {
		defer client.Close()
	}
	result.LatencyMS = time.Since(start).Milliseconds()
	if err != nil {
		result.State = "unavailable"
		result.Message = "SMTP connection check failed. Review email settings and try again."
	} else {
		result.State = "online"
		result.Message = "SMTP connection and configured authentication succeeded. No message was sent; inbox delivery remains unverified."
	}
	if err := app.storage.db.Upsert("email-connection-status", result); err != nil {
		respondAPIError(500, "Could not save the connection result", "CONNECTION_STORAGE", "Retry the connection check when storage is available.", gc)
		return
	}
	gc.JSON(200, result)
}
