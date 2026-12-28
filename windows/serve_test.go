package main

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestViewer(t *testing.T) {
	pages, err := unpack()
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		method, url, host, origin string
		want                      int
	}{
		{"GET", "/", address, "", 200},
		{"GET", "/?example=blades", address, "", 200},
		{"HEAD", "/engines/libnest2d.wasm", address, "", 200},
		{"GET", "/legal/", address, "", 200},
		{"GET", "/legal/go-LICENSE.txt", address, "", 200},
		{"GET", "/build-manifest.json", address, "", 200},
		{"GET", "/", address, "http://" + address, 200},
		{"POST", "/", address, "", 405},
		{"GET", "/", "another.example", "", 403},
		{"GET", "/", address, "https://another.example", 403},
		{"GET", "/../README.md", address, "", 404},
		{"GET", "/%2e%2e/server.py", address, "", 404},
		{"GET", "/Nest-Studio-CAD.exe", address, "", 404},
		{"GET", "/api/status", address, "", 404},
	} {
		r := httptest.NewRequest(c.method, c.url, nil)
		r.Host = c.host
		if c.origin != "" {
			r.Header.Add("Origin", c.origin)
		}
		w := httptest.NewRecorder()
		pages.ServeHTTP(w, r)
		if w.Code != c.want {
			t.Fatalf("%s %s: got %d, expected %d", c.method, c.url, w.Code, c.want)
		}
		if w.Header().Get("Cross-Origin-Opener-Policy") != "same-origin" || w.Header().Get("Cross-Origin-Embedder-Policy") != "require-corp" {
			t.Error("isolation headers")
		}
		if strings.HasSuffix(c.url, ".wasm") && (w.Header().Get("Content-Type") != "application/wasm" || w.Body.Len() != 0) {
			t.Error("HEAD wasm type or body")
		}
	}
}
