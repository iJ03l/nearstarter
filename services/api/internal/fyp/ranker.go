package fyp

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"math"
	"sort"
	"strings"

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
	project    store.Project
	score      float64
	ucbBonus   float64
	reason     string
	explore    bool
	seen       bool
	seenOrder  int // 0 = most recent, higher = older
	wasSkipped bool
	builderKey string
}

// Rank orders candidate NEAR Hackathon projects using a multi-stage TikTok-inspired FYP recommender:
//  1. Hard Exclusion & Fresh-First Tiering: ExcludeIDs are dropped; unseen & unvoted projects always
//     rank in the primary fresh tier. Already-seen projects only fill remaining slots if the unseen
//     pool is exhausted, ordered oldest-seen first so viewers never loop on the same few posts.
//  2. Multi-Track Personalized Interest Vector: Combines primary track (0.65) and strongest secondary
//     track (0.35) affinities scaled smoothly by user interaction maturity.
//  3. Bayesian / Wilson Engagement & Dwell Quality + Shannon-Entropy Debate Heat.
//  4. True UCB1 Exploration + Gumbel-Max Stochastic Sampling keyed on UserID|SessionSeed|ProjectID
//     so every session discovers fresh gems across all 2,465 projects.
//  5. Sliding-Window MMR Diversity & Creator Reranker preventing track/builder fatigue while
//     injecting calibrated discovery slots every 4th card.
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
			SeenOrder:       map[string]int{},
			SkippedIDs:      map[string]bool{},
			VotedProjectIDs: map[string]string{},
		}
	}

	// Normalize track affinities to [-1, +1] and compute user maturity factor (0..1)
	maxAbsAff := 1.0
	for _, v := range signals.TrackAffinity {
		if math.Abs(v) > maxAbsAff {
			maxAbsAff = math.Abs(v)
		}
	}
	maturity := 1.0 - math.Exp(-float64(signals.TotalEvents)/6.0)

	// Compute total pool impressions for calibrated UCB1 exploration
	totalPoolImpressions := 10.0
	for i := range candidates {
		totalPoolImpressions += float64(candidates[i].ImpressionsCount)
	}
	logTotalImp := math.Log(totalPoolImpressions + 2.0)

	var pinned *store.Project
	freshTier := make([]scoredItem, 0, len(candidates))
	revisitTier := make([]scoredItem, 0, len(candidates)/4+1)
	dedup := make(map[string]bool, len(candidates))

	for i := range candidates {
		p := candidates[i]
		if dedup[p.ID] {
			continue
		}
		dedup[p.ID] = true

		if v, ok := signals.VotedProjectIDs[p.ID]; ok {
			p.UserVerdict = v
			p.UserVerdictDirection = signals.VotedDirections[p.ID]
		}
		if opts.PinProjectID != "" && (p.ID == opts.PinProjectID || p.Slug == opts.PinProjectID) {
			cp := p
			cp.FYPReason = "Selected project"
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

		// 1. Multi-Track Personalized Affinity (-20..+26)
		primaryAff := signals.TrackAffinity[p.PrimaryTrack] / maxAbsAff
		bestSecondaryAff := 0.0
		for _, ts := range p.Tracks {
			if ts == p.PrimaryTrack {
				continue
			}
			sec := signals.TrackAffinity[ts] / maxAbsAff
			if sec > bestSecondaryAff {
				bestSecondaryAff = sec
			}
		}
		normAff := primaryAff*0.65 + bestSecondaryAff*0.35
		affinityScore := normAff * 26.0 * maturity

		// 2. Engagement Velocity + Wilson-Smoothed Dwell & Interaction Quality
		totalVotes := p.HumanCorrectCount + p.HumanIncorrectCount
		avgWatchSec := 0.0
		if p.ImpressionsCount > 0 {
			avgWatchSec = float64(p.TotalWatchMS) / float64(p.ImpressionsCount) / 1000.0
		}
		dwellScore := math.Log1p(math.Min(avgWatchSec, 30.0)) * 4.2
		wilsonPos := wilsonLowerBound(p.HumanCorrectCount+p.HumanIncorrectCount, p.ImpressionsCount+totalVotes+3)
		engagementScore := math.Log1p(float64(totalVotes)*2.0+float64(p.CommentsCount)*3.8+float64(p.SharesCount)*4.5)*5.8 + dwellScore + wilsonPos*10.0

		// 3. Shannon-Entropy Controversy / Debate Heat
		controversy := 0.0
		if totalVotes > 0 && p.HumanIncorrectCount > 0 {
			disputeRatio := float64(p.HumanIncorrectCount) / float64(totalVotes)
			entropy := binaryEntropy(disputeRatio)
			confidence := 1.0 - math.Exp(-float64(totalVotes)/3.0)
			controversy = (entropy*14.0 + disputeRatio*11.0) * confidence
			if signals.DisputeBias > 0.15 {
				controversy *= 1.30
			}
		}

		// 4. Content & Repo Richness + Calibrated AI Quality Signal
		contentQuality := 0.0
		if len(p.Description) > 240 {
			contentQuality += 8.0
		} else if len(p.Description) > 100 {
			contentQuality += 4.5
		}
		if p.RepoURL != "" {
			contentQuality += 5.5
		}
		if p.DemoURL != "" {
			contentQuality += 5.5
		}
		aiSignal := 0.0
		if p.AIScore != nil {
			aiSignal = (*p.AIScore / 100.0) * 16.0
		}

		// 5. True UCB1 Cold-Start Exploration + Gumbel-Max Stochastic Sampling
		ucbExplore := 9.5 * math.Sqrt(logTotalImp/(float64(p.ImpressionsCount)+1.0))
		if ucbExplore > 24.0 {
			ucbExplore = 24.0
		}
		u := deterministicUnit(opts.UserID + "|" + opts.SessionSeed + "|" + p.ID)
		gumbelNoise := clamp(gumbelSample(u)*4.2, -6.0, 15.0)

		isSeen := signals.SeenProjectIDs[p.ID] || p.UserVerdict != ""
		seenOrder := 100000
		if signals.SeenOrder != nil {
			if ord, ok := signals.SeenOrder[p.ID]; ok {
				seenOrder = ord
			}
		}
		wasSkipped := signals.SkippedIDs != nil && signals.SkippedIDs[p.ID]

		var totalScore float64
		var reason string
		isExplore := false

		switch opts.Mode {
		case "disputed":
			totalScore = controversy*2.8 + float64(p.HumanIncorrectCount)*5.5 + engagementScore*0.6 + gumbelNoise*0.25
			reason = fmt.Sprintf("🔥 %d humans disputed AI", p.HumanIncorrectCount)
		default:
			totalScore = affinityScore + engagementScore + controversy + contentQuality + aiSignal + ucbExplore + gumbelNoise

			track := rubric.GetTrack(p.PrimaryTrack)
			switch {
			case controversy >= 10.0:
				reason = "🔥 Hot Debate · Humans vs AI"
			case normAff > 0.30 && signals.TotalEvents >= 3:
				reason = fmt.Sprintf("For You · %s %s", track.Emoji, track.Name)
			case p.ImpressionsCount < 4:
				reason = "✨ Fresh Ship · Needs Your Verdict"
				isExplore = true
			case p.AIScore != nil && *p.AIScore >= 82:
				reason = fmt.Sprintf("🏆 AI Top Pick · %.0f/100", *p.AIScore)
			default:
				reason = fmt.Sprintf("%s %s · NEAR Hackathon", track.Emoji, track.Name)
			}
		}

		item := scoredItem{
			project:    p,
			score:      math.Round(totalScore*10) / 10,
			ucbBonus:   ucbExplore,
			reason:     reason,
			explore:    isExplore,
			seen:       isSeen,
			seenOrder:  seenOrder,
			wasSkipped: wasSkipped,
			builderKey: builderIdentity(p),
		}

		if isSeen && opts.Mode != "disputed" {
			revisitTier = append(revisitTier, item)
		} else {
			freshTier = append(freshTier, item)
		}
	}

	sort.SliceStable(freshTier, func(i, j int) bool {
		return freshTier[i].score > freshTier[j].score
	})

	// Revisit tier: non-skipped oldest-seen first, then skipped oldest-seen
	sort.SliceStable(revisitTier, func(i, j int) bool {
		if revisitTier[i].wasSkipped != revisitTier[j].wasSkipped {
			return !revisitTier[i].wasSkipped
		}
		if revisitTier[i].seenOrder != revisitTier[j].seenOrder {
			return revisitTier[i].seenOrder > revisitTier[j].seenOrder
		}
		return revisitTier[i].score > revisitTier[j].score
	})

	result := make([]store.Project, 0, opts.Limit)
	recentTracks := make([]string, 0, 8)
	recentBuilders := make([]string, 0, 8)
	if pinned != nil {
		result = append(result, *pinned)
		recentTracks = append(recentTracks, pinned.PrimaryTrack)
		if b := builderIdentity(*pinned); b != "" {
			recentBuilders = append(recentBuilders, b)
		}
	}

	pickFromPool := func(pool []scoredItem, preserveOrder bool) {
		if len(pool) == 0 || len(result) >= opts.Limit {
			return
		}
		used := make([]bool, len(pool))
		for len(result) < opts.Limit {
			wantExplore := !preserveOrder && opts.Mode == "fyp" && (len(result)+1)%4 == 0
			bestIdx := -1
			bestAdjusted := -1e9

			window := len(pool)
			if window > 100 {
				window = 100
			}
			for i := 0; i < window; i++ {
				if used[i] {
					continue
				}
				cand := pool[i]
				adj := cand.score
				if preserveOrder {
					// Preserve revisit priority (non-skipped oldest-seen first) with gentle diversity
					adj = float64(window-i) * 10.0
					if cand.wasSkipped {
						adj -= 1000.0
					}
				}

				// Sliding-window MMR track diversity guard (last 3 slots)
				if opts.TrackSlug == "" {
					n := len(recentTracks)
					if n >= 1 && recentTracks[n-1] == cand.project.PrimaryTrack {
						adj -= 24.0
					} else if n >= 2 && recentTracks[n-2] == cand.project.PrimaryTrack {
						adj -= 13.0
					} else if n >= 3 && recentTracks[n-3] == cand.project.PrimaryTrack {
						adj -= 6.0
					}
				}

				// Creator / builder fatigue guard (last 6 slots)
				if cand.builderKey != "" {
					start := len(recentBuilders) - 6
					if start < 0 {
						start = 0
					}
					for _, b := range recentBuilders[start:] {
						if b == cand.builderKey {
							adj -= 26.0
							break
						}
					}
				}

				// Calibrated exploration injection every 4th slot
				if wantExplore && (cand.explore || cand.ucbBonus >= 13.0) {
					adj += 16.0
				}

				if adj > bestAdjusted {
					bestAdjusted = adj
					bestIdx = i
				}
			}

			if bestIdx == -1 {
				for i := 0; i < len(pool); i++ {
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
			chosen := pool[bestIdx]
			chosen.project.FYPScore = chosen.score
			chosen.project.FYPReason = chosen.reason
			result = append(result, chosen.project)
			recentTracks = append(recentTracks, chosen.project.PrimaryTrack)
			if chosen.builderKey != "" {
				recentBuilders = append(recentBuilders, chosen.builderKey)
			}
		}
	}

	// Strictly exhaust fresh unseen tier before touching revisit tier
	pickFromPool(freshTier, false)
	if len(result) < opts.Limit {
		pickFromPool(revisitTier, true)
	}

	return result
}

func builderIdentity(p store.Project) string {
	for _, m := range p.Team {
		if m.IsOwner && strings.TrimSpace(m.Name) != "" {
			return strings.ToLower(strings.TrimSpace(m.Name))
		}
	}
	if len(p.Team) > 0 && strings.TrimSpace(p.Team[0].Name) != "" {
		return strings.ToLower(strings.TrimSpace(p.Team[0].Name))
	}
	return ""
}

func binaryEntropy(p float64) float64 {
	if p <= 0.0001 || p >= 0.9999 {
		return 0
	}
	return -(p*math.Log2(p) + (1-p)*math.Log2(1-p))
}

func wilsonLowerBound(pos, n int) float64 {
	if n <= 0 || pos <= 0 {
		return 0
	}
	phat := float64(pos) / float64(n)
	if phat > 1 {
		phat = 1
	}
	const z = 1.28 // 80% confidence lower bound for fast hackathon feedback
	nf := float64(n)
	denom := 1 + z*z/nf
	center := phat + z*z/(2*nf)
	margin := z * math.Sqrt((phat*(1-phat)+z*z/(4*nf))/nf)
	val := (center - margin) / denom
	if val < 0 {
		return 0
	}
	return val
}

func gumbelSample(u float64) float64 {
	if u < 1e-6 {
		u = 1e-6
	}
	if u > 1-1e-6 {
		u = 1 - 1e-6
	}
	return -math.Log(-math.Log(u))
}

func clamp(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func deterministicUnit(key string) float64 {
	sum := sha256.Sum256([]byte(key))
	v := binary.BigEndian.Uint32(sum[:4])
	return float64(v) / float64(math.MaxUint32)
}
