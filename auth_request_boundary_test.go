package main

import (
	"encoding/json"
	"github.com/hrfee/mediabrowser"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt"
	"github.com/jay739/omnifin/logger"
	"gopkg.in/ini.v1"
)

func TestSessionRejectionPrecedesMutation(t *testing.T) {
	t.Setenv("JFA_SECRET", "session-boundary-fixture")
	app := &appContext{LoggerSet: LoggerSet{info: logger.NewEmptyLogger(), debug: logger.NewEmptyLogger(), err: logger.NewEmptyLogger()}, adminUsers: []User{{UserID: "fixture-admin"}}}
	writes := 0
	router := gin.New()
	router.POST("/write", app.authenticate, func(gc *gin.Context) { writes++; gc.JSON(200, gin.H{"success": true}) })
	token := func(expiry time.Time) string {
		result, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"id": "fixture-admin", "jfid": "", "admin": true, "valid": true, "type": "bearer", "exp": expiry.Unix()}).SignedString([]byte("session-boundary-fixture"))
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	request := func(bearer string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/write", nil)
		req.Header.Set("Authorization", "Bearer "+bearer)
		response := httptest.NewRecorder()
		router.ServeHTTP(response, req)
		return response
	}
	rejected := request(token(time.Now().Add(-time.Minute)))
	var body struct {
		Code string `json:"code"`
	}
	if err := json.Unmarshal(rejected.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if rejected.Code != 401 || body.Code != "AUTHENTICATION_REQUIRED" || rejected.Header().Get("X-Omnifin-Session") != "required" || writes != 0 {
		t.Fatalf("mutation boundary missing: status=%d code=%s writes=%d", rejected.Code, body.Code, writes)
	}
	accepted := request(token(time.Now().Add(time.Hour)))
	if accepted.Code != 200 || writes != 1 {
		t.Fatalf("renewed request did not run once: %d %d", accepted.Code, writes)
	}
}

func TestConfiguredLocalAdministratorFallback(t *testing.T) {
	for _, tc := range []struct {
		name                         string
		jellyfin                     bool
		fallback, username, password string
		want                         int
	}{
		{"local only", false, "", "fixture-local", "fixture-password", 1},
		{"Jellyfin only by default", true, "", "fixture-local", "fixture-password", 0},
		{"fallback explicitly disabled", true, "false", "fixture-local", "fixture-password", 0},
		{"offline administrator fallback", true, "true", "fixture-local", "fixture-password", 1},
		{"fallback missing name", true, "true", "", "fixture-password", 0},
		{"fallback missing password", true, "true", "fixture-local", "", 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("JFA_SECRET", "local-administrator-fixture")
			config := &Config{File: ini.Empty()}
			config.Section("ui").Key("username").SetValue(tc.username)
			config.Section("ui").Key("password").SetValue(tc.password)
			if tc.fallback != "" {
				config.Section("ui").Key("local_admin_fallback").SetValue(tc.fallback)
			}
			app := &appContext{config: config, jellyfinLogin: tc.jellyfin, LoggerSet: LoggerSet{info: logger.NewEmptyLogger(), debug: logger.NewEmptyLogger(), err: logger.NewEmptyLogger()}}
			app.configureLocalAdministrator()
			if len(app.adminUsers) != tc.want {
				t.Fatalf("registered %d local accounts, want %d", len(app.adminUsers), tc.want)
			}
			if tc.want == 0 {
				return
			}
			// No Jellyfin client exists: login, refresh and protected access must stay local.
			router := gin.New()
			router.GET("/token/login", app.getTokenLogin)
			router.GET("/token/refresh", app.getTokenRefresh)
			router.GET("/protected", app.authenticate, func(gc *gin.Context) { gc.JSON(200, gin.H{"success": true}) })
			request := httptest.NewRequest("GET", "/token/login", nil)
			request.SetBasicAuth(tc.username, tc.password)
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != 200 {
				t.Fatalf("local sign-in failed: HTTP %d", response.Code)
			}
			var tokens getTokenDTO
			if err := json.Unmarshal(response.Body.Bytes(), &tokens); err != nil || tokens.Token == "" || tokens.Refresh == "" {
				t.Fatal("local sign-in did not issue tokens")
			}
			request = httptest.NewRequest("GET", "/token/refresh", nil)
			request.Header.Set("Authorization", "Bearer "+tokens.Refresh)
			response = httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != 200 {
				t.Fatalf("local refresh failed: HTTP %d", response.Code)
			}
			if err := json.Unmarshal(response.Body.Bytes(), &tokens); err != nil {
				t.Fatal(err)
			}
			request = httptest.NewRequest("GET", "/protected", nil)
			request.Header.Set("Authorization", "Bearer "+tokens.Token)
			response = httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != 200 {
				t.Fatalf("local protected request failed: HTTP %d", response.Code)
			}
		})
	}
}

func TestJellyfinSignInWithLocalFallback(t *testing.T) {
	for _, administrator := range []bool{true, false} {
		name := "ordinary account"
		if administrator {
			name = "Jellyfin administrator"
		}
		t.Run(name, func(t *testing.T) {
			t.Setenv("JFA_SECRET", "hybrid-administrator-fixture")
			app, _ := newAnnouncementDeliveryFixture(t)
			app.jellyfinLogin = true
			ui := app.config.Section("ui")
			ui.Key("username").SetValue("fixture-local")
			ui.Key("password").SetValue("fixture-local-password")
			ui.Key("local_admin_fallback").SetValue("true")
			ui.Key("admin_only").SetValue("true")
			ui.Key("allow_all").SetValue("false")
			app.configureLocalAdministrator()
			fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				switch strings.ToLower(r.URL.Path) {
				case "/system/info/public":
					json.NewEncoder(w).Encode(map[string]any{"ServerName": "Fixture Jellyfin"})
				case "/users/authenticatebyname":
					json.NewEncoder(w).Encode(map[string]any{"AccessToken": "fixture-jellyfin-token", "User": map[string]any{"Id": "dddddddddddddddddddddddddddddddd", "Name": "fixture-jellyfin", "Policy": map[string]any{"IsAdministrator": administrator}}})
				default:
					w.WriteHeader(404)
				}
			}))
			defer fake.Close()
			client, err := mediabrowser.NewServer(mediabrowser.JellyfinServer, fake.URL, "fixture", "test", "test", "test", func() {}, 1)
			if err != nil {
				t.Fatal(err)
			}
			app.authJf = client
			router := gin.New()
			router.GET("/token/login", app.getTokenLogin)
			request := httptest.NewRequest("GET", "/token/login", nil)
			request.SetBasicAuth("fixture-jellyfin", "fixture-password")
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			want := 401
			if administrator {
				want = 200
			}
			if response.Code != want {
				t.Fatalf("Jellyfin sign-in status %d, want %d", response.Code, want)
			}
		})
	}
}
