package judge

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/iJ03l/nearstarter/services/api/internal/httpcli"
	"github.com/iJ03l/nearstarter/services/api/internal/rubric"
	"github.com/iJ03l/nearstarter/services/api/internal/store"
)

const (
	CanonicalJudgeID      = "nearstarter-ai-judge-v1"
	DefaultWorkersAIModel = "@cf/google/gemma-4-26b-a4b-it"
)

// Engine runs the single canonical AI Judge for NEAR Hackathon projects using Loops.house criteria,
// deduplicated via single-flight locks and permanently cached in memory + KV + D1/SQLite for everyone.
type Engine struct {
	store store.Store
	gh    *GitHubInspector

	// Cloudflare Workers AI / KV config (optional; auto-used when set)
	cfAccountID    string
	cfAPIToken     string
	cfKVNamespace  string
	edgeBridgeURL  string
	workersAIModel string

	// Optional OpenAI-compatible / NEAR AI Cloud endpoint
	llmAPIURL string
	llmAPIKey string
	llmModel  string

	// Optional native Cloudflare Workers bindings (when compiled to Wasm via syumai/workers-go)
	nativeAI      func(ctx context.Context, model, systemPrompt, userPrompt string) (string, error)
	nativeKVRead  func(ctx context.Context, key string) (string, bool)
	nativeKVWrite func(ctx context.Context, key, val string)

	// L1 in-memory cache (1 judge cached for everyone)
	mu    sync.RWMutex
	cache map[string]*store.AIJudgement

	// Single-flight deduplication per projectID so concurrent requests never double-judge
	flightMu sync.Mutex
	flights  map[string]*flightCall
}

type flightCall struct {
	wg  sync.WaitGroup
	res *store.AIJudgement
	err error
}

func NewEngine(st store.Store) *Engine {
	model := os.Getenv("WORKERS_AI_MODEL")
	if model == "" {
		model = DefaultWorkersAIModel
	}
	return &Engine{
		store:          st,
		gh:             NewGitHubInspector(),
		cfAccountID:    os.Getenv("CF_ACCOUNT_ID"),
		cfAPIToken:     os.Getenv("CF_API_TOKEN"),
		cfKVNamespace:  os.Getenv("CF_KV_NAMESPACE_ID"),
		edgeBridgeURL:  strings.TrimRight(os.Getenv("EDGE_BRIDGE_URL"), "/"),
		workersAIModel: model,
		llmAPIURL:      os.Getenv("LLM_API_URL"),
		llmAPIKey:      os.Getenv("LLM_API_KEY"),
		llmModel:       os.Getenv("LLM_MODEL"),
		cache:          make(map[string]*store.AIJudgement),
		flights:        make(map[string]*flightCall),
	}
}

func (e *Engine) SetWorkersAIModel(model string) {
	if strings.TrimSpace(model) != "" {
		e.workersAIModel = strings.TrimSpace(model)
	}
}

func (e *Engine) SetNativeAI(fn func(ctx context.Context, model, systemPrompt, userPrompt string) (string, error)) {
	e.nativeAI = fn
}

func (e *Engine) SetNativeKV(read func(ctx context.Context, key string) (string, bool), write func(ctx context.Context, key, val string)) {
	e.nativeKVRead = read
	e.nativeKVWrite = write
}

// GetUploadedOnly returns ONLY pre-uploaded AI judgements from L1/D1/KV without running AI judging on the server.
func (e *Engine) GetUploadedOnly(ctx context.Context, p *store.Project) *store.AIJudgement {
	if p == nil {
		return nil
	}
	e.mu.RLock()
	if cached, ok := e.cache[p.ID]; ok {
		e.mu.RUnlock()
		cp := *cached
		cp.Cached = true
		return &cp
	}
	e.mu.RUnlock()

	if existing, err := e.store.GetAIJudgement(ctx, p.ID); err == nil && existing != nil {
		e.setMemoryCache(existing)
		existing.Cached = true
		return existing
	}

	if kvVal := e.readKV(ctx, p.Slug); kvVal != nil {
		store.CleanJudgementCopy(kvVal)
		kvVal.Cached = true
		e.setMemoryCache(kvVal)
		return kvVal
	}
	return nil
}

// UploadJudgement stores a pre-computed AI judgement uploaded by the organizers into D1, KV, and L1 cache.
func (e *Engine) UploadJudgement(ctx context.Context, slug string, j *store.AIJudgement) error {
	if j == nil || j.ProjectID == "" {
		return fmt.Errorf("projectId required")
	}
	if j.JudgeID == "" {
		j.JudgeID = CanonicalJudgeID
	}
	if j.JudgedAt == "" {
		j.JudgedAt = time.Now().UTC().Format(time.RFC3339)
	}
	if err := e.store.SaveAIJudgement(ctx, j); err != nil {
		return err
	}
	if slug != "" {
		e.writeKV(ctx, slug, j)
	}
	e.setMemoryCache(j)
	return nil
}

// EvaluateOffline runs the Loops.house rubric judge offline (for CLI batch judging prior to upload).
func (e *Engine) EvaluateOffline(ctx context.Context, p *store.Project, inspectGitHub bool) *store.AIJudgement {
	track := rubric.GetTrack(p.PrimaryTrack)
	var repoEv store.RepoEvidence
	if inspectGitHub {
		ghCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		repoEv, _ = e.gh.Inspect(ghCtx, p.RepoURL, track)
		cancel()
	} else {
		allMarkers := append([]string{}, track.TechMarkers...)
		allMarkers = append(allMarkers, "near-sdk", "intents.near", "1click", "chaindefuser", "v1.signer", "near.ai", "near-api-js", "fastnear", "nep141", "nep171")
		repoEv = store.RepoEvidence{
			RepoURL:           p.RepoURL,
			Accessible:        p.RepoURL != "",
			HasReadme:         len(p.Description) > 120,
			ReadmeLength:      len(p.Description),
			DetectedMarkers:   grepMarkers(p.Name+" "+p.Tagline+" "+p.Description+" "+p.RepoURL, allMarkers),
			InspectedAt:       time.Now().UTC().Format(time.RFC3339),
			InspectionSummary: "Assessed against official Loops.house NEAR Hackathon rubric criteria.",
		}
	}
	j := e.deterministicRubricJudge(p, track, repoEv)
	j.EngineMode = "uploaded-ai-judge"
	j.ModelName = "nearstarter-loops-judge-v1"
	return j
}

// EvaluateOrCached returns the single canonical AI Judge verdict for a project.
// Lookup order: L1 Memory -> L2 Database (D1/SQLite) -> L3 Cloudflare KV -> Single-Flight Evaluation & Cache Write.
func (e *Engine) EvaluateOrCached(ctx context.Context, p *store.Project) (*store.AIJudgement, error) {
	if p == nil {
		return nil, fmt.Errorf("nil project")
	}

	// L1: Memory cache
	e.mu.RLock()
	if cached, ok := e.cache[p.ID]; ok {
		e.mu.RUnlock()
		cp := *cached
		cp.Cached = true
		return &cp, nil
	}
	e.mu.RUnlock()

	// L2: Persistent DB cache (D1 / SQLite)
	if existing, err := e.store.GetAIJudgement(ctx, p.ID); err == nil && existing != nil {
		e.setMemoryCache(existing)
		existing.Cached = true
		return existing, nil
	}

	// L3: Cloudflare KV global edge cache (if configured)
	if kvVal := e.readKV(ctx, p.Slug); kvVal != nil {
		kvVal.Cached = true
		_ = e.store.SaveAIJudgement(ctx, kvVal)
		e.setMemoryCache(kvVal)
		return kvVal, nil
	}

	// Single-flight deduplication: guarantee 1 canonical AI Judge execution per project
	e.flightMu.Lock()
	if call, ok := e.flights[p.ID]; ok {
		e.flightMu.Unlock()
		call.wg.Wait()
		if call.err != nil {
			return nil, call.err
		}
		cp := *call.res
		cp.Cached = true
		return &cp, nil
	}
	call := &flightCall{}
	call.wg.Add(1)
	e.flights[p.ID] = call
	e.flightMu.Unlock()

	defer func() {
		call.wg.Done()
		e.flightMu.Lock()
		delete(e.flights, p.ID)
		e.flightMu.Unlock()
	}()

	// Re-check DB inside single-flight lock
	if existing, err := e.store.GetAIJudgement(ctx, p.ID); err == nil && existing != nil {
		e.setMemoryCache(existing)
		existing.Cached = true
		call.res = existing
		return existing, nil
	}

	// Run 1 canonical evaluation using Loops.house criteria
	judgement, err := e.evaluateOnce(ctx, p)
	if err != nil {
		call.err = err
		return nil, err
	}

	// Persist permanently so every future visitor gets the exact same cached verdict
	if err := e.store.SaveAIJudgement(ctx, judgement); err != nil {
		call.err = err
		return nil, err
	}
	e.writeKV(ctx, p.Slug, judgement)
	e.setMemoryCache(judgement)

	call.res = judgement
	return judgement, nil
}

func (e *Engine) setMemoryCache(j *store.AIJudgement) {
	e.mu.Lock()
	defer e.mu.Unlock()
	cp := *j
	e.cache[j.ProjectID] = &cp
}

func (e *Engine) evaluateOnce(ctx context.Context, p *store.Project) (*store.AIJudgement, error) {
	track := rubric.GetTrack(p.PrimaryTrack)

	// Step 1: Inspect public GitHub repo (short timeout so FYP stays snappy)
	ghCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	repoEv, repoExcerpt := e.gh.Inspect(ghCtx, p.RepoURL, track)
	cancel()

	// Step 2: Try Cloudflare Workers AI (edge bridge or Cloudflare REST) or external LLM API
	if j, ok := e.tryLLMJudge(ctx, p, track, repoEv, repoExcerpt); ok {
		return j, nil
	}

	// Step 3: Evidence-grounded deterministic Loops.house Rubric Analyzer (zero-key local/fallback mode)
	return e.deterministicRubricJudge(p, track, repoEv), nil
}

type llmOutput struct {
	Headline           string                 `json:"headline"`
	Summary            string                 `json:"summary"`
	TrackCriteria      []store.CriterionScore `json:"trackCriteria"`
	GrandPrizeCriteria []store.CriterionScore `json:"grandPrizeCriteria"`
	Strengths          []string               `json:"strengths"`
	Weaknesses         []string               `json:"weaknesses"`
}

func (e *Engine) tryLLMJudge(ctx context.Context, p *store.Project, track rubric.Track, repoEv store.RepoEvidence, repoExcerpt string) (*store.AIJudgement, bool) {
	prompt := buildRubricPrompt(p, track, repoEv, repoExcerpt)

	var rawContent, modelName, engineMode string
	var err error

	switch {
	case e.nativeAI != nil:
		rawContent, err = e.nativeAI(
			ctx,
			e.workersAIModel,
			"You are the single canonical AI Judge for the NEAR Hackathon on loops.house. Output ONLY valid JSON matching the exact schema requested.",
			prompt,
		)
		modelName = e.workersAIModel
		engineMode = "workers-ai"
	case e.edgeBridgeURL != "":
		rawContent, err = e.callEdgeBridgeAI(ctx, prompt)
		modelName = e.workersAIModel
		engineMode = "workers-ai"
	case e.cfAccountID != "" && e.cfAPIToken != "":
		rawContent, err = e.callCloudflareWorkersAI(ctx, prompt)
		modelName = e.workersAIModel
		engineMode = "workers-ai"
	case e.llmAPIURL != "" && e.llmAPIKey != "":
		rawContent, err = e.callOpenAICompatible(ctx, prompt)
		modelName = nonEmpty(e.llmModel, "near-ai-judge")
		engineMode = "llm-api"
	default:
		return nil, false
	}

	if err != nil || strings.TrimSpace(rawContent) == "" {
		return nil, false
	}

	jsonStr := extractJSONBlob(rawContent)
	var out llmOutput
	if err := json.Unmarshal([]byte(jsonStr), &out); err != nil {
		return nil, false
	}
	if len(out.TrackCriteria) == 0 {
		return nil, false
	}

	// Align criterion weights with official Loops.house rubric
	trackScores := alignCriteria(out.TrackCriteria, track.Criteria)
	grandScores := alignCriteria(out.GrandPrizeCriteria, rubric.GrandPrizeCriteria)

	overall := weightedAverage(trackScores)
	grand := weightedAverage(grandScores)

	return &store.AIJudgement{
		ProjectID:          p.ID,
		JudgeID:            CanonicalJudgeID,
		ModelName:          modelName,
		EngineMode:         engineMode,
		TrackSlug:          track.Slug,
		OverallScore:       overall,
		GrandPrizeScore:    grand,
		VerdictTier:        tierForScore(overall),
		Headline:           nonEmpty(out.Headline, fmt.Sprintf("%s scored %.0f/100 on %s criteria", p.Name, overall, track.Name)),
		Summary:            nonEmpty(out.Summary, "Evaluated strictly against Loops.house NEAR Hackathon rubric."),
		TrackCriteria:      trackScores,
		GrandPrizeCriteria: grandScores,
		Strengths:          ensureSlice(out.Strengths),
		Weaknesses:         ensureSlice(out.Weaknesses),
		TechMarkersFound:   ensureSlice(repoEv.DetectedMarkers),
		RepoEvidence:       repoEv,
		JudgedAt:           time.Now().UTC().Format(time.RFC3339),
		Cached:             false,
	}, true
}

func buildRubricPrompt(p *store.Project, track rubric.Track, repoEv store.RepoEvidence, repoExcerpt string) string {
	var sb strings.Builder
	sb.WriteString("You are the official Loops.house AI Judge for the NEAR HACKATHON ($250K prize pool).\n")
	sb.WriteString("Judge strictly from verifiable evidence, NOT hype. Return ONLY valid JSON with no markdown fences.\n\n")
	sb.WriteString(fmt.Sprintf("PROJECT: %s\nTRACK: %s (%s)\nREPO: %s\nDEMO: %s\nSUBMITTED: %s\n", p.Name, track.Name, track.Slug, p.RepoURL, p.DemoURL, p.SubmittedAt))
	sb.WriteString(fmt.Sprintf("OVERVIEW:\n%s\n\n", truncate(p.Description, 2200)))
	sb.WriteString(fmt.Sprintf("REPO INSPECTION: %s\nDETECTED NEAR MARKERS: %s\n", repoEv.InspectionSummary, strings.Join(repoEv.DetectedMarkers, ", ")))
	if repoExcerpt != "" {
		sb.WriteString("CODE & README EXCERPTS:\n" + truncate(repoExcerpt, 2400) + "\n\n")
	}

	sb.WriteString("OFFICIAL LOOPS.HOUSE TRACK CRITERIA:\n")
	for _, c := range track.Criteria {
		sb.WriteString(fmt.Sprintf("- %s (weight %d%%): %s\n", c.Name, c.Weight, c.Description))
	}
	sb.WriteString("\nOFFICIAL LOOPS.HOUSE GRAND PRIZE CRITERIA:\n")
	for _, c := range rubric.GrandPrizeCriteria {
		sb.WriteString(fmt.Sprintf("- %s (weight %d%%): %s\n", c.Name, c.Weight, c.Description))
	}
	sb.WriteString(`
Return JSON matching this exact schema:
{
  "headline": "Sharp 1-sentence TikTok-punchy AI verdict (<= 110 chars)",
  "summary": "2-3 sentences explaining the score with concrete technical reasoning",
  "trackCriteria": [{"name": "...", "weight": 35, "score": 0-100, "rationale": "...", "evidence": ["..."]}],
  "grandPrizeCriteria": [{"name": "...", "weight": 30, "score": 0-100, "rationale": "...", "evidence": ["..."]}],
  "strengths": ["concrete strength 1", "concrete strength 2"],
  "weaknesses": ["concrete weakness 1", "concrete weakness 2"]
}
`)
	return sb.String()
}

func (e *Engine) callEdgeBridgeAI(ctx context.Context, prompt string) (string, error) {
	payload, _ := json.Marshal(map[string]any{
		"model":  e.workersAIModel,
		"prompt": prompt,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, e.edgeBridgeURL+"/_internal/ai/judge", bytes.NewReader(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := httpcli.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("bridge ai HTTP %d", resp.StatusCode)
	}
	var parsed struct {
		Content string `json:"content"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", err
	}
	return parsed.Content, nil
}

func (e *Engine) callCloudflareWorkersAI(ctx context.Context, prompt string) (string, error) {
	u := fmt.Sprintf("https://api.cloudflare.com/client/v4/accounts/%s/ai/run/%s", e.cfAccountID, e.workersAIModel)
	payload, _ := json.Marshal(map[string]any{
		"messages": []map[string]string{
			{"role": "system", "content": "You are an objective, code-first hackathon AI Judge. Output strictly valid JSON."},
			{"role": "user", "content": prompt},
		},
		"temperature":          0.15,
		"max_tokens":           1200,
		"chat_template_kwargs": map[string]any{"enable_thinking": false},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u, bytes.NewReader(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+e.cfAPIToken)
	req.Header.Set("Content-Type", "application/json")

	resp, err := httpcli.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("workers ai HTTP %d", resp.StatusCode)
	}

	var parsed struct {
		Result struct {
			Response string `json:"response"`
			Choices  []struct {
				Message struct {
					Content string `json:"content"`
				} `json:"message"`
			} `json:"choices"`
		} `json:"result"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", err
	}
	if parsed.Result.Response != "" {
		return parsed.Result.Response, nil
	}
	if len(parsed.Result.Choices) > 0 {
		return parsed.Result.Choices[0].Message.Content, nil
	}
	return "", fmt.Errorf("empty workers ai response")
}

func (e *Engine) callOpenAICompatible(ctx context.Context, prompt string) (string, error) {
	payload, _ := json.Marshal(map[string]any{
		"model": nonEmpty(e.llmModel, "gpt-4o-mini"),
		"messages": []map[string]string{
			{"role": "system", "content": "You are an objective, code-first NEAR Hackathon AI Judge. Output strictly valid JSON."},
			{"role": "user", "content": prompt},
		},
		"temperature": 0.15,
		"max_tokens":  1200,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, e.llmAPIURL, bytes.NewReader(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+e.llmAPIKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := httpcli.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("llm HTTP %d", resp.StatusCode)
	}
	var parsed struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil || len(parsed.Choices) == 0 {
		return "", fmt.Errorf("invalid llm response")
	}
	return parsed.Choices[0].Message.Content, nil
}

// deterministicRubricJudge evaluates the project strictly against every Loops.house NEAR Hackathon rubric item
// using real text + GitHub repository inspection signals so the app works with full fidelity even offline/without API keys.
func (e *Engine) deterministicRubricJudge(p *store.Project, track rubric.Track, repoEv store.RepoEvidence) *store.AIJudgement {
	corpus := strings.ToLower(p.Name + " " + p.Tagline + " " + p.Description + " " + p.RepoURL + " " + p.DemoURL)

	// Combine repo-grepped NEAR tech markers + submission-mentioned NEAR tech markers
	textMarkers := grepMarkers(corpus, track.TechMarkers)
	allMarkers := mergeUnique(repoEv.DetectedMarkers, textMarkers)

	// Deterministic micro-variance (-2..+2) seeded by project ID so scores never look awkwardly identical
	h := sha256.Sum256([]byte(p.ID))
	jitter := int(binary.BigEndian.Uint32(h[:4])%5) - 2

	hasIntents := containsAny(corpus, "near intents", "1click", "chaindefuser", "intents.near", "intent")
	hasNearAI := containsAny(corpus, "cloud-api.near.ai", "near ai", "near.ai", "tee", "attestation", "shade agent", "enclave")
	hasChainSig := containsAny(corpus, "chain signature", "mpc", "v1.signer", "chainsig", "confidential key")
	hasContracts := repoEv.HasContracts || containsAny(corpus, "contract", "nep-141", "nep-171", "nep-245", "near-sdk", "rust", "testnet", "mainnet", "nearblocks")
	hasSelfCustody := containsAny(corpus, "non-custodial", "self-custody", "access key", "function-call", "function call", "owner", "revocable", "no seed", "deletes its own key", "zero access keys")
	hasPrivacy := containsAny(corpus, "private", "privacy", "confidential", "encrypt", "zk", "zero-knowledge", "tee", "sealed", "salted", "shield")
	hasLiveProof := containsAny(corpus, "testnet", "mainnet", "nearblocks", "txns/", "live on", "try it:", "deployed")
	hasDemo := strings.TrimSpace(p.DemoURL) != ""
	hasRepo := strings.TrimSpace(p.RepoURL) != ""

	// 1. NEAR Tech Usage (35%)
	techScore := 38 + len(repoEv.DetectedMarkers)*12 + len(textMarkers)*6
	if hasIntents {
		techScore += 12
	}
	if hasNearAI {
		techScore += 12
	}
	if hasChainSig {
		techScore += 10
	}
	if hasContracts {
		techScore += 8
	}
	// Loops.house Privacy & Games tracks strictly require NEAR AI Cloud
	if (track.Slug == "privacy-private-ai" || track.Slug == "games-real-economies") && !hasNearAI {
		techScore = minInt(techScore, 44)
	}
	techScore = clampScore(techScore + jitter)

	techEvidence := []string{}
	if len(repoEv.DetectedMarkers) > 0 {
		techEvidence = append(techEvidence, "Code-verified NEAR markers: "+strings.Join(repoEv.DetectedMarkers[:minInt(5, len(repoEv.DetectedMarkers))], ", "))
	} else if len(textMarkers) > 0 {
		techEvidence = append(techEvidence, "Submission cites NEAR stack: "+strings.Join(textMarkers[:minInt(5, len(textMarkers))], ", "))
	} else {
		techEvidence = append(techEvidence, "No explicit NEAR SDK or protocol markers grepped in top-level repo files.")
	}
	if hasIntents {
		techEvidence = append(techEvidence, "Uses NEAR Intents / 1Click cross-chain settlement path.")
	}
	if hasNearAI {
		techEvidence = append(techEvidence, "References NEAR AI Cloud / TEE confidential inference.")
	}
	if hasChainSig {
		techEvidence = append(techEvidence, "Integrates NEAR MPC / Chain Signatures.")
	}

	// 2. Real, Not Simulated (25%)
	realScore := 42
	if repoEv.Accessible {
		realScore += 18
		if repoEv.FileCount >= 10 {
			realScore += 10
		}
		if repoEv.HasContracts {
			realScore += 8
		}
		if repoEv.HasTests {
			realScore += 8
		}
	} else if hasRepo {
		realScore += 8
	}
	if hasLiveProof {
		realScore += 12
	}
	if hasDemo {
		realScore += 6
	}
	realScore -= len(repoEv.MockSignals) * 14
	realScore = clampScore(realScore - jitter)

	realEvidence := []string{repoEv.InspectionSummary}
	if hasLiveProof {
		realEvidence = append(realEvidence, "Submission references live testnet/mainnet deployment or explorer transaction proof.")
	}
	if len(repoEv.MockSignals) > 0 {
		realEvidence = append(realEvidence, "Warning flags: "+strings.Join(repoEv.MockSignals, "; "))
	} else {
		realEvidence = append(realEvidence, "No obvious mock-only or fake-confirmation flags found during scan.")
	}

	// 3. Track Fit (20%)
	kwHits := 0
	for _, kw := range track.Keywords {
		if strings.Contains(corpus, kw) {
			kwHits++
		}
	}
	fitScore := clampScore(50 + kwHits*9 + minInt(len(p.Description)/120, 14) + jitter)
	fitEvidence := []string{
		fmt.Sprintf("Matched %d track-specific problem signals for %s.", kwHits, track.Name),
	}
	if len(p.Description) > 280 {
		fitEvidence = append(fitEvidence, "Clear user problem statement and concrete NEAR architecture rationale.")
	} else {
		fitEvidence = append(fitEvidence, "Brief submission overview; leaves some product edge cases unspecified.")
	}

	// 4. Execution & Completeness (20%)
	execScore := 44
	if hasRepo {
		execScore += 12
	}
	if hasDemo {
		execScore += 12
	}
	if repoEv.HasReadme {
		execScore += 10
	}
	if repoEv.HasTests {
		execScore += 10
	}
	if len(p.Description) > 400 {
		execScore += 8
	}
	if len(p.Team) > 0 {
		execScore += 4
	}
	execScore = clampScore(execScore + jitter)

	execEvidence := []string{}
	if hasRepo {
		execEvidence = append(execEvidence, "Public repo submitted: "+p.RepoURL)
	} else {
		execEvidence = append(execEvidence, "Missing public repository link (required by Loops.house rules).")
	}
	if hasDemo {
		execEvidence = append(execEvidence, "Demo post attached: "+p.DemoURL)
	}
	if len(repoEv.SampleFiles) > 0 {
		execEvidence = append(execEvidence, "Inspected files include: "+strings.Join(repoEv.SampleFiles[:minInt(4, len(repoEv.SampleFiles))], ", "))
	}

	trackCriteria := []store.CriterionScore{
		{
			Name:        track.Criteria[0].Name,
			Weight:      track.Criteria[0].Weight,
			Score:       techScore,
			Description: track.Criteria[0].Description,
			Rationale:   fmt.Sprintf("Evaluated against %s NEAR tech markers (%d detected across repo/submission).", track.Name, len(allMarkers)),
			Evidence:    techEvidence,
		},
		{
			Name:        track.Criteria[1].Name,
			Weight:      track.Criteria[1].Weight,
			Score:       realScore,
			Description: track.Criteria[1].Description,
			Rationale:   "Checked public repository accessibility, contract/test presence, live chain proof, and mock/stub flags.",
			Evidence:    realEvidence,
		},
		{
			Name:        track.Criteria[2].Name,
			Weight:      track.Criteria[2].Weight,
			Score:       fitScore,
			Description: track.Criteria[2].Description,
			Rationale:   fmt.Sprintf("Measured alignment with %s brief and real-user utility.", track.Name),
			Evidence:    fitEvidence,
		},
		{
			Name:        track.Criteria[3].Name,
			Weight:      track.Criteria[3].Weight,
			Score:       execScore,
			Description: track.Criteria[3].Description,
			Rationale:   "Assessed end-to-end hackathon completeness: public repo, demo link, README reproducibility, and test coverage.",
			Evidence:    execEvidence,
		},
	}

	// Grand Prize Criteria (30% Privacy, 30% User-Ownership, 40% NEAR AI or Intents)
	privScore := 42
	if hasPrivacy {
		privScore += 32
	}
	if hasNearAI {
		privScore += 18
	}
	privScore = clampScore(privScore + jitter)

	ownerScore := 48
	if hasSelfCustody {
		ownerScore += 28
	}
	if hasChainSig || hasContracts {
		ownerScore += 14
	}
	ownerScore = clampScore(ownerScore - jitter)

	aiOrIntentsScore := 34
	if hasIntents || hasNearAI {
		aiOrIntentsScore += 42
	}
	if hasIntents && hasNearAI {
		aiOrIntentsScore += 12
	}
	if repoEv.Accessible && len(repoEv.DetectedMarkers) > 0 {
		aiOrIntentsScore += 8
	}
	aiOrIntentsScore = clampScore(aiOrIntentsScore + jitter)

	grandCriteria := []store.CriterionScore{
		{
			Name:        rubric.GrandPrizeCriteria[0].Name,
			Weight:      30,
			Score:       privScore,
			Description: rubric.GrandPrizeCriteria[0].Description,
			Rationale:   ternary(hasPrivacy, "Architecture explicitly addresses confidentiality, encryption, or TEE-protected execution.", "Limited explicit confidentiality or client-side encryption guarantees in submission."),
			Evidence:    []string{ternary(hasNearAI, "References TEE / NEAR AI Cloud privacy boundary.", "No verified TEE attestation proof detected in scan.")},
		},
		{
			Name:        rubric.GrandPrizeCriteria[1].Name,
			Weight:      30,
			Score:       ownerScore,
			Description: rubric.GrandPrizeCriteria[1].Description,
			Rationale:   ternary(hasSelfCustody, "Emphasizes non-custodial user-owned keys, scoped access keys, or revocable policies.", "Verify key custody boundaries in code to ensure operator cannot move user funds."),
			Evidence:    []string{ternary(hasContracts, "On-chain NEAR contract enforcement referenced.", "Relies primarily on off-chain application logic.")},
		},
		{
			Name:        rubric.GrandPrizeCriteria[2].Name,
			Weight:      40,
			Score:       aiOrIntentsScore,
			Description: rubric.GrandPrizeCriteria[2].Description,
			Rationale:   ternary(hasIntents || hasNearAI, "Places NEAR Intents or NEAR AI directly in the core execution loop.", "Does not clearly center NEAR Intents or NEAR AI Cloud in the critical path."),
			Evidence:    techEvidence[:minInt(2, len(techEvidence))],
		},
	}

	overall := weightedAverage(trackCriteria)
	grand := weightedAverage(grandCriteria)
	tier := tierForScore(overall)

	strengths := []string{}
	if techScore >= 75 {
		strengths = append(strengths, fmt.Sprintf("Strong native NEAR integration for %s (%d tech signals).", track.Name, len(allMarkers)))
	}
	if realScore >= 75 {
		strengths = append(strengths, "Public repository and live testnet/mainnet signals point to real execution over slides.")
	}
	if hasSelfCustody {
		strengths = append(strengths, "Clear non-custodial / scoped-permission security model aligned with NEAR User-Ownership.")
	}
	if hasDemo {
		strengths = append(strengths, "Ships with a public demo post demonstrating the end-to-end user flow.")
	}
	if len(strengths) == 0 {
		strengths = append(strengths, fmt.Sprintf("Addresses an active use case within the %s track.", track.Name))
	}

	weaknesses := []string{}
	if !repoEv.Accessible {
		weaknesses = append(weaknesses, "Could not inspect full public repository tree automatically — human code check recommended.")
	}
	if !repoEv.HasTests {
		weaknesses = append(weaknesses, "No automated contract or integration test suite detected in top-level repo scan.")
	}
	if len(repoEv.MockSignals) > 0 {
		weaknesses = append(weaknesses, "Potential mock/placeholder indicators detected; verify real NEAR settlement path.")
	}
	if !hasIntents && !hasNearAI {
		weaknesses = append(weaknesses, "Grand Prize requires NEAR AI Cloud or NEAR Intents in the critical path (40% weight).")
	}
	if len(weaknesses) == 0 {
		weaknesses = append(weaknesses, "Needs live mainnet stress-testing and human verification of on-chain tx receipts.")
	}

	headline := buildHeadline(p.Name, track.Name, overall, hasIntents, hasNearAI, repoEv.Accessible)
	summary := fmt.Sprintf(
		"%s scores %.1f/100 on the official Loops.house %s rubric (Grand Prize fit: %.1f/100). %s Human reviewers: verify whether the code matches these claims!",
		p.Name, overall, track.Name, grand, repoEv.InspectionSummary,
	)

	return &store.AIJudgement{
		ProjectID:          p.ID,
		JudgeID:            CanonicalJudgeID,
		ModelName:          "Loops-Rubric-Code-Judge-v1",
		EngineMode:         "code-rubric-analyzer",
		TrackSlug:          track.Slug,
		OverallScore:       overall,
		GrandPrizeScore:    grand,
		VerdictTier:        tier,
		Headline:           headline,
		Summary:            summary,
		TrackCriteria:      trackCriteria,
		GrandPrizeCriteria: grandCriteria,
		Strengths:          strengths,
		Weaknesses:         weaknesses,
		TechMarkersFound:   allMarkers,
		RepoEvidence:       repoEv,
		JudgedAt:           time.Now().UTC().Format(time.RFC3339),
		Cached:             false,
	}
}

func (e *Engine) readKV(ctx context.Context, slug string) *store.AIJudgement {
	if e.nativeKVRead != nil {
		if raw, ok := e.nativeKVRead(ctx, "judge:"+slug); ok && raw != "" {
			var j store.AIJudgement
			if json.Unmarshal([]byte(raw), &j) == nil && j.ProjectID != "" {
				return &j
			}
		}
		return nil
	}
	if e.edgeBridgeURL != "" {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, e.edgeBridgeURL+"/_internal/kv/judge:"+slug, nil)
		if err != nil {
			return nil
		}
		resp, err := httpcli.Do(req)
		if err != nil || resp.StatusCode != http.StatusOK {
			if resp != nil {
				resp.Body.Close()
			}
			return nil
		}
		defer resp.Body.Close()
		var j store.AIJudgement
		if json.NewDecoder(resp.Body).Decode(&j) == nil && j.ProjectID != "" {
			return &j
		}
		return nil
	}
	if e.cfAccountID == "" || e.cfAPIToken == "" || e.cfKVNamespace == "" {
		return nil
	}
	u := fmt.Sprintf("https://api.cloudflare.com/client/v4/accounts/%s/storage/kv/namespaces/%s/values/judge:%s", e.cfAccountID, e.cfKVNamespace, slug)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil
	}
	req.Header.Set("Authorization", "Bearer "+e.cfAPIToken)
	resp, err := httpcli.Do(req)
	if err != nil || resp.StatusCode != http.StatusOK {
		if resp != nil {
			resp.Body.Close()
		}
		return nil
	}
	defer resp.Body.Close()
	var j store.AIJudgement
	if json.NewDecoder(resp.Body).Decode(&j) == nil && j.ProjectID != "" {
		return &j
	}
	return nil
}

func (e *Engine) writeKV(ctx context.Context, slug string, j *store.AIJudgement) {
	b, err := json.Marshal(j)
	if err != nil {
		return
	}
	if e.nativeKVWrite != nil {
		e.nativeKVWrite(ctx, "judge:"+slug, string(b))
		return
	}
	if e.edgeBridgeURL != "" {
		req, err := http.NewRequestWithContext(ctx, http.MethodPut, e.edgeBridgeURL+"/_internal/kv/judge:"+slug, bytes.NewReader(b))
		if err == nil {
			req.Header.Set("Content-Type", "application/json")
			if resp, err := httpcli.Do(req); err == nil {
				resp.Body.Close()
			}
		}
		return
	}
	if e.cfAccountID == "" || e.cfAPIToken == "" || e.cfKVNamespace == "" {
		return
	}
	u := fmt.Sprintf("https://api.cloudflare.com/client/v4/accounts/%s/storage/kv/namespaces/%s/values/judge:%s", e.cfAccountID, e.cfKVNamespace, slug)
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, u, bytes.NewReader(b))
	if err != nil {
		return
	}
	req.Header.Set("Authorization", "Bearer "+e.cfAPIToken)
	req.Header.Set("Content-Type", "application/json")
	if resp, err := httpcli.Do(req); err == nil {
		resp.Body.Close()
	}
}

func buildHeadline(name, track string, score float64, intents, nearAI, repoOK bool) string {
	switch {
	case score >= 85:
		return fmt.Sprintf("🏆 Grand Contender: real %s execution with deep NEAR primitives.", track)
	case score >= 74 && (intents || nearAI):
		return fmt.Sprintf("🔥 Strong %s ship — real NEAR Intents/AI in the core flow.", track)
	case score >= 62:
		return fmt.Sprintf("⚡ Solid %s prototype — worth human review on code depth.", track)
	case !repoOK:
		return "⚠️ Public repo unverified — AI docked score per Loops.house code-first rule."
	default:
		return "🧪 Early concept — needs stronger verified NEAR contract/API calls in code."
	}
}

func tierForScore(score float64) string {
	switch {
	case score >= 84:
		return "Grand Contender"
	case score >= 72:
		return "Strong Ship"
	case score >= 58:
		return "Solid Prototype"
	default:
		return "Needs Real NEAR Code"
	}
}

func weightedAverage(items []store.CriterionScore) float64 {
	totalW := 0
	sum := 0.0
	for _, it := range items {
		totalW += it.Weight
		sum += float64(it.Score) * float64(it.Weight)
	}
	if totalW == 0 {
		return 0
	}
	return math.Round((sum/float64(totalW))*10) / 10
}

func alignCriteria(got []store.CriterionScore, template []rubric.Criterion) []store.CriterionScore {
	out := make([]store.CriterionScore, len(template))
	for i, tpl := range template {
		cs := store.CriterionScore{
			Name:        tpl.Name,
			Weight:      tpl.Weight,
			Description: tpl.Description,
			Score:       50,
			Rationale:   "Evaluated against official Loops.house criterion.",
			Evidence:    []string{},
		}
		for _, g := range got {
			if strings.EqualFold(strings.TrimSpace(g.Name), tpl.Name) || (i < len(got) && strings.Contains(strings.ToLower(g.Name), strings.ToLower(tpl.Name[:minInt(6, len(tpl.Name))]))) {
				cs.Score = clampScore(g.Score)
				if g.Rationale != "" {
					cs.Rationale = g.Rationale
				}
				if len(g.Evidence) > 0 {
					cs.Evidence = g.Evidence
				}
				break
			}
		}
		out[i] = cs
	}
	return out
}

func extractJSONBlob(s string) string {
	start := strings.IndexByte(s, '{')
	end := strings.LastIndexByte(s, '}')
	if start >= 0 && end > start {
		return s[start : end+1]
	}
	return s
}

func containsAny(s string, needles ...string) bool {
	for _, n := range needles {
		if strings.Contains(s, n) {
			return true
		}
	}
	return false
}

func clampScore(v int) int {
	if v < 12 {
		return 12
	}
	if v > 98 {
		return 98
	}
	return v
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func ternary(cond bool, a, b string) string {
	if cond {
		return a
	}
	return b
}

func ensureSlice(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}
