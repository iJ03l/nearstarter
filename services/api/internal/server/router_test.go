package server

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/iJ03l/nearstarter/services/api/internal/judge"
	"github.com/iJ03l/nearstarter/services/api/internal/loops"
	"github.com/iJ03l/nearstarter/services/api/internal/store"
)

func setupTestAPI(t *testing.T) *API {
	t.Helper()
	st, err := store.NewSQLiteStore(":memory:")
	if err != nil {
		t.Fatalf("new sqlite store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })

	schema, err := os.ReadFile("../../../../infra/d1/migrations/0001_init.sql")
	if err != nil {
		t.Fatalf("read schema: %v", err)
	}
	if err := st.Migrate(context.Background(), string(schema)); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	samples := []loops.ProjectDetail{
		{
			ID:          "p-1",
			Slug:        "sphinx-privacy",
			Name:        "SPHINX",
			Description: "Sphinx is a private AI sealed information marketplace built on NEAR AI Cloud with TEE attestation and non-custodial escrow contracts.",
			RepoURL:     "https://github.com/example/nonexistent-repo-test-1",
			DemoURL:     "https://x.com/example/status/1",
			Team:        []loops.TeamMember{{ID: "t1", Name: "Varl", IsOwner: true}},
			SubmittedAt: "2026-11-16T10:00:00Z",
			EventSlug:   "near-hackathon",
			EventName:   "NEAR HACKATHON",
			Enriched:    true,
		},
		{
			ID:          "p-2",
			Slug:        "tesorero-biz",
			Name:        "Tesorero",
			Description: "Multi-tenant autonomous business treasurer using NEAR Intents 1Click API, audited NEAR contract spending caps, and supplier payroll across chains.",
			RepoURL:     "https://github.com/example/nonexistent-repo-test-2",
			DemoURL:     "https://x.com/example/status/2",
			Team:        []loops.TeamMember{{ID: "t2", Name: "Jose", IsOwner: true}},
			SubmittedAt: "2026-11-16T10:05:00Z",
			EventSlug:   "near-hackathon",
			EventName:   "NEAR HACKATHON",
			Enriched:    true,
		},
	}
	if _, err := st.BulkUpsertProjects(context.Background(), samples); err != nil {
		t.Fatalf("seed: %v", err)
	}
	return New(st, judge.NewEngine(st))
}

func TestOneAIJudgeCachedForEveryoneAndHumanWorkflow(t *testing.T) {
	api := setupTestAPI(t)

	// 1. User A fetches project -> triggers 1 AI Judge evaluation
	reqA := httptest.NewRequest(http.MethodGet, "/api/projects/sphinx-privacy", nil)
	reqA.Header.Set("X-User-Id", "user-alpha")
	recA := httptest.NewRecorder()
	api.ServeHTTP(recA, reqA)
	if recA.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", recA.Code, recA.Body.String())
	}
	var respA struct {
		Project store.Project `json:"project"`
	}
	if err := json.Unmarshal(recA.Body.Bytes(), &respA); err != nil {
		t.Fatalf("decode A: %v", err)
	}
	if respA.Project.AIJudgement == nil {
		t.Fatal("expected AI judgement to be populated")
	}
	if len(respA.Project.AIJudgement.TrackCriteria) != 4 {
		t.Fatalf("expected 4 Loops.house track criteria, got %d", len(respA.Project.AIJudgement.TrackCriteria))
	}
	if len(respA.Project.AIJudgement.GrandPrizeCriteria) != 3 {
		t.Fatalf("expected 3 Loops.house grand prize criteria, got %d", len(respA.Project.AIJudgement.GrandPrizeCriteria))
	}

	// 2. User B fetches same project -> MUST receive cached identical verdict from 1 AI judge
	reqB := httptest.NewRequest(http.MethodGet, "/api/projects/sphinx-privacy", nil)
	reqB.Header.Set("X-User-Id", "user-beta")
	recB := httptest.NewRecorder()
	api.ServeHTTP(recB, reqB)
	var respB struct {
		Project store.Project `json:"project"`
	}
	_ = json.Unmarshal(recB.Body.Bytes(), &respB)
	if !respB.Project.AIJudgement.Cached {
		t.Fatal("expected second visitor to receive cached AI judgement")
	}
	if respB.Project.AIJudgement.OverallScore != respA.Project.AIJudgement.OverallScore {
		t.Fatalf("cached score mismatch: %.1f vs %.1f", respB.Project.AIJudgement.OverallScore, respA.Project.AIJudgement.OverallScore)
	}

	// 3. Human rates AI Judge as correct
	voteBody := bytes.NewBufferString(`{"verdict":"correct","handle":"alice.near"}`)
	reqV := httptest.NewRequest(http.MethodPost, "/api/projects/sphinx-privacy/verdict", voteBody)
	reqV.Header.Set("X-User-Id", "user-alpha")
	recV := httptest.NewRecorder()
	api.ServeHTTP(recV, reqV)
	if recV.Code != http.StatusOK {
		t.Fatalf("verdict failed: %d %s", recV.Code, recV.Body.String())
	}
	var respV struct {
		HumanCorrectCount int `json:"humanCorrectCount"`
		XPDelta           int `json:"xpDelta"`
	}
	_ = json.Unmarshal(recV.Body.Bytes(), &respV)
	if respV.HumanCorrectCount != 1 || respV.XPDelta != 15 {
		t.Fatalf("unexpected verdict counts/xp: %+v", respV)
	}

	// 4. TikTok-style Comment + Reply + Like
	cmtBody := bytes.NewBufferString(`{"body":"Spot on AI score, real TEE attestation in code!","handle":"alice.near"}`)
	reqC := httptest.NewRequest(http.MethodPost, "/api/projects/sphinx-privacy/comments", cmtBody)
	reqC.Header.Set("X-User-Id", "user-alpha")
	recC := httptest.NewRecorder()
	api.ServeHTTP(recC, reqC)
	if recC.Code != http.StatusCreated {
		t.Fatalf("comment failed: %d %s", recC.Code, recC.Body.String())
	}
	var respC struct {
		Comment store.Comment `json:"comment"`
	}
	_ = json.Unmarshal(recC.Body.Bytes(), &respC)
	if respC.Comment.UserVerdict != "correct" {
		t.Fatalf("expected commenter stance badge 'correct', got %q", respC.Comment.UserVerdict)
	}

	reqLike := httptest.NewRequest(http.MethodPost, "/api/comments/"+respC.Comment.ID+"/like", nil)
	reqLike.Header.Set("X-User-Id", "user-beta")
	recLike := httptest.NewRecorder()
	api.ServeHTTP(recLike, reqLike)
	if recLike.Code != http.StatusOK {
		t.Fatalf("like failed: %d", recLike.Code)
	}

	// 5. Feed & Leading endpoints both return hydrated projects
	reqFeed := httptest.NewRequest(http.MethodGet, "/api/feed?limit=5", nil)
	reqFeed.Header.Set("X-User-Id", "user-alpha")
	recFeed := httptest.NewRecorder()
	api.ServeHTTP(recFeed, reqFeed)
	if recFeed.Code != http.StatusOK {
		t.Fatalf("feed failed: %d", recFeed.Code)
	}

	reqLead := httptest.NewRequest(http.MethodGet, "/api/leading?sort=composite", nil)
	recLead := httptest.NewRecorder()
	api.ServeHTTP(recLead, reqLead)
	if recLead.Code != http.StatusOK {
		t.Fatalf("leading failed: %d", recLead.Code)
	}
}
