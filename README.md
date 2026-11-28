# nearstarter

**TikTok-style AI Judge FYP for all 2,465 NEAR Hackathon projects from `loops.house`** — built 100% on **Cloudflare**, **Next.js (`vinext`)**, and a **Go backend**, featuring playful tactile branding inspired by Duolingo's geometric warmth and bold rounded typography.

---

## Architecture (All on Cloudflare)

| Layer | Technology | Role |
|---|---|---|
| **Frontend** | Next.js 16 App Router on **vinext** (`@cloudflare/vite-plugin`) | Exact TikTok desktop/tablet/mobile UI structure (snap-scroll vertical FYP, right action rail, docked/sheet comments, Leading tab) with Fredoka + Nunito rounded typography & original geometric mascot (**Pip**) |
| **Backend API** | **Go 1.26** (`net/http`, pure-Go SQLite / Cloudflare D1 adapter) deployed on **Cloudflare Containers** | Loops.house sync engine, single-flight 1-AI-Judge evaluator, TikTok FYP recommendation ranker, human verdict consensus, threaded TikTok comments, Leading leaderboard |
| **Database** | **Cloudflare D1** (SQLite dialect, `infra/d1/migrations/0001_init.sql`) | Stores all 2,465 enriched NEAR Hackathon projects, 1 immutable cached AI verdict per project, human Correct/Incorrect ratings, comments & likes, engagement events, judge streaks/XP |
| **Global Edge Cache** | **Cloudflare KV** (`AI_JUDGE_CACHE`) | Caches the 1 canonical AI Judge verdict (`judge:<slug>`) globally so everyone sees the exact same verdict instantly |
| **AI Inference** | **Cloudflare Workers AI** (`@cf/google/gemma-4-26b-a4b-it`) + GitHub code-evidence analyzer | Evaluates repos against the exact verbatim **Loops.house NEAR Hackathon criteria** |

---

## Official Loops.house Judging Criteria Implemented

Directly mirrored from [`loops.house/near-hackathon`](https://www.loops.house/near-hackathon) in [`services/api/internal/rubric/rubric.go`](services/api/internal/rubric/rubric.go):

- **All 13 Track Rubrics ($10K / $3K / $2K per track):**
  1. **NEAR Tech Usage (35%)** — code-grepped against each track's official Loops.house `techMarkers` (`1click`, `chaindefuser`, `intents.near`, `v1.signer`, `chainsig`, `cloud-api.near.ai`, `agentsonintents`, `pingpay`, `near-sdk`, `nep141`, `nep171`, `nep245`, `sputnik`, `trezu`, `social.near`, etc.)
  2. **Real, Not Simulated (25%)** — verifies public repository access, contracts/tests, live chain evidence, and flags mocks/stubs
  3. **Track Fit (20%)** — alignment with each track's brief and real-user utility
  4. **Execution & Completeness (20%)** — working end-to-end hackathon ship, README reproducibility, demo post
- **Grand Prize Criteria ($55,000 NEAR Protocol):**
  1. **Privacy & Confidentiality (30%)**
  2. **User-Ownership (30%)**
  3. **NEAR AI or NEAR Intents (40%)**

---

## Core Features

1. **All 2,465 NEAR Hackathon Projects Pulled from `loops.house`**
   - Pre-synced into [`data/near-projects.json`](data/near-projects.json) (2,465 / 2,465 enriched with descriptions, public GitHub repos, X/demo links, and builders).
   - Re-sync anytime via `cd services/api && go run ./cmd/sync-loops -workers 32 -out ../../data/near-projects.json` or `POST /api/admin/sync`.
2. **1 AI Judge — Cached Permanently for Everyone**
   - Strictly single-flight deduplicated in Go + `PRIMARY KEY (project_id)` in D1/SQLite + L1 memory + L2 Cloudflare KV cache.
   - Humans inspect the full evidence breakdown and vote **✓ AI Right** or **✗ AI Wrong** (+15 XP).
3. **TikTok FYP Algorithm (`services/api/internal/fyp/ranker.go`)**
   - Tracks `impression`, `watch` (`watch_ms`), `quick_skip` (`< 1.5s`), `deep_inspect`, `open_repo`, `open_demo`, `verdict_correct`, `verdict_incorrect`, `comment`, and `share`.
   - Combines exponential-decay **track affinity vector** (70% exploitation), **human-vs-AI controversy heat**, **UCB1 cold-start exploration** (20%), and **same-track diversity guard** (10%).
4. **Leading Tab Beside AI Judge FYP**
   - Switch instantly between **🏆 Leading** and **✨ AI Judge FYP** in the floating TikTok top bar (or left sidebar / bottom mobile bar).
   - Top-3 Crown Podium + filter by all 13 tracks + sort by `Leading` (composite), `Top AI Score`, `Human Verified`, `Most Disputed`, or `Most Discussed`.
5. **TikTok-Style Comments & Replies**
   - Docked right panel on desktop, slide-up sheet on mobile, Top/Newest sort, nested replies, heart likes, and live voter stance pills (`✓ AI Right` / `✗ Disputed AI`).

---

## Local Development

### 1. Start the Go Backend (`:8080`)
```bash
cd services/api
go run ./cmd/server
```
On first boot it migrates SQLite using `infra/d1/migrations/0001_init.sql`, seeds all **2,465** projects from `data/near-projects.json`, and pre-warms cached 1-AI-Judge verdicts.

Optional AI inference environment variables:
- `CF_ACCOUNT_ID`, `CF_API_TOKEN`, `WORKERS_AI_MODEL` (uses Cloudflare Workers AI directly)
- Or `LLM_API_URL`, `LLM_API_KEY`, `LLM_MODEL` (OpenAI-compatible / NEAR AI Cloud `https://cloud-api.near.ai/v1/chat/completions`)
- `GITHUB_TOKEN` (optional, raises GitHub repo inspection rate limit from 60/hr to 5,000/hr)
- Without keys, the backend runs its zero-config evidence-grounded Loops.house code rubric analyzer automatically.

### 2. Start the Next.js (`vinext`) Frontend (`:3000`)
Requires Node.js `>= 22.0.0`:
```bash
cd apps/web
npm install
npm run dev
```
Open `http://localhost:3000`.

---

## Deploy All to Cloudflare

1. **Create D1 Database & KV Namespace:**
   ```bash
   wrangler d1 create nearstarter-db
   wrangler d1 migrations apply nearstarter-db --remote -c services/api/wrangler.jsonc
   wrangler kv namespace create AI_JUDGE_CACHE
   ```
   Paste the returned `database_id` and KV `id` into `services/api/wrangler.jsonc`.

2. **Deploy the Go Backend (Cloudflare Containers + D1 + KV + Workers AI):**
   ```bash
   cd services/api/worker
   npm install
   npm run deploy
   ```

3. **Deploy the Next.js (`vinext`) Frontend to Cloudflare Workers:**
   ```bash
   cd apps/web
   npm run build
   npx wrangler deploy --env production
   ```
