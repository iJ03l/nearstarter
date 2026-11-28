package xmedia

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/iJ03l/nearstarter/services/api/internal/store"
)

func TestQuickExtractAndEmbedURLs(t *testing.T) {
	// 1. X status URL -> x_post with official dark X embed iframe URL
	pX := &store.Project{
		ID:      "p-x",
		DemoURL: "https://x.com/JoseFra49220812/status/2121765709235835050?s=20",
	}
	mX := QuickExtract(pX)
	if mX.Kind != "x_post" || mX.TweetID != "2121765709235835050" {
		t.Fatalf("unexpected X extract: %+v", mX)
	}
	if !strings.Contains(mX.EmbedURL, "platform.twitter.com/embed/Tweet.html?id=2121765709235835050") {
		t.Fatalf("unexpected embed url: %s", mX.EmbedURL)
	}

	// 2. YouTube URL -> youtube-nocookie embed URL
	pYT := &store.Project{
		ID:      "p-yt",
		DemoURL: "https://youtu.be/ePiU31IdKQU?si=abc",
	}
	mYT := QuickExtract(pYT)
	if mYT.Kind != "youtube" || !strings.Contains(mYT.EmbedURL, "youtube-nocookie.com/embed/ePiU31IdKQU") {
		t.Fatalf("unexpected YouTube extract: %+v", mYT)
	}

	// 3. GitHub blob mp4 -> raw.githubusercontent.com direct_video
	pGH := &store.Project{
		ID:       "p-gh",
		VideoURL: "https://github.com/Jayesh1512/CompanyOS/blob/main/artifacts/demo.mp4",
	}
	mGH := QuickExtract(pGH)
	if mGH.Kind != "direct_video" || mGH.VideoURL != "https://raw.githubusercontent.com/Jayesh1512/CompanyOS/main/artifacts/demo.mp4" {
		t.Fatalf("unexpected GitHub video extract: %+v", mGH)
	}
}

func TestPickBestMP4Prefers720p(t *testing.T) {
	best := pickBestMP4([]mp4Option{
		{url: "https://video.twimg.com/v/480x270/a.mp4?tag=14"},
		{url: "https://video.twimg.com/v/640x360/b.mp4?tag=14"},
		{url: "https://video.twimg.com/v/1280x720/c.mp4?tag=14"},
	})
	if !strings.Contains(best, "1280x720") {
		t.Fatalf("expected 1280x720 variant, got %s", best)
	}
}

func TestStreamProxyBlocksDisallowedHosts(t *testing.T) {
	r := NewResolver(nil)
	req := httptest.NewRequest(http.MethodGet, "/api/media/stream?url=https://evil.example.com/secret", nil)
	rec := httptest.NewRecorder()
	r.HandleStreamProxy(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for disallowed host, got %d", rec.Code)
	}
}
