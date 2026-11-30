-- Nearstarter Migration 0004: Directional Disagreement on AI Judge Verdicts
-- Captures whether a disagreeing human thinks the AI scored a project too low ("higher" / underrated)
-- or too high ("lower" / overrated).

ALTER TABLE human_verdicts ADD COLUMN direction TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN human_too_low_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN human_too_high_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE comments ADD COLUMN user_verdict_direction TEXT NOT NULL DEFAULT '';
