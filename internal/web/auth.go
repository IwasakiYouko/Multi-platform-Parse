package web

import (
	"errors"
	"net/http"
	"time"

	"multiparse/internal/store"
)

const elevationWindow = 10 * time.Minute

func mePayload(a store.Session, token, ip string) map[string]any {
	now := time.Now()
	elevated := !a.ElevatedUntil.IsZero() && now.Before(a.ElevatedUntil)
	remaining := 0
	var until any
	if elevated {
		remaining = int(time.Until(a.ElevatedUntil).Seconds())
		if remaining < 0 {
			remaining = 0
		}
		until = a.ElevatedUntil.UTC()
	}
	return map[string]any{
		"username":                   a.Username,
		"must_change_password":       a.MustChangePassword,
		"csrf_token":                 csrf(token),
		"elevated":                   elevated,
		"elevated_until":             until,
		"elevated_remaining_seconds": remaining,
		"client_ip":                  ip,
	}
}

func (s *Server) isElevated(a store.Session) bool {
	return !a.ElevatedUntil.IsZero() && time.Now().Before(a.ElevatedUntil)
}

// requireElevation permits a sensitive operation if the live stored session holds
// an active short-term Sudo elevation OR if the caller supplied a valid current password.
// Re-loading the session ensures an intervening /api/auth/lock or logout is never bypassed.
func (s *Server) requireElevation(w http.ResponseWriter, r *http.Request, token, inlinePassword string) bool {
	fresh, err := s.st.Session(token)
	if err != nil {
		failure(w, http.StatusUnauthorized, "请重新登录")
		return false
	}
	if inlinePassword == "" && s.isElevated(fresh) {
		return true
	}
	pwd := inlinePassword
	if pwd == "" {
		pwd = r.Header.Get("X-Current-Password")
	}
	if pwd == "" {
		reply(w, http.StatusForbidden, map[string]any{
			"error": "此项修改涉及敏感配置，请先验证管理员密码解锁（10分钟内免重复验证）",
			"code":  "elevation_required",
		})
		return false
	}
	return s.reauth(w, r, fresh, pwd)
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request, a store.Session, token string) {
	ip := ""
	if addr, err := clientIP(r, s.st.Config()); err == nil {
		ip = addr.String()
	}
	reply(w, http.StatusOK, mePayload(a, token, ip))
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request, token string) {
	if err := s.st.Logout(token); err != nil {
		failure(w, http.StatusInternalServerError, "退出失败")
		return
	}
	clearCookie(w, r, s.st.Config())
	reply(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleAccount(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Username string `json:"username"`
		Current  string `json:"current_password"`
		New      string `json:"new_password"`
	}
	if err := decode(w, r, &b); err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	if len(b.Current) > 1024 || len(b.New) > 1024 {
		failure(w, http.StatusBadRequest, "密码过长")
		return
	}
	if !s.passwordSlot(w) {
		return
	}
	defer func() { <-s.passwordSlots }()
	if err := s.st.ChangeAccount(b.Username, b.Current, b.New); err != nil {
		if errors.Is(err, store.ErrCredentials) {
			ip, e := clientIP(r, s.st.Config())
			if e != nil || s.st.RecordFailure(ip.String()) != nil {
				failure(w, http.StatusServiceUnavailable, "安全存储不可用")
				return
			}
			s.PublishEvent("ban.changed", nil)
		}
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	clearCookie(w, r, s.st.Config())
	reply(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleElevate(w http.ResponseWriter, r *http.Request, a store.Session, token string) {
	var b struct {
		Password string `json:"current_password"`
	}
	if err := decode(w, r, &b); err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	if !s.reauth(w, r, a, b.Password) {
		return
	}
	until, err := s.st.ElevateSession(token, elevationWindow)
	if err != nil {
		if errors.Is(err, store.ErrSession) {
			failure(w, http.StatusUnauthorized, "会话已过期，请重新登录")
			return
		}
		failure(w, http.StatusInternalServerError, "无法创建临时安全提权状态")
		return
	}
	if !time.Now().Before(until) {
		failure(w, http.StatusUnauthorized, "会话已过期，请重新登录")
		return
	}
	remaining := int(time.Until(until).Seconds())
	if remaining < 0 {
		remaining = 0
	}
	reply(w, http.StatusOK, map[string]any{
		"ok":                         true,
		"elevated":                   true,
		"elevated_until":             until,
		"elevated_remaining_seconds": remaining,
	})
}

func (s *Server) handleLock(w http.ResponseWriter, _ *http.Request, token string) {
	if err := s.st.LockSession(token); err != nil {
		failure(w, http.StatusInternalServerError, "锁定安全会话失败")
		return
	}
	reply(w, http.StatusOK, map[string]any{
		"ok":                         true,
		"elevated":                   false,
		"elevated_remaining_seconds": 0,
	})
}
