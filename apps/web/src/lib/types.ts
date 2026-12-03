export interface TeamMember {
  id: string;
  name: string;
  role: string;
  isOwner: boolean;
}

export interface CriterionScore {
  name: string;
  weight: number;
  score: number;
  rationale: string;
  evidence: string[];
  description?: string;
}

export interface RepoEvidence {
  repoUrl: string;
  accessible: boolean;
  defaultBranch?: string;
  primaryLanguage?: string;
  stars?: number;
  fileCount?: number;
  sampleFiles?: string[];
  hasContracts: boolean;
  hasTests: boolean;
  hasReadme: boolean;
  readmeLength?: number;
  detectedMarkers: string[];
  mockSignals?: string[];
  inspectedAt: string;
  inspectionSummary: string;
}

export interface AIJudgement {
  projectId: string;
  judgeId: string;
  modelName: string;
  engineMode: string;
  trackSlug: string;
  overallScore: number;
  grandPrizeScore: number;
  verdictTier: string;
  headline: string;
  summary: string;
  trackCriteria: CriterionScore[];
  grandPrizeCriteria: CriterionScore[];
  strengths: string[];
  weaknesses: string[];
  techMarkersFound: string[];
  repoEvidence: RepoEvidence;
  judgedAt: string;
  cached: boolean;
}

export interface ProjectMedia {
  projectId: string;
  kind: "x_video" | "x_photo" | "x_post" | "youtube" | "direct_video" | "none";
  tweetId?: string;
  xUrl?: string;
  embedUrl?: string;
  videoUrl?: string;
  posterUrl?: string;
  photoUrls?: string[];
  tweetText?: string;
  authorHandle?: string;
  authorName?: string;
  authorAvatar?: string;
  durationMs?: number;
  width?: number;
  height?: number;
  resolvedAt?: string;
  cached?: boolean;
}

export interface Project {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  pitch: string;
  description: string;
  logoUrl: string;
  screenshotUrls: string[];
  repoUrl: string;
  demoUrl: string;
  videoUrl: string;
  links: string[];
  team: TeamMember[];
  wonBounties: string[];
  primaryTrack: string;
  tracks: string[];
  eventSlug: string;
  eventName: string;
  loopsUrl: string;
  isWinner: boolean;
  enriched: boolean;
  submittedAt: string;
  aiScore?: number | null;
  humanCorrectCount: number;
  humanIncorrectCount: number;
  humanTooLowCount?: number;
  humanTooHighCount?: number;
  commentsCount: number;
  impressionsCount: number;
  totalWatchMs: number;
  sharesCount: number;
  ownerUserId?: string;
  ownerXHandle?: string;
  claimedAt?: string;
  parentProjectSlug?: string;
  tokenAccount?: string;
  tokenLaunchId?: number;
  tokenPoolId?: string;
  tokenSymbol?: string;
  aiJudgement?: AIJudgement | null;
  media?: ProjectMedia | null;
  userVerdict?: "" | "correct" | "incorrect";
  userVerdictDirection?: "" | "higher" | "lower";
  updatesCount?: number;
  fypScore?: number;
  fypReason?: string;
}

export interface TrackCriterionMeta {
  name: string;
  weight: number;
  description: string;
  kind: string;
  sortOrder: number;
}

export interface TrackMeta {
  slug: string;
  shortId: string;
  code?: string;
  name: string;
  prize1stUsd: number;
  prize2ndUsd: number;
  prize3rdUsd: number;
  color: string;
  emoji: string;
  description: string;
  requirements: string;
  techMarkers: string[];
  judgingCriteria: TrackCriterionMeta[];
}

export interface TrackStats {
  slug: string;
  name: string;
  emoji: string;
  color: string;
  projectCount: number;
  judgedCount: number;
  avgAiScore: number;
}

export interface Comment {
  id: string;
  projectId: string;
  parentId?: string;
  userId: string;
  authorHandle: string;
  authorColor: string;
  authorXHandle?: string;
  authorXp?: number;
  isBuilder?: boolean;
  userVerdict?: "" | "correct" | "incorrect";
  userVerdictDirection?: "" | "higher" | "lower";
  body: string;
  likesCount: number;
  repliesCount: number;
  likedByMe: boolean;
  createdAt: string;
  replies?: Comment[];
}

export interface UserProfile {
  userId: string;
  handle: string;
  avatarColor: string;
  xp: number;
  streakDays: number;
  votesCount: number;
  correctVotes: number;
  incorrectVotes: number;
  commentsCount: number;
  consensusMatch: number;
  scoutScore?: number;
  earlyCallsCount?: number;
  lastActiveDate: string;
  xHandle?: string;
  xVerifiedAt?: string;
  xVerificationTweetUrl?: string;
}

export interface XVerification {
  userId: string;
  xHandle: string;
  code: string;
  status: "pending" | "verified";
  tweetUrl?: string;
  createdAt: string;
  verifiedAt?: string;
}

export interface LeaderboardEntry {
  rank: number;
  project: Project;
  compositeScore: number;
  humanApproval: number;
  disputeRate: number;
  totalVotes: number;
}

export interface FeedResponse {
  items: Project[];
  mode: string;
  track: string;
  totalProjects: number;
  hasMore: boolean;
}

export interface LeadingResponse {
  entries: LeaderboardEntry[];
  total: number;
  sort: string;
  track: string;
}

export interface TracksResponse {
  tracks: TrackMeta[];
  stats: TrackStats[];
  grandPrizeCriteria: TrackCriterionMeta[];
  prizePoolUsd: number;
}

export interface VisitorStats {
  allTimeVisitors: number;
  currentVisitors: number;
  windowSeconds: number;
}
