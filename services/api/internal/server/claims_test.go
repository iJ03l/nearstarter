package server

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/iJ03l/nearstarter/services/api/internal/store"
)

func signTestNearReq(t *testing.T, req *http.Request, pub ed25519.PublicKey, priv ed25519.PrivateKey, action string) {
	t.Helper()
	userID := hex.EncodeToString(pub)
	ts := strconv.FormatInt(time.Now().UTC().Unix(), 10)
	msg := fmt.Sprintf("nearstarter:%s:%s:%s", action, userID, ts)
	sig := ed25519.Sign(priv, []byte(msg))
	req.Header.Set("X-User-Id", userID)
	req.Header.Set("X-Near-Timestamp", ts)
	req.Header.Set("X-Near-Signature", hex.EncodeToString(sig))
}

func TestXVerifyClaimVideoAndNewNearProjectWorkflow(t *testing.T) {
	api := setupTestAPI(t)

	// Generate real Ed25519 keypairs for Builder A (original poster @example) and Builder B (non-hackathon @newbuilder)
	pubA, privA, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("keygen A: %v", err)
	}
	userA := hex.EncodeToString(pubA)

	pubB, privB, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("keygen B: %v", err)
	}
	userB := hex.EncodeToString(pubB)

	// Mock X tweet resolution so tests are deterministic and offline
	tweets := map[string]*store.ProjectMedia{}
	api.media.SetTweetResolverFunc(func(_ context.Context, rawURL string) (*store.ProjectMedia, error) {
		if m, ok := tweets[rawURL]; ok {
			cp := *m
			return &cp, nil
		}
		return nil, fmt.Errorf("mock tweet not found: %s", rawURL)
	})

	// 1. Builder A requests X challenge for @example (author of sphinx-privacy demo https://x.com/example/status/1)
	chBody := []byte(`{"xHandle":"@Example"}`)
	chReq := httptest.NewRequest(http.MethodPost, "/api/x/challenge", bytes.NewReader(chBody))
	chReq.Header.Set("X-User-Id", userA)
	chRec := httptest.NewRecorder()
	api.ServeHTTP(chRec, chReq)
	if chRec.Code != http.StatusOK {
		t.Fatalf("challenge status %d: %s", chRec.Code, chRec.Body.String())
	}
	var chResp struct {
		Verification store.XVerification `json:"verification"`
	}
	_ = json.Unmarshal(chRec.Body.Bytes(), &chResp)
	if chResp.Verification.Code == "" {
		t.Fatalf("expected verification code, got empty")
	}

	// 2. Verify X with wrong author must fail (403)
	wrongTweetURL := "https://x.com/impostor/status/999"
	tweets[wrongTweetURL] = &store.ProjectMedia{
		Kind:         "x_post",
		TweetID:      "999",
		XURL:         wrongTweetURL,
		AuthorHandle: "impostor",
		TweetText:    "My code is " + chResp.Verification.Code,
	}
	vFailReq := httptest.NewRequest(http.MethodPost, "/api/x/verify", bytes.NewReader([]byte(`{"xHandle":"example","tweetUrl":"`+wrongTweetURL+`"}`)))
	vFailReq.Header.Set("X-User-Id", userA)
	vFailRec := httptest.NewRecorder()
	api.ServeHTTP(vFailRec, vFailReq)
	if vFailRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for wrong author, got %d: %s", vFailRec.Code, vFailRec.Body.String())
	}

	// 3. Verify X with matching author @example + code succeeds
	goodTweetURL := "https://x.com/example/status/100"
	tweets[goodTweetURL] = &store.ProjectMedia{
		Kind:         "x_post",
		TweetID:      "100",
		XURL:         goodTweetURL,
		AuthorHandle: "example",
		TweetText:    "Verifying my @nearstarter account | Code: " + chResp.Verification.Code,
	}
	vOkReq := httptest.NewRequest(http.MethodPost, "/api/x/verify", bytes.NewReader([]byte(`{"xHandle":"example","tweetUrl":"`+goodTweetURL+`"}`)))
	vOkReq.Header.Set("X-User-Id", userA)
	vOkRec := httptest.NewRecorder()
	api.ServeHTTP(vOkRec, vOkReq)
	if vOkRec.Code != http.StatusOK {
		t.Fatalf("verify X failed %d: %s", vOkRec.Code, vOkRec.Body.String())
	}
	var vOkResp struct {
		Verified       bool            `json:"verified"`
		LinkedProjects []store.Project `json:"linkedProjects"`
	}
	_ = json.Unmarshal(vOkRec.Body.Bytes(), &vOkResp)
	foundSphinx := false
	for _, lp := range vOkResp.LinkedProjects {
		if lp.Slug == "sphinx-privacy" {
			foundSphinx = true
		}
	}
	if !vOkResp.Verified || !foundSphinx || len(vOkResp.LinkedProjects) != 2 {
		t.Fatalf("expected 2 auto-linked projects including sphinx-privacy on X verify, got %+v", vOkResp.LinkedProjects)
	}

	// 4. Claim without Ed25519 signature must fail (401)
	newVidURL := "https://x.com/example/status/200"
	tweets[newVidURL] = &store.ProjectMedia{
		Kind:         "x_video",
		TweetID:      "200",
		XURL:         newVidURL,
		VideoURL:     "https://video.twimg.com/ext_tw_video/200/pu/vid/demo.mp4",
		AuthorHandle: "example",
		TweetText:    "Shipping v2 of SPHINX on NEAR!",
	}
	unsignedReq := httptest.NewRequest(http.MethodPost, "/api/projects/sphinx-privacy/claim", bytes.NewReader([]byte(`{"newVideoUrl":"`+newVidURL+`","keysExported":true}`)))
	unsignedReq.Header.Set("X-User-Id", userA)
	unsignedRec := httptest.NewRecorder()
	api.ServeHTTP(unsignedRec, unsignedReq)
	if unsignedRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unsigned claim, got %d", unsignedRec.Code)
	}

	// 5. Claim with keysExported=false must fail (400)
	noExportReq := httptest.NewRequest(http.MethodPost, "/api/projects/sphinx-privacy/claim", bytes.NewReader([]byte(`{"newVideoUrl":"`+newVidURL+`","keysExported":false}`)))
	signTestNearReq(t, noExportReq, pubA, privA, "claim")
	noExportRec := httptest.NewRecorder()
	api.ServeHTTP(noExportRec, noExportReq)
	if noExportRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when keysExported=false, got %d", noExportRec.Code)
	}

	// 6. Signed claim with keysExported=true + matching X author + new X video succeeds!
	claimReq := httptest.NewRequest(http.MethodPost, "/api/projects/sphinx-privacy/claim", bytes.NewReader([]byte(`{"newVideoUrl":"`+newVidURL+`","updatePitch":"v2 mainnet live!","keysExported":true}`)))
	signTestNearReq(t, claimReq, pubA, privA, "claim")
	claimRec := httptest.NewRecorder()
	api.ServeHTTP(claimRec, claimReq)
	if claimRec.Code != http.StatusCreated {
		t.Fatalf("claim failed %d: %s", claimRec.Code, claimRec.Body.String())
	}

	// 7. Non-hackathon Builder B verifies inline via code in their new X video post and launches a NEAR Project!
	chReqB := httptest.NewRequest(http.MethodPost, "/api/x/challenge", bytes.NewReader([]byte(`{"xHandle":"newbuilder"}`)))
	chReqB.Header.Set("X-User-Id", userB)
	chRecB := httptest.NewRecorder()
	api.ServeHTTP(chRecB, chReqB)
	var chRespB struct {
		Verification store.XVerification `json:"verification"`
	}
	_ = json.Unmarshal(chRecB.Body.Bytes(), &chRespB)

	newProjVidURL := "https://x.com/newbuilder/status/300"
	tweets[newProjVidURL] = &store.ProjectMedia{
		Kind:         "x_video",
		TweetID:      "300",
		XURL:         newProjVidURL,
		VideoURL:     "https://video.twimg.com/ext_tw_video/300/pu/vid/demo.mp4",
		AuthorHandle: "newbuilder",
		TweetText:    "Launching NearFlow! " + chRespB.Verification.Code,
	}
	createPayload := `{"name":"NearFlow","tagline":"Instant NEAR intents wallet","trackSlug":"unstoppable-defi","videoUrl":"` + newProjVidURL + `","xHandle":"newbuilder","keysExported":true}`
	createReq := httptest.NewRequest(http.MethodPost, "/api/near-projects", bytes.NewReader([]byte(createPayload)))
	signTestNearReq(t, createReq, pubB, privB, "create")
	createRec := httptest.NewRecorder()
	api.ServeHTTP(createRec, createReq)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create near project failed %d: %s", createRec.Code, createRec.Body.String())
	}

	// 8. Builder A posts a SECOND new X video link for their claimed project (keeps previous video intact!)
	newVidURL2 := "https://x.com/example/status/201"
	tweets[newVidURL2] = &store.ProjectMedia{
		Kind:         "x_video",
		TweetID:      "201",
		XURL:         newVidURL2,
		VideoURL:     "https://video.twimg.com/ext_tw_video/201/pu/vid/demo2.mp4",
		AuthorHandle: "example",
		TweetText:    "Week 2 update: SPHINX mobile app!",
	}
	postMoreReq := httptest.NewRequest(http.MethodPost, "/api/projects/sphinx-privacy/videos", bytes.NewReader([]byte(`{"newVideoUrl":"`+newVidURL2+`","updatePitch":"Week 2 mobile app update","keysExported":true}`)))
	signTestNearReq(t, postMoreReq, pubA, privA, "claim")
	postMoreRec := httptest.NewRecorder()
	api.ServeHTTP(postMoreRec, postMoreReq)
	if postMoreRec.Code != http.StatusCreated {
		t.Fatalf("second video post failed %d: %s", postMoreRec.Code, postMoreRec.Body.String())
	}

	// 9. GET /api/near-projects returns all 3 videos (2 from Builder A + 1 from Builder B)!
	listReq := httptest.NewRequest(http.MethodGet, "/api/near-projects", nil)
	listRec := httptest.NewRecorder()
	api.ServeHTTP(listRec, listReq)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list near projects failed %d: %s", listRec.Code, listRec.Body.String())
	}
	var listResp struct {
		Items         []store.Project `json:"items"`
		TotalProjects int             `json:"totalProjects"`
	}
	_ = json.Unmarshal(listRec.Body.Bytes(), &listResp)
	if listResp.TotalProjects != 3 || len(listResp.Items) != 3 {
		t.Fatalf("expected 3 near project videos, got total=%d len=%d", listResp.TotalProjects, len(listResp.Items))
	}

	// 10. GET /api/profile for Builder B includes verified xHandle & ownedProjects
	profReq := httptest.NewRequest(http.MethodGet, "/api/profile", nil)
	profReq.Header.Set("X-User-Id", userB)
	profRec := httptest.NewRecorder()
	api.ServeHTTP(profRec, profReq)
	var profResp struct {
		Profile       store.UserProfile `json:"profile"`
		OwnedProjects []store.Project   `json:"ownedProjects"`
	}
	_ = json.Unmarshal(profRec.Body.Bytes(), &profResp)
	if profResp.Profile.XHandle != "newbuilder" {
		t.Fatalf("expected profile xHandle=newbuilder, got %q", profResp.Profile.XHandle)
	}
	if len(profResp.OwnedProjects) != 1 || profResp.OwnedProjects[0].Name != "NearFlow" {
		t.Fatalf("expected 1 owned project NearFlow, got %+v", profResp.OwnedProjects)
	}

	// 11. Builder A attaches a launched nearly.trade token to sphinx-privacy (non-owner Builder B rejected with 403)
	tokBody := []byte(`{"tokenAccount":"sphinx.nearlytrade.near","tokenSymbol":"SPHINX","tokenPoolId":"sphinx.nearlytrade.near|wrap.near|10000","tokenLaunchId":42}`)
	tokBadReq := httptest.NewRequest(http.MethodPost, "/api/projects/sphinx-privacy/token", bytes.NewReader(tokBody))
	signTestNearReq(t, tokBadReq, pubB, privB, "token")
	tokBadRec := httptest.NewRecorder()
	api.ServeHTTP(tokBadRec, tokBadReq)
	if tokBadRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-owner token attach, got %d: %s", tokBadRec.Code, tokBadRec.Body.String())
	}

	tokOkReq := httptest.NewRequest(http.MethodPost, "/api/projects/sphinx-privacy/token", bytes.NewReader(tokBody))
	signTestNearReq(t, tokOkReq, pubA, privA, "token")
	tokOkRec := httptest.NewRecorder()
	api.ServeHTTP(tokOkRec, tokOkReq)
	if tokOkRec.Code != http.StatusOK {
		t.Fatalf("owner token attach failed %d: %s", tokOkRec.Code, tokOkRec.Body.String())
	}
	var tokResp struct {
		Project store.Project `json:"project"`
	}
	_ = json.Unmarshal(tokOkRec.Body.Bytes(), &tokResp)
	if tokResp.Project.TokenAccount != "sphinx.nearlytrade.near" || tokResp.Project.TokenSymbol != "SPHINX" {
		t.Fatalf("expected token linked on project, got %+v", tokResp.Project)
	}
}
