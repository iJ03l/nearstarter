package store

import (
	"github.com/iJ03l/nearstarter/services/api/internal/loops"
)

// CriterionScore is one scored item from the official Loops.house rubric.
type CriterionScore struct {
	Name        string   `json:"name"`
	Weight      int      `json:"weight"`
	Score       int      `json:"score"` // 0..100
	Rationale   string   `json:"rationale"`
	Evidence    []string `json:"evidence"`
	Description string   `json:"description,omitempty"`
}

// RepoEvidence captures verifiable facts gathered from the project's public GitHub repository.
type RepoEvidence struct {
	RepoURL           string   `json:"repoUrl"`
	Accessible        bool     `json:"accessible"`
	DefaultBranch     string   `json:"defaultBranch,omitempty"`
	PrimaryLanguage   string   `json:"primaryLanguage,omitempty"`
	Stars             int      `json:"stars,omitempty"`
	FileCount         int      `json:"fileCount,omitempty"`
	SampleFiles       []string `json:"sampleFiles,omitempty"`
	HasContracts      bool     `json:"hasContracts"`
	HasTests          bool     `json:"hasTests"`
	HasReadme         bool     `json:"hasReadme"`
	ReadmeLength      int      `json:"readmeLength,omitempty"`
	DetectedMarkers   []string `json:"detectedMarkers"`
	MockSignals       []string `json:"mockSignals,omitempty"`
	InspectedAt       string   `json:"inspectedAt"`
	InspectionSummary string   `json:"inspectionSummary"`
}

// AIJudgement is the single canonical cached AI Judge evaluation per project.
type AIJudgement struct {
	ProjectID          string           `json:"projectId"`
	JudgeID            string           `json:"judgeId"`
	ModelName          string           `json:"modelName"`
	EngineMode         string           `json:"engineMode"`
	TrackSlug          string           `json:"trackSlug"`
	OverallScore       float64          `json:"overallScore"`
	GrandPrizeScore    float64          `json:"grandPrizeScore"`
	VerdictTier        string           `json:"verdictTier"`
	Headline           string           `json:"headline"`
	Summary            string           `json:"summary"`
	TrackCriteria      []CriterionScore `json:"trackCriteria"`
	GrandPrizeCriteria []CriterionScore `json:"grandPrizeCriteria"`
	Strengths          []string         `json:"strengths"`
	Weaknesses         []string         `json:"weaknesses"`
	TechMarkersFound   []string         `json:"techMarkersFound"`
	RepoEvidence       RepoEvidence     `json:"repoEvidence"`
	JudgedAt           string           `json:"judgedAt"`
	Cached             bool             `json:"cached"`
}

// Project represents a synced NEAR Hackathon project with denormalized stats and optional cached judgement.
type Project struct {
	ID                  string             `json:"id"`
	Slug                string             `json:"slug"`
	Name                string             `json:"name"`
	Tagline             string             `json:"tagline"`
	Pitch               string             `json:"pitch"`
	Description         string             `json:"description"`
	LogoURL             string             `json:"logoUrl"`
	ScreenshotURLs      []string           `json:"screenshotUrls"`
	RepoURL             string             `json:"repoUrl"`
	DemoURL             string             `json:"demoUrl"`
	VideoURL            string             `json:"videoUrl"`
	Links               []string           `json:"links"`
	Team                []loops.TeamMember `json:"team"`
	WonBounties         []string           `json:"wonBounties"`
	PrimaryTrack        string             `json:"primaryTrack"`
	Tracks              []string           `json:"tracks"`
	EventSlug           string             `json:"eventSlug"`
	EventName           string             `json:"eventName"`
	LoopsURL            string             `json:"loopsUrl"`
	IsWinner            bool               `json:"isWinner"`
	Enriched            bool               `json:"enriched"`
	SubmittedAt         string             `json:"submittedAt"`
	AIScore             *float64           `json:"aiScore"`
	HumanCorrectCount   int                `json:"humanCorrectCount"`
	HumanIncorrectCount int                `json:"humanIncorrectCount"`
	HumanTooLowCount    int                `json:"humanTooLowCount"`
	HumanTooHighCount   int                `json:"humanTooHighCount"`
	CommentsCount       int                `json:"commentsCount"`
	ImpressionsCount    int                `json:"impressionsCount"`
	TotalWatchMS        int64              `json:"totalWatchMs"`
	SharesCount         int                `json:"sharesCount"`
	OwnerUserID         string             `json:"ownerUserId,omitempty"`
	OwnerXHandle        string             `json:"ownerXHandle,omitempty"`
	ClaimedAt           string             `json:"claimedAt,omitempty"`
	ParentProjectSlug   string             `json:"parentProjectSlug,omitempty"`
	TokenAccount        string             `json:"tokenAccount,omitempty"`
	TokenLaunchID       int64              `json:"tokenLaunchId,omitempty"`
	TokenPoolID         string             `json:"tokenPoolId,omitempty"`
	TokenSymbol         string             `json:"tokenSymbol,omitempty"`

	// Hydrated per-request fields
	AIJudgement          *AIJudgement  `json:"aiJudgement,omitempty"`
	Media                *ProjectMedia `json:"media,omitempty"`
	UserVerdict          string        `json:"userVerdict,omitempty"`          // "" | "correct" | "incorrect"
	UserVerdictDirection string        `json:"userVerdictDirection,omitempty"` // "" | "higher" | "lower"
	UpdatesCount         int           `json:"updatesCount,omitempty"`
	FYPScore             float64       `json:"fypScore,omitempty"`
	FYPReason            string        `json:"fypReason,omitempty"`
}

// ProjectMedia stores resolved playable video streams and iframe embed metadata for a project's X/YouTube demo.
type ProjectMedia struct {
	ProjectID    string   `json:"projectId"`
	Kind         string   `json:"kind"` // "x_video" | "x_photo" | "x_post" | "youtube" | "direct_video" | "none"
	TweetID      string   `json:"tweetId,omitempty"`
	XURL         string   `json:"xUrl,omitempty"`
	EmbedURL     string   `json:"embedUrl,omitempty"`
	VideoURL     string   `json:"videoUrl,omitempty"`
	PosterURL    string   `json:"posterUrl,omitempty"`
	PhotoURLs    []string `json:"photoUrls,omitempty"`
	TweetText    string   `json:"tweetText,omitempty"`
	AuthorHandle string   `json:"authorHandle,omitempty"`
	AuthorName   string   `json:"authorName,omitempty"`
	AuthorAvatar string   `json:"authorAvatar,omitempty"`
	DurationMS   int64    `json:"durationMs,omitempty"`
	Width        int      `json:"width,omitempty"`
	Height       int      `json:"height,omitempty"`
	ResolvedAt   string   `json:"resolvedAt,omitempty"`
	Cached       bool     `json:"cached"`
}

// HumanVerdict records whether a human thinks the AI Judge was correct or wrong.
type HumanVerdict struct {
	ProjectID  string `json:"projectId"`
	UserID     string `json:"userId"`
	UserHandle string `json:"userHandle"`
	Verdict    string `json:"verdict"`   // "correct" | "incorrect"
	Direction  string `json:"direction"` // "" | "higher" | "lower"
	Reason     string `json:"reason"`
	CreatedAt  string `json:"createdAt"`
	UpdatedAt  string `json:"updatedAt"`
}

// Comment represents a TikTok-style comment/message or nested reply on a project.
type Comment struct {
	ID                   string    `json:"id"`
	ProjectID            string    `json:"projectId"`
	ParentID             string    `json:"parentId,omitempty"`
	UserID               string    `json:"userId"`
	AuthorHandle         string    `json:"authorHandle"`
	AuthorColor          string    `json:"authorColor"`
	AuthorXHandle        string    `json:"authorXHandle,omitempty"`
	AuthorXP             int       `json:"authorXp,omitempty"`
	IsBuilder            bool      `json:"isBuilder,omitempty"`
	UserVerdict          string    `json:"userVerdict,omitempty"`
	UserVerdictDirection string    `json:"userVerdictDirection,omitempty"`
	Body                 string    `json:"body"`
	LikesCount           int       `json:"likesCount"`
	RepliesCount         int       `json:"repliesCount"`
	LikedByMe            bool      `json:"likedByMe"`
	CreatedAt            string    `json:"createdAt"`
	Replies              []Comment `json:"replies,omitempty"`
}

// EngagementEvent represents a TikTok FYP algorithm signal from a viewer.
type EngagementEvent struct {
	UserID    string `json:"userId"`
	ProjectID string `json:"projectId"`
	EventType string `json:"eventType"`
	WatchMS   int64  `json:"watchMs"`
	TrackSlug string `json:"trackSlug"`
	CreatedAt string `json:"createdAt,omitempty"`
}

// UserProfile stores judge & scout gamification stats (Duolingo-style streak & XP) and verified X link.
type UserProfile struct {
	UserID                string  `json:"userId"`
	Handle                string  `json:"handle"`
	AvatarColor           string  `json:"avatarColor"`
	XP                    int     `json:"xp"`
	StreakDays            int     `json:"streakDays"`
	VotesCount            int     `json:"votesCount"`
	CorrectVotes          int     `json:"correctVotes"`
	IncorrectVotes        int     `json:"incorrectVotes"`
	CommentsCount         int     `json:"commentsCount"`
	ConsensusMatch        float64 `json:"consensusMatch"`
	ScoutScore            int     `json:"scoutScore"`
	EarlyCallsCount       int     `json:"earlyCallsCount"`
	LastActiveDate        string  `json:"lastActiveDate"`
	XHandle               string  `json:"xHandle,omitempty"`
	XVerifiedAt           string  `json:"xVerifiedAt,omitempty"`
	XVerificationTweetURL string  `json:"xVerificationTweetUrl,omitempty"`
}

// XVerification stores a pending or verified X account ownership challenge.
type XVerification struct {
	UserID     string `json:"userId"`
	XHandle    string `json:"xHandle"`
	Code       string `json:"code"`
	Status     string `json:"status"` // "pending" | "verified"
	TweetURL   string `json:"tweetUrl,omitempty"`
	CreatedAt  string `json:"createdAt"`
	VerifiedAt string `json:"verifiedAt,omitempty"`
}

// LeaderboardEntry is one ranked row in the Leading tab.
type LeaderboardEntry struct {
	Rank           int      `json:"rank"`
	Project        Project  `json:"project"`
	CompositeScore float64  `json:"compositeScore"`
	HumanApproval  float64  `json:"humanApproval"` // 0..100
	DisputeRate    float64  `json:"disputeRate"`   // 0..100
	TotalVotes     int      `json:"totalVotes"`
}

// TrackStats summarizes project count and average AI score per NEAR track.
type TrackStats struct {
	Slug         string  `json:"slug"`
	Name         string  `json:"name"`
	Emoji        string  `json:"emoji"`
	Color        string  `json:"color"`
	ProjectCount int     `json:"projectCount"`
	JudgedCount  int     `json:"judgedCount"`
	AvgAIScore   float64 `json:"avgAiScore"`
}

// UserSignalSummary aggregates a viewer's TikTok FYP preference signals.
type UserSignalSummary struct {
	TrackAffinity   map[string]float64
	SeenProjectIDs  map[string]bool
	SeenOrder       map[string]int    // 0 = most recently seen, higher = older
	SkippedIDs      map[string]bool   // projects the user quick-skipped
	VotedProjectIDs map[string]string // projectID -> verdict
	VotedDirections map[string]string // projectID -> direction ("higher" | "lower" | "")
	DisputeBias     float64           // >0 means user engages heavily with disputed projects
	TotalEvents     int
}

// VisitorStats tracks total unique all-time visitors and currently active online visitors.
type VisitorStats struct {
	AllTimeVisitors int `json:"allTimeVisitors"`
	CurrentVisitors int `json:"currentVisitors"`
	WindowSeconds   int `json:"windowSeconds"`
}
