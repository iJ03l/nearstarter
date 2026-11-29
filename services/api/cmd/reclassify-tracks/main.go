package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"

	"github.com/iJ03l/nearstarter/services/api/internal/loops"
	"github.com/iJ03l/nearstarter/services/api/internal/rubric"
	"github.com/iJ03l/nearstarter/services/api/internal/store"
)

type projectsFile struct {
	Projects []loops.ProjectDetail `json:"projects"`
}

type kvEntry struct {
	Key   string `json:"key"`
	Value string `json:"value"`
}

func main() {
	projectsPath := flag.String("projects", "../../data/near-projects.json", "Path to near-projects.json")
	judgementsPath := flag.String("judgements", "../../data/ai-judgements.json", "Path to ai-judgements.json")
	sqlOutPath := flag.String("sql-out", "", "Optional path to write batch D1 SQL updates")
	kvOutPath := flag.String("kv-out", "", "Optional path to write KV bulk JSON for changed judgements")
	flag.Parse()

	pRaw, err := os.ReadFile(*projectsPath)
	if err != nil {
		log.Fatalf("read projects: %v", err)
	}
	var pf projectsFile
	if err := json.Unmarshal(pRaw, &pf); err != nil {
		log.Fatalf("parse projects: %v", err)
	}

	jRaw, err := os.ReadFile(*judgementsPath)
	if err != nil {
		log.Fatalf("read judgements: %v", err)
	}
	var judgements []store.AIJudgement
	if err := json.Unmarshal(jRaw, &judgements); err != nil {
		log.Fatalf("parse judgements: %v", err)
	}

	projByID := make(map[string]loops.ProjectDetail, len(pf.Projects))
	newPrimary := make(map[string]string, len(pf.Projects))
	newAllTracks := make(map[string][]string, len(pf.Projects))
	for _, p := range pf.Projects {
		projByID[p.ID] = p
		pt, all := rubric.ResolveTracks(p.PrimaryTrack, p.Tracks, p.Name, p.Tagline, p.Description, p.RepoURL)
		newPrimary[p.ID] = pt
		newAllTracks[p.ID] = all
	}

	changedJudgements := make([]store.AIJudgement, 0)
	kvEntries := make([]kvEntry, 0)

	for i := range judgements {
		j := &judgements[i]
		p, ok := projByID[j.ProjectID]
		if !ok {
			continue
		}
		targetSlug := newPrimary[j.ProjectID]
		if j.TrackSlug != targetSlug {
			oldTrack := rubric.GetTrack(j.TrackSlug)
			newTrack := rubric.GetTrack(targetSlug)

			j.TrackSlug = targetSlug
			j.Headline = strings.ReplaceAll(j.Headline, oldTrack.Name, newTrack.Name)
			j.Summary = strings.ReplaceAll(j.Summary, oldTrack.Name, newTrack.Name)

			for cIdx := range j.TrackCriteria {
				c := &j.TrackCriteria[cIdx]
				c.Rationale = strings.ReplaceAll(c.Rationale, oldTrack.Name, newTrack.Name)
				for eIdx := range c.Evidence {
					c.Evidence[eIdx] = strings.ReplaceAll(c.Evidence[eIdx], oldTrack.Name, newTrack.Name)
				}
				if cIdx < len(newTrack.Criteria) && newTrack.Criteria[cIdx].Name == c.Name {
					c.Description = newTrack.Criteria[cIdx].Description
				}
			}
			changedJudgements = append(changedJudgements, *j)
			if encoded, err := json.Marshal(j); err == nil {
				kvEntries = append(kvEntries, kvEntry{
					Key:   "judge:" + p.Slug,
					Value: string(encoded),
				})
			}
		}
	}

	updatedJSON, err := json.MarshalIndent(judgements, "", "  ")
	if err != nil {
		log.Fatalf("marshal judgements: %v", err)
	}
	if err := os.WriteFile(*judgementsPath, updatedJSON, 0o644); err != nil {
		log.Fatalf("write judgements: %v", err)
	}
	log.Printf("[reclassify-tracks] Updated %d / %d judgements in %s", len(changedJudgements), len(judgements), *judgementsPath)

	if *sqlOutPath != "" {
		if err := os.MkdirAll(filepath.Dir(*sqlOutPath), 0o755); err != nil {
			log.Fatalf("mkdir sql-out: %v", err)
		}
		var sb strings.Builder
		const batch = 40
		for start := 0; start < len(pf.Projects); start += batch {
			end := start + batch
			if end > len(pf.Projects) {
				end = len(pf.Projects)
			}
			sb.WriteString("UPDATE projects SET primary_track = CASE id ")
			for _, p := range pf.Projects[start:end] {
				fmt.Fprintf(&sb, "WHEN %s THEN %s ", sqlQ(p.ID), sqlQ(newPrimary[p.ID]))
			}
			sb.WriteString("END, tracks_json = CASE id ")
			for _, p := range pf.Projects[start:end] {
				tj, _ := json.Marshal(newAllTracks[p.ID])
				fmt.Fprintf(&sb, "WHEN %s THEN %s ", sqlQ(p.ID), sqlQ(string(tj)))
			}
			sb.WriteString("END WHERE id IN (")
			for i, p := range pf.Projects[start:end] {
				if i > 0 {
					sb.WriteByte(',')
				}
				sb.WriteString(sqlQ(p.ID))
			}
			sb.WriteString(");\n")
		}

		for start := 0; start < len(changedJudgements); start += 20 {
			end := start + 20
			if end > len(changedJudgements) {
				end = len(changedJudgements)
			}
			sb.WriteString("UPDATE ai_judgements SET track_slug = CASE project_id ")
			for _, j := range changedJudgements[start:end] {
				fmt.Fprintf(&sb, "WHEN %s THEN %s ", sqlQ(j.ProjectID), sqlQ(j.TrackSlug))
			}
			sb.WriteString("END, headline = CASE project_id ")
			for _, j := range changedJudgements[start:end] {
				fmt.Fprintf(&sb, "WHEN %s THEN %s ", sqlQ(j.ProjectID), sqlQ(j.Headline))
			}
			sb.WriteString("END, summary = CASE project_id ")
			for _, j := range changedJudgements[start:end] {
				fmt.Fprintf(&sb, "WHEN %s THEN %s ", sqlQ(j.ProjectID), sqlQ(j.Summary))
			}
			sb.WriteString("END, track_criteria_json = CASE project_id ")
			for _, j := range changedJudgements[start:end] {
				cb, _ := json.Marshal(j.TrackCriteria)
				fmt.Fprintf(&sb, "WHEN %s THEN %s ", sqlQ(j.ProjectID), sqlQ(string(cb)))
			}
			sb.WriteString("END WHERE project_id IN (")
			for i, j := range changedJudgements[start:end] {
				if i > 0 {
					sb.WriteByte(',')
				}
				sb.WriteString(sqlQ(j.ProjectID))
			}
			sb.WriteString(");\n")
		}

		if err := os.WriteFile(*sqlOutPath, []byte(sb.String()), 0o644); err != nil {
			log.Fatalf("write sql-out: %v", err)
		}
		log.Printf("[reclassify-tracks] Wrote D1 batch SQL -> %s", *sqlOutPath)
	}

	if *kvOutPath != "" {
		if err := os.MkdirAll(filepath.Dir(*kvOutPath), 0o755); err != nil {
			log.Fatalf("mkdir kv-out: %v", err)
		}
		kvBytes, err := json.Marshal(kvEntries)
		if err != nil {
			log.Fatalf("marshal kv-out: %v", err)
		}
		if err := os.WriteFile(*kvOutPath, kvBytes, 0o644); err != nil {
			log.Fatalf("write kv-out: %v", err)
		}
		log.Printf("[reclassify-tracks] Wrote %d KV bulk updates -> %s", len(kvEntries), *kvOutPath)
	}
}

func sqlQ(s string) string {
	s = strings.ReplaceAll(s, "\x00", "")
	return "'" + strings.ReplaceAll(s, "'", "''") + "'"
}
