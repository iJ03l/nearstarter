package server

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/iJ03l/nearstarter/services/api/internal/fyp"
	"github.com/iJ03l/nearstarter/services/api/internal/judge"
	"github.com/iJ03l/nearstarter/services/api/internal/loops"
	"github.com/iJ03l/nearstarter/services/api/internal/rubric"
	"github.com/iJ03l/nearstarter/services/api/internal/store"
	"github.com/iJ03l/nearstarter/services/api/internal/xmedia"
)

type API struct {
	store    store.Store
	judge    *judge.Engine
	media    *xmedia.Resolver
	loops    *loops.Client
	adminKey string
	mux      *http.ServeMux
}

func New(st store.Store, je *judge.Engine) *API {
	a := &API{
		store:    st,
		judge:    je,
		media:    xmedia.NewResolver(st),
		loops:    loops.NewClient(),
		adminKey: os.Getenv("ADMIN_UPLOAD_KEY"),
		mux:      http.NewServeMux(),
	}
	a.registerRoutes()
	return a
}

func (a *API) SetAdminUploadKey(key string) {
	a.adminKey = strings.TrimSpace(key)
}

func (a *API) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// CORS headers for local dev & Cloudflare Worker cross-origin support
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, POST, PATCH, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Range, X-User-Id, X-User-Handle, X-User-Handle-Uri, X-Near-Signature, X-Near-Timestamp, Authorization")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	a.mux.ServeHTTP(w, r)
}

func (a *API) registerRoutes() {
	a.mux.HandleFunc("GET /health", a.handleHealth)
	a.mux.HandleFunc("GET /api/health", a.handleHealth)
	a.mux.HandleFunc("GET /api/feed", a.handleFeed)
	a.mux.HandleFunc("GET /api/community", a.handleLeading)
	a.mux.HandleFunc("GET /api/leading", a.handleLeading)
	a.mux.HandleFunc("GET /api/near-projects", a.handleListNearProjects)
	a.mux.HandleFunc("POST /api/near-projects", a.handleCreateNearProject)
	a.mux.HandleFunc("POST /api/x/challenge", a.handleCreateXChallenge)
	a.mux.HandleFunc("POST /api/x/verify", a.handleVerifyX)
	a.mux.HandleFunc("GET /api/tracks", a.handleTracks)
	a.mux.HandleFunc("GET /api/rubric", a.handleRubric)
	a.mux.HandleFunc("GET /api/search", a.handleSearch)
	a.mux.HandleFunc("GET /api/projects/{slug}", a.handleGetProject)
	a.mux.HandleFunc("GET /api/projects/{slug}/media", a.handleGetProjectMedia)
	a.mux.HandleFunc("POST /api/projects/{slug}/claim", a.handleClaimProject)
	a.mux.HandleFunc("POST /api/projects/{slug}/videos", a.handleClaimProject)
	a.mux.HandleFunc("POST /api/projects/{slug}/token", a.handleAttachProjectToken)
	a.mux.HandleFunc("GET /api/media/stream", a.media.HandleStreamProxy)
	a.mux.HandleFunc("HEAD /api/media/stream", a.media.HandleStreamProxy)
	a.mux.HandleFunc("POST /api/projects/{slug}/verdict", a.handleVerdict)
	a.mux.HandleFunc("GET /api/projects/{slug}/comments", a.handleListComments)
	a.mux.HandleFunc("POST /api/projects/{slug}/comments", a.handleCreateComment)
	a.mux.HandleFunc("GET /api/projects/{slug}/messages", a.handleListComments)
	a.mux.HandleFunc("POST /api/projects/{slug}/messages", a.handleCreateComment)
	a.mux.HandleFunc("POST /api/comments/{id}/like", a.handleToggleCommentLike)
	a.mux.HandleFunc("POST /api/engagement", a.handleEngagement)
	a.mux.HandleFunc("GET /api/profile", a.handleGetProfile)
	a.mux.HandleFunc("PATCH /api/profile", a.handleUpdateProfile)
	a.mux.HandleFunc("GET /api/visitors", a.handleGetVisitors)
	a.mux.HandleFunc("POST /api/visitors/ping", a.handlePingVisitors)
	a.mux.HandleFunc("POST /api/admin/judgements", a.handleUploadJudgements)
	a.mux.HandleFunc("POST /api/admin/sync", a.handleAdminSync)
}

func getUserID(r *http.Request) string {
	if id := strings.TrimSpace(r.Header.Get("X-User-Id")); id != "" {
		return id
	}
	if id := strings.TrimSpace(r.URL.Query().Get("userId")); id != "" {
		return id
	}
	return "guest-viewer"
}

func getUserHandle(r *http.Request) string {
	if encoded := strings.TrimSpace(r.Header.Get("X-User-Handle-Uri")); encoded != "" {
		if decoded, err := url.PathUnescape(encoded); err == nil && strings.TrimSpace(decoded) != "" {
			return strings.TrimSpace(decoded)
		}
	}
	return strings.TrimSpace(r.Header.Get("X-User-Handle"))
}

func (a *API) handleHealth(w http.ResponseWriter, r *http.Request) {
	count, _ := a.store.CountProjects(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"status":        "ok",
		"service":       "nearstarter-api",
		"runtime":       "go-cloudflare",
		"projectsCount": count,
		"judgeId":       judge.CanonicalJudgeID,
		"timestamp":     time.Now().UTC().Format(time.RFC3339),
	})
}

func (a *API) handleTracks(w http.ResponseWriter, r *http.Request) {
	stats, err := a.store.GetTrackStats(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"tracks":             rubric.Tracks,
		"stats":              stats,
		"grandPrizeCriteria": rubric.GrandPrizeCriteria,
		"prizePoolUsd":       250000,
	})
}

func (a *API) handleRubric(w http.ResponseWriter, r *http.Request) {
	trackSlug := r.URL.Query().Get("track")
	if trackSlug != "" {
		writeJSON(w, http.StatusOK, map[string]any{
			"track":              rubric.GetTrack(trackSlug),
			"grandPrizeCriteria": rubric.GrandPrizeCriteria,
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"grandPrizeCriteria": rubric.GrandPrizeCriteria,
		"tracks":             rubric.Tracks,
	})
}

// handleFeed serves the TikTok-style AI Judge feed for FYP, Community (human-only), and NEAR Projects tabs.
// Each returned project includes its pre-saved AI Judge verdict and resolved media.
func (a *API) handleFeed(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	userID := getUserID(r)
	q := r.URL.Query()

	mode := q.Get("mode")
	if mode == "" {
		mode = "fyp"
	}
	trackSlug := q.Get("track")
	if trackSlug == "all" {
		trackSlug = ""
	}
	sessionSeed := q.Get("seed")
	if sessionSeed == "" {
		sessionSeed = strconv.FormatInt(time.Now().UTC().UnixNano(), 36)
	}
	limit := parseIntParam(q.Get("limit"), 8, 1, 20)
	offset := parseIntParam(q.Get("offset"), 0, 0, 10000)
	pinSlug := strings.TrimSpace(q.Get("pin"))

	if mode == "near-projects" {
		a.handleListNearProjects(w, r)
		return
	}

	if mode == "community" || mode == "leading" {
		sortBy := q.Get("sort")
		if sortBy == "" {
			sortBy = "community"
		}
		entries, totalRanked, err := a.store.GetLeaderboard(ctx, sortBy, trackSlug, userID, limit, offset)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		ranked := make([]store.Project, len(entries))
		var wg sync.WaitGroup
		for i := range entries {
			ranked[i] = entries[i].Project
			ranked[i].FYPReason = "Community #" + strconv.Itoa(entries[i].Rank)
			wg.Add(1)
			go func(idx int) {
				defer wg.Done()
				mCtx, cancel := context.WithTimeout(ctx, 3500*time.Millisecond)
				defer cancel()
				ranked[idx].Media = a.media.ResolveOrCached(mCtx, &ranked[idx])
			}(i)
		}
		wg.Wait()
		a.store.HydrateUpdatesCount(ctx, ranked)

		totalProjects, _ := a.store.CountProjects(ctx)
		writeJSON(w, http.StatusOK, map[string]any{
			"items":         ranked,
			"mode":          mode,
			"track":         trackSlug,
			"totalProjects": totalProjects,
			"totalRanked":   totalRanked,
			"hasMore":       offset+len(ranked) < totalRanked,
		})
		return
	}

	exclude := make(map[string]bool)
	if rawEx := strings.TrimSpace(q.Get("exclude")); rawEx != "" {
		for _, id := range strings.Split(rawEx, ",") {
			id = strings.TrimSpace(id)
			if id != "" {
				exclude[id] = true
			}
		}
	}

	candidates, err := a.store.ListCandidateProjects(ctx, trackSlug, userID, sessionSeed, 380)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	// Ensure pinned project is in candidates even if outside top window
	if pinSlug != "" {
		found := false
		for _, c := range candidates {
			if c.Slug == pinSlug || c.ID == pinSlug {
				found = true
				break
			}
		}
		if !found {
			if pinned, err := a.store.GetProjectBySlug(ctx, pinSlug, userID); err == nil && pinned != nil {
				candidates = append([]store.Project{*pinned}, candidates...)
			}
		}
	}

	signals, _ := a.store.GetUserSignalSummary(ctx, userID)
	ranked := fyp.Rank(candidates, signals, fyp.RankOptions{
		UserID:       userID,
		SessionSeed:  sessionSeed,
		Mode:         mode,
		TrackSlug:    trackSlug,
		Limit:        limit,
		ExcludeIDs:   exclude,
		PinProjectID: pinSlug,
	})

	// Concurrently hydrate ONLY pre-saved AI verdicts AND playable X video/iframe media
	var wg sync.WaitGroup
	for i := range ranked {
		wg.Add(2)
		go func(idx int) {
			defer wg.Done()
			if j := a.judge.GetUploadedOnly(ctx, &ranked[idx]); j != nil {
				ranked[idx].AIJudgement = j
				score := j.OverallScore
				ranked[idx].AIScore = &score
			}
		}(i)
		go func(idx int) {
			defer wg.Done()
			mCtx, cancel := context.WithTimeout(ctx, 3500*time.Millisecond)
			defer cancel()
			ranked[idx].Media = a.media.ResolveOrCached(mCtx, &ranked[idx])
		}(i)
	}
	wg.Wait()
	a.store.HydrateUpdatesCount(ctx, ranked)

	totalProjects, _ := a.store.CountProjects(ctx)
	writeJSON(w, http.StatusOK, map[string]any{
		"items":         ranked,
		"mode":          mode,
		"track":         trackSlug,
		"totalProjects": totalProjects,
		"hasMore":       len(ranked) >= limit,
	})
}

// handleLeading serves the "Leading" leaderboard tab alongside the AI Judge FYP.
// Uses strictly pre-uploaded AI judgements stored in D1 (never judges on the server).
func (a *API) handleLeading(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	userID := getUserID(r)
	q := r.URL.Query()

	sortBy := q.Get("sort")
	if sortBy == "" {
		sortBy = "composite"
	}
	trackSlug := q.Get("track")
	limit := parseIntParam(q.Get("limit"), 25, 1, 100)
	offset := parseIntParam(q.Get("offset"), 0, 0, 10000)

	entries, total, err := a.store.GetLeaderboard(ctx, sortBy, trackSlug, userID, limit, offset)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"entries": entries,
		"total":   total,
		"sort":    sortBy,
		"track":   trackSlug,
	})
}

func (a *API) handleSearch(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	track := strings.TrimSpace(r.URL.Query().Get("track"))
	limit := parseIntParam(r.URL.Query().Get("limit"), 20, 1, 50)
	offset := parseIntParam(r.URL.Query().Get("offset"), 0, 0, 5000)

	items, total, err := a.store.SearchProjects(r.Context(), q, track, limit, offset)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items": items,
		"total": total,
		"query": q,
	})
}

func (a *API) handleGetProject(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	slug := r.PathValue("slug")
	userID := getUserID(r)

	p, err := a.store.GetProjectBySlug(ctx, slug, userID)
	if errors.Is(err, store.ErrNotFound) {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		if p.AIJudgement == nil {
			if j := a.judge.GetUploadedOnly(ctx, p); j != nil {
				p.AIJudgement = j
				score := j.OverallScore
				p.AIScore = &score
			}
		}
	}()
	go func() {
		defer wg.Done()
		mCtx, cancel := context.WithTimeout(ctx, 4*time.Second)
		defer cancel()
		p.Media = a.media.ResolveOrCached(mCtx, p)
	}()
	wg.Wait()
	one := []store.Project{*p}
	a.store.HydrateUpdatesCount(ctx, one)
	p.UpdatesCount = one[0].UpdatesCount

	writeJSON(w, http.StatusOK, map[string]any{
		"project": p,
		"track":   rubric.GetTrack(p.PrimaryTrack),
	})
}

func (a *API) handleGetProjectMedia(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	slug := r.PathValue("slug")
	p, err := a.store.GetProjectBySlug(ctx, slug, getUserID(r))
	if errors.Is(err, store.ErrNotFound) {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	mCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	media := a.media.ResolveOrCached(mCtx, p)
	writeJSON(w, http.StatusOK, map[string]any{
		"media": media,
	})
}

func (a *API) handleVerdict(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	slug := r.PathValue("slug")
	userID := getUserID(r)

	p, err := a.store.GetProjectBySlug(ctx, slug, userID)
	if errors.Is(err, store.ErrNotFound) {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	var req struct {
		Verdict   string `json:"verdict"`   // "correct" | "incorrect"
		Direction string `json:"direction"` // "" | "higher" | "lower"
		Reason    string `json:"reason"`
		Handle    string `json:"handle"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if req.Verdict != "correct" && req.Verdict != "incorrect" {
		writeErr(w, http.StatusBadRequest, "verdict must be 'correct' or 'incorrect'")
		return
	}
	dir := strings.TrimSpace(strings.ToLower(req.Direction))
	if dir != "" && dir != "higher" && dir != "lower" {
		writeErr(w, http.StatusBadRequest, "direction must be '', 'higher', or 'lower'")
		return
	}
	if req.Verdict == "correct" {
		dir = ""
	}
	handle := req.Handle
	if handle == "" {
		handle = getUserHandle(r)
	}

	correctCount, incorrectCount, tooLowCount, tooHighCount, xpDelta, err := a.store.UpsertHumanVerdict(ctx, store.HumanVerdict{
		ProjectID:  p.ID,
		UserID:     userID,
		UserHandle: handle,
		Verdict:    req.Verdict,
		Direction:  dir,
		Reason:     strings.TrimSpace(req.Reason),
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	evType := "verdict_correct"
	if req.Verdict == "incorrect" {
		evType = "verdict_incorrect"
	}
	_ = a.store.RecordEngagement(ctx, store.EngagementEvent{
		UserID:    userID,
		ProjectID: p.ID,
		EventType: evType,
		TrackSlug: p.PrimaryTrack,
	})

	profile, _ := a.store.GetOrCreateUserProfile(ctx, userID, handle)
	writeJSON(w, http.StatusOK, map[string]any{
		"projectId":            p.ID,
		"slug":                 p.Slug,
		"userVerdict":          req.Verdict,
		"userVerdictDirection": dir,
		"humanCorrectCount":    correctCount,
		"humanIncorrectCount":  incorrectCount,
		"humanTooLowCount":     tooLowCount,
		"humanTooHighCount":    tooHighCount,
		"xpDelta":              xpDelta,
		"profile":              profile,
	})
}

func (a *API) handleListComments(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	slug := r.PathValue("slug")
	userID := getUserID(r)

	p, err := a.store.GetProjectBySlug(ctx, slug, userID)
	if errors.Is(err, store.ErrNotFound) {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	sortBy := r.URL.Query().Get("sort")
	limit := parseIntParam(r.URL.Query().Get("limit"), 30, 1, 100)
	offset := parseIntParam(r.URL.Query().Get("offset"), 0, 0, 5000)

	comments, total, err := a.store.ListComments(ctx, p.ID, userID, sortBy, limit, offset)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"comments": comments,
		"total":    total,
	})
}

func (a *API) handleCreateComment(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	slug := r.PathValue("slug")
	userID := getUserID(r)

	p, err := a.store.GetProjectBySlug(ctx, slug, userID)
	if errors.Is(err, store.ErrNotFound) {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	var req struct {
		Body     string `json:"body"`
		ParentID string `json:"parentId"`
		Handle   string `json:"handle"`
		Color    string `json:"color"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json body")
		return
	}
	body := strings.TrimSpace(req.Body)
	if n := utf8.RuneCountInString(body); n < 1 || n > 600 {
		writeErr(w, http.StatusBadRequest, "message must be between 1 and 600 characters")
		return
	}
	handle := strings.TrimSpace(req.Handle)
	if handle == "" {
		handle = getUserHandle(r)
	}
	if prof, err := a.store.GetOrCreateUserProfile(ctx, userID, handle); err == nil && prof != nil {
		if handle == "" {
			handle = prof.Handle
		}
		if req.Color == "" {
			req.Color = prof.AvatarColor
		}
	}

	c, err := a.store.CreateComment(ctx, p.ID, strings.TrimSpace(req.ParentID), userID, handle, req.Color, body)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	_ = a.store.RecordEngagement(ctx, store.EngagementEvent{
		UserID:    userID,
		ProjectID: p.ID,
		EventType: "comment",
		TrackSlug: p.PrimaryTrack,
	})

	writeJSON(w, http.StatusCreated, map[string]any{
		"comment": c,
		"xpDelta": 10,
	})
}

func (a *API) handleToggleCommentLike(w http.ResponseWriter, r *http.Request) {
	commentID := r.PathValue("id")
	userID := getUserID(r)
	liked, count, err := a.store.ToggleCommentLike(r.Context(), commentID, userID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"commentId":  commentID,
		"likedByMe":  liked,
		"likesCount": count,
	})
}

func (a *API) handleEngagement(w http.ResponseWriter, r *http.Request) {
	userID := getUserID(r)
	var req struct {
		ProjectID string `json:"projectId"`
		EventType string `json:"eventType"`
		WatchMS   int64  `json:"watchMs"`
		TrackSlug string `json:"trackSlug"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	if req.ProjectID == "" || req.EventType == "" {
		writeErr(w, http.StatusBadRequest, "projectId and eventType required")
		return
	}
	_ = a.store.RecordEngagement(r.Context(), store.EngagementEvent{
		UserID:    userID,
		ProjectID: req.ProjectID,
		EventType: req.EventType,
		WatchMS:   req.WatchMS,
		TrackSlug: req.TrackSlug,
	})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *API) handleGetProfile(w http.ResponseWriter, r *http.Request) {
	userID := getUserID(r)
	profile, err := a.store.GetOrCreateUserProfile(r.Context(), userID, getUserHandle(r))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	activity, _ := a.store.GetUserActivity(r.Context(), userID, 25)
	var owned []store.Project
	if profile.XHandle != "" {
		owned, _ = a.store.AutoLinkProjectsByXHandle(r.Context(), userID, profile.XHandle)
	} else {
		owned, _ = a.store.ListOwnedProjects(r.Context(), userID, 25)
	}
	signals, _ := a.store.GetUserSignalSummary(r.Context(), userID)

	writeJSON(w, http.StatusOK, map[string]any{
		"profile":       profile,
		"votedProjects": activity,
		"ownedProjects": owned,
		"trackAffinity": signals.TrackAffinity,
	})
}

func (a *API) handleUpdateProfile(w http.ResponseWriter, r *http.Request) {
	userID := getUserID(r)
	var req struct {
		Handle      string `json:"handle"`
		AvatarColor string `json:"avatarColor"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	profile, err := a.store.UpdateUserHandle(r.Context(), userID, req.Handle, req.AvatarColor)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": profile})
}

func (a *API) handleGetVisitors(w http.ResponseWriter, r *http.Request) {
	stats, err := a.store.GetVisitorStats(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, stats)
}

func (a *API) handlePingVisitors(w http.ResponseWriter, r *http.Request) {
	visitorID := getUserID(r)
	if visitorID == "guest-viewer" {
		ip := strings.TrimSpace(r.Header.Get("CF-Connecting-IP"))
		if ip == "" {
			ip = strings.TrimSpace(r.Header.Get("X-Forwarded-For"))
		}
		if ip == "" {
			ip = r.RemoteAddr
		}
		ua := r.Header.Get("User-Agent")
		sum := sha256.Sum256([]byte(ip + "|" + ua))
		visitorID = "anon_" + hex.EncodeToString(sum[:12])
	}
	stats, err := a.store.RecordVisitorPing(r.Context(), visitorID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, stats)
}

// handleUploadJudgements ingests offline-computed AI Judge verdicts uploaded by the organizers.
// Judging is performed offline and uploaded here (or via cmd/upload-judgements), never computed on the server.
func (a *API) handleUploadJudgements(w http.ResponseWriter, r *http.Request) {
	if expected := strings.TrimSpace(a.adminKey); expected != "" {
		provided := strings.TrimSpace(r.Header.Get("X-Admin-Key"))
		if provided == "" {
			auth := strings.TrimSpace(r.Header.Get("Authorization"))
			if strings.HasPrefix(strings.ToLower(auth), "bearer ") {
				provided = strings.TrimSpace(auth[7:])
			}
		}
		if provided != expected {
			writeErr(w, http.StatusUnauthorized, "invalid admin upload key")
			return
		}
	}

	var req struct {
		Judgements []struct {
			Slug string `json:"slug,omitempty"`
			store.AIJudgement
		} `json:"judgements"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 10<<20)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json payload: expected {\"judgements\": [...]}")
		return
	}
	if len(req.Judgements) == 0 {
		writeErr(w, http.StatusBadRequest, "judgements array is empty")
		return
	}

	ctx := r.Context()
	uploaded := 0
	var failed []string
	for _, item := range req.Judgements {
		j := item.AIJudgement
		slug := strings.TrimSpace(item.Slug)
		if j.ProjectID == "" && slug != "" {
			if p, err := a.store.GetProjectBySlug(ctx, slug, ""); err == nil && p != nil {
				j.ProjectID = p.ID
				if j.TrackSlug == "" {
					j.TrackSlug = p.PrimaryTrack
				}
			}
		}
		if j.ProjectID == "" {
			failed = append(failed, slug)
			continue
		}
		if err := a.judge.UploadJudgement(ctx, slug, &j); err != nil {
			failed = append(failed, j.ProjectID)
			continue
		}
		uploaded++
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"uploaded": uploaded,
		"failed":   len(failed),
	})
}

// handleAdminSync pulls the latest page(s) of NEAR Hackathon projects live from loops.house.
func (a *API) handleAdminSync(w http.ResponseWriter, r *http.Request) {
	pages := parseIntParam(r.URL.Query().Get("pages"), 2, 1, 20)
	ctx := r.Context()
	var synced []loops.ProjectDetail
	for p := 1; p <= pages; p++ {
		res, err := a.loops.FetchListPage(ctx, loops.NearEventSlug, p)
		if err != nil {
			continue
		}
		for _, row := range res.Rows {
			if det, err := a.loops.FetchProjectDetail(ctx, row); err == nil && det != nil {
				synced = append(synced, *det)
			}
		}
	}
	n, err := a.store.BulkUpsertProjects(ctx, synced)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"synced": n,
		"pages":  pages,
	})
}

func parseIntParam(raw string, def, minVal, maxVal int) int {
	if raw == "" {
		return def
	}
	v, err := strconv.Atoi(raw)
	if err != nil {
		return def
	}
	if v < minVal {
		return minVal
	}
	if v > maxVal {
		return maxVal
	}
	return v
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]any{"error": msg})
}
