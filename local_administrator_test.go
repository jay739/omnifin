package main

import (
	"github.com/gin-gonic/gin"
	"gopkg.in/ini.v1"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLocalAdministratorSettingsPreservePasswordAndJellyfinMode(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.ini")
	if err := os.WriteFile(path, []byte("first_run=false\n[ui]\njellyfin_login=true\nlocal_admin_fallback=true\nusername=old-admin\npassword=keep-me\n[smtp]\nserver=unchanged.example.invalid\n"), 0600); err != nil {
		t.Fatal(err)
	}
	app := &appContext{configPath: path, adminUsers: []User{{Username: "old-admin", Password: "keep-me"}}}
	router := gin.New()
	router.POST("/system/local-administrator", app.SetLocalAdministrator)
	request := httptest.NewRequest("POST", "/system/local-administrator", strings.NewReader(`{"username":"new-admin","password":"","enabled":true}`))
	request.Header.Set("Content-Type", "application/json")
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != 200 {
		t.Fatal(response.Code, response.Body.String())
	}
	if strings.Contains(response.Body.String(), "keep-me") || !strings.Contains(response.Body.String(), `"requires_restart":true`) {
		t.Fatal("unexpected settings response")
	}
	saved, err := ini.ShadowLoad(path)
	if err != nil {
		t.Fatal(err)
	}
	if saved.Section("ui").Key("password").String() != "keep-me" || !saved.Section("ui").Key("jellyfin_login").MustBool(false) || saved.Section("smtp").Key("server").String() != "unchanged.example.invalid" {
		t.Fatal("unrelated settings changed")
	}
	if app.adminUsers[0].Username != "old-admin" {
		t.Fatal("active account changed before restart")
	}
}
func TestLocalAdministratorCannotDisableOnlyLogin(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.ini")
	os.WriteFile(path, []byte("[ui]\njellyfin_login=false\nusername=local\npassword=fixture\n"), 0600)
	app := &appContext{configPath: path}
	router := gin.New()
	router.POST("/system/local-administrator", app.SetLocalAdministrator)
	request := httptest.NewRequest("POST", "/system/local-administrator", strings.NewReader(`{"username":"local","enabled":false}`))
	request.Header.Set("Content-Type", "application/json")
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != 400 {
		t.Fatal(response.Code)
	}
}
