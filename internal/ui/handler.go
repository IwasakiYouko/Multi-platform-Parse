package ui

import (
	"embed"
	"io/fs"
	"net/http"
	"path"
	"strings"
)

//go:embed all:dist
var distFS embed.FS

// Handler serves the compiled Vite + React control panel. API routes belong to web.
func Handler() http.Handler {
	root, err := fs.Sub(distFS, "dist")
	if err != nil {
		panic(err)
	}
	files := http.FileServer(http.FS(root))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		p := r.URL.Path
		cacheControl := "no-store"
		if p == "/" {
			// Serve index.html via FileServer root without exposing /index.html directly.
		} else if strings.HasPrefix(p, "/assets/") {
			name := strings.TrimPrefix(p, "/assets/")
			if name == "" || strings.Contains(name, "/") || strings.Contains(name, "\\") || name == "." || name == ".." {
				http.NotFound(w, r)
				return
			}
			clean := path.Clean("assets/" + name)
			info, statErr := fs.Stat(root, clean)
			if statErr != nil || info.IsDir() {
				http.NotFound(w, r)
				return
			}
			cacheControl = "public, max-age=31536000, immutable"
		} else {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
		w.Header().Set("Cache-Control", cacheControl)
		files.ServeHTTP(w, r)
	})
}
