package main

import (
	"github.com/gin-gonic/gin"
	"gopkg.in/ini.v1"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

var configurationUpdateMu sync.Mutex

func saveConfigurationAtomically(file *ini.File, path string) error {
	temporary, err := os.CreateTemp(filepath.Dir(path), ".omnifin-config-*")
	if err != nil {
		return err
	}
	name := temporary.Name()
	defer os.Remove(name)
	mode := os.FileMode(0600)
	if original, statErr := os.Stat(path); statErr == nil {
		mode = original.Mode().Perm()
	}
	if err = temporary.Chmod(mode); err == nil {
		_, err = file.WriteTo(temporary)
	}
	if err == nil {
		err = temporary.Sync()
	}
	closeErr := temporary.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(name, path)
}
func (app *appContext) localAdministratorState(file *ini.File) gin.H {
	ui := file.Section("ui")
	expected := !ui.Key("jellyfin_login").MustBool(false) || ui.Key("local_admin_fallback").MustBool(false)
	active := len(app.adminUsers) > 0
	username := ""
	pending := expected != active
	if active {
		username = app.adminUsers[0].Username
		pending = pending || username != ui.Key("username").String() || app.adminUsers[0].Password != ui.Key("password").String()
	}
	return gin.H{"username": ui.Key("username").String(), "enabled": expected, "password_configured": ui.Key("password").String() != "", "jellyfin_login": ui.Key("jellyfin_login").MustBool(false), "active_username": username, "active_enabled": active, "requires_restart": pending}
}
func (app *appContext) GetLocalAdministrator(gc *gin.Context) {
	configurationUpdateMu.Lock()
	defer configurationUpdateMu.Unlock()
	file, err := ini.ShadowLoad(app.configPath)
	if err != nil {
		respondAPIError(500, "Could not read local administrator settings", "CONFIG_READ", "Retry after checking the configuration storage.", gc)
		return
	}
	gc.JSON(200, app.localAdministratorState(file))
}
func (app *appContext) SetLocalAdministrator(gc *gin.Context) {
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Enabled  bool   `json:"enabled"`
	}
	if gc.ShouldBindJSON(&req) != nil {
		respondBool(400, false, gc)
		return
	}
	configurationUpdateMu.Lock()
	defer configurationUpdateMu.Unlock()
	file, err := ini.ShadowLoad(app.configPath)
	if err != nil {
		respondBool(500, false, gc)
		return
	}
	ui := file.Section("ui")
	if !req.Enabled && !ui.Key("jellyfin_login").MustBool(false) {
		respondAPIError(400, "Local sign-in is required", "LOCAL_SIGNIN_REQUIRED", "Enable Jellyfin sign-in before disabling the only local administrator account.", gc)
		return
	}
	username := strings.TrimSpace(req.Username)
	password := req.Password
	if password == "" {
		password = ui.Key("password").String()
	}
	if req.Enabled && (username == "" || password == "") {
		respondAPIError(400, "Local administrator credentials are incomplete", "LOCAL_ADMIN_INVALID", "Enter a username and a password for the local administrator.", gc)
		return
	}
	ui.Key("username").SetValue(username)
	ui.Key("password").SetValue(password)
	ui.Key("local_admin_fallback").SetValue("false")
	if req.Enabled {
		ui.Key("local_admin_fallback").SetValue("true")
	}
	if err = saveConfigurationAtomically(file, app.configPath); err != nil {
		respondAPIError(500, "Local administrator settings were not saved", "CONFIG_WRITE", "Retry after checking the configuration storage. The previous configuration is retained.", gc)
		return
	}
	gc.JSON(200, app.localAdministratorState(file))
}
