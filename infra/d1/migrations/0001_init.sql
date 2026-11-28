-- Nearstarter Cloudflare D1 (SQLite) Schema
-- Authoritative storage for Loops.house NEAR Hackathon projects,
-- 1-judge cached AI verdicts, human Correct/Incorrect votes, TikTok comments, and FYP signals.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  pitch TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  logo_url TEXT NOT NULL DEFAULT '',
  screenshot_urls_json TEXT NOT NULL DEFAULT '[]',
  repo_url TEXT NOT NULL DEFAULT '',
  demo_url TEXT NOT NULL DEFAULT '',
  video_url TEXT NOT NULL DEFAULT '',
  links_json TEXT NOT NULL DEFAULT '[]',
  team_json TEXT NOT NULL DEFAULT '[]',
  won_bounties_json TEXT NOT NULL DEFAULT '[]',
  primary_track TEXT NOT NULL DEFAULT 'open-innovation',
  tracks_json TEXT NOT NULL DEFAULT '["open-innovation"]',
  event_slug TEXT NOT NULL DEFAULT 'near-hackathon',
  event_name TEXT NOT NULL DEFAULT 'NEAR HACKATHON',
  loops_url TEXT NOT NULL DEFAULT '',
  is_winner INTEGER NOT NULL DEFAULT 0,
  enriched INTEGER NOT NULL DEFAULT 0,
  submitted_at TEXT NOT NULL DEFAULT '',
  synced_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  -- Denormalized counters for ultra-fast TikTok FYP & Leading queries
  ai_score REAL,
  human_correct_count INTEGER NOT NULL DEFAULT 0,
  human_incorrect_count INTEGER NOT NULL DEFAULT 0,
  comments_count INTEGER NOT NULL DEFAULT 0,
  impressions_count INTEGER NOT NULL DEFAULT 0,
  total_watch_ms INTEGER NOT NULL DEFAULT 0,
  shares_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_projects_primary_track ON projects(primary_track);
CREATE INDEX IF NOT EXISTS idx_projects_ai_score ON projects(ai_score DESC);
CREATE INDEX IF NOT EXISTS idx_projects_submitted_at ON projects(submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_projects_impressions ON projects(impressions_count ASC);

-- Strictly 1 canonical AI Judge evaluation per project, cached for everyone.
CREATE TABLE IF NOT EXISTS ai_judgements (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  judge_id TEXT NOT NULL DEFAULT 'nearstarter-ai-judge-v1',
  model_name TEXT NOT NULL,
  engine_mode TEXT NOT NULL, -- 'workers-ai' | 'llm-api' | 'code-rubric-analyzer'
  track_slug TEXT NOT NULL,
  overall_score REAL NOT NULL,
  grand_prize_score REAL NOT NULL,
  verdict_tier TEXT NOT NULL, -- 'Grand Contender' | 'Strong Ship' | 'Solid Prototype' | 'Needs Real NEAR Code'
  headline TEXT NOT NULL,
  summary TEXT NOT NULL,
  track_criteria_json TEXT NOT NULL,       -- [{name, weight, score, rationale, evidence[]}]
  grand_prize_criteria_json TEXT NOT NULL, -- [{name, weight, score, rationale, evidence[]}]
  strengths_json TEXT NOT NULL DEFAULT '[]',
  weaknesses_json TEXT NOT NULL DEFAULT '[]',
  tech_markers_found_json TEXT NOT NULL DEFAULT '[]',
  repo_evidence_json TEXT NOT NULL DEFAULT '{}',
  judged_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Human ratings: Did the AI Judge get it right? (verdict = 'correct' | 'incorrect')
CREATE TABLE IF NOT EXISTS human_verdicts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  user_handle TEXT NOT NULL DEFAULT 'anon.near',
  verdict TEXT NOT NULL CHECK (verdict IN ('correct', 'incorrect')),
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE(project_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_human_verdicts_project ON human_verdicts(project_id);
CREATE INDEX IF NOT EXISTS idx_human_verdicts_user ON human_verdicts(user_id);

-- TikTok-style comments & nested replies
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  author_handle TEXT NOT NULL,
  author_color TEXT NOT NULL DEFAULT '#58CC02',
  user_verdict TEXT NOT NULL DEFAULT '', -- '' | 'correct' | 'incorrect'
  body TEXT NOT NULL,
  likes_count INTEGER NOT NULL DEFAULT 0,
  replies_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_comments_project_created ON comments(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_parent ON comments(parent_id, created_at ASC);

CREATE TABLE IF NOT EXISTS comment_likes (
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (comment_id, user_id)
);

-- TikTok FYP algorithm engagement signals (implicit + explicit)
CREATE TABLE IF NOT EXISTS engagement_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('impression', 'watch', 'quick_skip', 'deep_inspect', 'verdict_correct', 'verdict_incorrect', 'comment', 'share', 'open_repo', 'open_demo')),
  watch_ms INTEGER NOT NULL DEFAULT 0,
  track_slug TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_engagement_user ON engagement_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_engagement_project ON engagement_events(project_id);

-- Duolingo-inspired judge profile & streak/XP progression
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id TEXT PRIMARY KEY,
  handle TEXT NOT NULL,
  avatar_color TEXT NOT NULL DEFAULT '#58CC02',
  xp INTEGER NOT NULL DEFAULT 0,
  streak_days INTEGER NOT NULL DEFAULT 1,
  votes_count INTEGER NOT NULL DEFAULT 0,
  comments_count INTEGER NOT NULL DEFAULT 0,
  last_active_date TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d', 'now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Cached X/Twitter & YouTube demo media resolution (1 resolve per project, cached globally)
CREATE TABLE IF NOT EXISTS project_media (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'none', -- 'x_video' | 'x_photo' | 'x_post' | 'youtube' | 'direct_video' | 'none'
  tweet_id TEXT NOT NULL DEFAULT '',
  x_url TEXT NOT NULL DEFAULT '',
  embed_url TEXT NOT NULL DEFAULT '',
  video_url TEXT NOT NULL DEFAULT '',
  poster_url TEXT NOT NULL DEFAULT '',
  photo_urls_json TEXT NOT NULL DEFAULT '[]',
  tweet_text TEXT NOT NULL DEFAULT '',
  author_handle TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT '',
  author_avatar TEXT NOT NULL DEFAULT '',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  resolved_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

