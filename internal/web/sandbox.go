package web

import (
	"net/http"
	"net/url"
	"sort"
	"strings"

	"multiparse/internal/model"
	"multiparse/internal/policy"
)

func sanitizePreviewResult(r model.ParseResult) model.ParseResult {
	r.Headers = nil
	r.Extraction = nil
	if len(r.Media) > 0 {
		mediaCopy := make([]model.Media, len(r.Media))
		copy(mediaCopy, r.Media)
		for i := range mediaCopy {
			mediaCopy[i].Headers = nil
		}
		r.Media = mediaCopy
	}
	return r
}

type urlDiffSummary struct {
	Original       string   `json:"original"`
	Clean          string   `json:"clean"`
	Changed        bool     `json:"changed"`
	StrippedParams []string `json:"stripped_params"`
}

func computeURLDiff(rawInput, sourceURL, finalURL string) urlDiffSummary {
	before := strings.TrimSpace(sourceURL)
	if before == "" {
		before = strings.TrimSpace(rawInput)
	}
	after := strings.TrimSpace(finalURL)
	out := urlDiffSummary{
		Original:       before,
		Clean:          after,
		Changed:        before != "" && after != "" && before != after,
		StrippedParams: []string{},
	}
	if before == "" || after == "" || before == after {
		return out
	}
	bu, bErr := url.Parse(before)
	au, aErr := url.Parse(after)
	if bErr != nil || aErr != nil || bu.Host == "" || au.Host == "" {
		out.StrippedParams = []string{"口令提取与链接净化"}
		return out
	}
	seen := make(map[string]bool)
	add := func(label string) {
		if label != "" && !seen[label] && len(out.StrippedParams) < 12 {
			seen[label] = true
			out.StrippedParams = append(out.StrippedParams, label)
		}
	}
	if !strings.EqualFold(bu.Hostname(), au.Hostname()) {
		add("域名归一: " + bu.Hostname() + " → " + au.Hostname())
	} else if bu.Path != au.Path {
		add("路径归一重构")
	}
	aq := au.Query()
	bq := bu.Query()
	keys := make([]string, 0, len(bq))
	for k := range bq {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		if !aq.Has(k) {
			add("-" + k)
		}
	}
	return out
}

func computeDeliveryPreview(cfg model.Config, res model.ParseResult, tmplOverride string) map[string]any {
	effectiveTemplate := policy.ResolveMessageTemplate(cfg, res.Platform)
	rendered := policy.FormatMessage(cfg, res, nil)
	if strings.TrimSpace(tmplOverride) != "" {
		effectiveTemplate = tmplOverride
		rendered = policy.FormatWithTemplate(cfg, tmplOverride, res, nil)
	}
	visualItems := 0
	videos := 0
	images := 0
	for _, m := range res.Media {
		switch m.Kind {
		case "video":
			visualItems++
			videos++
		case "image", "gif":
			visualItems++
			images++
		case "livephoto":
			visualItems += 2
			images++
			videos++
		}
	}
	textChunks := policy.ForwardTextChunksWithTemplate(cfg, effectiveTemplate, res)
	if textChunks == nil {
		textChunks = []string{}
	}
	msg2Mode := "none"
	showCover := false
	if cfg.Media.AutoDownload {
		showCover = policy.EffectiveShowCover(cfg, res.Platform) || (visualItems == 1 && images == 1)
		if visualItems == 1 && videos == 1 {
			msg2Mode = "direct_video"
		} else if visualItems >= 2 {
			if cfg.Media.ForwardEnabled {
				msg2Mode = "merged_forward"
			} else {
				msg2Mode = "sequential"
			}
		}
	}
	if msg2Mode == "none" && cfg.Media.ForwardEnabled && len(textChunks) > 0 {
		msg2Mode = "text_forward"
	}
	cleanURL := policy.CleanTrackingURL(policy.EffectiveSourceURL(res))
	displayURL := policy.DisplayResultURL(cfg, res)
	return map[string]any{
		"rendered":            rendered,
		"clean_url":           cleanURL,
		"display_url":         displayURL,
		"effective_template":  effectiveTemplate,
		"show_cover":          showCover,
		"media_count":         len(res.Media),
		"visual_items":        visualItems,
		"message2_mode":       msg2Mode,
		"full_text_forward":   cfg.Media.ForwardEnabled && len(textChunks) > 0,
		"forward_text_chunks": textChunks,
		"url_diff":            computeURLDiff(res.SourceURL, res.SourceURL, displayURL),
	}
}

type previewOverrides struct {
	CleanURL       *bool `json:"clean_url"`
	XHSKeepToken   *bool `json:"xhs_keep_token"`
	ShowCover      *bool `json:"show_cover"`
	ShowInfo       *bool `json:"show_info"`
	ForwardEnabled *bool `json:"forward_enabled"`
	AutoDownload   *bool `json:"auto_download"`
	SummaryLength  *int  `json:"summary_length"`
	MaxTags        *int  `json:"max_tags"`
}

func applyPreviewOverrides(cfg *model.Config, ov *previewOverrides) {
	if ov == nil {
		return
	}
	if ov.CleanURL != nil {
		cfg.Media.CleanURL = *ov.CleanURL
	}
	if ov.XHSKeepToken != nil {
		cfg.Media.XHSKeepToken = *ov.XHSKeepToken
	}
	if ov.ShowCover != nil {
		cfg.Media.ShowCover = *ov.ShowCover
	}
	if ov.ShowInfo != nil {
		cfg.Media.ShowInfo = *ov.ShowInfo
	}
	if ov.ForwardEnabled != nil {
		cfg.Media.ForwardEnabled = *ov.ForwardEnabled
	}
	if ov.AutoDownload != nil {
		cfg.Media.AutoDownload = *ov.AutoDownload
	}
	if ov.SummaryLength != nil && *ov.SummaryLength >= 0 && *ov.SummaryLength <= 4000 {
		cfg.Media.SummaryLength = *ov.SummaryLength
	}
	if ov.MaxTags != nil && *ov.MaxTags >= 0 && *ov.MaxTags <= 50 {
		cfg.Media.MaxTags = *ov.MaxTags
	}
}

func (s *Server) handleParse(w http.ResponseWriter, r *http.Request) {
	var b struct {
		URL string `json:"url"`
	}
	if err := decode(w, r, &b); err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	if len(b.URL) > 8192 || strings.TrimSpace(b.URL) == "" {
		failure(w, http.StatusBadRequest, "请输入有效链接")
		return
	}
	if s.hooks.Submit == nil {
		failure(w, http.StatusServiceUnavailable, "解析服务不可用")
		return
	}
	id, err := s.hooks.Submit(r.Context(), b.URL)
	if err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	reply(w, http.StatusAccepted, map[string]string{"id": id})
}

func (s *Server) handleParsePreview(w http.ResponseWriter, r *http.Request) {
	var b struct {
		URL       string            `json:"url"`
		Template  string            `json:"template"`
		Overrides *previewOverrides `json:"overrides"`
	}
	if err := decode(w, r, &b); err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	if len(b.URL) > 8192 || strings.TrimSpace(b.URL) == "" {
		failure(w, http.StatusBadRequest, "请输入有效链接")
		return
	}
	if len(b.Template) > 4096 {
		failure(w, http.StatusBadRequest, "预览模板过长")
		return
	}
	if s.hooks.Preview == nil {
		failure(w, http.StatusServiceUnavailable, "预览服务不可用")
		return
	}
	res, err := s.hooks.Preview(r.Context(), b.URL)
	if err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	cfg := s.st.Config()
	applyPreviewOverrides(&cfg, b.Overrides)
	payload := computeDeliveryPreview(cfg, *res, b.Template)
	payload["result"] = sanitizePreviewResult(*res)
	payload["url_diff"] = computeURLDiff(b.URL, res.SourceURL, payload["display_url"].(string))
	reply(w, http.StatusOK, payload)
}

// handleTemplateRender provides single-source-of-truth Go rendering for the UI
// live template editor without network requests or JS/Go logic drift.
func (s *Server) handleTemplateRender(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Platform     string            `json:"platform"`
		TemplateMode string            `json:"template_mode"`
		Template     string            `json:"template"`
		CoverMode    string            `json:"cover_mode"`
		Overrides    *previewOverrides `json:"overrides"`
		SampleURL    string            `json:"sample_url"`
	}
	if err := decode(w, r, &b); err != nil {
		failure(w, http.StatusBadRequest, err.Error())
		return
	}
	if len(b.Template) > 4096 || len(b.SampleURL) > 4096 {
		failure(w, http.StatusBadRequest, "模板或示例链接过长")
		return
	}
	cfg := s.st.Config()
	applyPreviewOverrides(&cfg, b.Overrides)

	isGlobal := strings.TrimSpace(b.Platform) == ""
	platformID := strings.TrimSpace(b.Platform)
	if platformID == "" {
		platformID = "xhs"
	}
	meta, ok := model.PlatformByID(platformID)
	if !ok {
		meta, _ = model.PlatformByID("xhs")
		platformID = meta.ID
	}

	if pol, exists := cfg.Platforms[platformID]; exists {
		if isGlobal {
			// Global preview must reflect the global template & cover policy,
			// never a platform-specific override saved on the sample platform.
			pol.TemplateMode = "inherit"
			pol.MessageTemplate = ""
			pol.CoverMode = "inherit"
			if b.Template != "" {
				cfg.Media.MessageTemplate = b.Template
			}
		}
		if b.TemplateMode != "" {
			pol.TemplateMode = b.TemplateMode
		}
		if b.TemplateMode == "custom" {
			pol.MessageTemplate = b.Template
		}
		if b.CoverMode != "" {
			pol.CoverMode = b.CoverMode
		}
		cfg.Platforms[platformID] = pol
	}

	sample := buildPlatformSample(meta, b.SampleURL)
	var explicit string
	if isGlobal && b.TemplateMode == "" && strings.TrimSpace(b.Template) != "" && cfg.Media.ShowInfo {
		explicit = b.Template
	}
	payload := computeDeliveryPreview(cfg, sample, explicit)
	if isGlobal && !cfg.Media.ShowInfo && b.TemplateMode == "" {
		payload["rendered"] = ""
		payload["effective_template"] = ""
		payload["forward_text_chunks"] = []string{}
		payload["full_text_forward"] = false
	}
	payload["platform"] = meta.ID
	payload["platform_name"] = meta.Name
	payload["sample_author"] = sample.Author
	reply(w, http.StatusOK, payload)
}

func buildPlatformSample(meta model.Platform, customURL string) model.ParseResult {
	if meta.ID == "xhs" && strings.TrimSpace(customURL) == "" {
		return model.ParseResult{
			Platform:     "xhs",
			SourceURL:    "https://www.xiaohongshu.com/explore/6afe4c31000000002a0287ad?xsec_source=app_share&xsec_token=CBVT-demo&appuid=9981",
			CanonicalURL: "https://www.xiaohongshu.com/explore/6afe4c31000000002a0287ad",
			CoverURL:     "https://ci.xiaohongshu.com/demo-cover",
			Title:        "多平台纯净直链与原画解析引擎实测",
			Author:       "科技速递君",
			Tags:         []string{"效率工具", "开源自托管", "实测对比"},
			Content:      "全新多平台纯净直链引擎现已上线，支持 24 平台零追踪参数清洗、小红书原画直出与超长图文自动合并转发。配置修改即时生效，无需重启容器。",
			Type:         "image",
			Media: []model.Media{
				{Kind: "image", URL: "https://ci.xiaohongshu.com/1"},
				{Kind: "image", URL: "https://ci.xiaohongshu.com/2"},
				{Kind: "image", URL: "https://ci.xiaohongshu.com/3"},
				{Kind: "image", URL: "https://ci.xiaohongshu.com/4"},
			},
		}
	}
	primaryType := "video"
	if len(meta.Types) > 0 {
		primaryType = meta.Types[0]
	}
	domain := "example.com"
	if len(meta.Domains) > 0 {
		domain = meta.Domains[0]
	}
	src := strings.TrimSpace(customURL)
	if src == "" {
		src = "https://" + domain + "/post/10086?utm_source=share&share_from=app"
	}
	isAlbum := primaryType == "image" || primaryType == "livephoto"
	mediaList := []model.Media{{Kind: "video", URL: "https://cdn.example/v.mp4", Duration: 198}}
	if isAlbum {
		mediaList = []model.Media{
			{Kind: "image", URL: "https://cdn.example/1.jpg"},
			{Kind: "image", URL: "https://cdn.example/2.jpg"},
			{Kind: "image", URL: "https://cdn.example/3.jpg"},
		}
	}
	return model.ParseResult{
		Platform:     meta.ID,
		SourceURL:    src,
		CanonicalURL: policy.CleanTrackingURL(src),
		CoverURL:     "https://cdn.example/cover.jpg",
		Title:        meta.Name + "示例作品标题",
		Author:       "示例创作者",
		Tags:         []string{"精选", meta.Name},
		Content:      meta.Name + "正文内容摘要，支持自由组合标题、标签、时长、统计与自定义装饰文本，修改参数后立即生效。",
		Type:         primaryType,
		Media:        mediaList,
	}
}
