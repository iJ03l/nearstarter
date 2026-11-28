package fyp

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"math"
	"sort"

	"github.com/iJ03l/nearstarter/services/api/internal/rubric"
	"github.com/iJ03l/nearstarter/services/api/internal/store"
)

// RankOptions configures a single TikTok For-You-Page batch ranking request.
type RankOptions struct {
	UserID       string
	SessionSeed  string
	Mode         string // "fyp" | "disputed" | "unjudged" | "track"
	TrackSlug    string
	Limit        int
	ExcludeIDs   map[string]bool
	PinProjectID string
}

type scoredItem struct {
	project store.Project
	score   float64
	reason  string
	explore bool
}

// Rank orders candidate NEAR Hackathon projects using a TikTok-inspired FYP recommendation algorithm:
// - 70% Exploitation: personalized track affinity vector (watch_ms, deep_inspect, votes, comments, quick_skip penalties),
//   engagement velocity, controversy/debate heat (humans disagreeing with AI!), and AI Judge quality signal.
// - 20% Exploration: UCB1 cold-start boost so newly synced / low-impression projects get fair test-pool exposure.
// - 10% Diversity Guard: prevents consecutive back-to-back repeats from the exact same track.
func Rank(candidates []store.Project, signals *store.UserSignalSummary, opts RankOptions) []store.Project {
	if len(candidates) == 0 {
		return []store.Project{}
	}
	if opts.Limit <= 0 || opts.Limit > 30 {
		opts.Limit = 10
	}
	if signals == nil {
		signals = &store.UserSignalSummary{
			TrackAffinity:   map[string]float64{},
			SeenProjectIDs:  map[string]bool{},
			VotedProjectIDs: map[string]string{},
		}
	}

	// Normalize track affinities to [-1, +1]
	maxAbsAff := 1.0
	for _, v := range signals.TrackAffinity {
		if math.Abs(v) > maxAbsAff {
			maxAbsAff = math.Abs(v)
		}
	}

	var pinned *store.Project
	scored := make([]scoredItem, 0, len(candidates))

	for i := range candidates {
		p := candidates[i]
		if opts.PinProjectID != "" && (p.ID == opts.PinProjectID || p.Slug == opts.PinProjectID) {
			cp := p
			cp.FYPReason = "Shared project"
			cp.FYPScore = 100
			pinned = &cp
			continue
		}
		if opts.ExcludeIDs != nil && opts.ExcludeIDs[p.ID] {
			continue
		}
		if opts.Mode == "disputed" && p.HumanIncorrectCount == 0 {
			continue
		}

		// Attach viewer's existing verdict if voted
		if v, ok := signals.VotedProjectIDs[p.ID]; ok {
			p.UserVerdict = v
		}

		// 1. Personal Track Affinity (-1..+1 -> scaled -18..+28)
		rawAff := signals.TrackAffinity[p.PrimaryTrack]
		normAff := rawAff / maxAbsAff
		affinityScore := normAff * 24.0

		// 2. Engagement Velocity (TikTok completion + comments + verdicts + shares)
		totalVotes := p.HumanCorrectCount + p.HumanIncorrectCount
		avgWatchSec := 0.0
		if p.ImpressionsCount > 0 {
			avgWatchSec = float64(p.TotalWatchMS) / float64(p.ImpressionsCount) / 1000.0
		}
		watchScore := math.Min(avgWatchSec, 22.0) * 1.15
		engagementScore := math.Log1p(float64(totalVotes)*2.2+float64(p.CommentsCount)*4.0+float64(p.SharesCount)*5.0)*7.5 + watchScore

		// 3. Controversy / Debate Heat (TikTok loves passionate human-vs-AI debates!)
		controversy := 0.0
		if totalVotes > 0 {
			disputeRatio := float64(p.HumanIncorrectCount) / float64(totalVotes)
			// Peak controversy around 35%-75% disagreement or raw high disputes
			balance := 1.0 - math.Abs(disputeRatio-0.5)*2.0
			controversy = (balance*16.0 + disputeRatio*12.0) * math.Min(1.0, math.Log1p(float64(totalVotes))/2.0)
			if signals.DisputeBias > 0.2 {
				controversy *= 1.35
			}
		}

		// 4. Content Richness & AI Signal (rewards real projects with descriptions, repos, demos, and strong AI scores)
		contentQuality := 0.0
		if len(p.Description) > 250 {
			contentQuality += 10.0
		} else if len(p.Description) > 100 {
			contentQuality += 5.0
		}
		if p.RepoURL != "" {
			contentQuality += 6.0
		}
		if p.DemoURL != "" {
			contentQuality += 5.0
		}
		aiSignal := 0.0
		if p.AIScore != nil {
			aiSignal = (*p.AIScore / 100.0) * 20.0
		}

		// 5. Cold-Start UCB1 Exploration Boost (TikTok's initial test pool!)
		ucbExplore := 14.0 / math.Sqrt(float64(p.ImpressionsCount)+1.0)

		// Deterministic per-session exploration jitter (0..12) so every fresh session discovers different gems
		jitter := deterministicUnit(opts.UserID+"|"+opts.SessionSeed+"|"+p.ID) * 12.0

		// 6. Seen & Already-Voted Demotion (keep FYP feeling endlessly fresh!)
		seenPenalty := 0.0
		if signals.SeenProjectIDs[p.ID] {
			seenPenalty -= 38.0
		}
		if p.UserVerdict != "" {
			seenPenalty -= 25.0
		}

		var totalScore float64
		var reason string
		isExplore := false

		switch opts.Mode {
		case "disputed":
			totalScore = controversy*2.5 + float64(p.HumanIncorrectCount)*6.0 + engagementScore + seenPenalty*0.5 + jitter*0.3
			reason = fmt.Sprintf("🔥 %d humans disputed AI", p.HumanIncorrectCount)
		default:
			totalScore = affinityScore + engagementScore + controversy + contentQuality + aiSignal + ucbExplore + jitter + seenPenalty

			track := rubric.GetTrack(p.PrimaryTrack)
			switch {
			case controversy >= 12.0:
				reason = "🔥 Hot Debate · Humans vs AI"
			case normAff > 0.35 && signals.TotalEvents >= 3:
				reason = fmt.Sprintf("For You · %s %s", track.Emoji, track.Name)
			case p.AIScore != nil && *p.AIScore >= 82:
				reason = fmt.Sprintf("🏆 AI Top Pick · %.0f/100", *p.AIScore)
			case p.ImpressionsCount < 5:
				reason = "✨ Fresh Ship · Needs Your Verdict"
				isExplore = true
			default:
				reason = fmt.Sprintf("%s %s · NEAR Hackathon", track.Emoji, track.Name)
			}
		}

		scored = append(scored, scoredItem{
			project: p,
			score:   math.Round(totalScore*10) / 10,
			reason:  reason,
			explore: isExplore,
		})
	}

	sort.SliceStable(scored, func(i, j int) bool {
		return scored[i].score > scored[j].score
	})

	// Diversity & Exploration Mixer:
	// Prevent back-to-back same-track cards and inject ~20% exploration items (every 4th/5th slot)
	result := make([]store.Project, 0, opts.Limit)
	if pinned != nil {
		result = append(result, *pinned)
	}

	used := make([]bool, len(scored))
	lastTrack := ""
	if pinned != nil {
		lastTrack = pinned.PrimaryTrack
	}

	for len(result) < opts.Limit && len(result) < len(scored)+boolToInt(pinned != nil) {
		wantExplore := opts.Mode == "fyp" && (len(result)+1)%5 == 0
		bestIdx := -1
		bestAdjusted := -1e9

		// Scan top window for diversity-adjusted winner
		window := len(scored)
		if window > 80 {
			window = 80
		}
		for i := 0; i < window; i++ {
			if used[i] {
				continue
			}
			adj := scored[i].score
			if opts.TrackSlug == "" && scored[i].project.PrimaryTrack == lastTrack {
				adj -= 14.0 // diversity guard
			}
			if wantExplore && scored[i].explore {
				adj += 18.0
			}
			if adj > bestAdjusted {
				bestAdjusted = adj
				bestIdx = i
			}
		}
		if bestIdx == -1 {
			// Fallback outside window
			for i := 0; i < len(scored); i++ {
				if !used[i] {
					bestIdx = i
					break
				}
			}
		}
		if bestIdx == -1 {
			break
		}

		used[bestIdx] = true
		item := scored[bestIdx]
		item.project.FYPScore = item.score
		item.project.FYPReason = item.reason
		result = append(result, item.project)
		lastTrack = item.project.PrimaryTrack
	}

	return result
}

func deterministicUnit(key string) float64 {
	sum := sha256.Sum256([]byte(key))
	v := binary.BigEndian.Uint32(sum[:4])
	return float64(v) / float64(math.MaxUint32)
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
