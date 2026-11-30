package store

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/iJ03l/nearstarter/services/api/internal/loops"
)

var reSlugNonAlnum = regexp.MustCompile(`[^a-z0-9]+`)

func slugify(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	s = reSlugNonAlnum.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if len(s) > 48 {
		s = strings.Trim(s[:48], "-")
	}
	if s == "" {
		s = "near-project"
	}
	return s
}

func randomCodeHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return strings.ToUpper(hex.EncodeToString(b))
}

// CreateXVerificationChallenge creates or refreshes a short verification code (e.g. NEAR-7F3A9C)
// for a (userID, xHandle) pair so the user can prove ownership of their X handle without X API keys.
func (s *SQLiteStore) CreateXVerificationChallenge(ctx context.Context, userID, xHandle string) (*XVerification, error) {
	xHandle = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(xHandle), "@"))
	if userID == "" || xHandle == "" {
		return nil, fmt.Errorf("userId and xHandle are required")
	}
	now := time.Now().UTC().Format(time.RFC3339)

	// Reuse existing pending code if one already exists for this (userID, xHandle)
	if existing, err := s.GetXVerification(ctx, userID, xHandle); err == nil && existing != nil && existing.Code != "" {
		return existing, nil
	}

	code := "NEAR-" + randomCodeHex(3)
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO x_verifications (user_id, x_handle, code, status, tweet_url, created_at, verified_at)
		VALUES (?, ?, ?, 'pending', '', ?, '')
		ON CONFLICT(user_id, x_handle) DO UPDATE SET
			code = excluded.code,
			status = 'pending',
			created_at = excluded.created_at
	`, userID, xHandle, code, now)
	if err != nil {
		return nil, err
	}
	return &XVerification{
		UserID:    userID,
		XHandle:   xHandle,
		Code:      code,
		Status:    "pending",
		CreatedAt: now,
	}, nil
}

func (s *SQLiteStore) GetXVerification(ctx context.Context, userID, xHandle string) (*XVerification, error) {
	xHandle = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(xHandle), "@"))
	var v XVerification
	err := s.db.QueryRowContext(ctx, `
		SELECT user_id, x_handle, code, status, tweet_url, created_at, verified_at
		FROM x_verifications
		WHERE user_id = ? AND x_handle = ?
	`, userID, xHandle).Scan(&v.UserID, &v.XHandle, &v.Code, &v.Status, &v.TweetURL, &v.CreatedAt, &v.VerifiedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &v, nil
}

// CompleteXVerification marks an X handle as verified for userID and links it on user_profiles.
func (s *SQLiteStore) CompleteXVerification(ctx context.Context, userID, xHandle, tweetURL string) (*UserProfile, error) {
	xHandle = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(xHandle), "@"))
	now := time.Now().UTC().Format(time.RFC3339)

	_, _ = s.GetOrCreateUserProfile(ctx, userID, "")

	_, err := s.db.ExecContext(ctx, `
		INSERT INTO x_verifications (user_id, x_handle, code, status, tweet_url, created_at, verified_at)
		VALUES (?, ?, 'VERIFIED', 'verified', ?, ?, ?)
		ON CONFLICT(user_id, x_handle) DO UPDATE SET
			status = 'verified',
			tweet_url = excluded.tweet_url,
			verified_at = excluded.verified_at
	`, userID, xHandle, tweetURL, now, now)
	if err != nil {
		return nil, err
	}

	_, err = s.db.ExecContext(ctx, `
		UPDATE user_profiles
		SET x_handle = ?, x_verified_at = ?, x_verification_tweet_url = ?, xp = xp + 25
		WHERE user_id = ?
	`, xHandle, now, tweetURL, userID)
	if err != nil {
		return nil, err
	}

	return s.GetOrCreateUserProfile(ctx, userID, "")
}

// AutoLinkProjectsByXHandle automatically claims and links all unclaimed hackathon projects
// posted by xHandle (matched via cached project_media.author_handle or X status URLs) to userID.
func (s *SQLiteStore) AutoLinkProjectsByXHandle(ctx context.Context, userID, xHandle string) ([]Project, error) {
	xHandle = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(xHandle), "@"))
	if userID == "" || xHandle == "" {
		return []Project{}, nil
	}
	now := time.Now().UTC().Format(time.RFC3339)
	xPattern := "%x.com/" + xHandle + "/status/%"
	twPattern := "%twitter.com/" + xHandle + "/status/%"

	_, err := s.db.ExecContext(ctx, `
		UPDATE projects
		SET owner_user_id = ?, owner_x_handle = ?, claimed_at = ?
		WHERE owner_user_id = ''
		  AND (
			id IN (
				SELECT project_id FROM project_media
				WHERE lower(ltrim(author_handle, '@')) = ?
			)
			OR lower(video_url) LIKE ?
			OR lower(demo_url) LIKE ?
			OR lower(links_json) LIKE ?
			OR lower(video_url) LIKE ?
			OR lower(demo_url) LIKE ?
			OR lower(links_json) LIKE ?
		  )
	`, userID, xHandle, now, xHandle, xPattern, xPattern, xPattern, twPattern, twPattern, twPattern)
	if err != nil {
		return nil, err
	}
	return s.ListOwnedProjects(ctx, userID, 50)
}

// ClaimProjectAndCreateUpdate records verified builder ownership on the original hackathon project
// and publishes their new X video update into the "NEAR Projects" tab (event_slug = 'near-projects').
func (s *SQLiteStore) ClaimProjectAndCreateUpdate(
	ctx context.Context,
	original *Project,
	userID, xHandle, newVideoURL, updatePitch string,
	media *ProjectMedia,
) (*Project, error) {
	now := time.Now().UTC().Format(time.RFC3339)
	xHandle = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(xHandle), "@"))

	// 1. Mark original project as claimed by this verified builder (preserving original claimed_at on subsequent videos)
	_, err := s.db.ExecContext(ctx, `
		UPDATE projects
		SET owner_user_id = ?, owner_x_handle = ?,
			claimed_at = CASE WHEN claimed_at != '' THEN claimed_at ELSE ? END
		WHERE id = ?
	`, userID, xHandle, now, original.ID)
	if err != nil {
		return nil, err
	}

	// 2. Create a new playable NEAR Projects entry with the builder's new X video
	// (keeps all previous videos intact so builders can post unlimited X video updates!)
	rootParentSlug := original.Slug
	if original.ParentProjectSlug != "" {
		rootParentSlug = original.ParentProjectSlug
	}
	newIDStr := newID("np")
	shortRand := strings.ToLower(randomCodeHex(2))
	newSlug := slugify(rootParentSlug) + "-" + shortRand

	desc := strings.TrimSpace(updatePitch)
	if desc == "" && media != nil && strings.TrimSpace(media.TweetText) != "" {
		desc = strings.TrimSpace(media.TweetText)
	}
	if desc == "" {
		desc = original.Description
	}
	tagline := strings.TrimSpace(updatePitch)
	if tagline == "" {
		tagline = original.Tagline
	}
	if tagline == "" && len(desc) > 0 {
		tagline = desc
		if len(tagline) > 140 {
			tagline = tagline[:140] + "..."
		}
	}

	team := original.Team
	if len(team) == 0 {
		team = []loops.TeamMember{{ID: userID, Name: "@" + xHandle, Role: "Builder", IsOwner: true}}
	}
	tracks := original.Tracks
	if len(tracks) == 0 {
		tracks = []string{original.PrimaryTrack}
	}

	var aiScoreVal any
	if original.AIScore != nil {
		aiScoreVal = *original.AIScore
	}

	eventName := "NEAR PROJECTS"
	if original.EventName == "OUTSIDE NEAR" {
		eventName = "OUTSIDE NEAR"
	}

	_, err = s.db.ExecContext(ctx, `
		INSERT INTO projects (
			id, slug, name, tagline, pitch, description, logo_url, screenshot_urls_json,
			repo_url, demo_url, video_url, links_json, team_json, won_bounties_json,
			primary_track, tracks_json, event_slug, event_name, loops_url, is_winner,
			enriched, submitted_at, synced_at, ai_score,
			owner_user_id, owner_x_handle, claimed_at, parent_project_slug,
			token_account, token_launch_id, token_pool_id, token_symbol
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'near-projects', ?, ?, 0, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`,
		newIDStr, newSlug, original.Name, tagline, desc, desc, original.LogoURL,
		marshalOr(original.ScreenshotURLs, "[]"),
		original.RepoURL, newVideoURL, newVideoURL,
		marshalOr([]string{newVideoURL}, "[]"),
		marshalOr(team, "[]"),
		marshalOr(original.WonBounties, "[]"),
		original.PrimaryTrack,
		marshalOr(tracks, `["open-innovation"]`),
		eventName,
		original.LoopsURL,
		now, now, aiScoreVal,
		userID, xHandle, now, rootParentSlug,
		original.TokenAccount, original.TokenLaunchID, original.TokenPoolID, original.TokenSymbol,
	)
	if err != nil {
		return nil, err
	}

	if media != nil {
		cp := *media
		cp.ProjectID = newIDStr
		_ = s.SaveProjectMedia(ctx, &cp)
	}

	// Reward builder XP
	_, _ = s.GetOrCreateUserProfile(ctx, userID, "")
	_, _ = s.db.ExecContext(ctx, `UPDATE user_profiles SET xp = xp + 50 WHERE user_id = ?`, userID)

	created, err := s.GetProjectByID(ctx, newIDStr, userID)
	if err != nil {
		return nil, err
	}
	if media != nil {
		cp := *media
		cp.ProjectID = newIDStr
		created.Media = &cp
	}
	return created, nil
}

// CreateNearProject publishes a brand-new non-hackathon NEAR project directly into the "NEAR Projects" tab.
func (s *SQLiteStore) CreateNearProject(ctx context.Context, p *Project, media *ProjectMedia) (*Project, error) {
	now := time.Now().UTC().Format(time.RFC3339)
	if p.ID == "" {
		p.ID = newID("np")
	}
	if p.Slug == "" {
		p.Slug = slugify(p.Name) + "-" + strings.ToLower(randomCodeHex(2))
	}
	if p.PrimaryTrack == "" {
		p.PrimaryTrack = "open-innovation"
	}
	if len(p.Tracks) == 0 {
		p.Tracks = []string{p.PrimaryTrack}
	}
	xHandle := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(p.OwnerXHandle), "@"))
	if len(p.Team) == 0 && xHandle != "" {
		p.Team = []loops.TeamMember{{ID: p.OwnerUserID, Name: "@" + xHandle, Role: "Builder", IsOwner: true}}
	}
	links := p.Links
	if len(links) == 0 && p.VideoURL != "" {
		links = []string{p.VideoURL}
	}

	eventName := strings.TrimSpace(p.EventName)
	if eventName == "" {
		eventName = "NEAR PROJECTS"
	}

	_, err := s.db.ExecContext(ctx, `
		INSERT INTO projects (
			id, slug, name, tagline, pitch, description, logo_url, screenshot_urls_json,
			repo_url, demo_url, video_url, links_json, team_json, won_bounties_json,
			primary_track, tracks_json, event_slug, event_name, loops_url, is_winner,
			enriched, submitted_at, synced_at,
			owner_user_id, owner_x_handle, claimed_at, parent_project_slug
		) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, '[]', ?, ?, 'near-projects', ?, '', 0, 1, ?, ?, ?, ?, ?, '')
	`,
		p.ID, p.Slug, p.Name, p.Tagline, p.Pitch, p.Description, p.LogoURL,
		p.RepoURL, p.DemoURL, p.VideoURL,
		marshalOr(links, "[]"),
		marshalOr(p.Team, "[]"),
		p.PrimaryTrack,
		marshalOr(p.Tracks, `["open-innovation"]`),
		eventName,
		now, now,
		p.OwnerUserID, xHandle, now,
	)
	if err != nil {
		return nil, err
	}

	if media != nil {
		cp := *media
		cp.ProjectID = p.ID
		_ = s.SaveProjectMedia(ctx, &cp)
	}

	_, _ = s.GetOrCreateUserProfile(ctx, p.OwnerUserID, "")
	_, _ = s.db.ExecContext(ctx, `UPDATE user_profiles SET xp = xp + 50 WHERE user_id = ?`, p.OwnerUserID)

	created, err := s.GetProjectByID(ctx, p.ID, p.OwnerUserID)
	if err != nil {
		return nil, err
	}
	if media != nil {
		cp := *media
		cp.ProjectID = p.ID
		created.Media = &cp
	}
	return created, nil
}

// ListNearProjects returns all claimed updates and new non-hackathon NEAR projects for the "NEAR Projects" tab.
func (s *SQLiteStore) ListNearProjects(ctx context.Context, trackSlug, userID string, limit, offset int) ([]Project, int, error) {
	if limit <= 0 || limit > 40 {
		limit = 12
	}
	if offset < 0 {
		offset = 0
	}

	where := `WHERE p.event_slug = 'near-projects'`
	var args []any
	if trackSlug != "" && trackSlug != "all" {
		where += ` AND (p.primary_track = ? OR p.tracks_json LIKE ?)`
		args = append(args, trackSlug, "%"+trackSlug+"%")
	}

	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM projects p `+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	qArgs := append(append([]any{}, args...), limit, offset)
	rows, err := s.db.QueryContext(ctx, `
		SELECT `+projectSelectCols+`
		FROM projects p `+where+`
		ORDER BY p.submitted_at DESC
		LIMIT ? OFFSET ?
	`, qArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	var out []Project
	for rows.Next() {
		p, err := scanProject(rows)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, p)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	_ = rows.Close()

	for i := range out {
		s.hydrateUserVerdictAndJudgement(ctx, &out[i], userID)
	}
	if out == nil {
		out = []Project{}
	}
	return out, total, nil
}

// ListOwnedProjects returns all projects claimed or created by a specific NEAR account.
func (s *SQLiteStore) ListOwnedProjects(ctx context.Context, userID string, limit int) ([]Project, error) {
	if limit <= 0 || limit > 50 {
		limit = 25
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT `+projectSelectCols+`
		FROM projects p
		WHERE p.owner_user_id = ?
		ORDER BY p.claimed_at DESC, p.submitted_at DESC
		LIMIT ?
	`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Project
	for rows.Next() {
		p, err := scanProject(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	_ = rows.Close()

	for i := range out {
		s.hydrateUserVerdictAndJudgement(ctx, &out[i], userID)
	}
	if out == nil {
		out = []Project{}
	}
	return out, nil
}

// AttachProjectToken links a launched nearly.trade token to the project and all sibling reels
// sharing the same root slug owned by ownerUserID, and awards +100 builder XP.
func (s *SQLiteStore) AttachProjectToken(
	ctx context.Context,
	project *Project,
	ownerUserID, tokenAccount, tokenSymbol, tokenPoolID string,
	tokenLaunchID int64,
) (*Project, error) {
	tokenAccount = strings.ToLower(strings.TrimSpace(tokenAccount))
	tokenSymbol = strings.ToUpper(strings.TrimSpace(tokenSymbol))
	tokenPoolID = strings.TrimSpace(tokenPoolID)
	rootSlug := project.Slug
	if project.ParentProjectSlug != "" {
		rootSlug = project.ParentProjectSlug
	}

	_, err := s.db.ExecContext(ctx, `
		UPDATE projects
		SET token_account = ?, token_launch_id = ?, token_pool_id = ?, token_symbol = ?
		WHERE owner_user_id = ?
		  AND (id = ? OR slug = ? OR parent_project_slug = ?)
	`, tokenAccount, tokenLaunchID, tokenPoolID, tokenSymbol, ownerUserID, project.ID, rootSlug, rootSlug)
	if err != nil {
		return nil, err
	}

	_, _ = s.GetOrCreateUserProfile(ctx, ownerUserID, "")
	_, _ = s.db.ExecContext(ctx, `UPDATE user_profiles SET xp = xp + 100 WHERE user_id = ?`, ownerUserID)

	return s.GetProjectByID(ctx, project.ID, ownerUserID)
}

