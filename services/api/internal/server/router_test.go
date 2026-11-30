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

	for _, mig := range []string{
		"../../../../infra/d1/migrations/0001_init.sql",
		"../../../../infra/d1/migrations/0002_visitors.sql",
		"../../../../infra/d1/migrations/0003_claims_near_projects.sql",
		"../../../../infra/d1/migrations/0005_verdict_direction.sql",
		"../../../../infra/d1/migrations/0004_project_tokens.sql",
	} {
		schema, err := os.ReadFile(mig)
		if err != nil {
			t.Fatalf("read schema %s: %v", mig, err)
		}
		if err := st.Migrate(context.Background(), string(schema)); err != nil {
			t.Fatalf("migrate %s: %v", mig, err)
		}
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

func TestUploadedAIJudgeNoServerJudgingAndHexAccountWorkflow(t *testing.T) {
	api := setupTestAPI(t)
	hexUserA := "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90"
	hexUserB := "f0e1d2c3b4a5968778695a4b3c2d1e0ff0e1d2c3b4a5968778695a4b3c2d1e0f"

	// 1. Before upload, server MUST NOT judge on the fly
	reqPre := httptest.NewRequest(http.MethodGet, "/api/projects/sphinx-privacy", nil)
	reqPre.Header.Set("X-User-Id", hexUserA)
	recPre := httptest.NewRecorder()
	api.ServeHTTP(recPre, reqPre)
	if recPre.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", recPre.Code)
	}
	var respPre struct {
		Project store.Project `json:"project"`
	}
	_ = json.Unmarshal(recPre.Body.Bytes(), &respPre)
	if respPre.Project.AIJudgement != nil {
		t.Fatalf("expected nil AIJudgement before upload (no server-side judging), got %+v", respPre.Project.AIJudgement)
	}

	// 2. Organizer generates offline judgement & uploads via POST /api/admin/judgements
	offlineJ := api.judge.EvaluateOffline(context.Background(), &respPre.Project, false)
	uploadPayload, _ := json.Marshal(map[string]any{
		"judgements": []any{
			map[string]any{
				"slug":               respPre.Project.Slug,
				"projectId":          offlineJ.ProjectID,
				"judgeId":            offlineJ.JudgeID,
				"modelName":          offlineJ.ModelName,
				"engineMode":         offlineJ.EngineMode,
				"trackSlug":          offlineJ.TrackSlug,
				"overallScore":       offlineJ.OverallScore,
				"grandPrizeScore":    offlineJ.GrandPrizeScore,
				"verdictTier":        offlineJ.VerdictTier,
				"headline":           offlineJ.Headline,
				"summary":            offlineJ.Summary,
				"trackCriteria":      offlineJ.TrackCriteria,
				"grandPrizeCriteria": offlineJ.GrandPrizeCriteria,
				"strengths":          offlineJ.Strengths,
				"weaknesses":         offlineJ.Weaknesses,
				"techMarkersFound":   offlineJ.TechMarkersFound,
				"repoEvidence":       offlineJ.RepoEvidence,
			},
		},
	})
	reqUp := httptest.NewRequest(http.MethodPost, "/api/admin/judgements", bytes.NewReader(uploadPayload))
	recUp := httptest.NewRecorder()
	api.ServeHTTP(recUp, reqUp)
	if recUp.Code != http.StatusOK {
		t.Fatalf("upload failed: %d %s", recUp.Code, recUp.Body.String())
	}

	// 3. Before human votes/comments/likes, Community feed MUST be empty (AI score alone never ranks here)
	reqPreComm := httptest.NewRequest(http.MethodGet, "/api/feed?mode=community&limit=5", nil)
	reqPreComm.Header.Set("X-User-Id", hexUserA)
	recPreComm := httptest.NewRecorder()
	api.ServeHTTP(recPreComm, reqPreComm)
	if recPreComm.Code != http.StatusOK {
		t.Fatalf("community pre-check failed: %d", recPreComm.Code)
	}
	var preComm struct {
		Items []store.Project `json:"items"`
	}
	_ = json.Unmarshal(recPreComm.Body.Bytes(), &preComm)
	if len(preComm.Items) != 0 {
		t.Fatalf("expected 0 items in community feed before human activity, got %d", len(preComm.Items))
	}

	// 4. User A & User B both receive the exact cached uploaded AI verdict
	reqA := httptest.NewRequest(http.MethodGet, "/api/projects/sphinx-privacy", nil)
	reqA.Header.Set("X-User-Id", hexUserA)
	recA := httptest.NewRecorder()
	api.ServeHTTP(recA, reqA)
	var respA struct {
		Project store.Project `json:"project"`
	}
	_ = json.Unmarshal(recA.Body.Bytes(), &respA)
	if respA.Project.AIJudgement == nil || !respA.Project.AIJudgement.Cached {
		t.Fatalf("expected cached uploaded AI judgement, got %+v", respA.Project.AIJudgement)
	}

	// 5. Visitor with 64-char hex NEAR account gets shortened hex handle by default & can rename it
	reqProf := httptest.NewRequest(http.MethodGet, "/api/profile", nil)
	reqProf.Header.Set("X-User-Id", hexUserA)
	recProf := httptest.NewRecorder()
	api.ServeHTTP(recProf, reqProf)
	var respProf struct {
		Profile store.UserProfile `json:"profile"`
	}
	_ = json.Unmarshal(recProf.Body.Bytes(), &respProf)
	if respProf.Profile.Handle != "a1b2c3...8f90" {
		t.Fatalf("expected short hex default handle, got %q", respProf.Profile.Handle)
	}

	// Rename display name
	reqRen := httptest.NewRequest(http.MethodPatch, "/api/profile", bytes.NewBufferString(`{"handle":"joel.near","avatarColor":"#58CC02"}`))
	reqRen.Header.Set("X-User-Id", hexUserA)
	recRen := httptest.NewRecorder()
	api.ServeHTTP(recRen, reqRen)
	if recRen.Code != http.StatusOK {
		t.Fatalf("rename failed: %d", recRen.Code)
	}

	// 6. Human votes AI Right & posts TikTok comment + like
	reqV := httptest.NewRequest(http.MethodPost, "/api/projects/sphinx-privacy/verdict", bytes.NewBufferString(`{"verdict":"correct","handle":"joel.near"}`))
	reqV.Header.Set("X-User-Id", hexUserA)
	recV := httptest.NewRecorder()
	api.ServeHTTP(recV, reqV)
	if recV.Code != http.StatusOK {
		t.Fatalf("verdict failed: %d %s", recV.Code, recV.Body.String())
	}

	reqC := httptest.NewRequest(http.MethodPost, "/api/projects/sphinx-privacy/comments", bytes.NewBufferString(`{"body":"Spot on score!","handle":"joel.near"}`))
	reqC.Header.Set("X-User-Id", hexUserA)
	recC := httptest.NewRecorder()
	api.ServeHTTP(recC, reqC)
	if recC.Code != http.StatusCreated {
		t.Fatalf("comment failed: %d %s", recC.Code, recC.Body.String())
	}
	var respC struct {
		Comment store.Comment `json:"comment"`
	}
	_ = json.Unmarshal(recC.Body.Bytes(), &respC)

	reqLike := httptest.NewRequest(http.MethodPost, "/api/comments/"+respC.Comment.ID+"/like", nil)
	reqLike.Header.Set("X-User-Id", hexUserB)
	recLike := httptest.NewRecorder()
	api.ServeHTTP(recLike, reqLike)
	if recLike.Code != http.StatusOK {
		t.Fatalf("like failed: %d", recLike.Code)
	}

	// 7. After human activity on sphinx-privacy, Community feed returns ONLY sphinx-privacy (1 item)
	reqPostComm := httptest.NewRequest(http.MethodGet, "/api/feed?mode=community&limit=5", nil)
	reqPostComm.Header.Set("X-User-Id", hexUserA)
	recPostComm := httptest.NewRecorder()
	api.ServeHTTP(recPostComm, reqPostComm)
	var postComm struct {
		Items []store.Project `json:"items"`
	}
	_ = json.Unmarshal(recPostComm.Body.Bytes(), &postComm)
	if len(postComm.Items) != 1 || postComm.Items[0].Slug != "sphinx-privacy" {
		t.Fatalf("expected only human-engaged sphinx-privacy in community feed, got %+v", postComm.Items)
	}

	// 8. Unicode display name sent via ASCII-safe X-User-Handle-Uri header works cleanly
	reqUni := httptest.NewRequest(http.MethodGet, "/api/profile", nil)
	reqUni.Header.Set("X-User-Id", hexUserB)
	reqUni.Header.Set("X-User-Handle", "joel.near")
	reqUni.Header.Set("X-User-Handle-Uri", "joel%E2%9C%A8.near")
	recUni := httptest.NewRecorder()
	api.ServeHTTP(recUni, reqUni)
	if recUni.Code != http.StatusOK {
		t.Fatalf("unicode handle profile failed: %d", recUni.Code)
	}
	var respUni struct {
		Profile store.UserProfile `json:"profile"`
	}
	_ = json.Unmarshal(recUni.Body.Bytes(), &respUni)
	if respUni.Profile.Handle != "joel✨.near" {
		t.Fatalf("expected decoded handle 'joel✨.near', got %q", respUni.Profile.Handle)
	}

	// 9. Feed (fyp & community) & Community endpoints all return 200
	for _, ep := range []string{"/api/feed?limit=5", "/api/feed?mode=community&limit=5", "/api/community"} {
		req := httptest.NewRequest(http.MethodGet, ep, nil)
		req.Header.Set("X-User-Id", hexUserA)
		rec := httptest.NewRecorder()
		api.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s failed: %d", ep, rec.Code)
		}
	}

	// 10. Visitor tracking counts unique all-time and active online visitors
	for _, uid := range []string{hexUserA, hexUserB, hexUserA} {
		reqPing := httptest.NewRequest(http.MethodPost, "/api/visitors/ping", nil)
		reqPing.Header.Set("X-User-Id", uid)
		recPing := httptest.NewRecorder()
		api.ServeHTTP(recPing, reqPing)
		if recPing.Code != http.StatusOK {
			t.Fatalf("visitor ping failed: %d %s", recPing.Code, recPing.Body.String())
		}
	}
	reqVis := httptest.NewRequest(http.MethodGet, "/api/visitors", nil)
	recVis := httptest.NewRecorder()
	api.ServeHTTP(recVis, reqVis)
	if recVis.Code != http.StatusOK {
		t.Fatalf("get visitors failed: %d", recVis.Code)
	}
	var visStats store.VisitorStats
	_ = json.Unmarshal(recVis.Body.Bytes(), &visStats)
	if visStats.AllTimeVisitors < 2 || visStats.CurrentVisitors < 2 {
		t.Fatalf("expected >=2 all-time and current visitors, got %+v", visStats)
	}
}

func TestDirectionalDisagreementVerdict(t *testing.T) {
	api := setupTestAPI(t)

	// 1. User A disagrees and says AI scored too low ("higher" / underrated)
	req1 := httptest.NewRequest(http.MethodPost, "/api/projects/sphinx-privacy/verdict", bytes.NewBufferString(`{"verdict":"incorrect","direction":"higher","handle":"alice.near"}`))
	req1.Header.Set("X-User-Id", "user-alice")
	rec1 := httptest.NewRecorder()
	api.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusOK {
		t.Fatalf("verdict higher failed: %d %s", rec1.Code, rec1.Body.String())
	}
	var out1 map[string]any
	_ = json.Unmarshal(rec1.Body.Bytes(), &out1)
	if out1["userVerdict"] != "incorrect" || out1["userVerdictDirection"] != "higher" {
		t.Fatalf("unexpected out1: %v", out1)
	}
	if int(out1["humanIncorrectCount"].(float64)) != 1 || int(out1["humanTooLowCount"].(float64)) != 1 || int(out1["humanTooHighCount"].(float64)) != 0 {
		t.Fatalf("unexpected counts1: %v", out1)
	}

	// 2. User B disagrees and says AI scored too high ("lower" / overrated)
	req2 := httptest.NewRequest(http.MethodPost, "/api/projects/sphinx-privacy/verdict", bytes.NewBufferString(`{"verdict":"incorrect","direction":"lower","handle":"bob.near"}`))
	req2.Header.Set("X-User-Id", "user-bob")
	rec2 := httptest.NewRecorder()
	api.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusOK {
		t.Fatalf("verdict lower failed: %d %s", rec2.Code, rec2.Body.String())
	}
	var out2 map[string]any
	_ = json.Unmarshal(rec2.Body.Bytes(), &out2)
	if int(out2["humanIncorrectCount"].(float64)) != 2 || int(out2["humanTooLowCount"].(float64)) != 1 || int(out2["humanTooHighCount"].(float64)) != 1 {
		t.Fatalf("unexpected counts2: %v", out2)
	}

	// 3. User A switches to "correct" -> clears direction and decrements humanTooLowCount
	req3 := httptest.NewRequest(http.MethodPost, "/api/projects/sphinx-privacy/verdict", bytes.NewBufferString(`{"verdict":"correct","direction":"higher","handle":"alice.near"}`))
	req3.Header.Set("X-User-Id", "user-alice")
	rec3 := httptest.NewRecorder()
	api.ServeHTTP(rec3, req3)
	if rec3.Code != http.StatusOK {
		t.Fatalf("verdict switch to correct failed: %d %s", rec3.Code, rec3.Body.String())
	}
	var out3 map[string]any
	_ = json.Unmarshal(rec3.Body.Bytes(), &out3)
	if out3["userVerdictDirection"] != "" || int(out3["humanCorrectCount"].(float64)) != 1 || int(out3["humanIncorrectCount"].(float64)) != 1 || int(out3["humanTooLowCount"].(float64)) != 0 || int(out3["humanTooHighCount"].(float64)) != 1 {
		t.Fatalf("unexpected counts3: %v", out3)
	}
}
