// Nest Studio CAD portable viewer. This server never reads a path from disk.
// The browser starts the same workers and WebAssembly modules as the online UI.
package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"path"
	"strings"
	"time"
)

//go:embed bundle.zip
var bundle []byte

const address = "127.0.0.1:5178"
const startURL = "http://" + address + "/"

type record struct {
	Bytes  int
	SHA256 string
}
type release struct {
	Name  string
	Files map[string]record
}
type asset struct {
	mime string
	data []byte
}
type site map[string]asset

var types = map[string]string{
	".html": "text/html; charset=utf-8", ".svg": "image/svg+xml",
	".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
	".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8",
	".png": "image/png", ".woff2": "font/woff2", ".zip": "application/zip",
}

func unpack() (site, error) {
	z, err := zip.NewReader(bytes.NewReader(bundle), int64(len(bundle)))
	if err != nil {
		return nil, err
	}
	pages := make(site)
	total := 0
	for _, f := range z.File {
		name := f.Name
		mime := types[path.Ext(name)]
		if name == "" || !f.Mode().IsRegular() || mime == "" || path.Clean(name) != name ||
			strings.ContainsAny(name, "\\:") || strings.Contains("/"+name, "/.") ||
			strings.HasPrefix(name, "/") || pages["/"+name].data != nil || f.UncompressedSize64 > 25<<20 {
			return nil, errors.New("invalid embedded asset")
		}
		total += int(f.UncompressedSize64)
		if total > 170<<20 {
			return nil, errors.New("embedded site too large")
		}
		r, err := f.Open()
		if err != nil {
			return nil, err
		}
		buf, err := io.ReadAll(io.LimitReader(r, int64(f.UncompressedSize64)+1))
		r.Close()
		if err != nil || uint64(len(buf)) != f.UncompressedSize64 {
			return nil, fmt.Errorf("bad resource %s", name)
		}
		pages["/"+name] = asset{mime, buf}
	}
	var index release
	if json.Unmarshal(pages["/build-manifest.json"].data, &index) != nil || index.Name != "Nest Studio CAD" ||
		pages["/index.html"].data == nil || pages["/legal/go-LICENSE.txt"].data == nil {
		return nil, errors.New("invalid release")
	}
	count := 0
	for name, entry := range index.Files {
		if name == ".nojekyll" {
			continue
		}
		a, ok := pages["/"+name]
		sum := sha256.Sum256(a.data)
		if !ok || entry.Bytes != len(a.data) || entry.SHA256 != hex.EncodeToString(sum[:]) {
			return nil, fmt.Errorf("bad release hash %s", name)
		}
		count++
	}
	if count+2 != len(pages) {
		return nil, errors.New("unexpected asset count")
	}
	return pages, nil
}

func (pages site) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("Cross-Origin-Opener-Policy", "same-origin")
	h.Set("Cross-Origin-Embedder-Policy", "require-corp")
	h.Set("Cross-Origin-Resource-Policy", "same-origin")
	h.Set("X-Frame-Options", "DENY")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	if r.Host != address || r.URL.IsAbs() || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != "http://"+address) {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		h.Set("Allow", "GET, HEAD")
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	name := r.URL.Path
	if strings.HasSuffix(name, "/") {
		name += "index.html"
	}
	a, ok := pages[name]
	if !ok {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	h.Set("Content-Type", a.mime)
	http.ServeContent(w, r, path.Base(name), time.Time{}, bytes.NewReader(a.data))
}
