package fyp

import (
	"fmt"
	"testing"

	"github.com/iJ03l/nearstarter/services/api/internal/loops"
	"github.com/iJ03l/nearstarter/services/api/internal/store"
)

func makeProject(id, track, builder string, aiScore float64, votes, impressions int) store.Project {
	s := aiScore
	return store.Project{
		ID:                id,
		Slug:              id,
		Name:              "Project " + id,
		Description:       "A full NEAR Protocol project with smart contracts, live testnet deployment, and verifiable on-chain state transitions.",
		RepoURL:           "https://github.com/near/" + id,
		DemoURL:           "https://x.com/near/status/" + id,
		PrimaryTrack:      track,
		Tracks:            []string{track},
		AIScore:           &s,
		HumanCorrectCount: votes,
		ImpressionsCount:  impressions,
		Team:              []loops.TeamMember{{Name: builder, IsOwner: true}},
	}
}

func TestRankFreshBeforeSeenEvenWhenSeenIsPopular(t *testing.T) {
	seenPopular := makeProject("seen-mega", "unstoppable-defi", "alice", 98, 250, 500)
	unseen1 := makeProject("fresh-1", "privacy-private-ai", "bob", 62, 0, 0)
	unseen2 := makeProject("fresh-2", "agent-economy", "carol", 65, 1, 1)

	signals := &store.UserSignalSummary{
		TrackAffinity:   map[string]float64{"unstoppable-defi": 10.0},
		SeenProjectIDs:  map[string]bool{"seen-mega": true},
		SeenOrder:       map[string]int{"seen-mega": 0},
		VotedProjectIDs: map[string]string{"seen-mega": "correct"},
		TotalEvents:     20,
	}

	out := Rank([]store.Project{seenPopular, unseen1, unseen2}, signals, RankOptions{
		UserID:      "u1",
		SessionSeed: "s1",
		Mode:        "fyp",
		Limit:       2,
	})

	if len(out) != 2 {
		t.Fatalf("expected 2 results, got %d", len(out))
	}
	for _, p := range out {
		if p.ID == "seen-mega" {
			t.Fatalf("seen project %q leaked ahead of unseen projects: %+v", p.ID, out)
		}
	}
}

func TestRankRevisitOrdersOldestSeenFirst(t *testing.T) {
	recent := makeProject("recent", "unstoppable-defi", "a", 90, 20, 50)
	oldest := makeProject("oldest", "privacy-private-ai", "b", 70, 5, 10)
	skipped := makeProject("skipped", "agent-economy", "c", 95, 50, 100)

	signals := &store.UserSignalSummary{
		TrackAffinity:  map[string]float64{},
		SeenProjectIDs: map[string]bool{"recent": true, "oldest": true, "skipped": true},
		SeenOrder:      map[string]int{"recent": 0, "oldest": 50, "skipped": 80},
		SkippedIDs:     map[string]bool{"skipped": true},
	}

	out := Rank([]store.Project{recent, oldest, skipped}, signals, RankOptions{
		UserID:      "u1",
		SessionSeed: "s1",
		Mode:        "fyp",
		Limit:       3,
	})
	if len(out) != 3 {
		t.Fatalf("expected 3 items, got %d", len(out))
	}
	if out[0].ID != "oldest" {
		t.Fatalf("expected oldest non-skipped first, got %q", out[0].ID)
	}
	if out[2].ID != "skipped" {
		t.Fatalf("expected quick-skipped project last, got %q", out[2].ID)
	}
}

func TestRankDiversityAndSessionVariety(t *testing.T) {
	tracks := []string{"unstoppable-defi", "privacy-private-ai", "agent-economy", "nfts-that-do-something", "games-real-economies"}
	candidates := make([]store.Project, 0, 40)
	for i := 0; i < 40; i++ {
		candidates = append(candidates, makeProject(
			fmt.Sprintf("p-%d", i),
			tracks[i%len(tracks)],
			fmt.Sprintf("builder-%d", i),
			75+float64(i%10),
			i%5,
			i%4,
		))
	}

	r1 := Rank(candidates, nil, RankOptions{UserID: "u1", SessionSeed: "seed-alpha", Mode: "fyp", Limit: 10})
	r2 := Rank(candidates, nil, RankOptions{UserID: "u1", SessionSeed: "seed-beta", Mode: "fyp", Limit: 10})

	// Zero duplicates & no consecutive same track
	seen := map[string]bool{}
	for i, p := range r1 {
		if seen[p.ID] {
			t.Fatalf("duplicate project %q in feed", p.ID)
		}
		seen[p.ID] = true
		if i > 0 && r1[i-1].PrimaryTrack == p.PrimaryTrack {
			t.Fatalf("back-to-back same track %q at index %d", p.PrimaryTrack, i)
		}
	}

	// Different session seeds should yield different ordering
	same := 0
	for i := range r1 {
		if r1[i].ID == r2[i].ID {
			same++
		}
	}
	if same == len(r1) {
		t.Fatalf("expected distinct session seeds to produce varied discovery order")
	}
}
