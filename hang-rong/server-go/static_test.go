package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestStaticHandlerServesClientAndBlocksTraversal(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "index.html"), []byte("<h1>Hang Rong</h1>"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(root, "dist"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "dist", "main.js"), []byte("console.log(1)"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(root, "mapgame"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"home.html", "shop.html", "battle.html", "common.js", "common.css", "secret.txt"} {
		if err := os.WriteFile(filepath.Join(root, "mapgame", name), []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.MkdirAll(filepath.Join(root, "assets", "models"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"ong-chu-cho-lon-map.glb", "ong-chu-cho-lon-map.fbx"} {
		if err := os.WriteFile(filepath.Join(root, "assets", "models", name), []byte("model"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(root, "secret.txt"), []byte("no"), 0o644); err != nil {
		t.Fatal(err)
	}
	h := staticHandler(root)
	cases := []struct {
		path string
		want int
	}{
		{"/", http.StatusOK},
		{"/index.html", http.StatusOK},
		{"/dist/main.js", http.StatusOK},
		{"/secret.txt", http.StatusNotFound},
		{"/server-go/main.go", http.StatusNotFound},
		{"/dist/../../secret.txt", http.StatusNotFound},
		{"/%2e%2e/secret.txt", http.StatusNotFound},
		{"/mapgame/home.html", http.StatusOK},
		{"/mapgame/shop.html", http.StatusOK},
		{"/mapgame/battle.html", http.StatusOK},
		{"/mapgame/common.js", http.StatusOK},
		{"/mapgame/common.css", http.StatusOK},
		{"/mapgame/index.html", http.StatusNotFound},
		{"/mapgame/secret.txt", http.StatusNotFound},
		{"/assets/models/ong-chu-cho-lon-map.glb", http.StatusOK},
		{"/assets/models/ong-chu-cho-lon-map.fbx", http.StatusOK},
		{"/mapgame/../secret.txt", http.StatusNotFound},
	}
	for _, c := range cases {
		rec := httptest.NewRecorder()
		h(rec, httptest.NewRequest(http.MethodGet, c.path, nil))
		if rec.Code != c.want {
			t.Errorf("GET %s: got %d want %d", c.path, rec.Code, c.want)
		}
	}
}
