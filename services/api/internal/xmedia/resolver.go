package xmedia

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/iJ03l/nearstarter/services/api/internal/httpcli"
	"github.com/iJ03l/nearstarter/services/api/internal/store"
)

var (
	reXStatus       = regexp.MustCompile(`(?i)https?://(?:www\.|mobile\.)?(?:x\.com|twitter\.com)/(?:[^/\s]+|i/web)/status/(\d+)`)
	reXStatusHandle = regexp.MustCompile(`(?i)https?://(?:www\.|mobile\.)?(?:x\.com|twitter\.com)/([A-Za-z0-9_]{1,15})/status/(\d+)`)
	reYouTube       = regexp.MustCompile(`(?i)(?:youtu\.be/|youtube\.com/(?:watch\?[^#\s]*v=|shorts/|embed/))([A-Za-z0-9_-]{11})`)
	reVidRes        = regexp.MustCompile(`/(\d{2,4})x(\d{2,4})/`)
	reGitHubVid     = regexp.MustCompile(`(?i)^https?://github\.com/([^/]+)/([^/]+)/blob/(.+\.(?:mp4|webm|mov))(?:\?.*)?$`)
	reDirectVid     = regexp.MustCompile(`(?i)\.(?:mp4|webm|mov)(?:\?.*)?$`)
)

var allowedStreamHosts = map[string]bool{
	"video.twimg.com":               true,
	"pbs.twimg.com":                 true,
	"raw.githubusercontent.com":     true,
	"objects.githubusercontent.com": true,
}

type inflightCall struct {
	wg  sync.WaitGroup
	res *store.ProjectMedia
}

// Resolver extracts playable X/Twitter MP4 streams, poster thumbnails, and official X/YouTube
// iframe embed URLs for every NEAR Hackathon project, caching each resolution once globally.
type Resolver struct {
	store store.Store

	mu       sync.RWMutex
	memCache map[string]*store.ProjectMedia

	flightMu sync.Mutex
	inflight map[string]*inflightCall

	tweetResolveOverride func(ctx context.Context, rawURL string) (*store.ProjectMedia, error)
}

func NewResolver(st store.Store) *Resolver {
	return &Resolver{
		store:    st,
		memCache: make(map[string]*store.ProjectMedia),
		inflight: make(map[string]*inflightCall),
	}
}

// SetTweetResolverFunc installs an override resolver for ResolveTweetURL (used in tests).
func (r *Resolver) SetTweetResolverFunc(fn func(ctx context.Context, rawURL string) (*store.ProjectMedia, error)) {
	r.tweetResolveOverride = fn
}

// BuildEmbedURL returns the official dark-themed X Tweet iframe embed URL.
func BuildEmbedURL(tweetID string) string {
	return fmt.Sprintf(
		"https://platform.twitter.com/embed/Tweet.html?id=%s&theme=dark&dnt=true&frame=false&hideCard=false&hideThread=true",
		tweetID,
	)
}

// QuickExtract parses X status / YouTube / direct video links synchronously without network I/O.
// Useful as an immediate fallback so every card always has an iframe or video URL ready.
func QuickExtract(p *store.Project) *store.ProjectMedia {
	if p == nil {
		return nil
	}
	urls := collectProjectURLs(p)

	// 1. Check for direct MP4/WebM/MOV video link (including GitHub blob -> raw conversion)
	for _, raw := range urls {
		if m := reGitHubVid.FindStringSubmatch(raw); len(m) == 4 {
			rawURL := fmt.Sprintf("https://raw.githubusercontent.com/%s/%s/%s", m[1], m[2], m[3])
			return &store.ProjectMedia{
				ProjectID: p.ID,
				Kind:      "direct_video",
				VideoURL:  rawURL,
			}
		}
		if reDirectVid.MatchString(raw) {
			return &store.ProjectMedia{
				ProjectID: p.ID,
				Kind:      "direct_video",
				VideoURL:  raw,
			}
		}
	}

	// 2. Check for X / Twitter status post URL (97%+ of Loops.house NEAR Hackathon submissions)
	for _, raw := range urls {
		if m := reXStatus.FindStringSubmatch(raw); len(m) == 2 {
			tid := m[1]
			return &store.ProjectMedia{
				ProjectID: p.ID,
				Kind:      "x_post",
				TweetID:   tid,
				XURL:      cleanURL(raw),
				EmbedURL:  BuildEmbedURL(tid),
			}
		}
	}

	// 3. Check for YouTube URL
	for _, raw := range urls {
		if m := reYouTube.FindStringSubmatch(raw); len(m) == 2 {
			ytID := m[1]
			return &store.ProjectMedia{
				ProjectID: p.ID,
				Kind:      "youtube",
				EmbedURL:  fmt.Sprintf("https://www.youtube-nocookie.com/embed/%s?playsinline=1&rel=0&modestbranding=1", ytID),
				PosterURL: fmt.Sprintf("https://i.ytimg.com/vi/%s/hqdefault.jpg", ytID),
			}
		}
	}

	return &store.ProjectMedia{
		ProjectID: p.ID,
		Kind:      "none",
	}
}

// ResolveOrCached returns cached playable media metadata or resolves it once via X Syndication / FxTwitter.
func (r *Resolver) ResolveOrCached(ctx context.Context, p *store.Project) *store.ProjectMedia {
	if p == nil {
		return nil
	}

	// L1 in-memory cache
	r.mu.RLock()
	if cached, ok := r.memCache[p.ID]; ok {
		cp := *cached
		cp.Cached = true
		r.mu.RUnlock()
		return &cp
	}
	r.mu.RUnlock()

	// L2 SQLite / D1 persistent cache
	if r.store != nil {
		if dbMedia, err := r.store.GetProjectMedia(ctx, p.ID); err == nil && dbMedia != nil {
			r.mu.Lock()
			r.memCache[p.ID] = dbMedia
			r.mu.Unlock()
			cp := *dbMedia
			cp.Cached = true
			return &cp
		}
	}

	// Single-flight deduplication across concurrent feed viewers
	r.flightMu.Lock()
	if call, ok := r.inflight[p.ID]; ok {
		r.flightMu.Unlock()
		call.wg.Wait()
		if call.res != nil {
			cp := *call.res
			cp.Cached = true
			return &cp
		}
		return QuickExtract(p)
	}
	call := &inflightCall{}
	call.wg.Add(1)
	r.inflight[p.ID] = call
	r.flightMu.Unlock()

	defer func() {
		call.wg.Done()
		r.flightMu.Lock()
		delete(r.inflight, p.ID)
		r.flightMu.Unlock()
	}()

	resolved, persist := r.resolveLive(ctx, p)
	call.res = resolved

	if resolved != nil && persist {
		resolved.ResolvedAt = time.Now().UTC().Format(time.RFC3339)
		if r.store != nil {
			_ = r.store.SaveProjectMedia(context.Background(), resolved)
		}
		r.mu.Lock()
		r.memCache[p.ID] = resolved
		r.mu.Unlock()
	}

	return resolved
}

func (r *Resolver) resolveLive(ctx context.Context, p *store.Project) (*store.ProjectMedia, bool) {
	base := QuickExtract(p)
	if base == nil {
		return nil, false
	}
	if base.Kind != "x_post" || base.TweetID == "" {
		// Direct video, YouTube, or none — definitive right away!
		return base, true
	}

	// 1. Primary: Official X Syndication CDN (fast, returns direct video.twimg.com MP4 variants!)
	if syn, ok := r.fetchSyndication(ctx, base); ok {
		// If syndication found a video or photo, we're done!
		if syn.Kind == "x_video" || syn.Kind == "x_photo" {
			return syn, true
		}
		// If syndication returned text-only, double-check FxTwitter once for quoted/card videos
		if fx, fxOK := r.fetchFxTwitter(ctx, base); fxOK && (fx.Kind == "x_video" || fx.Kind == "x_photo") {
			return fx, true
		}
		return syn, true
	}

	// 2. Fallback: FxTwitter API
	if fx, ok := r.fetchFxTwitter(ctx, base); ok {
		return fx, true
	}

	// 3. Fallback: VxTwitter API
	if vx, ok := r.fetchVxTwitter(ctx, base); ok {
		return vx, true
	}

	// Transient failure: still return working official X iframe URL without permanently caching failure
	return base, false
}

// syndicationToken implements X's public syndication token formula for tweet-result requests.
func syndicationToken(tweetID string) string {
	idFloat, err := strconv.ParseFloat(tweetID, 64)
	if err != nil {
		return "4c2mm2w"
	}
	val := (idFloat / 1e15) * math.Pi
	// Encode base36 integer + fractional digits, then strip '0' and '.'
	intPart := int64(val)
	frac := val - float64(intPart)
	const digits = "0123456789abcdefghijklmnopqrstuvwxyz"
	var b strings.Builder
	b.WriteString(strconv.FormatInt(intPart, 36))
	for i := 0; i < 10; i++ {
		frac *= 36
		d := int(frac)
		if d < 0 {
			d = 0
		}
		if d >= 36 {
			d = 35
		}
		b.WriteByte(digits[d])
		frac -= float64(d)
	}
	out := strings.ReplaceAll(b.String(), "0", "")
	if out == "" {
		return "4c2mm2w"
	}
	return out
}

func (r *Resolver) fetchSyndication(ctx context.Context, base *store.ProjectMedia) (*store.ProjectMedia, bool) {
	endpoint := fmt.Sprintf(
		"https://cdn.syndication.twimg.com/tweet-result?id=%s&lang=en&token=%s",
		base.TweetID,
		syndicationToken(base.TweetID),
	)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, false
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; Nearstarter/1.0)")
	req.Header.Set("Accept", "application/json")

	resp, err := httpcli.Do(req)
	if err != nil {
		return nil, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, false
	}

	var payload struct {
		Text string `json:"text"`
		User struct {
			Name            string `json:"name"`
			ScreenName      string `json:"screen_name"`
			ProfileImageURL string `json:"profile_image_url_https"`
		} `json:"user"`
		Video *struct {
			Poster      string `json:"poster"`
			DurationMS  int64  `json:"durationMs"`
			AspectRatio []int  `json:"aspectRatio"`
			Variants    []struct {
				Type string `json:"type"`
				Src  string `json:"src"`
			} `json:"variants"`
		} `json:"video"`
		MediaDetails []struct {
			Type          string `json:"type"`
			MediaURLHttps string `json:"media_url_https"`
			OriginalInfo  struct {
				Width  int `json:"width"`
				Height int `json:"height"`
			} `json:"original_info"`
			VideoInfo *struct {
				DurationMillis int64 `json:"duration_millis"`
				Variants       []struct {
					ContentType string `json:"content_type"`
					URL         string `json:"url"`
					Bitrate     int    `json:"bitrate"`
				} `json:"variants"`
			} `json:"video_info"`
		} `json:"mediaDetails"`
	}

	if err := json.NewDecoder(io.LimitReader(resp.Body, 512*1024)).Decode(&payload); err != nil {
		return nil, false
	}

	out := *base
	out.TweetText = strings.TrimSpace(payload.Text)
	out.AuthorHandle = payload.User.ScreenName
	out.AuthorName = payload.User.Name
	out.AuthorAvatar = payload.User.ProfileImageURL

	// Extract best MP4 video variant from top-level video object or mediaDetails
	var mp4Candidates []mp4Option
	if payload.Video != nil {
		out.PosterURL = payload.Video.Poster
		out.DurationMS = payload.Video.DurationMS
		if len(payload.Video.AspectRatio) == 2 {
			out.Width = payload.Video.AspectRatio[0]
			out.Height = payload.Video.AspectRatio[1]
		}
		for _, v := range payload.Video.Variants {
			if strings.EqualFold(v.Type, "video/mp4") && v.Src != "" {
				mp4Candidates = append(mp4Candidates, mp4Option{url: v.Src})
			}
		}
	}

	var photos []string
	for _, md := range payload.MediaDetails {
		if md.Type == "photo" && md.MediaURLHttps != "" {
			photos = append(photos, md.MediaURLHttps)
		}
		if (md.Type == "video" || md.Type == "animated_gif") && md.VideoInfo != nil {
			if out.PosterURL == "" {
				out.PosterURL = md.MediaURLHttps
			}
			if out.DurationMS == 0 {
				out.DurationMS = md.VideoInfo.DurationMillis
			}
			if md.OriginalInfo.Width > 0 && md.OriginalInfo.Height > 0 {
				out.Width = md.OriginalInfo.Width
				out.Height = md.OriginalInfo.Height
			}
			for _, v := range md.VideoInfo.Variants {
				if strings.EqualFold(v.ContentType, "video/mp4") && v.URL != "" {
					mp4Candidates = append(mp4Candidates, mp4Option{url: v.URL, bitrate: v.Bitrate})
				}
			}
		}
	}

	if best := pickBestMP4(mp4Candidates); best != "" {
		out.Kind = "x_video"
		out.VideoURL = best
	} else if len(photos) > 0 {
		out.Kind = "x_photo"
		out.PhotoURLs = photos
		if out.PosterURL == "" {
			out.PosterURL = photos[0]
		}
	} else {
		out.Kind = "x_post"
	}

	return &out, true
}

func (r *Resolver) fetchFxTwitter(ctx context.Context, base *store.ProjectMedia) (*store.ProjectMedia, bool) {
	endpoint := fmt.Sprintf("https://api.fxtwitter.com/status/%s", base.TweetID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, false
	}
	req.Header.Set("User-Agent", "nearstarter/1.0")

	resp, err := httpcli.Do(req)
	if err != nil {
		return nil, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, false
	}

	var payload struct {
		Code  int `json:"code"`
		Tweet *struct {
			Text   string `json:"text"`
			Author struct {
				Name       string `json:"name"`
				ScreenName string `json:"screen_name"`
				AvatarURL  string `json:"avatar_url"`
			} `json:"author"`
			Media *struct {
				Videos []struct {
					URL          string  `json:"url"`
					ThumbnailURL string  `json:"thumbnail_url"`
					Duration     float64 `json:"duration"`
					Width        int     `json:"width"`
					Height       int     `json:"height"`
					Formats      []struct {
						URL       string `json:"url"`
						Container string `json:"container"`
						Bitrate   int    `json:"bitrate"`
					} `json:"formats"`
				} `json:"videos"`
				Photos []struct {
					URL string `json:"url"`
				} `json:"photos"`
			} `json:"media"`
		} `json:"tweet"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 512*1024)).Decode(&payload); err != nil {
		return nil, false
	}
	if payload.Code != 200 || payload.Tweet == nil {
		return nil, false
	}

	out := *base
	out.TweetText = strings.TrimSpace(payload.Tweet.Text)
	out.AuthorHandle = payload.Tweet.Author.ScreenName
	out.AuthorName = payload.Tweet.Author.Name
	out.AuthorAvatar = payload.Tweet.Author.AvatarURL

	if payload.Tweet.Media != nil {
		if len(payload.Tweet.Media.Videos) > 0 {
			v := payload.Tweet.Media.Videos[0]
			var opts []mp4Option
			for _, f := range v.Formats {
				if strings.EqualFold(f.Container, "mp4") && f.URL != "" {
					opts = append(opts, mp4Option{url: f.URL, bitrate: f.Bitrate})
				}
			}
			if v.URL != "" {
				opts = append(opts, mp4Option{url: v.URL, bitrate: 1500000})
			}
			if best := pickBestMP4(opts); best != "" {
				out.Kind = "x_video"
				out.VideoURL = best
				out.PosterURL = v.ThumbnailURL
				out.DurationMS = int64(v.Duration * 1000)
				out.Width = v.Width
				out.Height = v.Height
				return &out, true
			}
		}
		if len(payload.Tweet.Media.Photos) > 0 {
			for _, ph := range payload.Tweet.Media.Photos {
				if ph.URL != "" {
					out.PhotoURLs = append(out.PhotoURLs, ph.URL)
				}
			}
			if len(out.PhotoURLs) > 0 {
				out.Kind = "x_photo"
				out.PosterURL = out.PhotoURLs[0]
				return &out, true
			}
		}
	}

	out.Kind = "x_post"
	return &out, true
}

func (r *Resolver) fetchVxTwitter(ctx context.Context, base *store.ProjectMedia) (*store.ProjectMedia, bool) {
	endpoint := fmt.Sprintf("https://api.vxtwitter.com/Twitter/status/%s", base.TweetID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, false
	}
	req.Header.Set("User-Agent", "nearstarter/1.0")

	resp, err := httpcli.Do(req)
	if err != nil {
		return nil, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, false
	}

	var payload struct {
		Text          string `json:"text"`
		UserName      string `json:"user_name"`
		UserScreen    string `json:"user_screen_name"`
		UserProfile   string `json:"user_profile_image_url"`
		MediaExtended []struct {
			Type           string `json:"type"`
			URL            string `json:"url"`
			ThumbnailURL   string `json:"thumbnail_url"`
			DurationMillis int64  `json:"duration_millis"`
			Size           struct {
				Width  int `json:"width"`
				Height int `json:"height"`
			} `json:"size"`
		} `json:"media_extended"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 512*1024)).Decode(&payload); err != nil {
		return nil, false
	}

	out := *base
	out.TweetText = strings.TrimSpace(payload.Text)
	out.AuthorHandle = payload.UserScreen
	out.AuthorName = payload.UserName
	out.AuthorAvatar = payload.UserProfile

	for _, m := range payload.MediaExtended {
		if (m.Type == "video" || m.Type == "gif") && m.URL != "" {
			out.Kind = "x_video"
			out.VideoURL = m.URL
			out.PosterURL = m.ThumbnailURL
			out.DurationMS = m.DurationMillis
			out.Width = m.Size.Width
			out.Height = m.Size.Height
			return &out, true
		}
		if m.Type == "image" && m.URL != "" {
			out.PhotoURLs = append(out.PhotoURLs, m.URL)
		}
	}
	if len(out.PhotoURLs) > 0 {
		out.Kind = "x_photo"
		out.PosterURL = out.PhotoURLs[0]
		return &out, true
	}

	out.Kind = "x_post"
	return &out, true
}

type mp4Option struct {
	url     string
	bitrate int
}

// pickBestMP4 selects a crisp, fast-loading MP4 stream (preferring 720p-1080p over tiny thumbnails).
func pickBestMP4(opts []mp4Option) string {
	if len(opts) == 0 {
		return ""
	}
	bestURL := ""
	bestScore := -1
	for _, opt := range opts {
		score := opt.bitrate
		if m := reVidRes.FindStringSubmatch(opt.url); len(m) == 3 {
			w, _ := strconv.Atoi(m[1])
			h, _ := strconv.Atoi(m[2])
			pixels := w * h
			// Prefer crisp 720p (~921k px) / 1080p while keeping instant mobile start
			if pixels >= 600*300 && pixels <= 1920*1080 {
				score = 10_000_000 + pixels
			} else if pixels > 0 {
				score = pixels
			}
		} else if score == 0 {
			score = 1000
		}
		if score > bestScore {
			bestScore = score
			bestURL = opt.url
		}
	}
	return bestURL
}

// HandleStreamProxy streams allowlisted Twimg/GitHub MP4 videos without Referer headers and with HTTP Range support.
func (r *Resolver) HandleStreamProxy(w http.ResponseWriter, req *http.Request) {
	rawURL := strings.TrimSpace(req.URL.Query().Get("url"))
	if rawURL == "" {
		http.Error(w, "missing url parameter", http.StatusBadRequest)
		return
	}
	parsed, err := url.Parse(rawURL)
	if err != nil || parsed.Scheme != "https" || !allowedStreamHosts[strings.ToLower(parsed.Hostname())] {
		http.Error(w, "host not allowed", http.StatusForbidden)
		return
	}

	method := http.MethodGet
	if req.Method == http.MethodHead {
		method = http.MethodHead
	}
	upReq, err := http.NewRequestWithContext(req.Context(), method, parsed.String(), nil)
	if err != nil {
		http.Error(w, "invalid upstream url", http.StatusBadRequest)
		return
	}
	// Crucial: omit Referer so video.twimg.com returns 200/206 instead of 403
	upReq.Header.Set("User-Agent", "Mozilla/5.0 (compatible; Nearstarter/1.0)")
	if rng := req.Header.Get("Range"); rng != "" {
		upReq.Header.Set("Range", rng)
	}
	if ifRng := req.Header.Get("If-Range"); ifRng != "" {
		upReq.Header.Set("If-Range", ifRng)
	}

	resp, err := httpcli.Do(upReq)
	if err != nil {
		http.Error(w, "upstream media fetch failed", http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	for _, hdr := range []string{"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified"} {
		if v := resp.Header.Get(hdr); v != "" {
			w.Header().Set(hdr, v)
		}
	}
	if w.Header().Get("Accept-Ranges") == "" {
		w.Header().Set("Accept-Ranges", "bytes")
	}
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.WriteHeader(resp.StatusCode)

	if method == http.MethodHead {
		return
	}
	_, _ = io.Copy(w, resp.Body)
}

func collectProjectURLs(p *store.Project) []string {
	var out []string
	seen := make(map[string]bool)
	add := func(u string) {
		u = strings.TrimSpace(u)
		if u != "" && !seen[u] {
			seen[u] = true
			out = append(out, u)
		}
	}
	add(p.VideoURL)
	add(p.DemoURL)
	for _, l := range p.Links {
		add(l)
	}
	return out
}

func cleanURL(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return raw
	}
	u.RawQuery = ""
	u.Fragment = ""
	return u.String()
}

// NormalizeXHandle strips leading @ and lowercases a valid X/Twitter username.
func NormalizeXHandle(raw string) string {
	h := strings.TrimSpace(raw)
	h = strings.TrimPrefix(h, "@")
	h = strings.ToLower(strings.TrimSpace(h))
	if len(h) == 0 || len(h) > 15 {
		return ""
	}
	for _, ch := range h {
		if !((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == '_') {
			return ""
		}
	}
	return h
}

// ExtractTweetID extracts the numeric status ID from an x.com or twitter.com status URL.
func ExtractTweetID(rawURL string) string {
	if m := reXStatus.FindStringSubmatch(strings.TrimSpace(rawURL)); len(m) == 2 {
		return m[1]
	}
	return ""
}

// ExtractXHandleFromURL extracts the lowercase X username from https://x.com/<handle>/status/<id>.
func ExtractXHandleFromURL(rawURL string) string {
	if m := reXStatusHandle.FindStringSubmatch(strings.TrimSpace(rawURL)); len(m) == 3 {
		h := strings.ToLower(m[1])
		if h == "i" || h == "web" {
			return ""
		}
		return NormalizeXHandle(h)
	}
	return ""
}

// ResolveTweetURL fetches live metadata (author handle, tweet text, playable video/photo) for an X status URL.
func (r *Resolver) ResolveTweetURL(ctx context.Context, rawURL string) (*store.ProjectMedia, error) {
	if r.tweetResolveOverride != nil {
		return r.tweetResolveOverride(ctx, rawURL)
	}
	tid := ExtractTweetID(rawURL)
	if tid == "" {
		return nil, fmt.Errorf("invalid X/Twitter status URL")
	}
	base := &store.ProjectMedia{
		Kind:     "x_post",
		TweetID:  tid,
		XURL:     cleanURL(rawURL),
		EmbedURL: BuildEmbedURL(tid),
	}
	if syn, ok := r.fetchSyndication(ctx, base); ok {
		if syn.Kind == "x_video" || syn.Kind == "x_photo" {
			return syn, nil
		}
		if fx, fxOK := r.fetchFxTwitter(ctx, base); fxOK && (fx.Kind == "x_video" || fx.Kind == "x_photo") {
			if fx.TweetText == "" {
				fx.TweetText = syn.TweetText
			}
			if fx.AuthorHandle == "" {
				fx.AuthorHandle = syn.AuthorHandle
			}
			return fx, nil
		}
		return syn, nil
	}
	if fx, ok := r.fetchFxTwitter(ctx, base); ok {
		return fx, nil
	}
	if vx, ok := r.fetchVxTwitter(ctx, base); ok {
		return vx, nil
	}
	return nil, fmt.Errorf("could not verify X post right now — make sure the post is public and try again")
}

