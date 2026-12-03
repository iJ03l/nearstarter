package server

import (
	"context"
	"crypto/ed25519"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/iJ03l/nearstarter/services/api/internal/rubric"
	"github.com/iJ03l/nearstarter/services/api/internal/store"
	"github.com/iJ03l/nearstarter/services/api/internal/xmedia"
)

// verifyNearSignature verifies that the caller holds the Ed25519 private key corresponding to
// their 64-char hex NEAR implicit account ID (which is the hex-encoded 32-byte Ed25519 public key).
// The private key NEVER leaves the user's browser; the server only verifies the signature.
func verifyNearSignature(userID, sigHex, tsStr, action string) error {
	cleanID := strings.ToLower(strings.TrimSpace(userID))
	if len(cleanID) != 64 {
		return fmt.Errorf("a 64-character NEAR implicit account keypair is required — export & save your keys first")
	}
	pubKey, err := hex.DecodeString(cleanID)
	if err != nil || len(pubKey) != ed25519.PublicKeySize {
		return fmt.Errorf("invalid NEAR implicit account public key")
	}
	sigHex = strings.TrimSpace(sigHex)
	if sigHex == "" || strings.TrimSpace(tsStr) == "" {
		return fmt.Errorf("missing Ed25519 keypair signature — please upgrade & export your NEAR keys first")
	}
	ts, err := strconv.ParseInt(strings.TrimSpace(tsStr), 10, 64)
	if err != nil {
		return fmt.Errorf("invalid signature timestamp")
	}
	now := time.Now().UTC().Unix()
	if now-ts > 600 || ts-now > 600 {
		return fmt.Errorf("signature expired — please try again")
	}
	sig, err := hex.DecodeString(sigHex)
	if err != nil || len(sig) != ed25519.SignatureSize {
		return fmt.Errorf("invalid Ed25519 signature encoding")
	}
	msg := fmt.Sprintf("nearstarter:%s:%s:%s", action, cleanID, strings.TrimSpace(tsStr))
	if !ed25519.Verify(ed25519.PublicKey(pubKey), []byte(msg), sig) {
		return fmt.Errorf("Ed25519 signature verification failed — make sure you are using your exported NEAR keypair")
	}
	return nil
}

// resolveOriginalXAuthor finds the X username that posted the original hackathon video/demo.
func (a *API) resolveOriginalXAuthor(ctx context.Context, p *store.Project) (handle string, tweetID string) {
	// 1. Check cached or live media resolution first
	if m := a.media.ResolveOrCached(ctx, p); m != nil {
		tweetID = m.TweetID
		if h := xmedia.NormalizeXHandle(m.AuthorHandle); h != "" {
			return h, tweetID
		}
		if h := xmedia.ExtractXHandleFromURL(m.XURL); h != "" {
			return h, tweetID
		}
	}
	// 2. Fallback: scan project URLs directly
	candidates := append([]string{p.VideoURL, p.DemoURL}, p.Links...)
	for _, raw := range candidates {
		if tid := xmedia.ExtractTweetID(raw); tid != "" && tweetID == "" {
			tweetID = tid
		}
		if h := xmedia.ExtractXHandleFromURL(raw); h != "" {
			return h, tweetID
		}
	}
	return "", tweetID
}

// handleCreateXChallenge creates a short verification code (NEAR-XXXXXX) for proving X ownership.
func (a *API) handleCreateXChallenge(w http.ResponseWriter, r *http.Request) {
	userID := getUserID(r)
	var req struct {
		XHandle string `json:"xHandle"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json body")
		return
	}
	handle := xmedia.NormalizeXHandle(req.XHandle)
	if handle == "" {
		writeErr(w, http.StatusBadRequest, "please enter a valid X username (e.g. @yourhandle)")
		return
	}

	ch, err := a.store.CreateXVerificationChallenge(r.Context(), userID, handle)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	shortAcc := userID
	if len(shortAcc) > 12 {
		shortAcc = shortAcc[:6] + "..." + shortAcc[len(shortAcc)-4:]
	}
	intentText := fmt.Sprintf("Verifying my @nearstarter builder account (%s) — Code: %s", shortAcc, ch.Code)
	writeJSON(w, http.StatusOK, map[string]any{
		"verification": ch,
		"intentText":   intentText,
	})
}

// handleVerifyX resolves a public X post and confirms it was authored by the requested X handle
// and contains the user's verification code.
func (a *API) handleVerifyX(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	userID := getUserID(r)

	var req struct {
		XHandle  string `json:"xHandle"`
		TweetURL string `json:"tweetUrl"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json body")
		return
	}

	handle := xmedia.NormalizeXHandle(req.XHandle)
	if handle == "" {
		handle = xmedia.ExtractXHandleFromURL(req.TweetURL)
	}
	if handle == "" {
		writeErr(w, http.StatusBadRequest, "please provide a valid X username")
		return
	}
	tweetURL := strings.TrimSpace(req.TweetURL)
	if xmedia.ExtractTweetID(tweetURL) == "" {
		writeErr(w, http.StatusBadRequest, "please paste a valid public X post URL (https://x.com/handle/status/...)")
		return
	}

	ch, err := a.store.GetXVerification(ctx, userID, handle)
	if errors.Is(err, store.ErrNotFound) {
		writeErr(w, http.StatusBadRequest, "generate a verification code first for @"+handle)
		return
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	resolved, err := a.media.ResolveTweetURL(ctx, tweetURL)
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	tweetAuthor := xmedia.NormalizeXHandle(resolved.AuthorHandle)
	if tweetAuthor == "" {
		tweetAuthor = xmedia.ExtractXHandleFromURL(resolved.XURL)
	}
	if tweetAuthor == "" || !strings.EqualFold(tweetAuthor, handle) {
		writeErr(w, http.StatusForbidden, fmt.Sprintf("that X post was authored by @%s, not @%s", tweetAuthor, handle))
		return
	}
	if !strings.Contains(strings.ToUpper(resolved.TweetText), strings.ToUpper(ch.Code)) {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("verification code %s was not found in that X post — make sure the post includes %s", ch.Code, ch.Code))
		return
	}

	profile, err := a.store.CompleteXVerification(ctx, userID, handle, tweetURL)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	linked, _ := a.store.AutoLinkProjectsByXHandle(ctx, userID, handle)
	writeJSON(w, http.StatusOK, map[string]any{
		"verified":       true,
		"xHandle":        handle,
		"profile":        profile,
		"linkedProjects": linked,
	})
}

// verifyOrInlineConnectX ensures the user has a verified X handle matching tweetAuthor.
// If they haven't connected X yet, they can include their challenge code directly inside the new X video post
// to connect X and submit in a single step!
func (a *API) verifyOrInlineConnectX(ctx context.Context, userID, requestedHandle string, tweetMedia *store.ProjectMedia, tweetURL string) (string, *store.UserProfile, int, string) {
	profile, err := a.store.GetOrCreateUserProfile(ctx, userID, "")
	if err != nil {
		return "", nil, http.StatusInternalServerError, err.Error()
	}

	tweetAuthor := xmedia.NormalizeXHandle(tweetMedia.AuthorHandle)
	if tweetAuthor == "" {
		tweetAuthor = xmedia.ExtractXHandleFromURL(tweetURL)
	}
	if tweetAuthor == "" {
		return "", nil, http.StatusBadRequest, "could not determine the X author of that video post — use a direct https://x.com/handle/status/... link"
	}

	// Case 1: User already has a verified X handle on their NEAR profile
	if profile.XHandle != "" {
		if !strings.EqualFold(profile.XHandle, tweetAuthor) {
			return "", nil, http.StatusForbidden, fmt.Sprintf("your connected X account is @%s, but the new video post is by @%s", profile.XHandle, tweetAuthor)
		}
		return profile.XHandle, profile, 0, ""
	}

	// Case 2: Inline verification via challenge code in the video tweet text
	targetHandle := xmedia.NormalizeXHandle(requestedHandle)
	if targetHandle == "" {
		targetHandle = tweetAuthor
	}
	if !strings.EqualFold(targetHandle, tweetAuthor) {
		return "", nil, http.StatusForbidden, fmt.Sprintf("that video post is by @%s, not @%s", tweetAuthor, targetHandle)
	}

	ch, err := a.store.GetXVerification(ctx, userID, tweetAuthor)
	if err == nil && ch != nil && ch.Code != "" && strings.Contains(strings.ToUpper(tweetMedia.TweetText), strings.ToUpper(ch.Code)) {
		updated, err := a.store.CompleteXVerification(ctx, userID, tweetAuthor, tweetURL)
		if err != nil {
			return "", nil, http.StatusInternalServerError, err.Error()
		}
		_, _ = a.store.AutoLinkProjectsByXHandle(ctx, userID, tweetAuthor)
		return tweetAuthor, updated, 0, ""
	}

	return "", nil, http.StatusForbidden, fmt.Sprintf("connect and verify @%s on X first (or include your NEAR verification code in the X video post)", tweetAuthor)
}

// handleClaimProject lets a builder claim an existing hackathon video by proving X ownership
// (matching the original video's X author) and posting a new X video update for the "NEAR Projects" tab.
func (a *API) handleClaimProject(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	slug := r.PathValue("slug")
	userID := getUserID(r)

	if err := verifyNearSignature(userID, r.Header.Get("X-Near-Signature"), r.Header.Get("X-Near-Timestamp"), "claim"); err != nil {
		writeErr(w, http.StatusUnauthorized, err.Error())
		return
	}

	var req struct {
		XHandle      string `json:"xHandle"`
		NewVideoURL  string `json:"newVideoUrl"`
		UpdatePitch  string `json:"updatePitch"`
		KeysExported bool   `json:"keysExported"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if !req.KeysExported {
		writeErr(w, http.StatusBadRequest, "please export and save your NEAR keypair backup before claiming — keys are not stored on our server")
		return
	}
	newVideoURL := strings.TrimSpace(req.NewVideoURL)
	newTweetID := xmedia.ExtractTweetID(newVideoURL)
	if newTweetID == "" {
		writeErr(w, http.StatusBadRequest, "please paste a valid new X video link (https://x.com/handle/status/...)")
		return
	}

	original, err := a.store.GetProjectBySlug(ctx, slug, userID)
	if errors.Is(err, store.ErrNotFound) {
		writeErr(w, http.StatusNotFound, "hackathon project not found")
		return
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	// If already claimed by someone else, reject
	if original.OwnerUserID != "" && !strings.EqualFold(original.OwnerUserID, userID) {
		writeErr(w, http.StatusConflict, fmt.Sprintf("this video has already been claimed by @%s", original.OwnerXHandle))
		return
	}

	// Resolve the new X video post
	newMedia, err := a.media.ResolveTweetURL(ctx, newVideoURL)
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}

	// Verify X ownership (either already connected or inline via code in new video post)
	verifiedHandle, profile, errStatus, errMsg := a.verifyOrInlineConnectX(ctx, userID, req.XHandle, newMedia, newVideoURL)
	if errStatus != 0 {
		writeErr(w, errStatus, errMsg)
		return
	}

	// Verify original hackathon video author matches the connected X account
	origAuthor, origTweetID := a.resolveOriginalXAuthor(ctx, original)
	if origAuthor != "" && !strings.EqualFold(origAuthor, verifiedHandle) {
		writeErr(w, http.StatusForbidden, fmt.Sprintf("this video was posted by @%s on X — connect @%s to claim it", origAuthor, origAuthor))
		return
	}
	if origTweetID != "" && origTweetID == newTweetID {
		writeErr(w, http.StatusBadRequest, "please post a NEW X video link (different from your original hackathon post) to publish into NEAR Projects")
		return
	}

	created, err := a.store.ClaimProjectAndCreateUpdate(ctx, original, userID, verifiedHandle, newVideoURL, req.UpdatePitch, newMedia)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	// Refresh profile after +50 XP
	if refreshed, err := a.store.GetOrCreateUserProfile(ctx, userID, ""); err == nil && refreshed != nil {
		profile = refreshed
	}

	writeJSON(w, http.StatusCreated, map[string]any{
		"claimed":         true,
		"originalSlug":    original.Slug,
		"nearProject":     created,
		"ownerXHandle":    verifiedHandle,
		"profile":         profile,
	})
}

// handleCreateNearProject lets any non-hackathon builder launch a new NEAR project into the "NEAR Projects" tab.
func (a *API) handleCreateNearProject(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	userID := getUserID(r)

	if err := verifyNearSignature(userID, r.Header.Get("X-Near-Signature"), r.Header.Get("X-Near-Timestamp"), "create"); err != nil {
		writeErr(w, http.StatusUnauthorized, err.Error())
		return
	}

	var req struct {
		Name         string `json:"name"`
		Tagline      string `json:"tagline"`
		Description  string `json:"description"`
		TrackSlug    string `json:"trackSlug"`
		Ecosystem    string `json:"ecosystem"` // "near" | "outside"
		VideoURL     string `json:"videoUrl"`
		RepoURL      string `json:"repoUrl"`
		DemoURL      string `json:"demoUrl"`
		XHandle      string `json:"xHandle"`
		KeysExported bool   `json:"keysExported"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if !req.KeysExported {
		writeErr(w, http.StatusBadRequest, "please export and save your NEAR keypair backup first — keys are not stored on our server")
		return
	}

	name := strings.TrimSpace(req.Name)
	if len(name) < 2 || len(name) > 80 {
		writeErr(w, http.StatusBadRequest, "project name must be between 2 and 80 characters")
		return
	}
	videoURL := strings.TrimSpace(req.VideoURL)
	if xmedia.ExtractTweetID(videoURL) == "" {
		writeErr(w, http.StatusBadRequest, "please paste a valid X video post URL (https://x.com/handle/status/...)")
		return
	}

	media, err := a.media.ResolveTweetURL(ctx, videoURL)
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}

	verifiedHandle, profile, errStatus, errMsg := a.verifyOrInlineConnectX(ctx, userID, req.XHandle, media, videoURL)
	if errStatus != 0 {
		writeErr(w, errStatus, errMsg)
		return
	}

	track := rubric.GetTrack(req.TrackSlug)
	desc := strings.TrimSpace(req.Description)
	tagline := strings.TrimSpace(req.Tagline)
	if desc == "" {
		desc = tagline
	}
	if desc == "" && media != nil {
		desc = strings.TrimSpace(media.TweetText)
	}
	if tagline == "" && len(desc) > 0 {
		tagline = desc
		if len(tagline) > 140 {
			tagline = tagline[:140] + "..."
		}
	}

	demoURL := strings.TrimSpace(req.DemoURL)
	if demoURL == "" {
		demoURL = videoURL
	}

	eventName := "NEAR PROJECTS"
	if strings.EqualFold(strings.TrimSpace(req.Ecosystem), "outside") {
		eventName = "OUTSIDE NEAR"
	}

	proj := &store.Project{
		Name:         name,
		Tagline:      tagline,
		Pitch:        desc,
		Description:  desc,
		RepoURL:      strings.TrimSpace(req.RepoURL),
		DemoURL:      demoURL,
		VideoURL:     videoURL,
		PrimaryTrack: track.Slug,
		Tracks:       []string{track.Slug},
		EventName:    eventName,
		OwnerUserID:  userID,
		OwnerXHandle: verifiedHandle,
	}

	created, err := a.store.CreateNearProject(ctx, proj, media)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	if refreshed, err := a.store.GetOrCreateUserProfile(ctx, userID, ""); err == nil && refreshed != nil {
		profile = refreshed
	}
	linked, _ := a.store.ListOwnedProjects(ctx, userID, 50)

	writeJSON(w, http.StatusCreated, map[string]any{
		"project":        created,
		"profile":        profile,
		"linkedProjects": linked,
	})
}

// handleListNearProjects serves the "NEAR Projects" tab (claimed hackathon updates + new non-hackathon NEAR projects).
func (a *API) handleListNearProjects(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	userID := getUserID(r)
	q := r.URL.Query()
	trackSlug := q.Get("track")
	if trackSlug == "all" {
		trackSlug = ""
	}
	limit := parseIntParam(q.Get("limit"), 10, 1, 30)
	offset := parseIntParam(q.Get("offset"), 0, 0, 10000)

	items, total, err := a.store.ListNearProjects(ctx, trackSlug, userID, limit, offset)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	var wg sync.WaitGroup
	for i := range items {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			mCtx, cancel := context.WithTimeout(ctx, 3500*time.Millisecond)
			defer cancel()
			items[idx].Media = a.media.ResolveOrCached(mCtx, &items[idx])
		}(i)
	}
	wg.Wait()
	a.store.HydrateUpdatesCount(ctx, items)

	writeJSON(w, http.StatusOK, map[string]any{
		"items":         items,
		"mode":          "near-projects",
		"track":         trackSlug,
		"totalProjects": total,
		"hasMore":       offset+len(items) < total,
	})
}

// handleAttachProjectToken links a live nearly.trade token contract to an owned project.
func (a *API) handleAttachProjectToken(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	slug := r.PathValue("slug")
	userID := getUserID(r)

	if err := verifyNearSignature(userID, r.Header.Get("X-Near-Signature"), r.Header.Get("X-Near-Timestamp"), "token"); err != nil {
		writeErr(w, http.StatusUnauthorized, err.Error())
		return
	}

	var req struct {
		TokenAccount  string `json:"tokenAccount"`
		TokenSymbol   string `json:"tokenSymbol"`
		TokenPoolID   string `json:"tokenPoolId"`
		TokenLaunchID int64  `json:"tokenLaunchId"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json body")
		return
	}
	tokenAcc := strings.ToLower(strings.TrimSpace(req.TokenAccount))
	if tokenAcc == "" || len(tokenAcc) > 64 || !strings.Contains(tokenAcc, ".") {
		writeErr(w, http.StatusBadRequest, "valid NEAR token account is required (e.g. ticker.nearlytrade.near)")
		return
	}
	symbol := strings.ToUpper(strings.TrimSpace(req.TokenSymbol))
	if symbol == "" {
		symbol = strings.ToUpper(strings.Split(tokenAcc, ".")[0])
	}

	proj, err := a.store.GetProjectBySlug(ctx, slug, userID)
	if errors.Is(err, store.ErrNotFound) {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if proj.OwnerUserID == "" || !strings.EqualFold(proj.OwnerUserID, userID) {
		writeErr(w, http.StatusForbidden, "only the verified owner of this project can link its token")
		return
	}

	updated, err := a.store.AttachProjectToken(ctx, proj, userID, tokenAcc, symbol, req.TokenPoolID, req.TokenLaunchID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	profile, _ := a.store.GetOrCreateUserProfile(ctx, userID, "")
	writeJSON(w, http.StatusOK, map[string]any{
		"project": updated,
		"profile": profile,
	})
}

