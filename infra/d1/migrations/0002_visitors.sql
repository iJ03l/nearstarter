-- Persistent visitor tracking for Nearstarter (all-time unique visitors + live active window)

CREATE TABLE IF NOT EXISTS visitor_sessions (
  visitor_id TEXT PRIMARY KEY,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_visitor_sessions_last_seen ON visitor_sessions(last_seen_at DESC);

-- Backfill existing visitors from user_profiles and engagement_events
INSERT OR IGNORE INTO visitor_sessions (visitor_id, first_seen_at, last_seen_at)
SELECT
  user_id,
  COALESCE(CAST(strftime('%s', created_at) AS INTEGER), CAST(strftime('%s', 'now') AS INTEGER)),
  COALESCE(CAST(strftime('%s', created_at) AS INTEGER), CAST(strftime('%s', 'now') AS INTEGER))
FROM user_profiles
WHERE user_id IS NOT NULL AND user_id != '';

INSERT OR IGNORE INTO visitor_sessions (visitor_id, first_seen_at, last_seen_at)
SELECT
  user_id,
  COALESCE(MIN(CAST(strftime('%s', created_at) AS INTEGER)), CAST(strftime('%s', 'now') AS INTEGER)),
  COALESCE(MAX(CAST(strftime('%s', created_at) AS INTEGER)), CAST(strftime('%s', 'now') AS INTEGER))
FROM engagement_events
WHERE user_id IS NOT NULL AND user_id != ''
GROUP BY user_id;
