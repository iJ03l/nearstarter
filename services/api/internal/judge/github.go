package judge

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/iJ03l/nearstarter/services/api/internal/rubric"
	"github.com/iJ03l/nearstarter/services/api/internal/store"
)

type GitHubInspector struct {
	httpClient *http.Client
	token      string
}

func NewGitHubInspector() *GitHubInspector {
	return &GitHubInspector{
		httpClient: &http.Client{Timeout: 8 * time.Second},
		token:      os.Getenv("GITHUB_TOKEN"),
	}
}

func parseGitHubOwnerRepo(rawURL string) (owner, repo string, ok bool) {
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		return "", "", false
	}
	if !strings.HasPrefix(rawURL, "http://") && !strings.HasPrefix(rawURL, "https://") {
		rawURL = "https://" + rawURL
	}
	u, err := url.Parse(rawURL)
	if err != nil {
		return "", "", false
	}
	host := strings.ToLower(u.Hostname())
	if host != "github.com" && host != "www.github.com" {
		return "", "", false
	}
	parts := strings.Split(strings.Trim(u.Path, "/"), "/")
	if len(parts) < 2 {
		return "", "", false
	}
	owner = parts[0]
	repo = strings.TrimSuffix(parts[1], ".git")
	if owner == "" || repo == "" {
		return "", "", false
	}
	return owner, repo, true
}

// Inspect inspects a public GitHub repository for Loops.house code-level rubric signals.
func (g *GitHubInspector) Inspect(ctx context.Context, repoURL string, track rubric.Track) (store.RepoEvidence, string) {
	ev := store.RepoEvidence{
		RepoURL:         repoURL,
		DetectedMarkers: []string{},
		MockSignals:     []string{},
		SampleFiles:     []string{},
		InspectedAt:     time.Now().UTC().Format(time.RFC3339),
	}

	owner, repo, ok := parseGitHubOwnerRepo(repoURL)
	if !ok {
		ev.InspectionSummary = "No public GitHub repository URL parsed from submission."
		return ev, ""
	}

	// 1. Fetch repository metadata
	metaURL := fmt.Sprintf("https://api.github.com/repos/%s/%s", owner, repo)
	metaBody, status, err := g.get(ctx, metaURL)
	if err != nil || status != http.StatusOK {
		// Fallback: try raw README directly (avoids GitHub API rate-limit issues without GITHUB_TOKEN)
		readme := g.fetchRawReadme(ctx, owner, repo, "main")
		if readme == "" {
			readme = g.fetchRawReadme(ctx, owner, repo, "master")
		}
		if readme != "" {
			ev.Accessible = true
			ev.HasReadme = true
			ev.ReadmeLength = len(readme)
			ev.DefaultBranch = "main"
			ev.DetectedMarkers = grepMarkers(readme, track.TechMarkers)
			ev.MockSignals = grepMockSignals(readme)
			ev.InspectionSummary = fmt.Sprintf("Fetched public README (%d chars); GitHub API status=%d.", len(readme), status)
			return ev, readme
		}
		ev.InspectionSummary = fmt.Sprintf("Repository could not be verified publicly (HTTP %d).", status)
		return ev, ""
	}

	var meta struct {
		DefaultBranch string `json:"default_branch"`
		Language      string `json:"language"`
		Stars         int    `json:"stargazers_count"`
		Private       bool   `json:"private"`
	}
	if err := json.Unmarshal(metaBody, &meta); err == nil {
		ev.Accessible = !meta.Private
		ev.DefaultBranch = meta.DefaultBranch
		ev.PrimaryLanguage = meta.Language
		ev.Stars = meta.Stars
	}
	if ev.DefaultBranch == "" {
		ev.DefaultBranch = "main"
	}

	// 2. Fetch repository file tree (shallow recursive)
	var fileCorpus strings.Builder
	treeURL := fmt.Sprintf("https://api.github.com/repos/%s/%s/git/trees/%s?recursive=1", owner, repo, ev.DefaultBranch)
	if treeBody, tStatus, err := g.get(ctx, treeURL); err == nil && tStatus == http.StatusOK {
		var tree struct {
			Tree []struct {
				Path string `json:"path"`
				Type string `json:"type"`
			} `json:"tree"`
		}
		if json.Unmarshal(treeBody, &tree) == nil {
			ev.FileCount = len(tree.Tree)
			for _, node := range tree.Tree {
				if node.Type != "blob" {
					continue
				}
				lp := strings.ToLower(node.Path)
				if len(ev.SampleFiles) < 12 && (strings.HasSuffix(lp, ".rs") || strings.HasSuffix(lp, ".ts") || strings.HasSuffix(lp, ".tsx") || strings.HasSuffix(lp, ".go") || strings.HasSuffix(lp, ".py") || strings.HasSuffix(lp, "cargo.toml") || strings.HasSuffix(lp, "package.json")) {
					ev.SampleFiles = append(ev.SampleFiles, node.Path)
				}
				if strings.Contains(lp, "contract") || strings.HasSuffix(lp, "cargo.toml") || strings.HasSuffix(lp, ".rs") || strings.HasSuffix(lp, ".wasm") {
					ev.HasContracts = true
				}
				if strings.Contains(lp, "test") || strings.Contains(lp, "spec") {
					ev.HasTests = true
				}
				if lp == "readme.md" || strings.HasSuffix(lp, "/readme.md") {
					ev.HasReadme = true
				}
				fileCorpus.WriteString(node.Path)
				fileCorpus.WriteByte('\n')
			}
		}
	}

	// 3. Fetch raw README + package.json / Cargo.toml for authentic code-level marker grepping
	readme := g.fetchRawReadme(ctx, owner, repo, ev.DefaultBranch)
	if readme != "" {
		ev.HasReadme = true
		ev.ReadmeLength = len(readme)
	}
	pkgJSON := g.fetchRawFile(ctx, owner, repo, ev.DefaultBranch, "package.json")
	cargoToml := g.fetchRawFile(ctx, owner, repo, ev.DefaultBranch, "Cargo.toml")
	if cargoToml == "" {
		cargoToml = g.fetchRawFile(ctx, owner, repo, ev.DefaultBranch, "contract/Cargo.toml")
	}

	// Grep code/manifest markers separately from README-only mentions!
	codeCorpus := fileCorpus.String() + "\n" + pkgJSON + "\n" + cargoToml
	codeMarkers := grepMarkers(codeCorpus, track.TechMarkers)
	readmeMarkers := grepMarkers(readme, track.TechMarkers)
	ev.DetectedMarkers = mergeUnique(codeMarkers, readmeMarkers)
	ev.MockSignals = grepMockSignals(fileCorpus.String() + "\n" + readme)

	ev.InspectionSummary = fmt.Sprintf(
		"Public %s repo (%d files, contracts=%v, tests=%v, %d NEAR markers detected).",
		nonEmpty(ev.PrimaryLanguage, "multi-lang"), ev.FileCount, ev.HasContracts, ev.HasTests, len(ev.DetectedMarkers),
	)

	// Return compact excerpt for LLM prompt
	var excerpt strings.Builder
	if len(codeMarkers) > 0 {
		excerpt.WriteString("Code/Manifest NEAR markers: " + strings.Join(codeMarkers, ", ") + "\n")
	}
	if len(ev.SampleFiles) > 0 {
		excerpt.WriteString("Key files: " + strings.Join(ev.SampleFiles, ", ") + "\n")
	}
	if pkgJSON != "" {
		excerpt.WriteString("package.json snippet:\n" + truncate(pkgJSON, 900) + "\n")
	}
	if cargoToml != "" {
		excerpt.WriteString("Cargo.toml snippet:\n" + truncate(cargoToml, 900) + "\n")
	}
	if readme != "" {
		excerpt.WriteString("README snippet:\n" + truncate(readme, 1800) + "\n")
	}
	return ev, excerpt.String()
}

func (g *GitHubInspector) fetchRawReadme(ctx context.Context, owner, repo, branch string) string {
	for _, name := range []string{"README.md", "readme.md", "Readme.md"} {
		if body := g.fetchRawFile(ctx, owner, repo, branch, name); body != "" {
			return body
		}
	}
	return ""
}

func (g *GitHubInspector) fetchRawFile(ctx context.Context, owner, repo, branch, filePath string) string {
	rawURL := fmt.Sprintf("https://raw.githubusercontent.com/%s/%s/%s/%s", owner, repo, branch, filePath)
	body, status, err := g.get(ctx, rawURL)
	if err != nil || status != http.StatusOK {
		return ""
	}
	if len(body) > 16000 {
		body = body[:16000]
	}
	return string(body)
}

func (g *GitHubInspector) get(ctx context.Context, targetURL string) ([]byte, int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("User-Agent", "Nearstarter-AI-Judge/1.0")
	if strings.Contains(targetURL, "api.github.com") {
		req.Header.Set("Accept", "application/vnd.github+json")
		if g.token != "" {
			req.Header.Set("Authorization", "Bearer "+g.token)
		}
	}
	resp, err := g.httpClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 512*1024))
	return body, resp.StatusCode, err
}

func grepMarkers(text string, markers []string) []string {
	lower := strings.ToLower(text)
	seen := make(map[string]struct{})
	var found []string
	for _, m := range markers {
		lm := strings.ToLower(m)
		if lm == "" {
			continue
		}
		if strings.Contains(lower, lm) {
			if _, ok := seen[m]; !ok {
				seen[m] = struct{}{}
				found = append(found, m)
			}
		}
	}
	return found
}

func grepMockSignals(text string) []string {
	lower := strings.ToLower(text)
	checks := []struct {
		needle string
		label  string
	}{
		{"mock_mode", "mock_mode flag detected"},
		{"mock-data", "mock-data files present"},
		{"fake_tx", "fake_tx reference detected"},
		{"simulated only", "simulated-only disclaimer"},
		{"placeholder", "placeholder references found"},
		{"todo: implement", "unimplemented TODO markers"},
	}
	var out []string
	for _, c := range checks {
		if strings.Contains(lower, c.needle) {
			out = append(out, c.label)
		}
	}
	return out
}

func mergeUnique(a, b []string) []string {
	seen := make(map[string]struct{}, len(a)+len(b))
	out := make([]string, 0, len(a)+len(b))
	for _, s := range append(a, b...) {
		if _, ok := seen[s]; !ok {
			seen[s] = struct{}{}
			out = append(out, s)
		}
	}
	return out
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max] + "..."
}

func nonEmpty(v, fallback string) string {
	if strings.TrimSpace(v) == "" {
		return fallback
	}
	return v
}
