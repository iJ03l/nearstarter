package store

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/iJ03l/nearstarter/services/api/internal/loops"
	"github.com/iJ03l/nearstarter/services/api/internal/rubric"
)

var ErrNotFound = errors.New("not found")

// Store defines the persistence contract implemented by SQLite (local) and native Cloudflare D1 (Workers Wasm).
type Store interface {
	Close() error
	Migrate(ctx context.Context, schemaSQL string) error
	CountProjects(ctx context.Context) (int, error)
	BulkUpsertProjects(ctx context.Context, projects []loops.ProjectDetail) (int, error)
	GetProjectBySlug(ctx context.Context, slug, userID string) (*Project, error)
	GetProjectByID(ctx context.Context, id, userID string) (*Project, error)
	ListCandidateProjects(ctx context.Context, trackSlug, userID, sessionSeed string, limit int) ([]Project, error)
	SearchProjects(ctx context.Context, query, trackSlug string, limit, offset int) ([]Project, int, error)
	GetAIJudgement(ctx context.Context, projectID string) (*AIJudgement, error)
	SaveAIJudgement(ctx context.Context, j *AIJudgement) error
	GetProjectMedia(ctx context.Context, projectID string) (*ProjectMedia, error)
	SaveProjectMedia(ctx context.Context, m *ProjectMedia) error
	UpsertHumanVerdict(ctx context.Context, v HumanVerdict) (correctCount int, incorrectCount int, tooLowCount int, tooHighCount int, xpDelta int, err error)
	ListComments(ctx context.Context, projectID, userID, sortBy string, limit, offset int) ([]Comment, int, error)
	CreateComment(ctx context.Context, projectID, parentID, userID, handle, color, body string) (*Comment, error)
	ToggleCommentLike(ctx context.Context, commentID, userID string) (liked bool, likesCount int, err error)
	RecordEngagement(ctx context.Context, ev EngagementEvent) error
	GetUserSignalSummary(ctx context.Context, userID string) (*UserSignalSummary, error)
	GetLeaderboard(ctx context.Context, sortBy, trackSlug, userID string, limit, offset int) ([]LeaderboardEntry, int, error)
	GetTrackStats(ctx context.Context) ([]TrackStats, error)
	GetOrCreateUserProfile(ctx context.Context, userID, handle string) (*UserProfile, error)
	UpdateUserHandle(ctx context.Context, userID, handle, color string) (*UserProfile, error)
	GetUserActivity(ctx context.Context, userID string, limit int) ([]Project, error)
	RecordVisitorPing(ctx context.Context, visitorID string) (*VisitorStats, error)
	GetVisitorStats(ctx context.Context) (*VisitorStats, error)
	CreateXVerificationChallenge(ctx context.Context, userID, xHandle string) (*XVerification, error)
	GetXVerification(ctx context.Context, userID, xHandle string) (*XVerification, error)
	CompleteXVerification(ctx context.Context, userID, xHandle, tweetURL string) (*UserProfile, error)
	AutoLinkProjectsByXHandle(ctx context.Context, userID, xHandle string) ([]Project, error)
	ClaimProjectAndCreateUpdate(ctx context.Context, original *Project, userID, xHandle, newVideoURL, updatePitch string, media *ProjectMedia) (*Project, error)
	CreateNearProject(ctx context.Context, p *Project, media *ProjectMedia) (*Project, error)
	ListNearProjects(ctx context.Context, trackSlug, userID string, limit, offset int) ([]Project, int, error)
	ListOwnedProjects(ctx context.Context, userID string, limit int) ([]Project, error)
	AttachProjectToken(ctx context.Context, project *Project, ownerUserID, tokenAccount, tokenSymbol, tokenPoolID string, tokenLaunchID int64) (*Project, error)
	HydrateUpdatesCount(ctx context.Context, projects []Project)
}

// SQLiteStore implements Store using database/sql backed by either pure-Go SQLite locally or native Cloudflare D1 in Workers.
type SQLiteStore struct {
	db    *sql.DB
	useTx bool
}

func (s *SQLiteStore) Close() error {
	return s.db.Close()
}

func (s *SQLiteStore) Migrate(ctx context.Context, schemaSQL string) error {
	_, err := s.db.ExecContext(ctx, schemaSQL)
	return err
}

func (s *SQLiteStore) CountProjects(ctx context.Context) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM projects`).Scan(&n)
	return n, err
}

func (s *SQLiteStore) BulkUpsertProjects(ctx context.Context, projects []loops.ProjectDetail) (int, error) {
	const upsertSQL = `
		INSERT INTO projects (
			id, slug, name, tagline, pitch, description, logo_url, screenshot_urls_json,
			repo_url, demo_url, video_url, links_json, team_json, won_bounties_json,
			primary_track, tracks_json, event_slug, event_name, loops_url, is_winner,
			enriched, submitted_at, synced_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			slug = excluded.slug,
			name = excluded.name,
			tagline = excluded.tagline,
			pitch = excluded.pitch,
			description = CASE WHEN length(excluded.description) > length(projects.description) THEN excluded.description ELSE projects.description END,
			logo_url = CASE WHEN excluded.logo_url != '' THEN excluded.logo_url ELSE projects.logo_url END,
			screenshot_urls_json = CASE WHEN excluded.screenshot_urls_json != '[]' THEN excluded.screenshot_urls_json ELSE projects.screenshot_urls_json END,
			repo_url = CASE WHEN excluded.repo_url != '' THEN excluded.repo_url ELSE projects.repo_url END,
			demo_url = CASE WHEN excluded.demo_url != '' THEN excluded.demo_url ELSE projects.demo_url END,
			video_url = CASE WHEN excluded.video_url != '' THEN excluded.video_url ELSE projects.video_url END,
			links_json = CASE WHEN excluded.links_json != '[]' THEN excluded.links_json ELSE projects.links_json END,
			team_json = CASE WHEN excluded.team_json != '[]' THEN excluded.team_json ELSE projects.team_json END,
			won_bounties_json = excluded.won_bounties_json,
			primary_track = excluded.primary_track,
			tracks_json = excluded.tracks_json,
			loops_url = excluded.loops_url,
			is_winner = excluded.is_winner,
			enriched = MAX(projects.enriched, excluded.enriched),
			submitted_at = excluded.submitted_at,
			synced_at = excluded.synced_at
	`

	var (
		tx   *sql.Tx
		stmt *sql.Stmt
		err  error
	)
	if s.useTx {
		tx, err = s.db.BeginTx(ctx, nil)
		if err != nil {
			return 0, err
		}
		defer tx.Rollback()
		stmt, err = tx.PrepareContext(ctx, upsertSQL)
		if err != nil {
			return 0, err
		}
		defer stmt.Close()
	}

	now := time.Now().UTC().Format(time.RFC3339)
	count := 0
	for _, p := range projects {
		if p.ID == "" || p.Slug == "" {
			continue
		}
		primaryTrack, allTracks := rubric.ResolveTracks(p.PrimaryTrack, p.Tracks, p.Name, p.Tagline, p.Description, p.RepoURL)
		shotsJSON := marshalOr(p.ScreenshotURLs, "[]")
		linksJSON := marshalOr(p.Links, "[]")
		teamJSON := marshalOr(p.Team, "[]")
		bountiesJSON := marshalOr(p.WonBounties, "[]")
		tracksJSON := marshalOr(allTracks, `["open-innovation"]`)

		isWin := 0
		if p.IsWinner {
			isWin = 1
		}
		enr := 0
		if p.Enriched {
			enr = 1
		}
		evSlug := p.EventSlug
		if evSlug == "" {
			evSlug = loops.NearEventSlug
		}
		evName := p.EventName
		if evName == "" {
			evName = "NEAR HACKATHON"
		}
		loopsURL := p.LoopsURL
		if loopsURL == "" {
			loopsURL = fmt.Sprintf("%s/explore-projects/%s", loops.BaseURL, p.Slug)
		}

		args := []any{
			p.ID, p.Slug, p.Name, p.Tagline, p.Pitch, p.Description, p.LogoURL, shotsJSON,
			p.RepoURL, p.DemoURL, p.VideoURL, linksJSON, teamJSON, bountiesJSON,
			primaryTrack, tracksJSON, evSlug, evName, loopsURL, isWin,
			enr, p.SubmittedAt, now,
		}
		if stmt != nil {
			_, err = stmt.ExecContext(ctx, args...)
		} else {
			_, err = s.db.ExecContext(ctx, upsertSQL, args...)
		}
		if err != nil {
			return count, fmt.Errorf("upsert %s: %w", p.Slug, err)
		}
		count++
	}

	if tx != nil {
		if err := tx.Commit(); err != nil {
			return 0, err
		}
	}
	return count, nil
}

const projectSelectCols = `
	p.id, p.slug, p.name, p.tagline, p.pitch, p.description, p.logo_url,
	p.screenshot_urls_json, p.repo_url, p.demo_url, p.video_url,
	p.links_json, p.team_json, p.won_bounties_json, p.primary_track, p.tracks_json,
	p.event_slug, p.event_name, p.loops_url, p.is_winner, p.enriched, p.submitted_at,
	p.ai_score, p.human_correct_count, p.human_incorrect_count, p.human_too_low_count, p.human_too_high_count,
	p.comments_count, p.impressions_count, p.total_watch_ms, p.shares_count,
	p.owner_user_id, p.owner_x_handle, p.claimed_at, p.parent_project_slug,
	p.token_account, p.token_launch_id, p.token_pool_id, p.token_symbol
`

type scanner interface {
	Scan(dest ...any) error
}

func scanProject(sc scanner) (Project, error) {
	var p Project
	var shotsJSON, linksJSON, teamJSON, bountiesJSON, tracksJSON string
	var isWin, enr int
	var aiScore sql.NullFloat64

	err := sc.Scan(
		&p.ID, &p.Slug, &p.Name, &p.Tagline, &p.Pitch, &p.Description, &p.LogoURL,
		&shotsJSON, &p.RepoURL, &p.DemoURL, &p.VideoURL,
		&linksJSON, &teamJSON, &bountiesJSON, &p.PrimaryTrack, &tracksJSON,
		&p.EventSlug, &p.EventName, &p.LoopsURL, &isWin, &enr, &p.SubmittedAt,
		&aiScore, &p.HumanCorrectCount, &p.HumanIncorrectCount, &p.HumanTooLowCount, &p.HumanTooHighCount,
		&p.CommentsCount, &p.ImpressionsCount, &p.TotalWatchMS, &p.SharesCount,
		&p.OwnerUserID, &p.OwnerXHandle, &p.ClaimedAt, &p.ParentProjectSlug,
		&p.TokenAccount, &p.TokenLaunchID, &p.TokenPoolID, &p.TokenSymbol,
	)
	if err != nil {
		return p, err
	}
	p.IsWinner = isWin == 1
	p.Enriched = enr == 1
	if aiScore.Valid {
		v := aiScore.Float64
		p.AIScore = &v
	}
	_ = json.Unmarshal([]byte(shotsJSON), &p.ScreenshotURLs)
	_ = json.Unmarshal([]byte(linksJSON), &p.Links)
	_ = json.Unmarshal([]byte(teamJSON), &p.Team)
	_ = json.Unmarshal([]byte(bountiesJSON), &p.WonBounties)
	_ = json.Unmarshal([]byte(tracksJSON), &p.Tracks)
	if p.ScreenshotURLs == nil {
		p.ScreenshotURLs = []string{}
	}
	if p.Links == nil {
		p.Links = []string{}
	}
	if p.Team == nil {
		p.Team = []loops.TeamMember{}
	}
	if p.WonBounties == nil {
		p.WonBounties = []string{}
	}
	if p.Tracks == nil {
		p.Tracks = []string{p.PrimaryTrack}
	}
	return p, nil
}

func (s *SQLiteStore) hydrateUserVerdictAndJudgement(ctx context.Context, p *Project, userID string) {
	if j, err := s.GetAIJudgement(ctx, p.ID); err == nil && j != nil {
		p.AIJudgement = j
	}
	if userID != "" {
		var verdict, dir string
		err := s.db.QueryRowContext(ctx, `SELECT verdict, direction FROM human_verdicts WHERE project_id = ? AND user_id = ?`, p.ID, userID).Scan(&verdict, &dir)
		if err == nil {
			p.UserVerdict = verdict
			p.UserVerdictDirection = dir
		}
	}
}

func (s *SQLiteStore) GetProjectBySlug(ctx context.Context, slug, userID string) (*Project, error) {
	row := s.db.QueryRowContext(ctx, `SELECT `+projectSelectCols+` FROM projects p WHERE p.slug = ?`, slug)
	p, err := scanProject(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	s.hydrateUserVerdictAndJudgement(ctx, &p, userID)
	return &p, nil
}

func (s *SQLiteStore) GetProjectByID(ctx context.Context, id, userID string) (*Project, error) {
	row := s.db.QueryRowContext(ctx, `SELECT `+projectSelectCols+` FROM projects p WHERE p.id = ?`, id)
	p, err := scanProject(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	s.hydrateUserVerdictAndJudgement(ctx, &p, userID)
	return &p, nil
}

// ListCandidateProjects retrieves a stratified multi-channel candidate pool for the TikTok FYP ranker:
//   - Channel A (~55%): high-signal unseen projects (engaged, rich descriptions, AI scored).
//   - Channel B (~45%): cold-start & long-tail unseen discovery across all 2,465 projects using
//     deterministic session-seeded rowid rotation so hidden gems continuously surface.
//   - Fallback: if unseen candidates are scarce (user has seen nearly all projects in track),
//     tops up from the full pool so the ranker can gracefully order oldest-seen revisits.
func (s *SQLiteStore) ListCandidateProjects(ctx context.Context, trackSlug, userID, sessionSeed string, limit int) ([]Project, error) {
	if limit <= 0 || limit > 800 {
		limit = 380
	}

	seedHash := seedInt64(userID + "|" + sessionSeed)
	hasTrack := trackSlug != "" && trackSlug != "all"

	appendQuery := func(out []Project, seen map[string]bool, query string, args ...any) ([]Project, error) {
		rows, err := s.db.QueryContext(ctx, query, args...)
		if err != nil {
			return out, err
		}
		defer rows.Close()
		for rows.Next() {
			p, err := scanProject(rows)
			if err != nil {
				return out, err
			}
			if !seen[p.ID] {
				seen[p.ID] = true
				out = append(out, p)
			}
		}
		return out, rows.Err()
	}

	buildWhere := func(unseenOnly bool) (string, []any) {
		where := `WHERE p.event_slug != 'near-projects'`
		var args []any
		if hasTrack {
			where += ` AND (p.primary_track = ? OR p.tracks_json LIKE ?)`
			args = append(args, trackSlug, "%"+trackSlug+"%")
		}
		if unseenOnly && userID != "" {
			where += ` AND NOT EXISTS (SELECT 1 FROM engagement_events e WHERE e.user_id = ? AND e.project_id = p.id)`
			args = append(args, userID)
		}
		return where, args
	}

	seen := make(map[string]bool, limit)
	out := make([]Project, 0, limit)

	// Channel A: high-signal unseen projects (~55%)
	highLimit := (limit * 55) / 100
	if highLimit < 40 {
		highLimit = 40
	}
	wA, argsA := buildWhere(true)
	argsA = append(argsA, highLimit)
	qA := `SELECT ` + projectSelectCols + `
		FROM projects p ` + wA + `
		ORDER BY
			CASE WHEN p.ai_score IS NOT NULL THEN 0 ELSE 1 END,
			(p.human_correct_count + p.human_incorrect_count + p.comments_count * 2) DESC,
			CASE WHEN p.repo_url != '' AND length(p.description) > 200 THEN 0 ELSE 1 END,
			p.submitted_at DESC
		LIMIT ?`
	var err error
	if out, err = appendQuery(out, seen, qA, argsA...); err != nil {
		return nil, err
	}

	// Channel B: long-tail & cold-start unseen discovery across the entire catalog (~45%)
	exploreLimit := limit - len(out)
	if exploreLimit < 80 {
		exploreLimit = 80
	}
	wB, argsB := buildWhere(true)
	argsB = append(argsB, seedHash, exploreLimit)
	qB := `SELECT ` + projectSelectCols + `
		FROM projects p ` + wB + `
		ORDER BY
			CASE WHEN p.impressions_count < 3 THEN 0 ELSE 1 END,
			ABS((p.rowid * 1103515245 + ?) % 2147483647) ASC
		LIMIT ?`
	if out, err = appendQuery(out, seen, qB, argsB...); err != nil {
		return nil, err
	}

	// Fallback if unseen pool is nearly exhausted for this user/track
	if len(out) < 40 && userID != "" {
		wF, argsF := buildWhere(false)
		argsF = append(argsF, seedHash, limit)
		qF := `SELECT ` + projectSelectCols + `
			FROM projects p ` + wF + `
			ORDER BY ABS((p.rowid * 1103515245 + ?) % 2147483647) ASC
			LIMIT ?`
		if out, err = appendQuery(out, seen, qF, argsF...); err != nil {
			return nil, err
		}
	}

	return out, nil
}

func seedInt64(s string) int64 {
	var h uint64 = 14695981039346656037
	for i := 0; i < len(s); i++ {
		h ^= uint64(s[i])
		h *= 1099511628211
	}
	return int64(h % 2147483647)
}

func (s *SQLiteStore) SearchProjects(ctx context.Context, query, trackSlug string, limit, offset int) ([]Project, int, error) {
	if limit <= 0 || limit > 60 {
		limit = 20
	}
	if offset < 0 {
		offset = 0
	}
	like := "%" + strings.TrimSpace(query) + "%"
	where := `WHERE (p.name LIKE ? OR p.description LIKE ? OR p.slug LIKE ? OR p.repo_url LIKE ? OR p.team_json LIKE ?)`
	args := []any{like, like, like, like, like}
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
		ORDER BY
			CASE WHEN lower(p.name) LIKE lower(?) THEN 0 ELSE 1 END,
			COALESCE(p.ai_score, -1) DESC,
			(p.human_correct_count + p.human_incorrect_count) DESC,
			p.submitted_at DESC
		LIMIT ? OFFSET ?
	`, append(append([]any{}, args...), strings.TrimSpace(query)+"%", limit, offset)...)
	_ = qArgs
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
	return out, total, rows.Err()
}

const (
	legacyJudgeNote = "Evaluated offline against official Loops.house NEAR Hackathon criteria and uploaded to nearstarter."
	cleanJudgeNote  = "Assessed against official Loops.house NEAR Hackathon rubric criteria."
)

// CleanJudgementCopy strips legacy internal evaluation boilerplate before returning verdicts to clients.
func CleanJudgementCopy(j *AIJudgement) {
	if j == nil {
		return
	}
	if strings.Contains(j.Summary, legacyJudgeNote) {
		j.Summary = strings.ReplaceAll(j.Summary, legacyJudgeNote, cleanJudgeNote)
	}
	if strings.Contains(j.RepoEvidence.InspectionSummary, legacyJudgeNote) {
		j.RepoEvidence.InspectionSummary = strings.ReplaceAll(j.RepoEvidence.InspectionSummary, legacyJudgeNote, cleanJudgeNote)
	}
	for i := range j.TrackCriteria {
		for k := range j.TrackCriteria[i].Evidence {
			if strings.Contains(j.TrackCriteria[i].Evidence[k], legacyJudgeNote) {
				j.TrackCriteria[i].Evidence[k] = strings.ReplaceAll(j.TrackCriteria[i].Evidence[k], legacyJudgeNote, cleanJudgeNote)
			}
		}
	}
}

func (s *SQLiteStore) GetAIJudgement(ctx context.Context, projectID string) (*AIJudgement, error) {
	var j AIJudgement
	var trackCritJSON, grandCritJSON, strengthsJSON, weaknessesJSON, markersJSON, repoEvJSON string

	err := s.db.QueryRowContext(ctx, `
		SELECT project_id, judge_id, model_name, engine_mode, track_slug,
		       overall_score, grand_prize_score, verdict_tier, headline, summary,
		       track_criteria_json, grand_prize_criteria_json, strengths_json,
		       weaknesses_json, tech_markers_found_json, repo_evidence_json, judged_at
		FROM ai_judgements WHERE project_id = ?
	`, projectID).Scan(
		&j.ProjectID, &j.JudgeID, &j.ModelName, &j.EngineMode, &j.TrackSlug,
		&j.OverallScore, &j.GrandPrizeScore, &j.VerdictTier, &j.Headline, &j.Summary,
		&trackCritJSON, &grandCritJSON, &strengthsJSON,
		&weaknessesJSON, &markersJSON, &repoEvJSON, &j.JudgedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(trackCritJSON), &j.TrackCriteria)
	_ = json.Unmarshal([]byte(grandCritJSON), &j.GrandPrizeCriteria)
	_ = json.Unmarshal([]byte(strengthsJSON), &j.Strengths)
	_ = json.Unmarshal([]byte(weaknessesJSON), &j.Weaknesses)
	_ = json.Unmarshal([]byte(markersJSON), &j.TechMarkersFound)
	_ = json.Unmarshal([]byte(repoEvJSON), &j.RepoEvidence)
	CleanJudgementCopy(&j)
	j.Cached = true
	return &j, nil
}

// SaveAIJudgement stores an uploaded canonical 1-AI-Judge result and updates the denormalized project ai_score.
func (s *SQLiteStore) SaveAIJudgement(ctx context.Context, j *AIJudgement) error {
	if j.JudgedAt == "" {
		j.JudgedAt = time.Now().UTC().Format(time.RFC3339)
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO ai_judgements (
			project_id, judge_id, model_name, engine_mode, track_slug,
			overall_score, grand_prize_score, verdict_tier, headline, summary,
			track_criteria_json, grand_prize_criteria_json, strengths_json,
			weaknesses_json, tech_markers_found_json, repo_evidence_json, judged_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(project_id) DO UPDATE SET
			judge_id = excluded.judge_id,
			model_name = excluded.model_name,
			engine_mode = excluded.engine_mode,
			track_slug = excluded.track_slug,
			overall_score = excluded.overall_score,
			grand_prize_score = excluded.grand_prize_score,
			verdict_tier = excluded.verdict_tier,
			headline = excluded.headline,
			summary = excluded.summary,
			track_criteria_json = excluded.track_criteria_json,
			grand_prize_criteria_json = excluded.grand_prize_criteria_json,
			strengths_json = excluded.strengths_json,
			weaknesses_json = excluded.weaknesses_json,
			tech_markers_found_json = excluded.tech_markers_found_json,
			repo_evidence_json = excluded.repo_evidence_json,
			judged_at = excluded.judged_at
	`,
		j.ProjectID, j.JudgeID, j.ModelName, j.EngineMode, j.TrackSlug,
		j.OverallScore, j.GrandPrizeScore, j.VerdictTier, j.Headline, j.Summary,
		marshalOr(j.TrackCriteria, "[]"),
		marshalOr(j.GrandPrizeCriteria, "[]"),
		marshalOr(j.Strengths, "[]"),
		marshalOr(j.Weaknesses, "[]"),
		marshalOr(j.TechMarkersFound, "[]"),
		marshalOr(j.RepoEvidence, "{}"),
		j.JudgedAt,
	)
	if err != nil {
		return err
	}

	_, err = s.db.ExecContext(ctx, `
		UPDATE projects SET ai_score = ? WHERE id = ?
	`, j.OverallScore, j.ProjectID)
	return err
}

func (s *SQLiteStore) UpsertHumanVerdict(ctx context.Context, v HumanVerdict) (int, int, int, int, int, error) {
	var existing string
	err := s.db.QueryRowContext(ctx, `SELECT verdict FROM human_verdicts WHERE project_id = ? AND user_id = ?`, v.ProjectID, v.UserID).Scan(&existing)
	isNew := errors.Is(err, sql.ErrNoRows)
	if err != nil && !isNew {
		return 0, 0, 0, 0, 0, err
	}

	now := time.Now().UTC().Format(time.RFC3339)
	if v.UserHandle == "" {
		v.UserHandle = "judge.near"
	}
	if v.Verdict == "correct" {
		v.Direction = ""
	}

	if isNew {
		if _, err := s.db.ExecContext(ctx, `
			INSERT INTO human_verdicts (project_id, user_id, user_handle, verdict, direction, reason, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		`, v.ProjectID, v.UserID, v.UserHandle, v.Verdict, v.Direction, v.Reason, now, now); err != nil {
			return 0, 0, 0, 0, 0, err
		}
	} else {
		if _, err := s.db.ExecContext(ctx, `
			UPDATE human_verdicts SET verdict = ?, direction = ?, reason = ?, user_handle = ?, updated_at = ?
			WHERE project_id = ? AND user_id = ?
		`, v.Verdict, v.Direction, v.Reason, v.UserHandle, now, v.ProjectID, v.UserID); err != nil {
			return 0, 0, 0, 0, 0, err
		}
	}

	// Recompute exact counters
	var correctCount, incorrectCount, tooLowCount, tooHighCount int
	if err := s.db.QueryRowContext(ctx, `
		SELECT
			COALESCE(SUM(CASE WHEN verdict = 'correct' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN verdict = 'incorrect' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN verdict = 'incorrect' AND direction = 'higher' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN verdict = 'incorrect' AND direction = 'lower' THEN 1 ELSE 0 END), 0)
		FROM human_verdicts WHERE project_id = ?
	`, v.ProjectID).Scan(&correctCount, &incorrectCount, &tooLowCount, &tooHighCount); err != nil {
		return 0, 0, 0, 0, 0, err
	}

	if _, err := s.db.ExecContext(ctx, `
		UPDATE projects SET human_correct_count = ?, human_incorrect_count = ?, human_too_low_count = ?, human_too_high_count = ? WHERE id = ?
	`, correctCount, incorrectCount, tooLowCount, tooHighCount, v.ProjectID); err != nil {
		return 0, 0, 0, 0, 0, err
	}

	// Update existing comments by this user on this project with their current stance badge
	_, _ = s.db.ExecContext(ctx, `
		UPDATE comments SET user_verdict = ?, user_verdict_direction = ? WHERE project_id = ? AND user_id = ?
	`, v.Verdict, v.Direction, v.ProjectID, v.UserID)

	// Award Duolingo-style Judge XP on new votes (+15 XP)
	xpDelta := 0
	if isNew {
		xpDelta = 15
		today := time.Now().UTC().Format("2006-01-02")
		_, _ = s.db.ExecContext(ctx, `
			INSERT INTO user_profiles (user_id, handle, xp, streak_days, votes_count, last_active_date)
			VALUES (?, ?, 15, 1, 1, ?)
			ON CONFLICT(user_id) DO UPDATE SET
				xp = user_profiles.xp + 15,
				votes_count = user_profiles.votes_count + 1,
				streak_days = CASE
					WHEN user_profiles.last_active_date = ? THEN user_profiles.streak_days
					WHEN julianday(?) - julianday(user_profiles.last_active_date) <= 1.5 THEN user_profiles.streak_days + 1
					ELSE 1
				END,
				last_active_date = ?
		`, v.UserID, v.UserHandle, today, today, today, today)
	}

	return correctCount, incorrectCount, tooLowCount, tooHighCount, xpDelta, nil
}

func (s *SQLiteStore) ListComments(ctx context.Context, projectID, userID, sortBy string, limit, offset int) ([]Comment, int, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	if offset < 0 {
		offset = 0
	}
	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM comments WHERE project_id = ?`, projectID).Scan(&total); err != nil {
		return nil, 0, err
	}

	orderSQL := `c.likes_count DESC, c.created_at DESC`
	if sortBy == "newest" {
		orderSQL = `c.created_at DESC`
	}

	const selectCols = `
		SELECT c.id, c.project_id, COALESCE(c.parent_id, ''), c.user_id, c.author_handle, c.author_color,
		       COALESCE(up.x_handle, ''), COALESCE(up.xp, 0),
		       CASE
		         WHEN pr.owner_user_id != '' AND (
		           lower(c.user_id) = lower(pr.owner_user_id)
		           OR (pr.owner_x_handle != '' AND lower(COALESCE(up.x_handle, '')) = lower(pr.owner_x_handle))
		         ) THEN 1 ELSE 0
		       END AS is_builder,
		       c.user_verdict, c.user_verdict_direction, c.body, c.likes_count, c.replies_count, c.created_at,
		       CASE WHEN cl.user_id IS NOT NULL THEN 1 ELSE 0 END AS liked_by_me
		FROM comments c
		JOIN projects pr ON pr.id = c.project_id
		LEFT JOIN user_profiles up ON up.user_id = c.user_id
		LEFT JOIN comment_likes cl ON cl.comment_id = c.id AND cl.user_id = ?
	`

	rows, err := s.db.QueryContext(ctx, selectCols+`
		WHERE c.project_id = ? AND c.parent_id IS NULL
		ORDER BY `+orderSQL+`
		LIMIT ? OFFSET ?
	`, userID, projectID, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	var top []Comment
	var parentIDs []string
	for rows.Next() {
		var c Comment
		var isBuilder, liked int
		if err := rows.Scan(&c.ID, &c.ProjectID, &c.ParentID, &c.UserID, &c.AuthorHandle, &c.AuthorColor,
			&c.AuthorXHandle, &c.AuthorXP, &isBuilder,
			&c.UserVerdict, &c.UserVerdictDirection, &c.Body, &c.LikesCount, &c.RepliesCount, &c.CreatedAt, &liked); err != nil {
			return nil, 0, err
		}
		c.IsBuilder = isBuilder == 1
		c.LikedByMe = liked == 1
		c.Replies = []Comment{}
		top = append(top, c)
		parentIDs = append(parentIDs, c.ID)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	_ = rows.Close()

	if len(parentIDs) > 0 {
		placeholders := strings.Repeat("?,", len(parentIDs))
		placeholders = placeholders[:len(placeholders)-1]
		args := make([]any, 0, len(parentIDs)+1)
		args = append(args, userID)
		for _, pid := range parentIDs {
			args = append(args, pid)
		}
		rRows, err := s.db.QueryContext(ctx, selectCols+`
			WHERE c.parent_id IN (`+placeholders+`)
			ORDER BY c.created_at ASC
		`, args...)
		if err == nil {
			defer rRows.Close()
			byParent := make(map[string][]Comment)
			for rRows.Next() {
				var r Comment
				var isBuilder, liked int
				if err := rRows.Scan(&r.ID, &r.ProjectID, &r.ParentID, &r.UserID, &r.AuthorHandle, &r.AuthorColor,
					&r.AuthorXHandle, &r.AuthorXP, &isBuilder,
					&r.UserVerdict, &r.UserVerdictDirection, &r.Body, &r.LikesCount, &r.RepliesCount, &r.CreatedAt, &liked); err == nil {
					r.IsBuilder = isBuilder == 1
					r.LikedByMe = liked == 1
					byParent[r.ParentID] = append(byParent[r.ParentID], r)
				}
			}
			for i := range top {
				if reps, ok := byParent[top[i].ID]; ok {
					top[i].Replies = reps
				}
			}
		}
	}

	if top == nil {
		top = []Comment{}
	}
	return top, total, nil
}

func (s *SQLiteStore) CreateComment(ctx context.Context, projectID, parentID, userID, handle, color, body string) (*Comment, error) {
	var userVerdict, userVerdictDir string
	_ = s.db.QueryRowContext(ctx, `SELECT verdict, direction FROM human_verdicts WHERE project_id = ? AND user_id = ?`, projectID, userID).Scan(&userVerdict, &userVerdictDir)

	if parentID != "" {
		var validParent string
		if err := s.db.QueryRowContext(ctx, `SELECT COALESCE(parent_id, id) FROM comments WHERE id = ? AND project_id = ?`, parentID, projectID).Scan(&validParent); err == nil && validParent != "" {
			parentID = validParent
		} else {
			parentID = ""
		}
	}

	id := newID("cmt")
	now := time.Now().UTC().Format(time.RFC3339)
	if handle == "" {
		handle = "builder.near"
	}
	if color == "" {
		color = "#58CC02"
	}
	var parentArg any
	if parentID != "" {
		parentArg = parentID
	}

	if _, err := s.db.ExecContext(ctx, `
		INSERT INTO comments (id, project_id, parent_id, user_id, author_handle, author_color, user_verdict, user_verdict_direction, body, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, id, projectID, parentArg, userID, handle, color, userVerdict, userVerdictDir, body, now); err != nil {
		return nil, err
	}

	if _, err := s.db.ExecContext(ctx, `UPDATE projects SET comments_count = comments_count + 1 WHERE id = ?`, projectID); err != nil {
		return nil, err
	}
	if parentID != "" {
		_, _ = s.db.ExecContext(ctx, `UPDATE comments SET replies_count = replies_count + 1 WHERE id = ?`, parentID)
	}

	today := time.Now().UTC().Format("2006-01-02")
	_, _ = s.db.ExecContext(ctx, `
		INSERT INTO user_profiles (user_id, handle, avatar_color, xp, streak_days, comments_count, last_active_date)
		VALUES (?, ?, ?, 10, 1, 1, ?)
		ON CONFLICT(user_id) DO UPDATE SET
			xp = user_profiles.xp + 10,
			comments_count = user_profiles.comments_count + 1,
			last_active_date = ?
	`, userID, handle, color, today, today)

	var authorXHandle string
	var authorXP int
	var ownerID, ownerX string
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(x_handle, ''), COALESCE(xp, 0) FROM user_profiles WHERE user_id = ?`, userID).Scan(&authorXHandle, &authorXP)
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(owner_user_id, ''), COALESCE(owner_x_handle, '') FROM projects WHERE id = ?`, projectID).Scan(&ownerID, &ownerX)
	isBuilder := ownerID != "" && (strings.EqualFold(userID, ownerID) || (ownerX != "" && strings.EqualFold(authorXHandle, ownerX)))

	return &Comment{
		ID:                   id,
		ProjectID:            projectID,
		ParentID:             parentID,
		UserID:               userID,
		AuthorHandle:         handle,
		AuthorColor:          color,
		AuthorXHandle:        authorXHandle,
		AuthorXP:             authorXP,
		IsBuilder:            isBuilder,
		UserVerdict:          userVerdict,
		UserVerdictDirection: userVerdictDir,
		Body:                 body,
		LikesCount:           0,
		RepliesCount:         0,
		LikedByMe:            false,
		CreatedAt:            now,
		Replies:              []Comment{},
	}, nil
}

func (s *SQLiteStore) ToggleCommentLike(ctx context.Context, commentID, userID string) (bool, int, error) {
	var exists int
	err := s.db.QueryRowContext(ctx, `SELECT 1 FROM comment_likes WHERE comment_id = ? AND user_id = ?`, commentID, userID).Scan(&exists)
	liked := false
	if errors.Is(err, sql.ErrNoRows) {
		if _, err := s.db.ExecContext(ctx, `INSERT INTO comment_likes (comment_id, user_id) VALUES (?, ?)`, commentID, userID); err != nil {
			return false, 0, err
		}
		liked = true
	} else if err == nil {
		if _, err := s.db.ExecContext(ctx, `DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?`, commentID, userID); err != nil {
			return false, 0, err
		}
		liked = false
	} else {
		return false, 0, err
	}

	var count int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM comment_likes WHERE comment_id = ?`, commentID).Scan(&count); err != nil {
		return false, 0, err
	}
	if _, err := s.db.ExecContext(ctx, `UPDATE comments SET likes_count = ? WHERE id = ?`, count, commentID); err != nil {
		return false, 0, err
	}
	return liked, count, nil
}

func (s *SQLiteStore) RecordEngagement(ctx context.Context, ev EngagementEvent) error {
	if ev.UserID == "" || ev.ProjectID == "" || ev.EventType == "" {
		return nil
	}
	if _, err := s.db.ExecContext(ctx, `
		INSERT INTO engagement_events (user_id, project_id, event_type, watch_ms, track_slug)
		VALUES (?, ?, ?, ?, ?)
	`, ev.UserID, ev.ProjectID, ev.EventType, ev.WatchMS, ev.TrackSlug); err != nil {
		return err
	}

	switch ev.EventType {
	case "impression":
		_, _ = s.db.ExecContext(ctx, `UPDATE projects SET impressions_count = impressions_count + 1 WHERE id = ?`, ev.ProjectID)
	case "watch":
		if ev.WatchMS > 0 && ev.WatchMS < 600000 {
			_, _ = s.db.ExecContext(ctx, `UPDATE projects SET total_watch_ms = total_watch_ms + ? WHERE id = ?`, ev.WatchMS, ev.ProjectID)
		}
	case "share":
		_, _ = s.db.ExecContext(ctx, `UPDATE projects SET shares_count = shares_count + 1 WHERE id = ?`, ev.ProjectID)
	}
	return nil
}

func (s *SQLiteStore) GetUserSignalSummary(ctx context.Context, userID string) (*UserSignalSummary, error) {
	summary := &UserSignalSummary{
		TrackAffinity:   make(map[string]float64),
		SeenProjectIDs:  make(map[string]bool),
		SeenOrder:       make(map[string]int),
		SkippedIDs:      make(map[string]bool),
		VotedProjectIDs: make(map[string]string),
		VotedDirections: make(map[string]string),
	}
	if userID == "" {
		return summary, nil
	}

	// 1. Recent engagement events (last 300 interactions build the user's real-time multi-track interest vector)
	rows, err := s.db.QueryContext(ctx, `
		SELECT e.project_id, e.event_type, e.watch_ms,
		       COALESCE(NULLIF(e.track_slug, ''), p.primary_track, ''),
		       COALESCE(p.tracks_json, '[]')
		FROM engagement_events e
		LEFT JOIN projects p ON p.id = e.project_id
		WHERE e.user_id = ?
		ORDER BY e.id DESC
		LIMIT 300
	`, userID)
	if err == nil {
		defer rows.Close()
		idx := 0
		for rows.Next() {
			var pid, etype, primaryTrack, tracksJSON string
			var watchMS int64
			if err := rows.Scan(&pid, &etype, &watchMS, &primaryTrack, &tracksJSON); err != nil {
				continue
			}
			// Exponential recency decay so recent swipes steer the FYP quickly
			decay := math.Exp(-float64(idx) * 0.025)
			idx++
			summary.TotalEvents++

			var allTracks []string
			_ = json.Unmarshal([]byte(tracksJSON), &allTracks)
			creditTrack := func(delta float64) {
				if primaryTrack != "" {
					summary.TrackAffinity[primaryTrack] += delta
				}
				for _, ts := range allTracks {
					if ts != "" && ts != primaryTrack {
						summary.TrackAffinity[ts] += delta * 0.45
					}
				}
			}

			switch etype {
			case "impression":
				summary.SeenProjectIDs[pid] = true
			case "quick_skip":
				summary.SeenProjectIDs[pid] = true
				summary.SkippedIDs[pid] = true
				creditTrack(-2.0 * decay)
			case "watch":
				summary.SeenProjectIDs[pid] = true
				// Dwell time signal: 3s..25s scales smoothly
				sec := math.Min(float64(watchMS)/1000.0, 25.0)
				if sec >= 3.0 {
					creditTrack((sec / 7.5) * decay)
				}
			case "deep_inspect", "open_repo", "open_demo":
				creditTrack(3.2 * decay)
			case "comment", "share":
				creditTrack(4.8 * decay)
			case "verdict_correct":
				creditTrack(3.5 * decay)
			case "verdict_incorrect":
				creditTrack(3.5 * decay)
				summary.DisputeBias += 0.35 * decay
			}
		}
		_ = rows.Close()
	}

	// 2. Complete seen-project history (up to 2,500 distinct projects) ordered most-recent first
	seenRows, err := s.db.QueryContext(ctx, `
		SELECT project_id, MAX(id) AS last_id
		FROM engagement_events
		WHERE user_id = ?
		GROUP BY project_id
		ORDER BY last_id DESC
		LIMIT 2500
	`, userID)
	if err == nil {
		defer seenRows.Close()
		orderIdx := 0
		for seenRows.Next() {
			var pid string
			var lastID int64
			if err := seenRows.Scan(&pid, &lastID); err == nil {
				summary.SeenProjectIDs[pid] = true
				summary.SeenOrder[pid] = orderIdx
				orderIdx++
			}
		}
		_ = seenRows.Close()
	}

	// 3. Human verdicts (voted projects always count as seen)
	vRows, err := s.db.QueryContext(ctx, `SELECT project_id, verdict, direction FROM human_verdicts WHERE user_id = ?`, userID)
	if err == nil {
		defer vRows.Close()
		for vRows.Next() {
			var pid, verdict, dir string
			if err := vRows.Scan(&pid, &verdict, &dir); err == nil {
				summary.VotedProjectIDs[pid] = verdict
				summary.VotedDirections[pid] = dir
				summary.SeenProjectIDs[pid] = true
			}
		}
	}

	return summary, nil
}

func (s *SQLiteStore) GetLeaderboard(ctx context.Context, sortBy, trackSlug, userID string, limit, offset int) ([]LeaderboardEntry, int, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	if offset < 0 {
		offset = 0
	}

	const likesSubquery = `COALESCE((SELECT SUM(c.likes_count) FROM comments c WHERE c.project_id = p.id), 0)`
	const hasHumanActivity = `(p.human_correct_count > 0 OR p.human_incorrect_count > 0 OR p.comments_count > 0 OR p.shares_count > 0 OR EXISTS (SELECT 1 FROM comments c WHERE c.project_id = p.id AND c.likes_count > 0))`

	where := `WHERE 1=1`
	var args []any
	if trackSlug != "" && trackSlug != "all" {
		where += ` AND (p.primary_track = ? OR p.tracks_json LIKE ?)`
		args = append(args, trackSlug, "%"+trackSlug+"%")
	}
	switch sortBy {
	case "disputed":
		where += ` AND p.human_incorrect_count > 0`
	case "human":
		where += ` AND (p.human_correct_count + p.human_incorrect_count) > 0`
	case "discussed":
		where += ` AND (p.comments_count > 0 OR EXISTS (SELECT 1 FROM comments c WHERE c.project_id = p.id AND c.likes_count > 0))`
	case "ai":
		where += ` AND p.ai_score IS NOT NULL`
	default:
		// Strictly human-influenced ranking: requires real votes, comments, comment likes, or shares.
		where += ` AND ` + hasHumanActivity
	}

	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM projects p `+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	// Default Community ranking: pure human signals ONLY (agreements, disagreements, comments, comment likes, shares).
	humanActivityExpr := `(
		p.human_correct_count * 4.0 +
		p.human_incorrect_count * 4.0 +
		p.comments_count * 5.0 +
		` + likesSubquery + ` * 3.0 +
		p.shares_count * 2.0
	)`
	orderExpr := humanActivityExpr + ` DESC, (p.human_correct_count + p.human_incorrect_count) DESC, p.comments_count DESC, p.submitted_at DESC`

	switch sortBy {
	case "ai":
		orderExpr = `COALESCE(p.ai_score, -1) DESC, p.human_correct_count DESC`
	case "human":
		orderExpr = `(p.human_correct_count - p.human_incorrect_count) DESC, p.human_correct_count DESC, p.comments_count DESC`
	case "disputed":
		orderExpr = `p.human_incorrect_count DESC, (CAST(p.human_incorrect_count AS REAL) / MAX(1, p.human_correct_count + p.human_incorrect_count)) DESC`
	case "discussed":
		orderExpr = `(p.comments_count * 5 + ` + likesSubquery + ` * 3) DESC, (p.human_correct_count + p.human_incorrect_count) DESC`
	}

	qArgs := append(append([]any{}, args...), limit, offset)
	rows, err := s.db.QueryContext(ctx, `
		SELECT `+projectSelectCols+`, `+humanActivityExpr+` AS human_rank_score
		FROM projects p `+where+`
		ORDER BY `+orderExpr+`
		LIMIT ? OFFSET ?
	`, qArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	var entries []LeaderboardEntry
	rank := offset + 1
	for rows.Next() {
		var p Project
		var shotsJSON, linksJSON, teamJSON, bountiesJSON, tracksJSON string
		var isWin, enr int
		var aiScore sql.NullFloat64
		var humanScore float64
		if err := rows.Scan(
			&p.ID, &p.Slug, &p.Name, &p.Tagline, &p.Pitch, &p.Description, &p.LogoURL,
			&shotsJSON, &p.RepoURL, &p.DemoURL, &p.VideoURL,
			&linksJSON, &teamJSON, &bountiesJSON, &p.PrimaryTrack, &tracksJSON,
			&p.EventSlug, &p.EventName, &p.LoopsURL, &isWin, &enr, &p.SubmittedAt,
			&aiScore, &p.HumanCorrectCount, &p.HumanIncorrectCount, &p.HumanTooLowCount, &p.HumanTooHighCount,
			&p.CommentsCount, &p.ImpressionsCount, &p.TotalWatchMS, &p.SharesCount,
			&p.OwnerUserID, &p.OwnerXHandle, &p.ClaimedAt, &p.ParentProjectSlug,
			&p.TokenAccount, &p.TokenLaunchID, &p.TokenPoolID, &p.TokenSymbol,
			&humanScore,
		); err != nil {
			return nil, 0, err
		}
		p.IsWinner = isWin == 1
		p.Enriched = enr == 1
		if aiScore.Valid {
			v := aiScore.Float64
			p.AIScore = &v
		}
		_ = json.Unmarshal([]byte(shotsJSON), &p.ScreenshotURLs)
		_ = json.Unmarshal([]byte(linksJSON), &p.Links)
		_ = json.Unmarshal([]byte(teamJSON), &p.Team)
		_ = json.Unmarshal([]byte(bountiesJSON), &p.WonBounties)
		_ = json.Unmarshal([]byte(tracksJSON), &p.Tracks)

		totalVotes := p.HumanCorrectCount + p.HumanIncorrectCount
		approval := 0.0
		dispute := 0.0
		if totalVotes > 0 {
			approval = (float64(p.HumanCorrectCount) / float64(totalVotes)) * 100.0
			dispute = (float64(p.HumanIncorrectCount) / float64(totalVotes)) * 100.0
		}

		entries = append(entries, LeaderboardEntry{
			Rank:           rank,
			Project:        p,
			CompositeScore: math.Round(humanScore*10) / 10,
			HumanApproval:  math.Round(approval*10) / 10,
			DisputeRate:    math.Round(dispute*10) / 10,
			TotalVotes:     totalVotes,
		})
		rank++
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	_ = rows.Close()

	for i := range entries {
		s.hydrateUserVerdictAndJudgement(ctx, &entries[i].Project, userID)
	}
	if entries == nil {
		entries = []LeaderboardEntry{}
	}
	return entries, total, nil
}

func (s *SQLiteStore) GetTrackStats(ctx context.Context) ([]TrackStats, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT j.value, COUNT(DISTINCT p.id), COUNT(DISTINCT CASE WHEN p.ai_score IS NOT NULL THEN p.id END), COALESCE(AVG(p.ai_score), 0)
		FROM projects p, json_each(p.tracks_json) j
		GROUP BY j.value
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	type agg struct {
		count  int
		judged int
		avg    float64
	}
	bySlug := make(map[string]agg)
	for rows.Next() {
		var slug string
		var a agg
		if err := rows.Scan(&slug, &a.count, &a.judged, &a.avg); err == nil {
			bySlug[slug] = a
		}
	}

	out := make([]TrackStats, 0, len(rubric.Tracks))
	for _, t := range rubric.Tracks {
		a := bySlug[t.Slug]
		out = append(out, TrackStats{
			Slug:         t.Slug,
			Name:         t.Name,
			Emoji:        t.Emoji,
			Color:        t.Color,
			ProjectCount: a.count,
			JudgedCount:  a.judged,
			AvgAIScore:   math.Round(a.avg*10) / 10,
		})
	}
	return out, nil
}

func (s *SQLiteStore) GetOrCreateUserProfile(ctx context.Context, userID, handle string) (*UserProfile, error) {
	if handle == "" {
		clean := strings.ToLower(strings.TrimSpace(userID))
		if len(clean) == 64 && isHexString(clean) {
			handle = clean[:6] + "..." + clean[len(clean)-4:]
		} else if len(clean) > 10 {
			handle = clean[:6] + "..." + clean[len(clean)-4:]
		} else {
			handle = "near-" + clean
		}
	}
	today := time.Now().UTC().Format("2006-01-02")
	_, _ = s.db.ExecContext(ctx, `
		INSERT OR IGNORE INTO user_profiles (user_id, handle, avatar_color, xp, streak_days, votes_count, comments_count, last_active_date)
		VALUES (?, ?, '#58CC02', 0, 1, 0, 0, ?)
	`, userID, handle, today)

	var p UserProfile
	err := s.db.QueryRowContext(ctx, `
		SELECT user_id, handle, avatar_color, xp, streak_days, votes_count, comments_count, last_active_date,
			x_handle, x_verified_at, x_verification_tweet_url
		FROM user_profiles WHERE user_id = ?
	`, userID).Scan(
		&p.UserID, &p.Handle, &p.AvatarColor, &p.XP, &p.StreakDays, &p.VotesCount, &p.CommentsCount, &p.LastActiveDate,
		&p.XHandle, &p.XVerifiedAt, &p.XVerificationTweetURL,
	)
	if err != nil {
		return nil, err
	}

	_ = s.db.QueryRowContext(ctx, `
		SELECT
			COALESCE(SUM(CASE WHEN verdict = 'correct' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN verdict = 'incorrect' THEN 1 ELSE 0 END), 0)
		FROM human_verdicts WHERE user_id = ?
	`, userID).Scan(&p.CorrectVotes, &p.IncorrectVotes)

	// Consensus match rate: % of user's votes that match the current human majority on those projects
	var matched, totalChecked int
	_ = s.db.QueryRowContext(ctx, `
		SELECT
			COALESCE(SUM(CASE
				WHEN (hv.verdict = 'correct' AND pr.human_correct_count >= pr.human_incorrect_count)
				  OR (hv.verdict = 'incorrect' AND pr.human_incorrect_count >= pr.human_correct_count)
				THEN 1 ELSE 0 END), 0),
			COUNT(*)
		FROM human_verdicts hv
		JOIN projects pr ON pr.id = hv.project_id
		WHERE hv.user_id = ?
	`, userID).Scan(&matched, &totalChecked)
	if totalChecked > 0 {
		p.ConsensusMatch = math.Round((float64(matched)/float64(totalChecked))*1000) / 10
	}
	p.EarlyCallsCount = matched
	p.ScoutScore = p.XP + matched*25 + p.StreakDays*10
	return &p, nil
}

// HydrateUpdatesCount fills UpdatesCount on a slice of projects sharing the same root project slug.
func (s *SQLiteStore) HydrateUpdatesCount(ctx context.Context, projects []Project) {
	if len(projects) == 0 {
		return
	}
	rootSet := make(map[string]struct{}, len(projects))
	roots := make([]string, 0, len(projects))
	for i := range projects {
		rk := projects[i].ParentProjectSlug
		if rk == "" {
			rk = projects[i].Slug
		}
		if rk == "" {
			continue
		}
		if _, ok := rootSet[rk]; !ok {
			rootSet[rk] = struct{}{}
			roots = append(roots, rk)
		}
	}
	if len(roots) == 0 {
		return
	}
	ph := strings.Repeat("?,", len(roots))
	ph = ph[:len(ph)-1]
	args := make([]any, 0, len(roots)*2)
	for _, r := range roots {
		args = append(args, r)
	}
	for _, r := range roots {
		args = append(args, r)
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT CASE WHEN parent_project_slug != '' THEN parent_project_slug ELSE slug END AS rk, COUNT(*)
		FROM projects
		WHERE parent_project_slug IN (`+ph+`) OR slug IN (`+ph+`)
		GROUP BY rk
	`, args...)
	if err != nil {
		return
	}
	defer rows.Close()
	counts := make(map[string]int, len(roots))
	for rows.Next() {
		var rk string
		var cnt int
		if err := rows.Scan(&rk, &cnt); err == nil {
			counts[rk] = cnt
		}
	}
	for i := range projects {
		rk := projects[i].ParentProjectSlug
		if rk == "" {
			rk = projects[i].Slug
		}
		if c, ok := counts[rk]; ok && c > 0 {
			projects[i].UpdatesCount = c
		} else {
			projects[i].UpdatesCount = 1
		}
	}
}

func (s *SQLiteStore) UpdateUserHandle(ctx context.Context, userID, handle, color string) (*UserProfile, error) {
	handle = strings.TrimSpace(handle)
	if handle == "" {
		return s.GetOrCreateUserProfile(ctx, userID, "")
	}
	if len(handle) > 36 {
		handle = handle[:36]
	}
	if color == "" {
		color = "#58CC02"
	}
	_, _ = s.GetOrCreateUserProfile(ctx, userID, handle)
	_, err := s.db.ExecContext(ctx, `UPDATE user_profiles SET handle = ?, avatar_color = ? WHERE user_id = ?`, handle, color, userID)
	if err != nil {
		return nil, err
	}
	_, _ = s.db.ExecContext(ctx, `UPDATE comments SET author_handle = ?, author_color = ? WHERE user_id = ?`, handle, color, userID)
	_, _ = s.db.ExecContext(ctx, `UPDATE human_verdicts SET user_handle = ? WHERE user_id = ?`, handle, userID)
	return s.GetOrCreateUserProfile(ctx, userID, handle)
}

func (s *SQLiteStore) GetUserActivity(ctx context.Context, userID string, limit int) ([]Project, error) {
	if limit <= 0 || limit > 50 {
		limit = 25
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT `+projectSelectCols+`, hv.verdict, hv.direction
		FROM human_verdicts hv
		JOIN projects p ON p.id = hv.project_id
		WHERE hv.user_id = ?
		ORDER BY hv.updated_at DESC
		LIMIT ?
	`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Project
	for rows.Next() {
		var p Project
		var shotsJSON, linksJSON, teamJSON, bountiesJSON, tracksJSON string
		var isWin, enr int
		var aiScore sql.NullFloat64
		var userVerdict, userDir string
		if err := rows.Scan(
			&p.ID, &p.Slug, &p.Name, &p.Tagline, &p.Pitch, &p.Description, &p.LogoURL,
			&shotsJSON, &p.RepoURL, &p.DemoURL, &p.VideoURL,
			&linksJSON, &teamJSON, &bountiesJSON, &p.PrimaryTrack, &tracksJSON,
			&p.EventSlug, &p.EventName, &p.LoopsURL, &isWin, &enr, &p.SubmittedAt,
			&aiScore, &p.HumanCorrectCount, &p.HumanIncorrectCount, &p.HumanTooLowCount, &p.HumanTooHighCount,
			&p.CommentsCount, &p.ImpressionsCount, &p.TotalWatchMS, &p.SharesCount,
			&p.OwnerUserID, &p.OwnerXHandle, &p.ClaimedAt, &p.ParentProjectSlug,
			&p.TokenAccount, &p.TokenLaunchID, &p.TokenPoolID, &p.TokenSymbol,
			&userVerdict, &userDir,
		); err != nil {
			return nil, err
		}
		p.IsWinner = isWin == 1
		p.Enriched = enr == 1
		if aiScore.Valid {
			v := aiScore.Float64
			p.AIScore = &v
		}
		p.UserVerdict = userVerdict
		p.UserVerdictDirection = userDir
		_ = json.Unmarshal([]byte(shotsJSON), &p.ScreenshotURLs)
		_ = json.Unmarshal([]byte(linksJSON), &p.Links)
		_ = json.Unmarshal([]byte(teamJSON), &p.Team)
		_ = json.Unmarshal([]byte(tracksJSON), &p.Tracks)
		out = append(out, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	_ = rows.Close()

	for i := range out {
		if j, err := s.GetAIJudgement(ctx, out[i].ID); err == nil && j != nil {
			out[i].AIJudgement = j
		}
	}
	if out == nil {
		out = []Project{}
	}
	return out, nil
}

func (s *SQLiteStore) GetProjectMedia(ctx context.Context, projectID string) (*ProjectMedia, error) {
	row := s.db.QueryRowContext(ctx, `
		SELECT project_id, kind, tweet_id, x_url, embed_url, video_url, poster_url,
			photo_urls_json, tweet_text, author_handle, author_name, author_avatar,
			duration_ms, width, height, resolved_at
		FROM project_media
		WHERE project_id = ?
	`, projectID)

	var m ProjectMedia
	var photosJSON string
	err := row.Scan(
		&m.ProjectID, &m.Kind, &m.TweetID, &m.XURL, &m.EmbedURL, &m.VideoURL, &m.PosterURL,
		&photosJSON, &m.TweetText, &m.AuthorHandle, &m.AuthorName, &m.AuthorAvatar,
		&m.DurationMS, &m.Width, &m.Height, &m.ResolvedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(photosJSON), &m.PhotoURLs)
	m.Cached = true
	return &m, nil
}

func (s *SQLiteStore) SaveProjectMedia(ctx context.Context, m *ProjectMedia) error {
	if m.ResolvedAt == "" {
		m.ResolvedAt = time.Now().UTC().Format(time.RFC3339)
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO project_media (
			project_id, kind, tweet_id, x_url, embed_url, video_url, poster_url,
			photo_urls_json, tweet_text, author_handle, author_name, author_avatar,
			duration_ms, width, height, resolved_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(project_id) DO UPDATE SET
			kind = excluded.kind,
			tweet_id = excluded.tweet_id,
			x_url = excluded.x_url,
			embed_url = excluded.embed_url,
			video_url = excluded.video_url,
			poster_url = excluded.poster_url,
			photo_urls_json = excluded.photo_urls_json,
			tweet_text = excluded.tweet_text,
			author_handle = excluded.author_handle,
			author_name = excluded.author_name,
			author_avatar = excluded.author_avatar,
			duration_ms = excluded.duration_ms,
			width = excluded.width,
			height = excluded.height,
			resolved_at = excluded.resolved_at
	`,
		m.ProjectID, m.Kind, m.TweetID, m.XURL, m.EmbedURL, m.VideoURL, m.PosterURL,
		marshalOr(m.PhotoURLs, "[]"), m.TweetText, m.AuthorHandle, m.AuthorName, m.AuthorAvatar,
		m.DurationMS, m.Width, m.Height, m.ResolvedAt,
	)
	return err
}

const activeVisitorWindowSec = 180

func (s *SQLiteStore) RecordVisitorPing(ctx context.Context, visitorID string) (*VisitorStats, error) {
	now := time.Now().UTC().Unix()
	if visitorID != "" && visitorID != "guest-viewer" {
		if _, err := s.db.ExecContext(ctx, `
			INSERT INTO visitor_sessions (visitor_id, first_seen_at, last_seen_at)
			VALUES (?, ?, ?)
			ON CONFLICT(visitor_id) DO UPDATE SET last_seen_at = excluded.last_seen_at
		`, visitorID, now, now); err != nil {
			return nil, err
		}
	}
	return s.GetVisitorStats(ctx)
}

func (s *SQLiteStore) GetVisitorStats(ctx context.Context) (*VisitorStats, error) {
	cutoff := time.Now().UTC().Unix() - activeVisitorWindowSec
	var stats VisitorStats
	stats.WindowSeconds = activeVisitorWindowSec
	if err := s.db.QueryRowContext(ctx, `
		SELECT
			COUNT(*),
			COALESCE(SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END), 0)
		FROM visitor_sessions
	`, cutoff).Scan(&stats.AllTimeVisitors, &stats.CurrentVisitors); err != nil {
		return nil, err
	}
	return &stats, nil
}

func marshalOr(v any, fallback string) string {
	b, err := json.Marshal(v)
	if err != nil || string(b) == "null" {
		return fallback
	}
	return string(b)
}

func newID(prefix string) string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return prefix + "_" + hex.EncodeToString(b[:])
}

func isHexString(s string) bool {
	if s == "" {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
			return false
		}
	}
	return true
}
