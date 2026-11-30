package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/iJ03l/nearstarter/services/api/internal/judge"
	"github.com/iJ03l/nearstarter/services/api/internal/loops"
	"github.com/iJ03l/nearstarter/services/api/internal/server"
	"github.com/iJ03l/nearstarter/services/api/internal/store"
)

type seedFile struct {
	Projects []loops.ProjectDetail `json:"projects"`
}

func main() {
	port := envOr("PORT", "8080")
	dbPath := envOr("DB_PATH", "./data/nearstarter.db")
	schemaPath := envOr("SCHEMA_PATH", "../../infra/d1/migrations/0001_init.sql")
	seedPath := envOr("SEED_PATH", "../../data/near-projects.json")

	st, err := store.NewSQLiteStore(dbPath)
	if err != nil {
		log.Fatalf("open sqlite store: %v", err)
	}
	defer st.Close()

	schemaBytes, err := readFirstExisting(schemaPath, "./migrations/0001_init.sql", "/app/migrations/0001_init.sql")
	if err != nil {
		log.Fatalf("read schema migration: %v", err)
	}

	ctx := context.Background()
	if err := st.Migrate(ctx, string(schemaBytes)); err != nil {
		log.Fatalf("migrate db: %v", err)
	}
	for _, extraMig := range []string{
		"../../infra/d1/migrations/0002_visitors.sql",
		"../../infra/d1/migrations/0003_claims_near_projects.sql",
		"../../infra/d1/migrations/0004_project_tokens.sql",
	} {
		if raw, err := os.ReadFile(extraMig); err == nil {
			_ = st.Migrate(ctx, string(raw))
		}
	}

	count, err := st.CountProjects(ctx)
	if err != nil {
		log.Fatalf("count projects: %v", err)
	}
	if count == 0 {
		if raw, err := readFirstExisting(seedPath, "./data/near-projects.json", "/app/data/near-projects.json"); err == nil {
			var sf seedFile
			if err := json.Unmarshal(raw, &sf); err != nil {
				log.Printf("[seed] failed to parse %s: %v", seedPath, err)
			} else {
				t0 := time.Now()
				n, err := st.BulkUpsertProjects(ctx, sf.Projects)
				if err != nil {
					log.Printf("[seed] upsert warning (%d inserted): %v", n, err)
				} else {
					log.Printf("[seed] Loaded %d NEAR Hackathon projects from loops.house snapshot in %s", n, time.Since(t0).Round(time.Millisecond))
				}
			}
		} else {
			log.Printf("[seed] No local seed snapshot found at %s (run cmd/sync-loops or POST /api/admin/sync)", seedPath)
		}
	} else {
		log.Printf("[db] Ready with %d NEAR Hackathon projects in %s", count, filepath.Clean(dbPath))
	}

	judgeEngine := judge.NewEngine(st)
	api := server.New(st, judgeEngine)

	// Load offline-judged verdicts if present locally (judging is done offline & uploaded, never on the server)
	if rawJ, err := readFirstExisting(envOr("JUDGEMENTS_PATH", "../../data/ai-judgements.json"), "./data/ai-judgements.json"); err == nil {
		var uploaded []store.AIJudgement
		if err := json.Unmarshal(rawJ, &uploaded); err == nil && len(uploaded) > 0 {
			loaded := 0
			for i := range uploaded {
				if err := st.SaveAIJudgement(ctx, &uploaded[i]); err == nil {
					loaded++
				}
			}
			log.Printf("[judgements] Loaded %d pre-uploaded AI verdicts into local DB", loaded)
		}
	}

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           api,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("[nearstarter-api] Go backend listening on http://0.0.0.0:%s", port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("listen: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh
	log.Println("[nearstarter-api] Shutting down gracefully...")
	shutCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutCtx)
}

func envOr(k, fallback string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return fallback
}

func readFirstExisting(paths ...string) ([]byte, error) {
	var lastErr error
	for _, p := range paths {
		if b, err := os.ReadFile(p); err == nil {
			return b, nil
		} else {
			lastErr = err
		}
	}
	return nil, lastErr
}
