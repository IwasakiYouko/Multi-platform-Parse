package web

import (
	"net/http"
	"strings"

	"multiparse/internal/model"
	"multiparse/internal/store"
)

func (s *Server) api(w http.ResponseWriter, r *http.Request, a store.Session, token string) {
	method := r.Method
	path := r.URL.Path

	switch {
	case path == "/api/me" && method == http.MethodGet:
		s.handleMe(w, r, a, token)
		return
	case path == "/api/logout" && method == http.MethodPost:
		s.handleLogout(w, r, token)
		return
	case path == "/api/account" && method == http.MethodPost:
		s.handleAccount(w, r)
		return
	case path == "/api/auth/elevate" && method == http.MethodPost:
		s.handleElevate(w, r, a, token)
		return
	case path == "/api/auth/lock" && method == http.MethodPost:
		s.handleLock(w, r, token)
		return
	case path == "/api/events" && method == http.MethodGet:
		s.handleEvents(w, r, a, token)
		return

	case path == "/api/config" && method == http.MethodGet:
		s.handleConfigGet(w, r)
		return
	case path == "/api/config/state" && method == http.MethodGet:
		s.handleConfigState(w, r, a)
		return
	case path == "/api/config" && method == http.MethodPut:
		s.handleConfigPut(w, r, a, token)
		return
	case path == "/api/config/history" && method == http.MethodGet:
		s.handleConfigHistory(w, r)
		return
	case strings.HasPrefix(path, "/api/config/rollback/") && method == http.MethodPost:
		s.handleConfigRollback(w, r, a, token, strings.TrimPrefix(path, "/api/config/rollback/"))
		return
	case path == "/api/config/platforms/bulk" && method == http.MethodPost:
		s.handlePlatformsBulk(w, r, a)
		return
	case strings.HasPrefix(path, "/api/config/platforms/") && method == http.MethodPatch:
		s.handlePlatformPatch(w, r, a, token, strings.TrimPrefix(path, "/api/config/platforms/"))
		return
	case strings.HasPrefix(path, "/api/config/") && method == http.MethodPatch:
		s.handleConfigPatchSection(w, r, a, token, strings.TrimPrefix(path, "/api/config/"))
		return

	case path == "/api/onebot/token" && method == http.MethodPost:
		s.handleOneBotTokenRotate(w, r, a, token)
		return
	case path == "/api/status" && method == http.MethodGet:
		s.handleStatus(w, r)
		return
	case path == "/api/tasks" && method == http.MethodGet:
		s.handleTasks(w, r)
		return
	case path == "/api/cache" && method == http.MethodGet:
		s.handleCacheList(w, r)
		return
	case path == "/api/cache" && method == http.MethodDelete:
		s.handleCacheDelete(w, r, "")
		return
	case strings.HasPrefix(path, "/api/cache/") && method == http.MethodDelete:
		s.handleCacheDelete(w, r, strings.TrimPrefix(path, "/api/cache/"))
		return
	case path == "/api/cache/clear" && method == http.MethodPost:
		s.handleCacheClear(w, r)
		return
	case path == "/api/bans" && method == http.MethodGet:
		s.handleBansList(w, r)
		return
	case path == "/api/bans" && method == http.MethodDelete:
		s.handleBanDelete(w, r)
		return
	case path == "/api/proxy/test" && method == http.MethodPost:
		s.handleProxyTest(w, r, token)
		return
	case path == "/api/system/tls/reload" && method == http.MethodPost:
		s.handleTLSReload(w, r, token)
		return
	case path == "/api/cooldowns/clear" && method == http.MethodPost:
		s.handleCooldownsClear(w, r)
		return
	case path == "/api/parse" && method == http.MethodPost:
		s.handleParse(w, r)
		return
	case path == "/api/parse/preview" && method == http.MethodPost:
		s.handleParsePreview(w, r)
		return
	case path == "/api/template/render" && method == http.MethodPost:
		s.handleTemplateRender(w, r)
		return
	case path == "/api/platforms" && method == http.MethodGet:
		reply(w, http.StatusOK, model.Platforms)
		return
	}
	failure(w, http.StatusNotFound, "接口或请求方法不存在")
}
