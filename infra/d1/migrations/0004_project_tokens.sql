-- Nearstarter Migration 0004: Project Token Links (nearly.trade / NEAR mainnet)
-- Stores verified nearlytrade.near token contract, launch_id, pool_id, and ticker symbol on projects.

ALTER TABLE projects ADD COLUMN token_account TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN token_launch_id INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN token_pool_id TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN token_symbol TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_projects_token_account ON projects(token_account);
