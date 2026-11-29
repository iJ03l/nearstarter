-- Nearstarter Migration 0003: X Account Verification, Video Claiming & NEAR Projects Tab
-- Enables builders to verify X ownership (zero X API keys), claim hackathon videos with new X video updates,
-- and lets non-hackathon builders launch new NEAR projects into the "NEAR Projects" tab.

ALTER TABLE user_profiles ADD COLUMN x_handle TEXT NOT NULL DEFAULT '';
ALTER TABLE user_profiles ADD COLUMN x_verified_at TEXT NOT NULL DEFAULT '';
ALTER TABLE user_profiles ADD COLUMN x_verification_tweet_url TEXT NOT NULL DEFAULT '';

ALTER TABLE projects ADD COLUMN owner_user_id TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN owner_x_handle TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN claimed_at TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN parent_project_slug TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_projects_event_slug ON projects(event_slug, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_projects_owner_user ON projects(owner_user_id);

CREATE TABLE IF NOT EXISTS x_verifications (
  user_id TEXT NOT NULL,
  x_handle TEXT NOT NULL,
  code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified')),
  tweet_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  verified_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, x_handle)
);

CREATE INDEX IF NOT EXISTS idx_x_verifications_code ON x_verifications(code);
