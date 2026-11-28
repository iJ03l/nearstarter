# nearstarter

**TikTok-style AI Judge FYP for all 2,465 NEAR Hackathon projects from `loops.house`** — built 100% on **Cloudflare**, **Next.js (`vinext`)**, and a **Go backend**, featuring playful tactile branding inspired by Duolingo's geometric warmth and bold rounded typography.

---

## Architecture (All on Cloudflare)

| Layer | Technology | Role |
|---|---|---|
| **Frontend** | Next.js 16 App Router on **vinext** (`@cloudflare/vite-plugin`) | Exact TikTok desktop/tablet/mobile UI structure (snap-scroll vertical FYP, right action rail, docked/sheet comments, Leading tab) with Fredoka + Nunito rounded typography & original geometric mascot (**Pip**) |
| **Backend API** | **Go** (`net/http`, `database/sql` native Cloudflare D1 driver via `syumai/workers-go`) compiled to **Cloudflare Workers WebAssembly** (`2.3 MiB` gzip, Free Plan compatible!) | Loops.house sync engine, single-flight 1-AI-Judge evaluator, playable X video/iframe resolver + Range stream fallback, TikTok FYP recommendation ranker, human verdict consensus, threaded TikTok comments, Leading leaderboard |
| **Database** | **Cloudflare D1** (Free Tier, `infra/d1/migrations/0001_init.sql`) | Stores all 2,465 enriched NEAR Hackathon projects, 1 immutable cached AI verdict per project, cached X video/embed metadata, human Correct/Incorrect ratings, comments & likes, engagement events, judge streaks/XP |
| **Global Edge Cache** | **Cloudflare KV** (`AI_JUDGE_CACHE`, Free Tier) | Caches the 1 canonical AI Judge verdict (`judge:<slug>`) globally so everyone sees the exact same verdict instantly |
| **AI Inference** | **Cloudflare Workers AI** (`@cf/meta/llama-3.1-8b-instruct-fast`, Free daily neurons) + GitHub code-evidence analyzer | Evaluates repos against the exact verbatim **Loops.house NEAR Hackathon criteria** |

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
2. **Playable X Demo Videos + Live X / YouTube Iframes**
   - 2,400+ submissions link to X demo videos — resolved once & cached globally in D1 (`project_media`), playable natively like real TikTok videos (snap autoplay, tap pause/play, scrub timeline, Fit/Fill, global Mute/Unmute, automatic Range stream proxy fallback) **with a 1-tap `Video | 𝕏 Embed` toggle** to flip into the live embedded X Tweet iframe anytime.
3. **1 AI Judge — Cached Permanently for Everyone**
   - Strictly single-flight deduplicated in Go + `PRIMARY KEY (project_id)` in D1/SQLite + L1 memory + L2 Cloudflare KV cache.
   - Humans inspect the full evidence breakdown and vote **✓ AI Right** or **✗ AI Wrong** (+15 XP).
4. **TikTok FYP Algorithm (`services/api/internal/fyp/ranker.go`)**
   - Tracks `impression`, `watch` (`watch_ms`), `quick_skip` (`< 1.5s`), `deep_inspect`, `open_repo`, `open_demo`, `verdict_correct`, `verdict_incorrect`, `comment`, and `share`.
   - Combines exponential-decay **track affinity vector** (70% exploitation), **human-vs-AI controversy heat**, **UCB1 cold-start exploration** (20%), and **same-track diversity guard** (10%).
5. **Leading Tab Beside AI Judge FYP**
   - Switch instantly between **🏆 Leading** and **✨ AI Judge FYP** in the floating TikTok top bar (or left sidebar / bottom mobile bar).
   - Top-3 Crown Podium + filter by all 13 tracks + sort by `Leading` (composite), `Top AI Score`, `Human Verified`, `Most Disputed`, or `Most Discussed`.
6. **TikTok-Style Comments & Replies**
   - Docked right panel on desktop, slide-up sheet on mobile, Top/Newest sort, nested replies, heart likes, and live voter stance pills (`✓ AI Right` / `✗ Disputed AI`).

---

## Local Development

### 1. Start the Go Backend (`:8080`)
```bash
cd services/api
go run ./cmd/server
```
On first boot it migrates SQLite using `infra/d1/migrations/0001_init.sql`, seeds all **2,465** projects from `data/near-projects.json`, and pre-warms cached 1-AI-Judge verdicts.

### 2. Start the Next.js (`vinext`) Frontend (`:3000`)
Requires Node.js `>= 22.0.0`:
```bash
cd apps/web
npm install
npm run dev
```
Open `http://localhost:3000`.

---

## Deploy All to Cloudflare Free Plan (`nearstarter.online`)

1. **Seed all 2,465 projects & apply schema to Cloudflare D1:**
   ```bash
   cd services/api
   go run ./cmd/seed-d1 -account <CF_ACCOUNT_ID> -db <D1_DATABASE_ID>
   ```

2. **Compile Go Backend to Cloudflare Workers WebAssembly & Deploy (Free Plan):**
   ```bash
   cd services/api
   go run github.com/syumai/workers-go/cmd/workers-assets-gen -mode=go
   GOOS=js GOARCH=wasm go build -ldflags="-s -w" -trimpath -o ./build/app.wasm ./cmd/worker
   npx wrangler deploy -c ./wrangler.jsonc
   ```

3. **Build & Deploy the Next.js (`vinext`) Frontend to `nearstarter.online` (Free Plan):**
   ```bash
   cd apps/web
   npm run build
   npx wrangler deploy
   ```
