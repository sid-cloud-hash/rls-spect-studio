package main

import (
	"bytes"
	"embed"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path"
	"runtime"
	"strings"
	"time"
)

const address = "127.0.0.1:41731"
const origin = "http://" + address

//go:embed web
var bundled embed.FS

func handler(web fs.FS) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != address {
			http.Error(w, "Use "+origin, http.StatusBadRequest)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "Read-only server", http.StatusMethodNotAllowed)
			return
		}
		requestPath := r.URL.Path
		name := strings.TrimPrefix(requestPath, "/")
		if requestPath == "/" || requestPath == "/app" ||
			(strings.HasPrefix(requestPath, "/app/") && path.Ext(requestPath) == "") {
			name = "index.html"
		}
		if !fs.ValidPath(name) || name == "." {
			http.NotFound(w, r)
			return
		}
		data, err := fs.ReadFile(web, name)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		// Use the same JavaScript media type on all platforms; Windows MIME
		// lookup otherwise depends on the local registry.
		if strings.EqualFold(path.Ext(name), ".js") {
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		}
		http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(data))
	})
}

func run() error {
	web, err := fs.Sub(bundled, "web")
	if err != nil {
		return err
	}
	if _, err := fs.Stat(web, "index.html"); err != nil {
		return fmt.Errorf("bundled application is missing: %w", err)
	}
	listener, err := net.Listen("tcp4", address)
	if err != nil {
		return fmt.Errorf("cannot listen at %s. Close the other program or launcher using this port, then try again: %w", origin, err)
	}
	defer listener.Close()
	fmt.Printf("RLSpect Studio is running at %s\nKeep this window open. Close it to stop RLSpect.\n", origin)
	if runtime.GOOS == "windows" {
		go func() {
			err := exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", origin).Run()
			if err != nil {
				fmt.Printf("Open %s in your browser.\n", origin)
			}
		}()
	}
	server := &http.Server{
		Handler: handler(web), ReadHeaderTimeout: 5 * time.Second,
		WriteTimeout: 15 * time.Second, IdleTimeout: 30 * time.Second,
	}
	return server.Serve(listener)
}

func main() {
	if err := run(); err != nil {
		log.Print(err)
		if runtime.GOOS == "windows" {
			fmt.Print("Press Enter to close.")
			_, _ = fmt.Fscanln(os.Stdin)
		}
		os.Exit(1)
	}
}
