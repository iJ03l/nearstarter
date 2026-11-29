package main

import (
	"bytes"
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

	"github.com/iJ03l/nearstarter/services/api/internal/loops"
	"github.com/iJ03l/nearstarter/services/api/internal/rubric"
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
	accountID := flag.String("account", "", "Cloudflare Account ID")
	dbID := flag.String("db", "", "Cloudflare D1 Database UUID")
	schemaPath := flag.String("schema", "../../infra/d1/migrations/0001_init.sql", "Path to SQL schema file")
	seedPath := flag.String("seed", "../../data/near-projects.json", "Path to loops.house near-projects.json")
	batchSize := flag.Int("batch", 25, "Rows per multi-row INSERT statement")
	flag.Parse()

	token := strings.TrimSpace(os.Getenv("CF_API_TOKEN"))
	if token == "" {
		token = readWranglerOAuthToken()
	}
	if *accountID == "" || *dbID == "" || token == "" {
		log.Fatal("usage: seed-d1 -account <id> -db <uuid> (token via CF_API_TOKEN or ~/.config/.wrangler/config/default.toml)")
	}

	client := &http.Client{Timeout: 45 * time.Second}
	endpoint := fmt.Sprintf("https://api.cloudflare.com/client/v4/accounts/%s/d1/database/%s/query", *accountID, *dbID)

	execSQL := func(sqlStmt string) error {
		payload, _ := json.Marshal(map[string]string{"sql": sqlStmt})
		var lastErr error
		for attempt := 0; attempt < 4; attempt++ {
			if attempt > 0 {
				time.Sleep(time.Duration(attempt) * 1500 * time.Millisecond)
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
			if resp.StatusCode >= 500 || resp.StatusCode == 429 {
				lastErr = fmt.Errorf("HTTP %d: %s", resp.StatusCode, string(body))
				continue
			}
			var parsed d1Resp
			_ = json.Unmarshal(body, &parsed)
			if resp.StatusCode >= 400 || !parsed.Success {
				return fmt.Errorf("D1 error HTTP %d: %s", resp.StatusCode, string(body))
			}
			return nil
		}
		return lastErr
	}

	// 1. Apply D1 schema migration
	schemaBytes, err := os.ReadFile(*schemaPath)
	if err != nil {
		log.Fatalf("read schema: %v", err)
	}
	log.Printf("[seed-d1] Applying schema migration %s...", *schemaPath)
	if err := execSQL(string(schemaBytes)); err != nil {
		log.Fatalf("apply schema: %v", err)
	}
	log.Printf("[seed-d1] Schema applied successfully!")

	// 2. Load and batch-upsert all 2,465 NEAR Hackathon projects
	raw, err := os.ReadFile(*seedPath)
	if err != nil {
		log.Fatalf("read seed json: %v", err)
	}
	var sf seedFile
	if err := json.Unmarshal(raw, &sf); err != nil {
		log.Fatalf("parse seed json: %v", err)
	}

	now := time.Now().UTC().Format(time.RFC3339)
	total := len(sf.Projects)
	log.Printf("[seed-d1] Seeding %d NEAR Hackathon projects into Cloudflare D1 in batches of %d...", total, *batchSize)
	t0 := time.Now()

	seeded := 0
	for start := 0; start < total; start += *batchSize {
		end := start + *batchSize
		if end > total {
			end = total
		}
		var sb strings.Builder
		sb.WriteString(`INSERT INTO projects (id, slug, name, tagline, pitch, description, logo_url, screenshot_urls_json, repo_url, demo_url, video_url, links_json, team_json, won_bounties_json, primary_track, tracks_json, event_slug, event_name, loops_url, is_winner, enriched, submitted_at, synced_at) VALUES `)
		first := true
		batchCount := 0
		for _, p := range sf.Projects[start:end] {
			if p.ID == "" || p.Slug == "" {
				continue
			}
			primaryTrack, allTracks := rubric.ResolveTracks(p.PrimaryTrack, p.Tracks, p.Name, p.Tagline, p.Description, p.RepoURL)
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

			if !first {
				sb.WriteString(",")
			}
			first = false
			fmt.Fprintf(&sb, "(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%d,%d,%s,%s)",
				sqlQuote(p.ID),
				sqlQuote(p.Slug),
				sqlQuote(p.Name),
				sqlQuote(p.Tagline),
				sqlQuote(p.Pitch),
				sqlQuote(p.Description),
				sqlQuote(p.LogoURL),
				sqlQuote(jsonOr(p.ScreenshotURLs, "[]")),
				sqlQuote(p.RepoURL),
				sqlQuote(p.DemoURL),
				sqlQuote(p.VideoURL),
				sqlQuote(jsonOr(p.Links, "[]")),
				sqlQuote(jsonOr(p.Team, "[]")),
				sqlQuote(jsonOr(p.WonBounties, "[]")),
				sqlQuote(primaryTrack),
				sqlQuote(jsonOr(allTracks, `["open-innovation"]`)),
				sqlQuote(evSlug),
				sqlQuote(evName),
				sqlQuote(loopsURL),
				isWin,
				enr,
				sqlQuote(p.SubmittedAt),
				sqlQuote(now),
			)
			batchCount++
		}
		if batchCount == 0 {
			continue
		}
		sb.WriteString(` ON CONFLICT(id) DO UPDATE SET slug=excluded.slug, name=excluded.name, tagline=excluded.tagline, pitch=excluded.pitch, description=excluded.description, logo_url=excluded.logo_url, screenshot_urls_json=excluded.screenshot_urls_json, repo_url=excluded.repo_url, demo_url=excluded.demo_url, video_url=excluded.video_url, links_json=excluded.links_json, team_json=excluded.team_json, won_bounties_json=excluded.won_bounties_json, primary_track=excluded.primary_track, tracks_json=excluded.tracks_json, loops_url=excluded.loops_url, is_winner=excluded.is_winner, enriched=excluded.enriched, submitted_at=excluded.submitted_at, synced_at=excluded.synced_at;`)

		if err := execSQL(sb.String()); err != nil {
			log.Fatalf("batch %d..%d failed: %v", start, end, err)
		}
		seeded += batchCount
		if seeded%250 == 0 || end == total {
			log.Printf("[seed-d1] Progress: %d / %d projects seeded (elapsed %s)", seeded, total, time.Since(t0).Round(time.Millisecond))
		}
	}

	log.Printf("[seed-d1] COMPLETE: %d NEAR Hackathon projects live in Cloudflare D1 (%s)", seeded, time.Since(t0).Round(time.Millisecond))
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
