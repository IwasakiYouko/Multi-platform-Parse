package web

import (
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"reflect"
	"strconv"
	"strings"

	"multiparse/internal/model"
	"multiparse/internal/store"
)

const secretSentinel = "********"

func redacted(c model.Config) model.Config {
	c.OneBot.Token = secretSentinel
	if u, e := url.Parse(c.Proxy.URL); e == nil && u.User != nil {
		c.Proxy.URL = secretSentinel
	}
	platforms := make(map[string]model.PlatformPolicy, len(c.Platforms))
	for id, p := range c.Platforms {
		if p.Cookie != "" {
			p.Cookie = secretSentinel
		}
		platforms[id] = p
	}
	c.Platforms = platforms
	return c
}

func restoreSecrets(c *model.Config, old model.Config) {
	model.NormalizeConfig(c)
	if c.OneBot.Token == secretSentinel {
		c.OneBot.Token = old.OneBot.Token
	}
	if c.Proxy.URL == secretSentinel {
		c.Proxy.URL = old.Proxy.URL
	}
	for id, p := range c.Platforms {
		if p.Cookie == secretSentinel {
			p.Cookie = old.Platforms[id].Cookie
			c.Platforms[id] = p
		}
	}
}

// sensitive returns true when changes touch server listeners/ACLs, login security,
// OneBot credentials, proxy URL, or any platform cookie. Switching proxy.mode alone
// (with an already-saved proxy URL) is treated as a routine routing toggle.
func sensitive(old, c model.Config) bool {
	if !reflect.DeepEqual(old.Server, c.Server) || old.Security != c.Security || !reflect.DeepEqual(old.OneBot, c.OneBot) || old.Proxy.URL != c.Proxy.URL {
		return true
	}
	for id, p := range c.Platforms {
		if old.Platforms[id].Cookie != p.Cookie {
			return true
		}
	}
	return false
}

func parseExpectedRevision(r *http.Request) (int64, error) {
	header := strings.TrimSpace(r.Header.Get("X-Config-Revision"))
	if header == "" {
		header = strings.TrimSpace(r.Header.Get("If-Match"))
	}
	if header == "" {
		return 0, nil
	}
	raw := strings.TrimPrefix(header, "W/")
	raw = strings.Trim(raw, `"`)
	rev, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || rev <= 0 {
		return 0, errors.New("无效的配置版本号，X-Config-Revision 须为正整数")
	}
	return rev, nil
}

func checkSelfLockout(r *http.Request, next model.Config, force bool) error {
	if force || r == nil || len(next.Server.AdminNetworks) == 0 {
		return nil
	}
	addr, err := clientIP(r, next)
	if err != nil {
		return fmt.Errorf("防自锁预检失败：在新受信代理配置下无法解析当前客户端 IP（%v）", err)
	}
	if !inNetworks(addr, next.Server.AdminNetworks) {
		return fmt.Errorf("防自锁拦截：您的当前客户端 IP（%s）不在新的管理后台允许网段中，请先添加您的 IP 或勾选强制应用", addr.String())
	}
	return nil
}

func computeRedirectURL(r *http.Request, old, next model.Config, boundListen string) string {
	if r == nil {
		return ""
	}
	if old.Server.ExternalURL != next.Server.ExternalURL && next.Server.ExternalURL != "" {
		return strings.TrimRight(next.Server.ExternalURL, "/") + "/"
	}
	if old.Server.TLS == next.Server.TLS && old.Server.Port == next.Server.Port && old.Server.Listen == next.Server.Listen {
		return ""
	}
	if next.Server.ExternalURL != "" {
		return strings.TrimRight(next.Server.ExternalURL, "/") + "/"
	}
	scheme := "http"
	if next.Server.TLS {
		scheme = "https"
	}
	host := r.Host
	if h, _, err := net.SplitHostPort(r.Host); err == nil {
		host = h
	}
	if host == "" {
		host = "127.0.0.1"
	}
	port := strconv.Itoa(next.Server.Port)
	if boundListen != "" {
		if _, bp, err := net.SplitHostPort(boundListen); err == nil && bp != "" {
			port = bp
		}
	}
	return fmt.Sprintf("%s://%s/", scheme, net.JoinHostPort(host, port))
}

func summarizeConfigDiff(old, next model.Config) string {
	var parts []string
	if !reflect.DeepEqual(old.Server, next.Server) {
		parts = append(parts, "网络监听与TLS")
	}
	if !reflect.DeepEqual(old.OneBot, next.OneBot) {
		parts = append(parts, "OneBot鉴权")
	}
	if old.Security != next.Security {
		parts = append(parts, "登录安全策略")
	}
	if old.Proxy != next.Proxy {
		parts = append(parts, "网络代理分流")
	}
	if old.Media != next.Media {
		parts = append(parts, "媒体与模板参数")
	}
	if old.Cache != next.Cache {
		parts = append(parts, fmt.Sprintf("缓存期限(%dh)", next.Cache.TTLHours))
	}
	if !reflect.DeepEqual(old.Policy, next.Policy) {
		parts = append(parts, "群聊与解析策略")
	}
	var changedPlatforms []string
	for _, meta := range model.Platforms {
		if old.Platforms[meta.ID] != next.Platforms[meta.ID] {
			changedPlatforms = append(changedPlatforms, meta.Name)
		}
	}
	if len(changedPlatforms) == 1 {
		parts = append(parts, "平台["+changedPlatforms[0]+"]")
	} else if len(changedPlatforms) > 1 {
		parts = append(parts, fmt.Sprintf("%d个平台策略", len(changedPlatforms)))
	}
	if len(parts) == 0 {
		return "配置保存"
	}
	return "更新 " + strings.Join(parts, "、")
}

func (s *Server) applyConfig(r *http.Request, c model.Config) error {
	_, _, _, _, err := s.applyConfigWithMeta(r, c, 0, "admin", "")
	return err
}

func (s *Server) applyConfigWithMeta(r *http.Request, c model.Config, expectedRev int64, actor, summary string) (int64, []string, string, int, error) {
	model.NormalizeConfig(&c)
	old, curRev := s.st.ConfigWithRevision()
	if expectedRev > 0 && expectedRev != curRev {
		return curRev, nil, "", http.StatusConflict, store.ErrConfigConflict
	}
	if err := store.ValidateConfig(c); err != nil {
		return curRev, nil, "", http.StatusBadRequest, err
	}
	if strings.TrimSpace(summary) == "" {
		summary = summarizeConfigDiff(old, c)
	}
	var apply, discard func()
	if s.hooks.PrepareConfig != nil {
		var err error
		apply, discard, err = s.hooks.PrepareConfig(old, c)
		if err != nil {
			return curRev, nil, "", http.StatusConflict, fmt.Errorf("配置预检查失败，原配置未变：%w", err)
		}
	}
	committed := false
	defer func() {
		if !committed && discard != nil {
			discard()
		}
	}()
	nextRev, err := s.st.SaveConfigWithMeta(c, expectedRev, actor, summary)
	if err != nil {
		code := http.StatusConflict
		if errors.Is(err, store.ErrConfigConflict) {
			code = http.StatusConflict
		}
		return curRev, nil, "", code, err
	}
	if apply != nil {
		apply()
	}
	committed = true

	var effects []string
	if s.hooks.ConfigChangedReport != nil {
		effects = s.hooks.ConfigChangedReport(old, c)
	} else if s.hooks.ConfigChanged != nil {
		s.hooks.ConfigChanged(old, c)
	}
	if effects == nil {
		effects = []string{}
	}
	boundListen := ""
	if s.hooks.ListenAddr != nil {
		boundListen = s.hooks.ListenAddr()
	}
	redirectURL := computeRedirectURL(r, old, c, boundListen)
	redactedFresh := redacted(s.st.Config())
	s.PublishEvent("config.updated", map[string]any{
		"revision": nextRev,
		"summary":  summary,
		"effects":  effects,
		"config":   redactedFresh,
	})
	s.PublishEvent("status.patch", nil)
	return nextRev, effects, redirectURL, http.StatusOK, nil
}

func (s *Server) replyConflictOrError(w http.ResponseWriter, statusCode int, err error) {
	if errors.Is(err, store.ErrConfigConflict) {
		cfg, rev := s.st.ConfigWithRevision()
		reply(w, http.StatusConflict, map[string]any{
			"error":    err.Error(),
			"code":     "revision_conflict",
			"revision": rev,
			"config":   redacted(cfg),
		})
		return
	}
	failure(w, statusCode, err.Error())
}

func (s *Server) replyConfigApplied(w http.ResponseWriter, rev int64, effects []string, redirectURL string) {
	w.Header().Set("X-Config-Revision", strconv.FormatInt(rev, 10))
	reply(w, http.StatusOK, map[string]any{
		"ok":           true,
		"revision":     rev,
		"config":       redacted(s.st.Config()),
		"effects":      effects,
		"redirect_url": redirectURL,
	})
}

func (s *Server) handleConfigGet(w http.ResponseWriter, _ *http.Request) {
	cfg, rev := s.st.ConfigWithRevision()
	w.Header().Set("X-Config-Revision", strconv.FormatInt(rev, 10))
	reply(w, http.StatusOK, redacted(cfg))
}

func (s *Server) handleConfigState(w http.ResponseWriter, r *http.Request, a store.Session) {
	cfg, rev := s.st.ConfigWithRevision()
	ip := ""
	if addr, err := clientIP(r, cfg); err == nil {
		ip = addr.String()
	}
	w.Header().Set("X-Config-Revision", strconv.FormatInt(rev, 10))
	reply(w, http.StatusOK, map[string]any{
		"revision":  rev,
		"config":    redacted(cfg),
		"client_ip": ip,
		"elevated":  s.isElevated(a),
	})
}

func (s *Server) handleConfigPut(w http.ResponseWriter, r *http.Request, a store.Session, token string) {
	var c model.Config
	if err := decode(w, r, &c); err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	expectedRev, err := parseExpectedRevision(r)
	if err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	force := r.URL.Query().Get("force") == "1"
	s.changeMu.Lock()
	defer s.changeMu.Unlock()
	old := s.st.Config()
	restoreSecrets(&c, old)
	if sensitive(old, c) && !s.requireElevation(w, r, token, "") {
		return
	}
	if !reflect.DeepEqual(old.Server, c.Server) {
		if err := checkSelfLockout(r, c, force); err != nil {
			failure(w, http.StatusConflict, err.Error())
			return
		}
	}
	rev, effects, redirectURL, statusCode, err := s.applyConfigWithMeta(r, c, expectedRev, a.Username, "")
	if err != nil {
		s.replyConflictOrError(w, statusCode, err)
		return
	}
	s.replyConfigApplied(w, rev, effects, redirectURL)
}

func (s *Server) handleConfigPatchSection(w http.ResponseWriter, r *http.Request, a store.Session, token, section string) {
	expectedRev, err := parseExpectedRevision(r)
	if err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	force := r.URL.Query().Get("force") == "1"

	s.changeMu.Lock()
	defer s.changeMu.Unlock()
	old := s.st.Config()
	next := s.st.Config()
	summary := ""

	switch section {
	case "policy":
		var patch struct {
			Enabled          *bool    `json:"enabled"`
			PrivateEnabled   *bool    `json:"private_enabled"`
			GroupReply       *bool    `json:"group_reply"`
			EmojiReaction    *bool    `json:"emoji_reaction"`
			GroupSilentError *bool    `json:"group_silent_error"`
			MaxLinksPerMsg   *int     `json:"max_links_per_msg"`
			GroupWhitelist   *[]int64 `json:"group_whitelist"`
			GroupBlacklist   *[]int64 `json:"group_blacklist"`
			RejectText       *string  `json:"reject_text"`
			CooldownSeconds  *int     `json:"cooldown_seconds"`
		}
		if err := decode(w, r, &patch); err != nil {
			failure(w, http.StatusBadRequest, err.Error())
			return
		}
		if patch.Enabled != nil {
			next.Policy.Enabled = *patch.Enabled
		}
		if patch.PrivateEnabled != nil {
			next.Policy.PrivateEnabled = *patch.PrivateEnabled
		}
		if patch.GroupReply != nil {
			next.Policy.GroupReply = *patch.GroupReply
		}
		if patch.EmojiReaction != nil {
			next.Policy.EmojiReaction = *patch.EmojiReaction
		}
		if patch.GroupSilentError != nil {
			next.Policy.GroupSilentError = *patch.GroupSilentError
		}
		if patch.MaxLinksPerMsg != nil {
			next.Policy.MaxLinksPerMsg = *patch.MaxLinksPerMsg
		}
		if patch.GroupWhitelist != nil {
			next.Policy.GroupWhitelist = append([]int64{}, (*patch.GroupWhitelist)...)
		}
		if patch.GroupBlacklist != nil {
			next.Policy.GroupBlacklist = append([]int64{}, (*patch.GroupBlacklist)...)
		}
		if patch.RejectText != nil {
			next.Policy.RejectText = *patch.RejectText
		}
		if patch.CooldownSeconds != nil {
			next.Policy.CooldownSeconds = *patch.CooldownSeconds
		}

	case "media":
		var patch struct {
			MaxBytes             *int64  `json:"max_bytes"`
			MaxDurationSeconds   *int    `json:"max_duration_seconds"`
			MaxImages            *int    `json:"max_images"`
			Quality              *int    `json:"quality"`
			Concurrency          *int    `json:"concurrency"`
			TranscodeConcurrency *int    `json:"transcode_concurrency"`
			MaxDiskBytes         *int64  `json:"max_disk_bytes"`
			AutoDownload         *bool   `json:"auto_download"`
			ShowCover            *bool   `json:"show_cover"`
			ShowInfo             *bool   `json:"show_info"`
			CleanURL             *bool   `json:"clean_url"`
			XHSKeepToken         *bool   `json:"xhs_keep_token"`
			ForwardEnabled       *bool   `json:"forward_enabled"`
			SummaryLength        *int    `json:"summary_length"`
			MaxTags              *int    `json:"max_tags"`
			MessageTemplate      *string `json:"message_template"`
			OversizeMode         *string `json:"oversize_mode"`
			Transport            *string `json:"transport"`
		}
		if err := decode(w, r, &patch); err != nil {
			failure(w, http.StatusBadRequest, err.Error())
			return
		}
		if patch.MaxBytes != nil {
			next.Media.MaxBytes = *patch.MaxBytes
		}
		if patch.MaxDurationSeconds != nil {
			next.Media.MaxDurationSeconds = *patch.MaxDurationSeconds
		}
		if patch.MaxImages != nil {
			next.Media.MaxImages = *patch.MaxImages
		}
		if patch.Quality != nil {
			next.Media.Quality = *patch.Quality
		}
		if patch.Concurrency != nil {
			next.Media.Concurrency = *patch.Concurrency
		}
		if patch.TranscodeConcurrency != nil {
			next.Media.TranscodeConcurrency = *patch.TranscodeConcurrency
		}
		if patch.MaxDiskBytes != nil {
			next.Media.MaxDiskBytes = *patch.MaxDiskBytes
		}
		if patch.AutoDownload != nil {
			next.Media.AutoDownload = *patch.AutoDownload
		}
		if patch.ShowCover != nil {
			next.Media.ShowCover = *patch.ShowCover
		}
		if patch.ShowInfo != nil {
			next.Media.ShowInfo = *patch.ShowInfo
		}
		if patch.CleanURL != nil {
			next.Media.CleanURL = *patch.CleanURL
		}
		if patch.XHSKeepToken != nil {
			next.Media.XHSKeepToken = *patch.XHSKeepToken
		}
		if patch.ForwardEnabled != nil {
			next.Media.ForwardEnabled = *patch.ForwardEnabled
		}
		if patch.SummaryLength != nil {
			next.Media.SummaryLength = *patch.SummaryLength
		}
		if patch.MaxTags != nil {
			next.Media.MaxTags = *patch.MaxTags
		}
		if patch.MessageTemplate != nil {
			next.Media.MessageTemplate = *patch.MessageTemplate
		}
		if patch.OversizeMode != nil {
			next.Media.OversizeMode = *patch.OversizeMode
		}
		if patch.Transport != nil {
			next.Media.Transport = *patch.Transport
		}

	case "cache":
		var patch struct {
			TTLHours *int `json:"ttl_hours"`
		}
		if err := decode(w, r, &patch); err != nil {
			failure(w, http.StatusBadRequest, err.Error())
			return
		}
		if patch.TTLHours != nil {
			next.Cache.TTLHours = *patch.TTLHours
		}

	case "proxy":
		var patch struct {
			Mode *string `json:"mode"`
			URL  *string `json:"url"`
		}
		if err := decode(w, r, &patch); err != nil {
			failure(w, http.StatusBadRequest, err.Error())
			return
		}
		if patch.Mode != nil {
			next.Proxy.Mode = strings.TrimSpace(*patch.Mode)
		}
		if patch.URL != nil {
			next.Proxy.URL = strings.TrimSpace(*patch.URL)
		}
		restoreSecrets(&next, old)

	case "onebot":
		var patch struct {
			Token   *string   `json:"token"`
			SelfIDs *[]string `json:"self_ids"`
		}
		if err := decode(w, r, &patch); err != nil {
			failure(w, http.StatusBadRequest, err.Error())
			return
		}
		if patch.Token != nil {
			next.OneBot.Token = *patch.Token
		}
		if patch.SelfIDs != nil {
			next.OneBot.SelfIDs = append([]string{}, (*patch.SelfIDs)...)
		}
		restoreSecrets(&next, old)

	case "security":
		var patch struct {
			Failures      *int `json:"failures"`
			WindowMinutes *int `json:"window_minutes"`
			BanMinutes    *int `json:"ban_minutes"`
			SessionHours  *int `json:"session_hours"`
		}
		if err := decode(w, r, &patch); err != nil {
			failure(w, http.StatusBadRequest, err.Error())
			return
		}
		if patch.Failures != nil {
			next.Security.Failures = *patch.Failures
		}
		if patch.WindowMinutes != nil {
			next.Security.WindowMinutes = *patch.WindowMinutes
		}
		if patch.BanMinutes != nil {
			next.Security.BanMinutes = *patch.BanMinutes
		}
		if patch.SessionHours != nil {
			next.Security.SessionHours = *patch.SessionHours
		}

	case "server":
		var patch struct {
			Listen         *string   `json:"listen"`
			Port           *int      `json:"port"`
			ExternalURL    *string   `json:"external_url"`
			TLS            *bool     `json:"tls"`
			CertFile       *string   `json:"cert_file"`
			KeyFile        *string   `json:"key_file"`
			TrustedProxies *[]string `json:"trusted_proxies"`
			AdminNetworks  *[]string `json:"admin_networks"`
			Force          bool      `json:"force"`
		}
		if err := decode(w, r, &patch); err != nil {
			failure(w, http.StatusBadRequest, err.Error())
			return
		}
		if patch.Force {
			force = true
		}
		if patch.Listen != nil {
			next.Server.Listen = strings.TrimSpace(*patch.Listen)
		}
		if patch.Port != nil {
			next.Server.Port = *patch.Port
		}
		if patch.ExternalURL != nil {
			next.Server.ExternalURL = strings.TrimSpace(*patch.ExternalURL)
		}
		if patch.TLS != nil {
			next.Server.TLS = *patch.TLS
		}
		if patch.CertFile != nil {
			next.Server.CertFile = strings.TrimSpace(*patch.CertFile)
		}
		if patch.KeyFile != nil {
			next.Server.KeyFile = strings.TrimSpace(*patch.KeyFile)
		}
		if patch.TrustedProxies != nil {
			next.Server.TrustedProxies = append([]string{}, (*patch.TrustedProxies)...)
		}
		if patch.AdminNetworks != nil {
			next.Server.AdminNetworks = append([]string{}, (*patch.AdminNetworks)...)
		}

	default:
		failure(w, http.StatusNotFound, "未知配置分区")
		return
	}

	if sensitive(old, next) && !s.requireElevation(w, r, token, "") {
		return
	}
	if section == "server" {
		if err := checkSelfLockout(r, next, force); err != nil {
			failure(w, http.StatusConflict, err.Error())
			return
		}
	}
	rev, effects, redirectURL, statusCode, err := s.applyConfigWithMeta(r, next, expectedRev, a.Username, summary)
	if err != nil {
		s.replyConflictOrError(w, statusCode, err)
		return
	}
	s.replyConfigApplied(w, rev, effects, redirectURL)
}

func (s *Server) handlePlatformPatch(w http.ResponseWriter, r *http.Request, a store.Session, token, id string) {
	meta, ok := model.PlatformByID(id)
	if !ok {
		failure(w, http.StatusNotFound, "未知平台")
		return
	}
	var patch struct {
		Enabled         *bool   `json:"enabled"`
		NSFWBlocked     *bool   `json:"nsfw_blocked"`
		Overseas        *bool   `json:"overseas"`
		Cookie          *string `json:"cookie"`
		RejectText      *string `json:"reject_text"`
		Silent          *bool   `json:"silent"`
		TemplateMode    *string `json:"template_mode"`
		MessageTemplate *string `json:"message_template"`
		CoverMode       *string `json:"cover_mode"`
	}
	if err := decode(w, r, &patch); err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	expectedRev, err := parseExpectedRevision(r)
	if err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	s.changeMu.Lock()
	defer s.changeMu.Unlock()
	old := s.st.Config()
	next := s.st.Config()
	pol := next.Platforms[id]
	if patch.Enabled != nil {
		pol.Enabled = *patch.Enabled
	}
	if patch.NSFWBlocked != nil {
		pol.NSFWBlocked = *patch.NSFWBlocked
	}
	if patch.Overseas != nil {
		pol.Overseas = *patch.Overseas
	}
	if patch.Cookie != nil {
		pol.Cookie = *patch.Cookie
	}
	if patch.RejectText != nil {
		pol.RejectText = *patch.RejectText
	}
	if patch.Silent != nil {
		pol.Silent = *patch.Silent
	}
	if patch.TemplateMode != nil {
		pol.TemplateMode = *patch.TemplateMode
	}
	if patch.MessageTemplate != nil {
		pol.MessageTemplate = *patch.MessageTemplate
	}
	if patch.CoverMode != nil {
		pol.CoverMode = *patch.CoverMode
	}
	next.Platforms[id] = pol
	restoreSecrets(&next, old)
	if sensitive(old, next) && !s.requireElevation(w, r, token, "") {
		return
	}
	summary := "更新平台[" + meta.Name + "]"
	if old.Platforms[id].Cookie != next.Platforms[id].Cookie {
		summary = "更新 " + meta.Name + " Cookie"
	}
	rev, effects, redirectURL, statusCode, err := s.applyConfigWithMeta(r, next, expectedRev, a.Username, summary)
	if err != nil {
		s.replyConflictOrError(w, statusCode, err)
		return
	}
	s.replyConfigApplied(w, rev, effects, redirectURL)
}

func (s *Server) handlePlatformsBulk(w http.ResponseWriter, r *http.Request, a store.Session) {
	var b struct {
		Action      string   `json:"action"`
		PlatformIDs []string `json:"platform_ids"`
	}
	if err := decode(w, r, &b); err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	expectedRev, err := parseExpectedRevision(r)
	if err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	s.changeMu.Lock()
	defer s.changeMu.Unlock()
	next := s.st.Config()
	targets := b.PlatformIDs
	if len(targets) == 0 {
		for _, p := range model.Platforms {
			targets = append(targets, p.ID)
		}
	}
	summary := ""
	for _, id := range targets {
		pol, ok := next.Platforms[id]
		if !ok {
			failure(w, http.StatusBadRequest, "包含未知平台："+id)
			return
		}
		switch b.Action {
		case "enable_all":
			pol.Enabled = true
			summary = "批量启用平台解析"
		case "disable_all":
			pol.Enabled = false
			summary = "批量停用平台解析"
		case "reset_templates":
			pol.TemplateMode = "inherit"
			summary = "批量恢复平台为跟随全局模板"
		case "reset_covers":
			pol.CoverMode = "inherit"
			summary = "批量恢复平台为跟随全局封面策略"
		default:
			failure(w, http.StatusBadRequest, "不支持的批量操作")
			return
		}
		next.Platforms[id] = pol
	}
	rev, effects, redirectURL, statusCode, err := s.applyConfigWithMeta(r, next, expectedRev, a.Username, summary)
	if err != nil {
		s.replyConflictOrError(w, statusCode, err)
		return
	}
	s.replyConfigApplied(w, rev, effects, redirectURL)
}

func (s *Server) handleConfigHistory(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	items, err := s.st.ListConfigHistory(limit)
	if err != nil {
		failure(w, http.StatusInternalServerError, "读取配置变更历史失败")
		return
	}
	reply(w, http.StatusOK, map[string]any{
		"current_revision": s.st.Revision(),
		"items":            items,
	})
}

func (s *Server) handleConfigRollback(w http.ResponseWriter, r *http.Request, a store.Session, token, revStr string) {
	targetRev, err := strconv.ParseInt(strings.TrimSpace(revStr), 10, 64)
	if err != nil || targetRev < 1 {
		failure(w, http.StatusBadRequest, "无效的历史版本号")
		return
	}
	force := r.URL.Query().Get("force") == "1"
	s.changeMu.Lock()
	defer s.changeMu.Unlock()
	snapshot, err := s.st.GetConfigSnapshot(targetRev)
	if err != nil {
		if errors.Is(err, store.ErrSnapshotNotFound) {
			failure(w, http.StatusNotFound, err.Error())
			return
		}
		failure(w, http.StatusInternalServerError, "读取历史配置快照失败")
		return
	}
	old := s.st.Config()
	if sensitive(old, snapshot) && !s.requireElevation(w, r, token, "") {
		return
	}
	if !reflect.DeepEqual(old.Server, snapshot.Server) {
		if err := checkSelfLockout(r, snapshot, force); err != nil {
			failure(w, http.StatusConflict, err.Error())
			return
		}
	}
	rev, effects, redirectURL, statusCode, err := s.applyConfigWithMeta(r, snapshot, 0, a.Username, fmt.Sprintf("回滚至版本 #%d", targetRev))
	if err != nil {
		s.replyConflictOrError(w, statusCode, err)
		return
	}
	s.replyConfigApplied(w, rev, effects, redirectURL)
}
