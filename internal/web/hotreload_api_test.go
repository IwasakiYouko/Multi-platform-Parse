package web

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"multiparse/internal/model"
	"multiparse/internal/store"
)

func setupAuthedTestServer(t *testing.T, hooks Hooks) (*Server, *store.Store, func(method, target string, body any, headers map[string]string) *httptest.ResponseRecorder) {
	t.Helper()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	if err = st.ResetAdmin("admin", "initial-strong-pass"); err != nil {
		t.Fatal(err)
	}
	if err = st.ChangeAccount("admin", "initial-strong-pass", "active-strong-pass"); err != nil {
		t.Fatal(err)
	}
	srv, err := New(st, hooks)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = srv.Close() })

	loginReq := httptest.NewRequest(http.MethodPost, "http://panel.test/api/login", strings.NewReader(`{"username":"admin","password":"active-strong-pass"}`))
	loginReq.RemoteAddr = "198.51.100.10:1234"
	loginReq.Header.Set("Origin", "http://panel.test")
	loginRec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(loginRec, loginReq)
	if loginRec.Code != http.StatusOK {
		t.Fatalf("login failed: %d %s", loginRec.Code, loginRec.Body.String())
	}
	var sessionCookie *http.Cookie
	for _, c := range loginRec.Result().Cookies() {
		if c.Name == "multiparse_session" {
			sessionCookie = c
		}
	}
	var loginResp struct {
		CSRF string `json:"csrf_token"`
	}
	_ = json.Unmarshal(loginRec.Body.Bytes(), &loginResp)

	doReq := func(method, target string, body any, extraHeaders map[string]string) *httptest.ResponseRecorder {
		var raw []byte
		if body != nil {
			raw, _ = json.Marshal(body)
		}
		req := httptest.NewRequest(method, "http://panel.test"+target, bytes.NewReader(raw))
		req.RemoteAddr = "198.51.100.10:1234"
		req.AddCookie(sessionCookie)
		if method != http.MethodGet {
			req.Header.Set("Origin", "http://panel.test")
			req.Header.Set("X-CSRF-Token", loginResp.CSRF)
		}
		for k, v := range extraHeaders {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec
	}
	return srv, st, doReq
}

func TestInstantPatchSudoElevationHistoryRollbackAndSelfLockout(t *testing.T) {
	var reportedEffects []string
	_, st, doReq := setupAuthedTestServer(t, Hooks{
		ConfigChangedReport: func(old, next model.Config) []string {
			if old.Platforms["bilibili"].Cookie != next.Platforms["bilibili"].Cookie {
				reportedEffects = []string{"已更新 哔哩哔哩 Cookie 并即时失效 1 条旧缓存"}
				return reportedEffects
			}
			return nil
		},
	})

	// 1. Non-sensitive PATCH /api/config/policy succeeds immediately without password & increments revision.
	stateRec := doReq(http.MethodGet, "/api/config/state", nil, nil)
	if stateRec.Code != http.StatusOK {
		t.Fatalf("config state failed: %d %s", stateRec.Code, stateRec.Body.String())
	}
	var initState struct {
		Revision int64 `json:"revision"`
	}
	_ = json.Unmarshal(stateRec.Body.Bytes(), &initState)

	patchRec := doReq(http.MethodPatch, "/api/config/policy", map[string]any{
		"group_reply":      false,
		"cooldown_seconds": 15,
	}, map[string]string{"X-Config-Revision": strconv.FormatInt(initState.Revision, 10)})
	if patchRec.Code != http.StatusOK {
		t.Fatalf("policy patch failed: %d %s", patchRec.Code, patchRec.Body.String())
	}
	var patchResp struct {
		Revision int64        `json:"revision"`
		Config   model.Config `json:"config"`
	}
	_ = json.Unmarshal(patchRec.Body.Bytes(), &patchResp)
	if patchResp.Revision <= initState.Revision || patchResp.Config.Policy.GroupReply || patchResp.Config.Policy.CooldownSeconds != 15 {
		t.Fatalf("unexpected policy patch result: %+v", patchResp)
	}

	// 2. Stale revision returns 409 revision_conflict.
	staleRec := doReq(http.MethodPatch, "/api/config/policy", map[string]any{"cooldown_seconds": 5}, map[string]string{
		"X-Config-Revision": strconv.FormatInt(initState.Revision, 10),
	})
	if staleRec.Code != http.StatusConflict || !strings.Contains(staleRec.Body.String(), "revision_conflict") {
		t.Fatalf("expected 409 revision_conflict, got %d %s", staleRec.Code, staleRec.Body.String())
	}

	// 3. Sensitive platform cookie PATCH without Sudo elevation returns 403 elevation_required.
	cookieRec := doReq(http.MethodPatch, "/api/config/platforms/bilibili", map[string]any{
		"cookie": "SESSDATA=my-secret",
	}, nil)
	if cookieRec.Code != http.StatusForbidden || !strings.Contains(cookieRec.Body.String(), "elevation_required") {
		t.Fatalf("expected 403 elevation_required, got %d %s", cookieRec.Code, cookieRec.Body.String())
	}

	// 4. Elevate once via /api/auth/elevate -> subsequent sensitive PATCHes succeed without re-sending password!
	elevRec := doReq(http.MethodPost, "/api/auth/elevate", map[string]string{"current_password": "active-strong-pass"}, nil)
	if elevRec.Code != http.StatusOK {
		t.Fatalf("elevate failed: %d %s", elevRec.Code, elevRec.Body.String())
	}
	cookieRec2 := doReq(http.MethodPatch, "/api/config/platforms/bilibili", map[string]any{
		"cookie": "SESSDATA=my-secret",
	}, nil)
	if cookieRec2.Code != http.StatusOK {
		t.Fatalf("elevated cookie patch failed: %d %s", cookieRec2.Code, cookieRec2.Body.String())
	}
	if !strings.Contains(cookieRec2.Body.String(), "即时失效 1 条旧缓存") {
		t.Fatalf("expected effects in response, got %s", cookieRec2.Body.String())
	}
	if st.Config().Platforms["bilibili"].Cookie != "SESSDATA=my-secret" {
		t.Fatal("bilibili cookie was not persisted")
	}

	// 5. Self-lockout guard blocks excluding current client IP (198.51.100.10) from admin_networks.
	lockoutRec := doReq(http.MethodPatch, "/api/config/server", map[string]any{
		"admin_networks": []string{"127.0.0.1/32"},
	}, nil)
	if lockoutRec.Code != http.StatusConflict || !strings.Contains(lockoutRec.Body.String(), "防自锁拦截") {
		t.Fatalf("expected self-lockout rejection, got %d %s", lockoutRec.Code, lockoutRec.Body.String())
	}

	// 6. Config history & rollback to initState.Revision restores cooldown=30 and empty cookie.
	histRec := doReq(http.MethodGet, "/api/config/history", nil, nil)
	if histRec.Code != http.StatusOK {
		t.Fatalf("history failed: %d %s", histRec.Code, histRec.Body.String())
	}
	rbRec := doReq(http.MethodPost, "/api/config/rollback/"+strconv.FormatInt(initState.Revision, 10), nil, nil)
	if rbRec.Code != http.StatusOK {
		t.Fatalf("rollback failed: %d %s", rbRec.Code, rbRec.Body.String())
	}
	if st.Config().Policy.CooldownSeconds != 30 || st.Config().Platforms["bilibili"].Cookie != "" {
		t.Fatalf("rollback did not restore initial state: cooldown=%d cookie=%q", st.Config().Policy.CooldownSeconds, st.Config().Platforms["bilibili"].Cookie)
	}

	// 7. Locking Sudo session immediately revokes elevation.
	if lockRec := doReq(http.MethodPost, "/api/auth/lock", nil, nil); lockRec.Code != http.StatusOK {
		t.Fatalf("lock failed: %d %s", lockRec.Code, lockRec.Body.String())
	}
	if afterLock := doReq(http.MethodPatch, "/api/config/security", map[string]any{"failures": 3}, nil); afterLock.Code != http.StatusForbidden {
		t.Fatalf("expected 403 after lock, got %d %s", afterLock.Code, afterLock.Body.String())
	}
}

func TestSingleSourceTemplateRenderAndSSEStream(t *testing.T) {
	srv, _, doReq := setupAuthedTestServer(t, Hooks{})

	// Single-source Go template rendering endpoint.
	renderRec := doReq(http.MethodPost, "/api/template/render", map[string]any{
		"platform":      "xhs",
		"template_mode": "custom",
		"template":      "{title}\n{url}",
		"overrides": map[string]any{
			"clean_url":      true,
			"xhs_keep_token": false,
		},
	}, nil)
	if renderRec.Code != http.StatusOK {
		t.Fatalf("template render failed: %d %s", renderRec.Code, renderRec.Body.String())
	}
	var renderResp struct {
		Rendered string `json:"rendered"`
		CleanURL string `json:"clean_url"`
	}
	_ = json.Unmarshal(renderRec.Body.Bytes(), &renderResp)
	if !strings.Contains(renderResp.Rendered, "https://www.xiaohongshu.com/explore/6afe4c31000000002a0287ad") || strings.Contains(renderResp.Rendered, "xsec_token") {
		t.Fatalf("unexpected rendered output: %+v", renderResp)
	}

	// SSE stream delivers initial hello + published event cleanly.
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	// Authenticate against real test server to obtain session cookie.
	loginReq, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/login", strings.NewReader(`{"username":"admin","password":"active-strong-pass"}`))
	loginReq.Header.Set("Content-Type", "application/json")
	loginResp, err := http.DefaultClient.Do(loginReq)
	if err != nil || loginResp.StatusCode != http.StatusOK {
		t.Fatalf("live login failed: %v", err)
	}
	cookies := loginResp.Cookies()
	loginResp.Body.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	evReq, _ := http.NewRequestWithContext(ctx, http.MethodGet, ts.URL+"/api/events", nil)
	for _, c := range cookies {
		evReq.AddCookie(c)
	}
	evResp, err := http.DefaultClient.Do(evReq)
	if err != nil || evResp.StatusCode != http.StatusOK {
		t.Fatalf("SSE connect failed: %v", err)
	}
	defer evResp.Body.Close()

	reader := bufio.NewReader(evResp.Body)
	line1, err := reader.ReadString('\n')
	if err != nil || !strings.Contains(line1, "event: hello") {
		t.Fatalf("expected hello event, got %q err=%v", line1, err)
	}
	// Consume hello data + blank line.
	_, _ = reader.ReadString('\n')
	_, _ = reader.ReadString('\n')

	srv.PublishEvent("status.patch", map[string]any{"active_tasks": 1})
	line2, err := reader.ReadString('\n')
	if err != nil || !strings.Contains(line2, "event: status.patch") {
		t.Fatalf("expected status.patch event, got %q err=%v", line2, err)
	}
	dataLine, err := reader.ReadString('\n')
	if err != nil || !strings.HasPrefix(dataLine, "data: ") {
		t.Fatalf("expected status.patch data line, got %q err=%v", dataLine, err)
	}
	var payload struct {
		ActiveTasks int `json:"active_tasks"`
	}
	if err := json.Unmarshal([]byte(strings.TrimPrefix(strings.TrimSpace(dataLine), "data: ")), &payload); err != nil {
		t.Fatalf("failed to decode status.patch data: %v", err)
	}
	if payload.ActiveTasks != 1 {
		t.Fatalf("expected active_tasks=1 in SSE payload, got %+v", payload)
	}
}
