package main

// Phục vụ client tĩnh cùng cổng với WebSocket khi STATIC_DIR được đặt,
// để một tunnel/host duy nhất mở được cả game lẫn online.
// Chỉ cho phép các đường dẫn client công khai; chặn traversal và
// không lộ source/server/data.

import (
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

var staticAllowFiles = map[string]bool{
	"index.html":           true,
	"manifest.webmanifest": true,
	"sw.js":                true,
	"favicon.ico":          true,
}

var staticAllowDirs = []string{"dist/", "vendor/", "assets/"}

// mapgame/ chỉ phục vụ file phẳng .html/.js/.css (home/shop/battle +
// common) — không có mapgame/index.html, không thư mục con.
func staticMapgameAllowed(rel string) bool {
	if !strings.HasPrefix(rel, "mapgame/") {
		return false
	}
	name := strings.TrimPrefix(rel, "mapgame/")
	if name == "" || strings.Contains(name, "/") {
		return false
	}
	return strings.HasSuffix(name, ".html") ||
		strings.HasSuffix(name, ".js") ||
		strings.HasSuffix(name, ".css")
}

func staticAllowed(rel string) bool {
	if staticAllowFiles[rel] || staticMapgameAllowed(rel) {
		return true
	}
	for _, d := range staticAllowDirs {
		if strings.HasPrefix(rel, d) {
			return true
		}
	}
	return false
}

func staticHandler(root string) http.HandlerFunc {
	absRoot, err := filepath.Abs(root)
	if err != nil {
		absRoot = root
	}
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		rel := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if rel == "" || rel == "." {
			rel = "index.html"
		}
		if !staticAllowed(rel) {
			http.NotFound(w, r)
			return
		}
		full := filepath.Join(absRoot, filepath.FromSlash(rel))
		if full != absRoot && !strings.HasPrefix(full, absRoot+string(os.PathSeparator)) {
			http.NotFound(w, r)
			return
		}
		f, err := os.Open(full)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer f.Close()
		info, err := f.Stat()
		if err != nil || info.IsDir() {
			http.NotFound(w, r)
			return
		}
		// MIME rõ cho model 3D map phố (GLB nạp trong game, FBX tải về).
		if strings.HasSuffix(rel, ".glb") {
			w.Header().Set("Content-Type", "model/gltf-binary")
		} else if strings.HasSuffix(rel, ".fbx") {
			w.Header().Set("Content-Type", "application/octet-stream")
		}
		// index/sw luôn lấy bản mới; asset còn lại cache ngắn.
		if rel == "index.html" || rel == "sw.js" || strings.HasSuffix(rel, ".html") {
			w.Header().Set("Cache-Control", "no-cache")
		} else {
			w.Header().Set("Cache-Control", "public, max-age=3600")
		}
		http.ServeContent(w, r, info.Name(), info.ModTime(), f)
	}
}
