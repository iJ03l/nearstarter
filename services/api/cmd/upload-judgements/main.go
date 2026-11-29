package main

import (
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/iJ03l/nearstarter/services/api/internal/judge"
	"github.com/iJ03l/nearstarter/services/api/internal/loops"
	"github.com/iJ03l/nearstarter/services/api/internal/rubric"
	"github.com/iJ03l/nearstarter/services/api/internal/store"
)

type seedFile struct {
	Projects []loops.ProjectDetail `json:"projects"`
}

type d1Resp struct {
	Success bool `json:"success"`
	Errors  []struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"errors"`
}

func main() {
	seedPath := flag.String("projects", "../../data/near-projects.json", "Input loops.house near-projects.json")
	outPath := flag.String("out", "../../data/ai-judgements.json", "Offline AI judgements JSON file (read or generated)")
	generate := flag.Bool("generate", false, "Generate offline Loops.house AI judgements JSON from projects file")
	uploadD1 := flag.Bool("upload-d1", false, "Bulk upload AI judgements directly into Cloudflare D1")
	accountID := flag.String("account", "", "Cloudflare Account ID (for -upload-d1)")
	dbID := flag.String("db", "", "Cloudflare D1 Database UUID (for -upload-d1)")
	batchSize := flag.Int("batch", 20, "Rows per multi-row SQL batch when uploading to D1")
	flag.Parse()

	var judgements []store.AIJudgement

	if *generate {
		raw, err := os.ReadFile(*seedPath)
		if err != nil {
			log.Fatalf("read projects json: %v", err)
		}
		var sf seedFile
		if err := json.Unmarshal(raw, &sf); err != nil {
			log.Fatalf("parse projects json: %v", err)
		}
		eng := judge.NewEngine(nil)
		ctx := context.Background()
		t0 := time.Now()
		judgements = make([]store.AIJudgement, 0, len(sf.Projects))
		for _, d := range sf.Projects {
			if d.ID == "" || d.Slug == "" {
				continue
			}
			primaryTrack, allTracks := rubric.ResolveTracks(d.PrimaryTrack, d.Tracks, d.Name, d.Tagline, d.Description, d.RepoURL)
			p := &store.Project{
				ID:             d.ID,
				Slug:           d.Slug,
				Name:           d.Name,
				Tagline:        d.Tagline,
				Pitch:          d.Pitch,
				Description:    d.Description,
				RepoURL:        d.RepoURL,
				DemoURL:        d.DemoURL,
				VideoURL:       d.VideoURL,
				Links:          d.Links,
				Team:           d.Team,
				PrimaryTrack:   primaryTrack,
				Tracks:         allTracks,
				SubmittedAt:    d.SubmittedAt,
			}
			j := eng.EvaluateOffline(ctx, p, false)
			judgements = append(judgements, *j)
		}
		b, err := json.MarshalIndent(judgements, "", "  ")
		if err != nil {
			log.Fatalf("marshal judgements: %v", err)
		}
		if err := os.WriteFile(*outPath, b, 0o644); err != nil {
			log.Fatalf("write %s: %v", *outPath, err)
		}
		log.Printf("[upload-judgements] Generated %d offline Loops.house AI judgements -> %s (%s)", len(judgements), *outPath, time.Since(t0).Round(time.Millisecond))
	} else {
		raw, err := os.ReadFile(*outPath)
		if err != nil {
			log.Fatalf("read %s: %v (pass -generate to create it first)", *outPath, err)
		}
		if err := json.Unmarshal(raw, &judgements); err != nil {
			log.Fatalf("parse %s: %v", *outPath, err)
		}
		log.Printf("[upload-judgements] Loaded %d offline AI judgements from %s", len(judgements), *outPath)
	}

	if !*uploadD1 {
		return
	}

	token := strings.TrimSpace(os.Getenv("CF_API_TOKEN"))
	if token == "" {
		token = readWranglerOAuthToken()
	}
	if *accountID == "" || *dbID == "" || token == "" {
		log.Fatal("for -upload-d1 provide -account <id> -db <uuid> and wrangler/CF_API_TOKEN auth")
	}

	client := &http.Client{Timeout: 45 * time.Second}
	endpoint := fmt.Sprintf("https://api.cloudflare.com/client/v4/accounts/%s/d1/database/%s/query", *accountID, *dbID)

	execSQL := func(sqlStmt string) error {
		payload, _ := json.Marshal(map[string]string{"sql": sqlStmt})
		var lastErr error
		for attempt := 0; attempt < 8; attempt++ {
			if attempt > 0 {
				sleepDuration := time.Duration(attempt) * 3000 * time.Millisecond
				time.Sleep(sleepDuration)
			}
			req, err := http.NewRequest(http.MethodPost, endpoint, bytes.NewReader(payload))
			if err != nil {
				return err
			}
			req.Header.Set("Authorization", "Bearer "+token)
			req.Header.Set("Content-Type", "application/json")
			resp, err := client.Do(req)
			if err != nil {
				lastErr = err
				continue
			}
			body, _ := io.ReadAll(resp.Body)
			resp.Body.Close()
			if resp.StatusCode == 429 {
				lastErr = fmt.Errorf("HTTP 429: %s", string(body))
				time.Sleep(time.Duration(attempt+1) * 4000 * time.Millisecond)
				continue
			}
			if resp.StatusCode >= 500 {
				lastErr = fmt.Errorf("HTTP %d: %s", resp.StatusCode, string(body))
				continue
			}
			var parsed d1Resp
			_ = json.Unmarshal(body, &parsed)
			if resp.StatusCode >= 400 || !parsed.Success {
				return fmt.Errorf("D1 HTTP %d: %s", resp.StatusCode, string(body))
			}
			return nil
		}
		return lastErr
	}

	total := len(judgements)
	t0 := time.Now()
	uploaded := 0
	log.Printf("[upload-judgements] Uploading %d AI judgements to Cloudflare D1 in batches of %d...", total, *batchSize)

	for start := 0; start < total; start += *batchSize {
		end := start + *batchSize
		if end > total {
			end = total
		}
		var sb strings.Builder
		sb.WriteString(`INSERT INTO ai_judgements (project_id, judge_id, model_name, engine_mode, track_slug, overall_score, grand_prize_score, verdict_tier, headline, summary, track_criteria_json, grand_prize_criteria_json, strengths_json, weaknesses_json, tech_markers_found_json, repo_evidence_json, judged_at) VALUES `)
		for i, j := range judgements[start:end] {
			if i > 0 {
				sb.WriteString(",")
			}
			fmt.Fprintf(&sb, "(%s,%s,%s,%s,%s,%.2f,%.2f,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
				sqlQuote(j.ProjectID),
				sqlQuote(j.JudgeID),
				sqlQuote(j.ModelName),
				sqlQuote(j.EngineMode),
				sqlQuote(j.TrackSlug),
				j.OverallScore,
				j.GrandPrizeScore,
				sqlQuote(j.VerdictTier),
				sqlQuote(j.Headline),
				sqlQuote(j.Summary),
				sqlQuote(jsonOr(j.TrackCriteria, "[]")),
				sqlQuote(jsonOr(j.GrandPrizeCriteria, "[]")),
				sqlQuote(jsonOr(j.Strengths, "[]")),
				sqlQuote(jsonOr(j.Weaknesses, "[]")),
				sqlQuote(jsonOr(j.TechMarkersFound, "[]")),
				sqlQuote(jsonOr(j.RepoEvidence, "{}")),
				sqlQuote(j.JudgedAt),
			)
		}
		sb.WriteString(` ON CONFLICT(project_id) DO UPDATE SET judge_id=excluded.judge_id, model_name=excluded.model_name, engine_mode=excluded.engine_mode, track_slug=excluded.track_slug, overall_score=excluded.overall_score, grand_prize_score=excluded.grand_prize_score, verdict_tier=excluded.verdict_tier, headline=excluded.headline, summary=excluded.summary, track_criteria_json=excluded.track_criteria_json, grand_prize_criteria_json=excluded.grand_prize_criteria_json, strengths_json=excluded.strengths_json, weaknesses_json=excluded.weaknesses_json, tech_markers_found_json=excluded.tech_markers_found_json, repo_evidence_json=excluded.repo_evidence_json, judged_at=excluded.judged_at;`)

		if err := execSQL(sb.String()); err != nil {
			log.Fatalf("upload batch %d..%d failed: %v", start, end, err)
		}
		uploaded += (end - start)
		time.Sleep(150 * time.Millisecond)
		if uploaded%300 == 0 || end == total {
			log.Printf("[upload-judgements] Progress: %d / %d uploaded (elapsed %s)", uploaded, total, time.Since(t0).Round(time.Millisecond))
		}
	}

	// Single fast SQL statement to sync all projects.ai_score from uploaded ai_judgements
	if err := execSQL(`UPDATE projects SET ai_score = (SELECT overall_score FROM ai_judgements WHERE ai_judgements.project_id = projects.id) WHERE id IN (SELECT project_id FROM ai_judgements);`); err != nil {
		log.Fatalf("sync projects.ai_score failed: %v", err)
	}
	log.Printf("[upload-judgements] COMPLETE: %d offline AI judgements uploaded & synced to Cloudflare D1 (%s)", uploaded, time.Since(t0).Round(time.Millisecond))
}

func sqlQuote(s string) string {
	s = strings.ReplaceAll(s, "\x00", "")
	return "'" + strings.ReplaceAll(s, "'", "''") + "'"
}

func jsonOr(v any, fallback string) string {
	b, err := json.Marshal(v)
	if err != nil || string(b) == "null" {
		return fallback
	}
	return string(b)
}

func readWranglerOAuthToken() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	raw, err := os.ReadFile(filepath.Join(home, ".config", ".wrangler", "config", "default.toml"))
	if err != nil {
		return ""
	}
	re := regexp.MustCompile(`oauth_token\s*=\s*"([^"]+)"`)
	if m := re.FindStringSubmatch(string(raw)); len(m) == 2 {
		return m[1]
	}
	return ""
}
