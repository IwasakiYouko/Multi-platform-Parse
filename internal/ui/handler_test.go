package ui

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHandlerRejectsUnknownPathsAndMethods(t *testing.T) {
	handler := Handler()
	for _, tc := range []struct {
		method, path string
		status       int
	}{
		{http.MethodGet, "/assets/", http.StatusNotFound},
		{http.MethodGet, "/assets/does-not-exist.js", http.StatusNotFound},
		{http.MethodGet, "/index.html", http.StatusNotFound},
		{http.MethodGet, "/api/config", http.StatusNotFound},
		{http.MethodGet, "/../handler.go", http.StatusNotFound},
		{http.MethodPost, "/", http.StatusMethodNotAllowed},
		{http.MethodHead, "/", http.StatusOK},
		{http.MethodGet, "/", http.StatusOK},
	} {
		t.Run(tc.method+tc.path, func(t *testing.T) {
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, httptest.NewRequest(tc.method, tc.path, nil))
			if response.Code != tc.status {
				t.Fatalf("status = %d, want %d", response.Code, tc.status)
			}
			if tc.method == http.MethodHead && response.Body.Len() != 0 {
				t.Fatal("HEAD returned response body")
			}
			if tc.status == http.StatusOK {
				csp := response.Header().Get("Content-Security-Policy")
				if strings.Contains(csp, "unsafe-eval") || strings.Contains(csp, "wasm-unsafe-eval") {
					t.Fatalf("CSP retains unsafe eval directives: %q", csp)
				}
			}
		})
	}
}

func TestHandlerServesBuiltViteAssetsWithImmutableCache(t *testing.T) {
	handler := Handler()
	entries, err := fs.ReadDir(distFS, "dist/assets")
	if err != nil || len(entries) == 0 {
		t.Fatalf("dist/assets missing compiled Vite assets: %v", err)
	}
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/assets/"+entry.Name(), nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("asset %s returned %d, want 200", entry.Name(), rec.Code)
		}
		if cc := rec.Header().Get("Cache-Control"); !strings.Contains(cc, "immutable") {
			t.Fatalf("asset %s missing immutable cache header: %q", entry.Name(), cc)
		}
	}
}
