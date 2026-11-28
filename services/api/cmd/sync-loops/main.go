package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"

	"github.com/iJ03l/nearstarter/services/api/internal/loops"
)

type ExportPayload struct {
	EventSlug   string                `json:"eventSlug"`
	SyncedAt    string                `json:"syncedAt"`
	TotalListed int                   `json:"totalListed"`
	TotalSynced int                   `json:"totalSynced"`
	Enriched    int                   `json:"enriched"`
	Projects    []loops.ProjectDetail `json:"projects"`
}

func main() {
	outPath := flag.String("out", "../../data/near-projects.json", "output JSON file path")
	workers := flag.Int("workers", 24, "concurrent page/detail workers")
	enrichAll := flag.Bool("enrich-all", true, "fetch full detail pages (description, repo, demo, team) for every project")
	enrichLimit := flag.Int("enrich-limit", 0, "optional cap on number of projects to enrich (0 = all)")
	flag.Parse()

	start := time.Now()
	ctx := context.Background()
	client := loops.NewClient()

	fmt.Printf("[sync-loops] Fetching page 1 of %s...\n", loops.NearEventSlug)
	first, err := client.FetchListPage(ctx, loops.NearEventSlug, 1)
	if err != nil {
		fmt.Fprintf(os.Stderr, "failed to fetch page 1: %v\n", err)
		os.Exit(1)
	}

	pageSize := first.PageSize
	if pageSize <= 0 {
		pageSize = 9
	}
	totalPages := int(math.Ceil(float64(first.Total) / float64(pageSize)))
	fmt.Printf("[sync-loops] Found %d NEAR Hackathon projects across %d pages (pageSize=%d)\n", first.Total, totalPages, pageSize)

	// Collect all list rows concurrently
	pageResults := make([][]loops.ListRow, totalPages+1)
	pageResults[1] = first.Rows

	var listFailed atomic.Int64
	var listDone atomic.Int64
	listDone.Store(1)

	pageCh := make(chan int, totalPages)
	for p := 2; p <= totalPages; p++ {
		pageCh <- p
	}
	close(pageCh)

	var wg sync.WaitGroup
	listWorkers := *workers
	if listWorkers > 24 {
		listWorkers = 24
	}
	for i := 0; i < listWorkers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for p := range pageCh {
				res, err := client.FetchListPage(ctx, loops.NearEventSlug, p)
				if err != nil {
					listFailed.Add(1)
					fmt.Fprintf(os.Stderr, "[sync-loops] page %d error: %v\n", p, err)
					continue
				}
				pageResults[p] = res.Rows
				done := listDone.Add(1)
				if done%50 == 0 || int(done) == totalPages {
					fmt.Printf("[sync-loops] Listed %d/%d pages (%.1fs)\n", done, totalPages, time.Since(start).Seconds())
				}
			}
		}()
	}
	wg.Wait()

	// Deduplicate by slug preserving order
	seen := make(map[string]struct{}, first.Total)
	allRows := make([]loops.ListRow, 0, first.Total)
	for p := 1; p <= totalPages; p++ {
		for _, row := range pageResults[p] {
			if _, ok := seen[row.Slug]; ok {
				continue
			}
			seen[row.Slug] = struct{}{}
			allRows = append(allRows, row)
		}
	}
	fmt.Printf("[sync-loops] Collected %d unique projects (failed pages: %d) in %.1fs\n", len(allRows), listFailed.Load(), time.Since(start).Seconds())

	projects := make([]loops.ProjectDetail, len(allRows))
	for i, r := range allRows {
		projects[i] = loops.ProjectDetail{
			ID:             r.ID,
			Slug:           r.Slug,
			Name:           r.Name,
			Tagline:        r.Tagline,
			Pitch:          r.Pitch,
			Description:    r.Pitch,
			LogoURL:        r.LogoURL,
			ScreenshotURLs: r.ScreenshotURLs,
			SubmittedAt:    r.SubmittedAt,
			EventSlug:      r.EventSlug,
			EventName:      r.EventName,
			IsWinner:       r.IsWinner,
			LoopsURL:       fmt.Sprintf("%s/explore-projects/%s", loops.BaseURL, r.Slug),
			Enriched:       false,
		}
	}

	var enrichedCount atomic.Int64
	if *enrichAll {
		limit := len(allRows)
		if *enrichLimit > 0 && *enrichLimit < limit {
			limit = *enrichLimit
		}
		fmt.Printf("[sync-loops] Enriching %d project detail pages with %d workers...\n", limit, *workers)

		idxCh := make(chan int, limit)
		for i := 0; i < limit; i++ {
			idxCh <- i
		}
		close(idxCh)

		var detailFailed atomic.Int64
		var detailDone atomic.Int64

		for w := 0; w < *workers; w++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for idx := range idxCh {
					detail, err := client.FetchProjectDetail(ctx, allRows[idx])
					if err != nil {
						detailFailed.Add(1)
					} else if detail != nil {
						projects[idx] = *detail
						if detail.Enriched {
							enrichedCount.Add(1)
						}
					}
					done := detailDone.Add(1)
					if done%200 == 0 || int(done) == limit {
						fmt.Printf("[sync-loops] Enriched %d/%d projects (failed: %d, elapsed: %.1fs)\n", done, limit, detailFailed.Load(), time.Since(start).Seconds())
					}
				}
			}()
		}
		wg.Wait()
	}

	if err := os.MkdirAll(filepath.Dir(*outPath), 0o755); err != nil {
		fmt.Fprintf(os.Stderr, "mkdir failed: %v\n", err)
		os.Exit(1)
	}

	payload := ExportPayload{
		EventSlug:   loops.NearEventSlug,
		SyncedAt:    time.Now().UTC().Format(time.RFC3339),
		TotalListed: first.Total,
		TotalSynced: len(projects),
		Enriched:    int(enrichedCount.Load()),
		Projects:    projects,
	}

	encoded, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		fmt.Fprintf(os.Stderr, "json marshal failed: %v\n", err)
		os.Exit(1)
	}
	if err := os.WriteFile(*outPath, encoded, 0o644); err != nil {
		fmt.Fprintf(os.Stderr, "write failed: %v\n", err)
		os.Exit(1)
	}

	fmt.Printf("[sync-loops] DONE! Saved %d projects (%d enriched) to %s in %.1fs\n",
		payload.TotalSynced, payload.Enriched, *outPath, time.Since(start).Seconds())
}
