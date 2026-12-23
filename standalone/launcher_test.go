package main

import (
	"mime"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestStaticHandler(t *testing.T) {
	// Exercise the same MIME mapping observed on the Windows runner, even on Linux.
	original := mime.TypeByExtension(".js")
	if err := mime.AddExtensionType(".js", "application/javascript"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := mime.AddExtensionType(".js", original); err != nil {
			t.Error(err)
		}
	})

	web := fstest.MapFS{
		"index.html":    {Data: []byte("<!DOCTYPE html><title>RLSpect</title>")},
		"assets/app.js": {Data: []byte("export {};")},
	}
	for _, tc := range []struct {
		method, host, path, body, mime string
		code                           int
	}{
		{"GET", address, "/", "<title>RLSpect</title>", "text/html", 200},
		{"GET", address, "/app/reports?run=RUN-0041", "<title>RLSpect</title>", "text/html", 200},
		{"GET", address, "/assets/app.js", "export {};", "text/javascript", 200},
		{"HEAD", address, "/assets/app.js", "", "text/javascript", 200},
		{"GET", address, "/assets/unknown.js", "", "", 404},
		{"GET", address, "/outside", "", "", 404},
		{"GET", address, "/../README.md", "", "", 404},
		{"POST", address, "/app", "", "", 405},
		{"GET", "foreign.invalid", "/", "", "", 400},
	} {
		t.Run(tc.method+" "+tc.host+tc.path, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, "http://"+tc.host+tc.path, nil)
			rec := httptest.NewRecorder()
			handler(web).ServeHTTP(rec, req)
			if rec.Code != tc.code {
				t.Fatalf("status = %d; want %d", rec.Code, tc.code)
			}
			if tc.body != "" && !strings.Contains(rec.Body.String(), tc.body) {
				t.Fatal("response did not contain expected fixture")
			}
			if tc.method == "HEAD" && rec.Body.Len() != 0 {
				t.Fatal("HEAD returned a response body")
			}
			if tc.code == 200 && rec.Header().Get("X-Content-Type-Options") != "nosniff" {
				t.Fatal("successful asset response must retain nosniff")
			}
			if tc.mime != "" && !strings.HasPrefix(rec.Header().Get("Content-Type"), tc.mime) {
				t.Fatalf("unexpected content type: %q", rec.Header().Get("Content-Type"))
			}
		})
	}
}
