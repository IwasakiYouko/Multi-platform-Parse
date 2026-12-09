package web

import (
	"net/http"
	"net/netip"
	"strconv"
	"strings"

	"multiparse/internal/model"
	"multiparse/internal/policy"
	"multiparse/internal/store"
)

func (s *Server) handleOneBotTokenRotate(w http.ResponseWriter, r *http.Request, a store.Session, token string) {
	var b struct {
		Password string `json:"current_password"`
	}
	if err := decode(w, r, &b); err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	generated, err := store.RandomToken()
	if err != nil {
		failure(w, http.StatusInternalServerError, "安全随机数不可用")
		return
	}
	s.changeMu.Lock()
	defer s.changeMu.Unlock()
	if !s.requireElevation(w, r, token, b.Password) {
		return
	}
	c := s.st.Config()
	c.OneBot.Token = generated
	rev, effects, _, statusCode, err := s.applyConfigWithMeta(r, c, 0, a.Username, "轮换 OneBot Access Token")
	if err != nil {
		failure(w, statusCode, err.Error())
		return
	}
	reply(w, http.StatusOK, map[string]any{
		"token":    generated,
		"revision": rev,
		"config":   redacted(s.st.Config()),
		"effects":  effects,
	})
}

func (s *Server) handleStatus(w http.ResponseWriter, _ *http.Request) {
	if s.hooks.Status == nil {
		failure(w, http.StatusServiceUnavailable, "运行状态不可用")
		return
	}
	reply(w, http.StatusOK, s.hooks.Status())
}

func (s *Server) handleTasks(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	tasks, err := s.st.ListTasks(limit)
	if err != nil {
		failure(w, http.StatusInternalServerError, "任务记录读取失败")
		return
	}
	out := make([]map[string]any, 0, len(tasks))
	for _, t := range tasks {
		out = append(out, map[string]any{
			"id":         t.ID,
			"bot_id":     t.BotID,
			"group_id":   t.GroupID,
			"user_id":    t.UserID,
			"platform":   t.Platform,
			"url":        t.URL,
			"clean_url":  policy.CleanTrackingURL(t.URL),
			"cache_key":  t.CacheKey,
			"status":     t.Status,
			"message":    t.Message,
			"created_at": t.CreatedAt,
			"updated_at": t.UpdatedAt,
			"expires_at": t.ExpiresAt,
		})
	}
	reply(w, http.StatusOK, out)
}

func (s *Server) handleCacheList(w http.ResponseWriter, _ *http.Request) {
	entries, err := s.st.ListCache()
	if err != nil {
		failure(w, http.StatusInternalServerError, "缓存记录读取失败")
		return
	}
	out := make([]map[string]any, 0, len(entries))
	for _, e := range entries {
		var size int64
		for _, f := range e.Files {
			size += f.Size + f.VideoSize
		}
		out = append(out, map[string]any{
			"key":        e.Key,
			"platform":   e.Platform,
			"url":        e.URL,
			"clean_url":  policy.CleanTrackingURL(policy.EffectiveSourceURL(e.Result)),
			"title":      e.Result.Title,
			"author":     e.Result.Author,
			"type":       e.Result.Type,
			"size":       size,
			"bytes":      size,
			"file_count": len(e.Files),
			"created_at": e.CreatedAt,
			"expires_at": e.ExpiresAt,
		})
	}
	reply(w, http.StatusOK, out)
}

func (s *Server) handleCacheDelete(w http.ResponseWriter, r *http.Request, pathKey string) {
	key := strings.TrimSpace(pathKey)
	if key == "" {
		key = strings.TrimSpace(r.URL.Query().Get("key"))
	}
	if key == "" {
		failure(w, http.StatusBadRequest, "必须提供缓存键")
		return
	}
	if s.hooks.DeleteCache == nil {
		failure(w, http.StatusServiceUnavailable, "缓存服务不可用")
		return
	}
	if err := s.hooks.DeleteCache(key); err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	reply(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleCacheClear(w http.ResponseWriter, r *http.Request) {
	var b struct {
		All bool `json:"all"`
	}
	if err := decode(w, r, &b); err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	if s.hooks.ClearCache == nil {
		failure(w, http.StatusServiceUnavailable, "缓存服务不可用")
		return
	}
	if err := s.hooks.ClearCache(b.All); err != nil {
		failure(w, http.StatusConflict, err.Error())
		return
	}
	reply(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleBansList(w http.ResponseWriter, _ *http.Request) {
	bans, err := s.st.ListBans()
	if err != nil {
		failure(w, http.StatusInternalServerError, "封禁记录读取失败")
		return
	}
	reply(w, http.StatusOK, bans)
}

func (s *Server) handleBanDelete(w http.ResponseWriter, r *http.Request) {
	ip := r.URL.Query().Get("ip")
	addr, err := netip.ParseAddr(ip)
	if err != nil {
		failure(w, http.StatusBadRequest, "必须指定有效IP")
		return
	}
	if err = s.st.Unban(addr.Unmap().String()); err != nil {
		failure(w, http.StatusInternalServerError, "解除封禁失败")
		return
	}
	s.PublishEvent("ban.changed", nil)
	reply(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleProxyTest(w http.ResponseWriter, r *http.Request, token string) {
	var b struct {
		Platform string  `json:"platform"`
		Mode     *string `json:"mode"`
		URL      *string `json:"url"`
		Overseas *bool   `json:"overseas"`
	}
	if err := decode(w, r, &b); err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	if _, ok := model.PlatformByID(b.Platform); !ok {
		failure(w, http.StatusBadRequest, "未知平台")
		return
	}
	hasCustomOverride := b.Mode != nil || b.URL != nil || b.Overseas != nil
	if hasCustomOverride {
		if s.hooks.TestProxyWithConfig == nil {
			failure(w, http.StatusServiceUnavailable, "候选代理测试服务不可用")
			return
		}
		cfg := s.st.Config()
		if b.Mode != nil {
			cfg.Proxy.Mode = strings.TrimSpace(*b.Mode)
		}
		if b.URL != nil {
			raw := strings.TrimSpace(*b.URL)
			if raw != secretSentinel {
				if raw != cfg.Proxy.URL && !s.requireElevation(w, r, token, "") {
					return
				}
				cfg.Proxy.URL = raw
			}
		}
		if b.Overseas != nil {
			pol := cfg.Platforms[b.Platform]
			pol.Overseas = *b.Overseas
			cfg.Platforms[b.Platform] = pol
		}
		if err := cfg.Validate(); err != nil {
			failure(w, http.StatusBadRequest, err.Error())
			return
		}
		if err := s.hooks.TestProxyWithConfig(r.Context(), cfg, b.Platform); err != nil {
			failure(w, http.StatusBadGateway, err.Error())
			return
		}
		reply(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}
	if s.hooks.TestProxy == nil {
		failure(w, http.StatusServiceUnavailable, "代理测试不可用")
		return
	}
	if err := s.hooks.TestProxy(r.Context(), b.Platform); err != nil {
		failure(w, http.StatusBadGateway, err.Error())
		return
	}
	reply(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleTLSReload(w http.ResponseWriter, r *http.Request, token string) {
	s.changeMu.Lock()
	defer s.changeMu.Unlock()
	if !s.requireElevation(w, r, token, "") {
		return
	}
	if s.hooks.ReloadTLS == nil {
		failure(w, http.StatusServiceUnavailable, "TLS 重载服务不可用")
		return
	}
	info, err := s.hooks.ReloadTLS()
	if err != nil {
		failure(w, http.StatusConflict, err.Error())
		return
	}
	s.PublishEvent("status.patch", nil)
	reply(w, http.StatusOK, map[string]any{"ok": true, "cert": info})
}

func (s *Server) handleCooldownsClear(w http.ResponseWriter, _ *http.Request) {
	if s.hooks.ClearCooldowns == nil {
		failure(w, http.StatusServiceUnavailable, "冷却清理服务不可用")
		return
	}
	cleared := s.hooks.ClearCooldowns()
	reply(w, http.StatusOK, map[string]any{"ok": true, "cleared": cleared})
}
