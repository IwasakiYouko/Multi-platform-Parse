package parser

import (
	"bytes"
	"context"
	"crypto/md5"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"testing"
)

type majorTestTransport func(*http.Request) (*http.Response, error)

func (f majorTestTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func majorTestResponse(r *http.Request, body string) *http.Response {
	return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body)), Request: r}
}
func TestMajorSM3(t *testing.T) {
	for _, tc := range []struct{ input, want string }{{"abc", "66c7f0f462eeedd9d1f2d46bdc10e4e24167c4875cf2f7a2297da02b8f4ba8e0"}, {strings.Repeat("abcd", 16), "debe9ff92275b8a138604889c18e5a4d6fdb70e5387e5765293dcba39c0c5732"}} {
		if got := hex.EncodeToString(majorSM3([]byte(tc.input))); got != tc.want {
			t.Fatalf("SM3(%q)=%s", tc.input, got)
		}
	}
}
func TestMajorBilibiliPageSelectionAndDASH(t *testing.T) {
	requestedCID := ""
	client := &http.Client{Transport: majorTestTransport(func(r *http.Request) (*http.Response, error) {
		body := `{"code":0,"data":{}}`
		switch r.URL.Path {
		case "/x/web-interface/view":
			if r.URL.Query().Get("bvid") != "BV1xx411c7mD" || r.URL.Query().Has("aid") || r.URL.Query().Has("avid") {
				t.Errorf("wrong BV view identity: %s", r.URL.RawQuery)
				return majorTestResponse(r, `{"code":-400,"message":"请求错误"}`), nil
			}
			body = `{"code":0,"data":{"title":"Multipart","desc":"Description","pic":"https://i0.hdslb.com/cover.jpg","owner":{"name":"Uploader"},"pages":[{"page":1,"cid":11,"part":"First","duration":10},{"page":2,"cid":22,"part":"Second","duration":20}]}}`
		case "/x/frontend/finger/spi":
			body = `{"code":0,"data":{"b_3":"anonymous3","b_4":"anonymous4"}}`
		case "/x/player/playurl":
			if r.URL.Query().Get("bvid") != "BV1xx411c7mD" || r.URL.Query().Has("aid") || r.URL.Query().Has("avid") {
				t.Errorf("wrong BV playback identity: %s", r.URL.RawQuery)
				return majorTestResponse(r, `{"code":-400,"message":"请求错误"}`), nil
			}
			requestedCID = r.URL.Query().Get("cid")
			if !strings.Contains(r.Header.Get("Cookie"), "SESSDATA=test") {
				t.Error("session cookie lost")
			}
			body = `{"code":0,"data":{"dash":{"duration":20,"video":[{"baseUrl":"https://cdn.bilivideo.com/video.m4s","codecs":"avc1.640028","bandwidth":100,"width":1920,"height":1080}],"audio":[{"baseUrl":"https://cdn.bilivideo.com/audio.m4s","codecs":"mp4a.40.2","bandwidth":128000}]}}}`
		default:
			t.Errorf("unexpected request: %s", r.URL)
			return majorTestResponse(r, `{"code":-404}`), nil
		}
		return majorTestResponse(r, body), nil
	})}
	r, err := majorBilibili(context.Background(), client, "https://www.bilibili.com/video/BV1xx411c7mD?p=2", "SESSDATA=test")
	if err != nil {
		t.Fatal(err)
	}
	if requestedCID != "22" || len(r.Media) != 1 || r.Media[0].AudioURL != "https://cdn.bilivideo.com/audio.m4s" || r.Title != "Multipart · P2 Second (2/2)" {
		t.Fatalf("wrong multipart DASH result: %#v cid=%s", r, requestedCID)
	}
	if r.Media[0].Headers["Cookie"] != "" {
		t.Fatal("session cookie leaked into CDN headers")
	}
	if _, err = majorBilibili(context.Background(), client, "https://www.bilibili.com/video/BV1xx411c7mD?p=3", ""); err == nil {
		t.Fatal("invalid P silently selected P1")
	}
	if _, err = majorBilibili(context.Background(), client, "https://www.bilibili.com/video/BV1xx411c7mD?p=2&cid=11", ""); err == nil {
		t.Fatal("mismatched cid accepted")
	}
}
func TestMajorDouyinEmbeddedImages(t *testing.T) {
	state := `{"aweme_id":"123","desc":"Album","images":[{"url_list":["https://cdn.example/1.jpg"],"width":100,"height":200},{"url_list":["https://cdn.example/2.jpg"],"video":{"play_addr":{"url_list":["https://cdn.example/playwm/2.mp4"]},"duration":3000}}]}`
	page := []byte(`<script id="RENDER_DATA" type="application/json">` + url.PathEscape(state) + `</script>`)
	detail := majorDouyinState(page, "123")
	if detail == nil {
		t.Fatal("URL-encoded RENDER_DATA not found")
	}
	r, err := majorDouyinDetail(detail)
	if err != nil {
		t.Fatal(err)
	}
	if r.Type != "multimedia" || len(r.Media) != 3 || r.Media[0].URL != "https://cdn.example/1.jpg" || r.Media[2].URL != "https://cdn.example/play/2.mp4" || r.Media[2].Duration != 3 {
		t.Fatalf("wrong ordered live album: %#v", r)
	}
	if _, err = majorDouyinDetail(map[string]any{"video": map[string]any{"cover": map[string]any{"url_list": []any{"https://cdn.example/poster.jpg"}}}}); err == nil {
		t.Fatal("poster accepted as playable video")
	}
}
func TestMajorXHSLivePhoto(t *testing.T) {
	note := map[string]any{"type": "normal", "title": "Live", "imageList": []any{map[string]any{"urlDefault": "https://sns-img.example/image.jpg", "livePhoto": true, "stream": map[string]any{"h264": []any{map[string]any{"masterUrl": "https://sns-video.example/live.mp4", "duration": 3000, "width": 100, "height": 200}}}}}}
	r, err := majorXHSParseNote(note)
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Media) != 1 || r.Media[0].Kind != "livephoto" || r.Media[0].URL == "" || r.Media[0].VideoURL != "https://sns-video.example/live.mp4" || r.Type != "image" {
		t.Fatalf("live image/video pair lost: %#v", r)
	}
	if err = majorXHSLocation("https://www.xiaohongshu.com/login?redirect=x"); err == nil {
		t.Fatal("login redirect accepted")
	}
}
func TestMajorKuaishouAtlasAndPoster(t *testing.T) {
	page := []byte(`window.INIT_STATE={"detail":{"photo":{"id":"abc","caption":"Album"},"atlas":{"cdn":["cdn.example"],"list":["one.webp","two.webp"],"size":[{"w":100,"h":200},{"w":300,"h":400}]}}};`)
	r, err := majorKSPage(page, "abc")
	if err != nil {
		t.Fatal(err)
	}
	if r.Type != "image" || len(r.Media) != 2 || r.Media[1].URL != "https://cdn.example/two.webp" || r.Media[1].Width != 300 {
		t.Fatalf("incorrect atlas: %#v", r)
	}
	if _, err = majorKSPhoto(map[string]any{"caption": "Poster", "coverUrl": "https://cdn.example/cover.jpg"}, nil); err == nil {
		t.Fatal("poster accepted as video")
	}
}
func TestMajorCookieScope(t *testing.T) {
	for _, raw := range []string{"https://evil.example/", "https://xiaohongshu.com.evil.example/", "https://xhslink.com/a/short"} {
		if h := majorHeaders("secret=1", "https://www.xiaohongshu.com/", raw, "xiaohongshu.com"); h["Cookie"] != "" {
			t.Fatalf("cookie leaked to %s", raw)
		}
	}
	if h := majorHeaders("secret=1", "https://www.xiaohongshu.com/", "https://www.xiaohongshu.com/explore/id", "xiaohongshu.com"); h["Cookie"] != "secret=1" {
		t.Fatal("platform cookie not forwarded")
	}
}
func TestMajorSignedRequestErrorRedaction(t *testing.T) {
	err := &url.Error{Op: "Get", URL: "https://www.douyin.com/api?uifid=private&msToken=private", Err: errors.New("connection refused")}
	if got := majorSafeRequestError(err); got != "connection refused" {
		t.Fatalf("signed request URL leaked: %s", got)
	}
	if got := majorSetCookie("SESSDATA=preserve; buvid3=stale; buvid4=old", "buvid3", "fresh"); got != "SESSDATA=preserve; buvid4=old; buvid3=fresh" {
		t.Fatalf("cookie update lost session or kept stale fingerprint: %s", got)
	}
}
func TestMajorStatesPreservesSignedURLs(t *testing.T) {
	signed := "https://cdn.example/path%2Fpart.mp4?token=a%26b%3Dc%22d&signature=keep%252F"
	state := `{"media":{"url":"` + signed + `"}}`
	for _, scriptID := range []string{"__NEXT_DATA__", "RENDER_DATA", "SIGI_STATE", "__UNIVERSAL_DATA_FOR_REHYDRATION__"} {
		states := majorStates([]byte(`<script id="` + scriptID + `">` + state + `</script>`))
		if len(states) != 1 || Text(Path(states[0], "media", "url")) != signed {
			t.Fatalf("%s modified valid JSON signed URL: %#v", scriptID, states)
		}
	}
	states := majorStates([]byte(`<script id="RENDER_DATA">` + url.PathEscape(state) + `</script>`))
	if len(states) != 1 || Text(Path(states[0], "media", "url")) != signed {
		t.Fatalf("encoded RENDER_DATA not decoded exactly once: %#v", states)
	}
}
func TestMajorKuaishouSelectsRequestedApolloPhoto(t *testing.T) {
	page := []byte(`window.__APOLLO_STATE__={"defaultClient":{
  "VisionVideoDetailPhoto:other":{"id":"other","caption":"Other title","photoUrl":"https://cdn.example/other.mp4"},
  "VisionVideoSetRepresentation:1":{"url":"https://cdn.example/unrelated.mp4","width":640,"height":360,"codecs":"avc1"},
  "VisionVideoDetailPhoto:wanted":{"id":"wanted","caption":"Requested title","manifest":{"__ref":"Manifest:wanted"}},
  "Manifest:wanted":{"adaptationSet":[{"type":"id","id":"Adaptation:wanted"}]},
  "Adaptation:wanted":{"duration":12,"representation":[{"__ref":"Representation:wanted"}]},
  "Representation:wanted":{"url":"https://cdn.example/wanted.mp4","width":1920,"height":1080,"codecs":"avc1"}
 }};`)
	r, err := majorKSPage(page, "wanted")
	if err != nil {
		t.Fatal(err)
	}
	if r.Title != "Requested title" || len(r.Media) != 1 || r.Media[0].URL != "https://cdn.example/wanted.mp4" || r.Media[0].Duration != 12 {
		t.Fatalf("selected another work or representation: %#v", r)
	}
	if _, err = majorKSPage(page, "missing"); err == nil {
		t.Fatal("unrequested Apollo photo returned for missing ID")
	}
}
func TestMajorKuaishouNeverBorrowsUnrelatedStream(t *testing.T) {
	page := []byte(`window.__APOLLO_STATE__={"defaultClient":{
  "VisionVideoDetailPhoto:wanted":{"id":"wanted","caption":"Requested title","coverUrl":"https://cdn.example/wanted.jpg"},
  "VisionVideoDetailPhoto:other":{"id":"other","caption":"Other title","photoUrl":"https://cdn.example/other.mp4"},
  "VisionVideoSetRepresentation:1":{"url":"https://cdn.example/other.mp4","width":640,"height":360,"codecs":"avc1"}
 }};`)
	if _, err := majorKSPage(page, "wanted"); err == nil {
		t.Fatal("requested photo borrowed an unrelated stream")
	}
}
func TestMajorKuaishouMatchesMobilePhotoID(t *testing.T) {
	page := []byte(`window.INIT_STATE={"recommendations":[{"photo":{"id":"other","caption":"Other","photoUrl":"https://cdn.example/other.mp4"}}],"detail":{"photo":{"id":"wanted","caption":"Wanted","mainMvUrls":[{"url":"https://cdn.example/wanted.mp4"}]}}};`)
	r, err := majorKSPage(page, "wanted")
	if err != nil {
		t.Fatal(err)
	}
	if r.Title != "Wanted" || len(r.Media) != 1 || r.Media[0].URL != "https://cdn.example/wanted.mp4" {
		t.Fatalf("mobile page selected another work: %#v", r)
	}
	if _, err = majorKSPage(page, "missing"); err == nil {
		t.Fatal("unrequested mobile photo returned for missing ID")
	}
}
func TestMajorURLRejectsMissingAndScalarValues(t *testing.T) {
	for _, value := range []any{nil, map[string]any(nil), []any(nil), map[string]any{}, map[string]any{"width": 1920}, map[string]any{"url": nil}, map[string]any{"url": 123}, []any{nil, false, 456}, 123, 12.5, false, struct{}{}, "not a URL"} {
		if got := majorURL(value); got != "" {
			t.Fatalf("majorURL(%#v) = %q, want empty", value, got)
		}
		if got := majorURLs(value); len(got) != 0 {
			t.Fatalf("majorURLs(%#v) = %#v, want no URLs", value, got)
		}
	}
	value := map[string]any{"url": nil, "url_list": []any{nil, 123, map[string]any{"url": "https://cdn.example/video.mp4"}}}
	if got := majorURL(value); got != "https://cdn.example/video.mp4" {
		t.Fatalf("valid URL after missing/scalar alternatives lost: %q", got)
	}
	if _, err := majorDouyinVideo(map[string]any{"cover": map[string]any{"url_list": []any{"https://cdn.example/poster.jpg"}}}, nil); err == nil {
		t.Fatal("Douyin missing play address accepted")
	}
	if _, err := majorKSPhoto(map[string]any{"caption": "No playback", "photoUrl": 123}, nil); err == nil {
		t.Fatal("Kuaishou numeric play address accepted")
	}
	if track := majorBiliTrack([]any{map[string]any{"bandwidth": 100, "baseUrl": nil}}, true); track != nil {
		t.Fatal("Bilibili missing track address accepted")
	}
}
func TestMajorURLBoundsNesting(t *testing.T) {
	cycle := map[string]any{}
	cycle["url"] = cycle
	if got := majorURL(cycle); got != "" {
		t.Fatalf("cyclic state produced URL: %q", got)
	}
	var nested any = "https://cdn.example/video.mp4"
	for range 40 {
		nested = []any{nested}
	}
	if got := majorURL(nested); got != "" {
		t.Fatalf("over-deep state produced URL: %q", got)
	}
}

// TestMajorDouyinMobileSignVectorsAndFallback403 verifies SignerPy cryptographic vectors, varint boundaries, body-bound stubs, and Web 403 -> Mobile Story fallback.
func TestMajorDouyinMobileSignVectorsAndFallback403(t *testing.T) {
	for _, tc := range []struct {
		val  uint64
		want []byte
	}{
		{127, []byte{0x7F}},
		{128, []byte{0x80, 0x01}},
		{128 << 7, []byte{0x80, 0x80, 0x01}},
	} {
		if got := majorDouyinRawVarint(nil, tc.val); !bytes.Equal(got, tc.want) {
			t.Fatalf("varint(%d) = %x, want %x", tc.val, got, tc.want)
		}
	}
	k := [4]uint64{0x0102030405060708, 0x1112131415161718, 0x2122232425262728, 0x3132333435363738}
	pt := [2]uint64{0x4142434445464748, 0x5152535455565758}
	if got := majorDouyinSimonEnc(pt, k); got[0] != 0x3602b7b2c178554f || got[1] != 0xb636667ca4b8aeb8 {
		t.Fatalf("simon_enc mismatch: %#x", got)
	}
	if got := majorDouyinLadon(1700000000, 1611921764, 1128, [4]byte{1, 2, 3, 4}); got != "AQIDBBRlRCiEas0D6HtJT6OYC08pznxQ7aPFaGChsJ/91J2q" {
		t.Fatalf("ladon mismatch: %s", got)
	}
	g4404 := majorDouyinGorgon("aweme_id=123&aid=1128", "", "", 1700000000, 4404, [2]byte{})
	if g4404["x-gorgon"] != "0404b0d30000afff9166eb57387ccee15dbc3694a6177ca72d22" {
		t.Fatalf("gorgon 4404 mismatch: %s", g4404["x-gorgon"])
	}
	gWithBody := majorDouyinGorgon("aweme_id=123&aid=1128", `{"magic_tag":"ss_app_log"}`, "", 1700000000, 4404, [2]byte{})
	if gWithBody["x-gorgon"] == g4404["x-gorgon"] {
		t.Fatal("gorgon did not vary with request body")
	}
	argus := majorDouyinArgus("aweme_id=123&aid=1128&device_id=7300000000000000000&version_name=39.5.0", "", 1700000000, 1128, 1611921764, 0, "AadCFwpTyztA5j9L123456789", "v05.01.02-alpha.7-ov-android", 83952160, 123456789)
	if argus != "8oEW98egusY+LFvG7FFEoEjWcAaUPwMYvSaUAPMjZlDHFHpfCOx0wDt1M4Kj2aLKzOFbP6i2PMNC5JcURv7fz8gum8FkTNY9LsM21PQJ/vrgZGdA8MZZjOqcqURPjfTbhDsPIroCdkPR7euz0ac3+oJk0gsidq8PpmX5SCXIZGBHPAxKxVKQP/BP7OvcBAvxRfipZqKAmkSl9O+e4W9iIEMWSwhNKdD+uFmpaBKJKXz+uyWaFV4LBWbi9Gbzv5VCQVL8qbCPw43gGYpqlAOlssm26snjTM91tFZvaUqIcEL7BQD9PegHGWbjDc3zcYE1T2I=" {
		t.Fatalf("argus mismatch: %s", argus)
	}
	bodySum := md5.Sum([]byte(`{"magic_tag":"ss_app_log"}`))
	argusWithBody := majorDouyinArgus("aweme_id=123&aid=1128&device_id=7300000000000000000&version_name=39.5.0", strings.ToUpper(hex.EncodeToString(bodySum[:])), 1700000000, 1128, 1611921764, 0, "AadCFwpTyztA5j9L123456789", "v05.01.02-alpha.7-ov-android", 83952160, 123456789)
	if argusWithBody == argus {
		t.Fatal("argus did not vary with body stub")
	}

	for _, key := range []string{
		"PARSEHUB_DOUYIN_DEVICE_ID", "DOUYIN_DEVICE_ID",
		"PARSEHUB_DOUYIN_IID", "PARSEHUB_DOUYIN_INSTALL_ID", "DOUYIN_IID",
	} {
		t.Setenv(key, "")
	}
	majorDouyinPoolMu.Lock()
	majorDouyinPool = nil
	majorDouyinPoolIdx = 0
	majorDouyinPoolMu.Unlock()

	web403Hit := false
	registrationHit := false
	client := &http.Client{Transport: majorTestTransport(func(r *http.Request) (*http.Response, error) {
		switch {
		case r.URL.Path == "/video/789" || r.URL.Path == "/share/video/789/":
			return majorTestResponse(r, "<html><body>JS shell</body></html>"), nil
		case r.URL.Path == "/aweme/v1/web/aweme/detail/":
			web403Hit = true
			return &http.Response{StatusCode: 403, Header: make(http.Header), Body: io.NopCloser(strings.NewReader("Forbidden")), Request: r}, nil
		case r.URL.Path == "/service/2/device_register/":
			registrationHit = true
			for _, name := range []string{"x-argus", "x-ladon", "x-gorgon", "x-khronos", "x-ss-stub"} {
				if r.Header.Get(name) == "" {
					t.Errorf("missing %s on device_register", name)
				}
			}
			reqBody, _ := io.ReadAll(r.Body)
			wantStubSum := md5.Sum(reqBody)
			wantStub := strings.ToUpper(hex.EncodeToString(wantStubSum[:]))
			if gotStub := r.Header.Get("x-ss-stub"); gotStub != wantStub {
				t.Errorf("device_register x-ss-stub = %s, want %s", gotStub, wantStub)
			}
			if r.Header.Get("Cookie") != "" {
				t.Error("cookie leaked to device_register")
			}
			return majorTestResponse(r, `{"device_id":7300000000000000001,"install_id":7300000000000000002}`), nil
		case r.URL.Path == "/aweme/v1/aweme/detail/":
			for _, name := range []string{"x-gorgon", "x-khronos", "x-ladon", "x-argus"} {
				if r.Header.Get(name) == "" {
					t.Errorf("missing %s on mobile detail request", name)
				}
			}
			if r.URL.Query().Get("device_id") != "7300000000000000001" || r.URL.Query().Get("iid") != "7300000000000000002" {
				t.Errorf("64-bit numeric device ID rounded: %s", r.URL.RawQuery)
			}
			if r.Header.Get("Cookie") != "" {
				t.Error("cookie leaked to mobile detail endpoint")
			}
			return majorTestResponse(r, `{"status_code":0,"aweme_detail":{"aweme_id":"789","desc":"Story video","is_story":1,"author":{"nickname":"Author"},"video":{"duration":12000,"width":1080,"height":1920,"cover":{"url_list":["https://cdn.example/cover.jpg"]},"play_addr":{"uri":"v0200fg10000story","url_list":["https://cdn.example/playwm/low.mp4"],"width":720,"height":1280}}}}`), nil
		case r.URL.Path == "/aweme/v1/play/":
			ratio := r.URL.Query().Get("ratio")
			size := "1000"
			if ratio == "1080p" {
				size = "9000"
			}
			reqClone := *r
			u, _ := url.Parse("https://cdn.example/play/story_" + ratio + ".mp4")
			reqClone.URL = u
			resp := majorTestResponse(&reqClone, "")
			resp.Header.Set("Content-Length", size)
			return resp, nil
		default:
			return nil, errors.New("unexpected request: " + r.URL.String())
		}
	})}
	res, err := majorDouyin(context.Background(), client, "https://www.douyin.com/video/789", "s_v_web_id=fp_test")
	if err != nil {
		t.Fatal(err)
	}
	if !web403Hit {
		t.Fatal("expected web endpoint 403 before mobile fallback")
	}
	if !registrationHit {
		t.Fatal("expected device registration")
	}
	if len(res.Media) != 1 || res.Media[0].URL != "https://cdn.example/play/story_1080p.mp4" || len(res.Media[0].BackupURLs) == 0 || res.Media[0].BackupURLs[0] != "https://cdn.example/play/low.mp4" || res.Author != "Author" {
		t.Fatalf("unexpected mobile fallback result: %#v", res)
	}
}
func TestMajorBiliSignWBIVectors(t *testing.T) {
	const (
		imgKey   = "7cd084941338484aae1ad9425b84077c"
		subKey   = "4932caff0ff746eab6f01bf08b70ac45"
		wantMix  = "ea1db124af3c7062474693fa704f4ff8"
		wantWRid = "6149fdadf571698ca7e6a567265cd0ee"
	)
	mixinKey, err := majorBiliWBIMixinKey(
		"https://i0.hdslb.com/bfs/wbi/"+imgKey+".png",
		"https://i0.hdslb.com/bfs/wbi/"+subKey+".png",
	)
	if err != nil || mixinKey != wantMix {
		t.Fatalf("majorBiliWBIMixinKey = (%q, %v), want %q", mixinKey, err, wantMix)
	}
	params := url.Values{
		"foo": {"114"},
		"bar": {"514"},
		"baz": {"1919810"},
	}
	signed := majorBiliSignWBI(params, mixinKey, 1702204169)
	if params.Get("wts") != "" {
		t.Fatal("majorBiliSignWBI mutated caller url.Values")
	}
	wantQuery := "bar=514&baz=1919810&foo=114&wts=1702204169&w_rid=" + wantWRid
	if signed != wantQuery {
		t.Fatalf("majorBiliSignWBI = %q, want %q", signed, wantQuery)
	}
	special := url.Values{"chr": {"a b!'()*c/d"}}
	signedSpecial := majorBiliSignWBI(special, mixinKey, 1700000000)
	prefix := "chr=a%20bc%2Fd&wts=1700000000"
	sum := md5.Sum([]byte(prefix + mixinKey))
	wantSpecial := prefix + "&w_rid=" + hex.EncodeToString(sum[:])
	if signedSpecial != wantSpecial {
		t.Fatalf("majorBiliSignWBI special = %q, want %q", signedSpecial, wantSpecial)
	}
}
func TestMajorBilibiliWBIFallbackWithAnonymousNav(t *testing.T) {
	for _, tc := range []struct {
		name        string
		primaryBody string
	}{
		{"playurl_error_404", `{"code":-404,"message":"啥都木有"}`},
		{"playurl_empty_tracks", `{"code":0,"data":{"dash":{"duration":15,"video":[]}}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			const (
				imgKey  = "7cd084941338484aae1ad9425b84077c"
				subKey  = "4932caff0ff746eab6f01bf08b70ac45"
				wantMix = "ea1db124af3c7062474693fa704f4ff8"
			)
			navCalled, wbiCalled := false, false
			client := &http.Client{Transport: majorTestTransport(func(r *http.Request) (*http.Response, error) {
				switch r.URL.Path {
				case "/x/web-interface/view":
					return majorTestResponse(r, `{"code":0,"data":{"bvid":"BV1xx411c7mD","title":"WBI Fallback","desc":"Desc","owner":{"name":"UP"},"cid":99,"pages":[{"page":1,"cid":99,"duration":15}]}}`), nil
				case "/x/frontend/finger/spi":
					return majorTestResponse(r, `{"code":0,"data":{"b_3":"anon3","b_4":"anon4"}}`), nil
				case "/x/player/playurl":
					return majorTestResponse(r, tc.primaryBody), nil
				case "/x/web-interface/nav":
					navCalled = true
					return majorTestResponse(r, `{"code":-101,"message":"账号未登录","data":{"isLogin":false,"wbi_img":{"img_url":"https://i0.hdslb.com/bfs/wbi/`+imgKey+`.png","sub_url":"https://i0.hdslb.com/bfs/wbi/`+subKey+`.png"}}}`), nil
				case "/x/player/wbi/playurl":
					wbiCalled = true
					q := r.URL.Query()
					wtsRaw := q.Get("wts")
					wts, parseErr := strconv.ParseInt(wtsRaw, 10, 64)
					if parseErr != nil || wts <= 0 {
						t.Errorf("invalid wts on wbi/playurl: %q", wtsRaw)
						return majorTestResponse(r, `{"code":-400,"message":"bad wts"}`), nil
					}
					unsigned := url.Values{
						"bvid":  {"BV1xx411c7mD"},
						"cid":   {"99"},
						"qn":    {"80"},
						"fnval": {"4048"},
						"fnver": {"0"},
						"fourk": {"1"},
					}
					wantRawQuery := majorBiliSignWBI(unsigned, wantMix, wts)
					if r.URL.RawQuery != wantRawQuery {
						t.Errorf("wbi query mismatch:\n got: %s\nwant: %s", r.URL.RawQuery, wantRawQuery)
						return majorTestResponse(r, `{"code":-403,"message":"bad w_rid"}`), nil
					}
					return majorTestResponse(r, `{"code":0,"data":{"dash":{"duration":15,"video":[{"baseUrl":"https://cdn.bilivideo.com/wbi-video.m4s","backupUrl":["https://upos.bilivideo.com/wbi-video-b1.m4s"],"codecs":"avc1.640028","bandwidth":200,"width":1920,"height":1080}],"audio":[{"baseUrl":"https://cdn.bilivideo.com/wbi-audio.m4s","codecs":"mp4a.40.2","bandwidth":128000}]}}}`), nil
				default:
					t.Errorf("unexpected request: %s", r.URL)
					return majorTestResponse(r, `{"code":-404}`), nil
				}
			})}
			res, err := majorBilibili(context.Background(), client, "https://www.bilibili.com/video/BV1xx411c7mD", "")
			if err != nil {
				t.Fatalf("expected WBI fallback to succeed: %v", err)
			}
			if !navCalled || !wbiCalled {
				t.Fatalf("expected both nav and wbi/playurl to be called: nav=%v wbi=%v", navCalled, wbiCalled)
			}
			if len(res.Media) != 1 || res.Media[0].URL != "https://cdn.bilivideo.com/wbi-video.m4s" || res.Media[0].AudioURL != "https://cdn.bilivideo.com/wbi-audio.m4s" || len(res.Media[0].BackupURLs) != 1 {
				t.Fatalf("unexpected WBI fallback media: %#v", res)
			}
		})
	}
}
func TestMajorDouyinDetailPreservesImageBackupURLs(t *testing.T) {
	detail := map[string]any{
		"aweme_id": "456",
		"desc":     "Image backups",
		"author":   map[string]any{"nickname": "Tester"},
		"images": []any{
			map[string]any{
				"url_list": []any{"https://cdn1.example/1.webp", "https://cdn2.example/1.webp", "https://cdn3.example/1.jpeg"},
				"width":    1080,
				"height":   1440,
			},
			map[string]any{
				"display_image": map[string]any{
					"urlList": []any{"https://cdn1.example/2.webp", "https://cdn2.example/2.jpeg"},
					"width":   720,
					"height":  960,
				},
				"video": map[string]any{
					"play_addr": map[string]any{
						"url_list": []any{"https://cdn1.example/playwm/2.mp4", "https://cdn2.example/playwm/2.mp4"},
					},
					"duration": 2500,
				},
			},
		},
	}
	r, err := majorDouyinDetail(detail)
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Media) != 3 {
		t.Fatalf("expected 3 media items, got %d: %#v", len(r.Media), r.Media)
	}
	if r.Media[0].Kind != "image" || r.Media[0].URL != "https://cdn1.example/1.webp" || len(r.Media[0].BackupURLs) != 2 || r.Media[0].BackupURLs[0] != "https://cdn2.example/1.webp" || r.Media[0].BackupURLs[1] != "https://cdn3.example/1.jpeg" {
		t.Fatalf("first image BackupURLs lost: %#v", r.Media[0])
	}
	if r.Media[1].Kind != "image" || r.Media[1].URL != "https://cdn1.example/2.webp" || len(r.Media[1].BackupURLs) != 1 || r.Media[1].BackupURLs[0] != "https://cdn2.example/2.jpeg" {
		t.Fatalf("live photo still image BackupURLs lost: %#v", r.Media[1])
	}
	if r.Media[2].Kind != "video" || r.Media[2].URL != "https://cdn1.example/play/2.mp4" || len(r.Media[2].BackupURLs) != 1 || r.Media[2].BackupURLs[0] != "https://cdn2.example/play/2.mp4" {
		t.Fatalf("live photo video BackupURLs lost: %#v", r.Media[2])
	}
}

func TestMajorBiliSelectStreamURLsDeprioritizesPCDN(t *testing.T) {
	item := map[string]any{
		"baseUrl": "https://xy123.mcdn.bilivideo.cn:8082/v1/resource/pcdn-primary.m4s",
		"backupUrl": []any{
			"https://xy999.szbdyd.com/pcdn-secondary.m4s",
			"https://upos-sz-mirrorcos.bilivideo.com/upgcxcode/cdn-official.m4s",
		},
	}
	primary, backups := majorBiliSelectStreamURLs(item)
	if primary != "https://upos-sz-mirrorcos.bilivideo.com/upgcxcode/cdn-official.m4s" {
		t.Fatalf("expected official upos CDN promoted ahead of PCDN, got %q", primary)
	}
	if len(backups) != 2 || backups[0] != "https://xy123.mcdn.bilivideo.cn:8082/v1/resource/pcdn-primary.m4s" {
		t.Fatalf("unexpected PCDN backup ordering: %#v", backups)
	}
}

func TestMajorDouyinSkipsByteVC2AndSelectsH264(t *testing.T) {
	video := map[string]any{
		"width":    576,
		"height":   1024,
		"duration": 47000,
		"bit_rate": []any{
			map[string]any{
				"gear_name":  "720_1_2",
				"is_bytevc1": 2,
				"is_h265":    2,
				"play_addr": map[string]any{
					"width":    720,
					"height":   1280,
					"url_list": []any{"https://cdn.example/vvc.mp4?cs=5&ds=3"},
				},
			},
		},
		"play_addr_h264": map[string]any{
			"width":    576,
			"height":   1024,
			"url_list": []any{"https://cdn.example/playwm/h264.mp4?cs=0"},
		},
		"play_addr_265": map[string]any{
			"width":    720,
			"height":   1280,
			"url_list": []any{"https://cdn.example/h265.mp4?cs=2"},
		},
	}
	media, err := majorDouyinVideo(video, nil)
	if err != nil {
		t.Fatal(err)
	}
	if media.URL != "https://cdn.example/play/h264.mp4?cs=0" {
		t.Fatalf("expected H.264 stream over ByteVC2, got %q", media.URL)
	}
	for _, b := range media.BackupURLs {
		if strings.Contains(b, "cs=5") {
			t.Fatalf("ByteVC2 stream leaked into compatible backups: %#v", media.BackupURLs)
		}
	}
	// If play_addr repeats a ByteVC2 rate without cs=5, HEVC must still beat it.
	repeated := map[string]any{
		"width":    576,
		"height":   1024,
		"duration": 10000,
		"bit_rate": []any{
			map[string]any{
				"gear_name":  "normal_540_2",
				"is_bytevc1": 2,
				"is_h265":    2,
				"play_addr": map[string]any{
					"uri":      "v_bvc2",
					"width":    576,
					"height":   1024,
					"url_list": []any{"https://cdn.example/bvc2-nocs.mp4"},
				},
			},
			map[string]any{
				"gear_name":  "bytevc1_720",
				"is_bytevc1": 1,
				"is_h265":    1,
				"play_addr": map[string]any{
					"uri":      "v_hevc",
					"width":    720,
					"height":   1280,
					"url_list": []any{"https://cdn.example/hevc720.mp4"},
				},
			},
		},
		"play_addr": map[string]any{
			"uri":      "v_bvc2",
			"width":    576,
			"height":   1024,
			"url_list": []any{"https://cdn.example/bvc2-nocs.mp4"},
		},
	}
	media2, err := majorDouyinVideo(repeated, nil)
	if err != nil {
		t.Fatal(err)
	}
	if media2.URL != "https://cdn.example/hevc720.mp4" {
		t.Fatalf("expected HEVC over repeated ByteVC2 play_addr, got %q", media2.URL)
	}
}

func TestMajorBilibiliPreFetchesBuvidAndRedirectsCVToOpus(t *testing.T) {
	var order []string
	client := &http.Client{Transport: majorTestTransport(func(r *http.Request) (*http.Response, error) {
		order = append(order, r.URL.Path)
		switch r.URL.Path {
		case "/x/frontend/finger/spi":
			return majorTestResponse(r, `{"code":0,"data":{"b_3":"buvid3_val","b_4":"buvid4_val"}}`), nil
		case "/x/web-interface/view":
			if !strings.Contains(r.Header.Get("Cookie"), "buvid3=buvid3_val") {
				t.Errorf("view request missing pre-fetched buvid3: %q", r.Header.Get("Cookie"))
			}
			return majorTestResponse(r, `{"code":0,"data":{"bvid":"BV1xx411c7mD","title":"T","owner":{"name":"UP"},"pages":[{"page":1,"cid":11,"duration":10}]}}`), nil
		case "/x/player/playurl":
			return majorTestResponse(r, `{"code":0,"data":{"durl":[{"url":"https://cdn.bilivideo.com/v.mp4","length":10000}]}}`), nil
		case "/read/mobile":
			resp := majorTestResponse(r, "")
			resp.StatusCode = 302
			resp.Header.Set("Location", "https://m.bilibili.com/opus/1280243830180806676")
			return resp, nil
		case "/opus/1280243830180806676":
			return majorTestResponse(r, "<html>opus</html>"), nil
		case "/x/polymer/web-dynamic/v1/detail":
			if r.URL.Query().Get("id") != "1280243830180806676" {
				t.Fatalf("wrong opus id: %s", r.URL)
			}
			return majorTestResponse(r, `{"code":0,"data":{"item":{"modules":{"module_author":{"name":"UP"},"module_dynamic":{"major":{"opus":{"title":"专栏标题","summary":{"text":"专栏正文"},"pics":[{"url":"https://i0.hdslb.com/p.jpg"}]}}}}}}}`), nil
		default:
			t.Fatalf("unexpected request: %s", r.URL)
			return nil, nil
		}
	})}
	if _, err := majorBilibili(context.Background(), client, "https://www.bilibili.com/video/BV1xx411c7mD", ""); err != nil {
		t.Fatal(err)
	}
	if len(order) < 2 || order[0] != "/x/frontend/finger/spi" || order[1] != "/x/web-interface/view" {
		t.Fatalf("expected spi before view, got order: %v", order)
	}
	cvRes, err := majorBilibili(context.Background(), client, "https://www.bilibili.com/read/cv54322545", "")
	if err != nil {
		t.Fatal(err)
	}
	if cvRes.Title != "专栏标题" || cvRes.CanonicalURL != "https://www.bilibili.com/opus/1280243830180806676" || len(cvRes.Media) != 1 {
		t.Fatalf("unexpected cv->opus result: %+v", cvRes)
	}
}

func TestMajorXHSRednoteAndShortlinkUpgrade(t *testing.T) {
	if err := majorXHSLocation("https://www.rednote.com/404/sec_abc"); err == nil || !strings.Contains(err.Error(), "风控") {
		t.Fatalf("expected rednote /404/sec classified as risk-control, got: %v", err)
	}
	if err := majorXHSLocation("https://www.rednote.com/explore/abc"); err != nil {
		t.Fatalf("rednote explore rejected: %v", err)
	}
	expiredClient := &http.Client{Transport: majorTestTransport(func(r *http.Request) (*http.Response, error) {
		resp := majorTestResponse(r, "")
		resp.StatusCode = 307
		resp.Header.Set("Location", "http://www.xiaohongshu.com")
		return resp, nil
	})}
	if _, err := majorXHS(context.Background(), expiredClient, "https://xhslink.com/a/expired", ""); !referenceUnavailable(err) {
		t.Fatalf("expected ContentUnavailableError for expired shortlink to homepage, got: %v", err)
	}
}

func TestMajorBiliSelectStreamURLsAppendsStandardMirrorsForOverseas(t *testing.T) {
	item := map[string]any{
		"baseUrl":   "https://upos-hz-mirrorakam.akamaized.net/upgcxcode/12/34/test.m4s?e=123",
		"backupUrl": []any{"https://upos-sz-mirrorcosov.bilivideo.com/upgcxcode/12/34/test.m4s?e=123"},
	}
	primary, backups := majorBiliSelectStreamURLs(item)
	if primary != "https://upos-hz-mirrorakam.akamaized.net/upgcxcode/12/34/test.m4s?e=123" {
		t.Fatalf("unexpected primary: %q", primary)
	}
	foundCos := false
	for _, b := range backups {
		if b == "https://upos-sz-mirrorcos.bilivideo.com/upgcxcode/12/34/test.m4s?e=123" {
			foundCos = true
			break
		}
	}
	if !foundCos {
		t.Fatalf("expected standard mirror fallback for overseas Akamai/COSOV host, got %#v", backups)
	}
}
