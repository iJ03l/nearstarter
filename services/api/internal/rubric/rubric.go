package rubric

import (
	"regexp"
	"sort"
	"strings"
)

// Criterion mirrors the exact Loops.house NEAR Hackathon judging rubric item.
type Criterion struct {
	Name        string `json:"name"`
	Weight      int    `json:"weight"`
	Description string `json:"description"`
	Kind        string `json:"kind"`
	SortOrder   int    `json:"sortOrder"`
}

// Track represents one of the 13 official NEAR Hackathon tracks (or Grand Prize) from loops.house/near-hackathon.
type Track struct {
	Slug         string      `json:"slug"`
	ShortID      string      `json:"shortId"`
	Code         string      `json:"code"`
	Name         string      `json:"name"`
	Prize1st     int         `json:"prize1stUsd"`
	Prize2nd     int         `json:"prize2ndUsd"`
	Prize3rd     int         `json:"prize3rdUsd"`
	Color        string      `json:"color"`
	Emoji        string      `json:"emoji"`
	Description  string      `json:"description"`
	Requirements string      `json:"requirements"`
	TechMarkers  []string    `json:"techMarkers"`
	Keywords     []string    `json:"keywords"`
	Criteria     []Criterion `json:"judgingCriteria"`
}

var commonNEARTokens = []string{
	"near-api-js", "@near-js/", "near-kit", "@hot-labs/near-connect", "near-social-js",
	"near-sdk", "near_sdk", "near-contract-standards", "near_contract_standards",
	"near_api", "near-workspaces", "near_workspaces", "near-sandbox", "near_sandbox",
	"cargo-near", "near-crypto", "near_crypto", "near-indexer", "near_indexer", "near-cli",
}

// GrandPrizeCriteria are the exact official Loops.house NEAR Protocol Grand Prize ($55,000) criteria.
var GrandPrizeCriteria = []Criterion{
	{
		Name:        "Privacy & Confidentiality",
		Weight:      30,
		Description: "Does the code keep user data and inputs confidential in the core flow? Credit TEE-backed inference with verified attestation, client-side or end-to-end encryption, confidential compute, and minimal data exposure. Judge from the code, not the README: a privacy claim with plaintext data sent to a third party or stored server-side is the bottom band. README-only mentions score zero.",
		Kind:        "code",
		SortOrder:   0,
	},
	{
		Name:        "User-Ownership",
		Weight:      30,
		Description: "Do users truly own and control their assets, keys, data and agents? Credit self-custody, NEAR accounts and access keys the user holds, Chain Signatures, user-revocable permissions and portable data. A custodial backend holding user keys or funds, or an app where the operator can act for the user without consent, ranks clearly lower. Judge from the code.",
		Kind:        "code",
		SortOrder:   1,
	},
	{
		Name:        "NEAR AI or NEAR Intents",
		Weight:      40,
		Description: "Real use of NEAR AI (AI Cloud inference at cloud-api.near.ai, TEE attestation fetched with a fresh nonce and verified) OR NEAR Intents (1Click API, intent quotes and settlement, Chain Signatures) in the critical path. Either one alone can earn the top band; using both well earns no penalty but is not required. Mocks, stubs or fake confirmations rank clearly lower. Using neither is the bottom band. Grep each call; README-only mentions score zero.",
		Kind:        "code",
		SortOrder:   2,
	},
}

const (
	realNotSimulatedDesc = "Does the core flow really run on NEAR testnet/mainnet and real APIs? Judge from the code, not the README: claims, screenshots and tx hashes can be faked. Mocks, stubs, hardcoded responses or fake confirmations in the core rank clearly lower, and real activity on another chain does not count. A dry-run mode beside a real path is fine."
	executionDesc        = "Engineering quality for a two-week hackathon, judged from the code: a working end-to-end path, keys kept out of the repo, sensible error handling. Don't credit features the code lacks; missing production hardening must not cap this."
)

func standardCriteria(techDesc, fitDesc string) []Criterion {
	return []Criterion{
		{Name: "NEAR Tech Usage", Weight: 35, Description: techDesc, Kind: "code", SortOrder: 0},
		{Name: "Real, Not Simulated", Weight: 25, Description: realNotSimulatedDesc, Kind: "code", SortOrder: 1},
		{Name: "Track Fit", Weight: 20, Description: fitDesc, Kind: "code", SortOrder: 2},
		{Name: "Execution & Completeness", Weight: 20, Description: executionDesc, Kind: "code", SortOrder: 3},
	}
}

// Tracks contains all 13 official NEAR Hackathon tracks and exact judging criteria from loops.house/near-hackathon.
var Tracks = []Track{
	{
		Slug:         "unstoppable-defi",
		ShortID:      "defi",
		Name:         "Unstoppable DeFi",
		Prize1st:     10000,
		Prize2nd:     3000,
		Prize3rd:     2000,
		Color:        "#58CC02",
		Emoji:        "⚡",
		Description:  "Build exchanges, perps, lending, vaults and trading agents that settle across chains through NEAR Intents. Deep liquidity, no custodian, nobody to switch it off.",
		Requirements: "Expected NEAR tech: NEAR Intents via the 1Click API (quotes, deposits, status incl. REFUNDED/FAILED), Chain Signatures for cross-chain custody, Rhea or Aurora Intents for liquidity, NEAR Agent API for spending limits.",
		TechMarkers:  append([]string{"@near-intents-agent-api/sdk", "agentsonintents", "1click", "chaindefuser", "intents.near", "v1.signer", "chainsig", "rhea.finance", "intents.aurora.dev"}, commonNEARTokens...),
		Keywords:     []string{"defi", "dex", "swap", "perp", "perpetual", "lending", "vault", "yield", "liquidity", "trading", "amm", "clmm", "rhea", "orderbook", "hedg", "arbitrage", "staking", "borrow", "collateral"},
		Criteria: standardCriteria(
			"This track's NEAR tech: NEAR Intents via the 1Click API (quotes, deposits, status incl. REFUNDED/FAILED), Chain Signatures, Rhea or Aurora Intents. At least one must run in the critical path; using none is the bottom band. Each one used correctly earns more credit; never mark down for one it skips. Credit NEAR's Agent API for spending limits; a hand-rolled limit is no deduction. Grep each call; check use against the knowledge graph. README-only mentions score zero.",
			"How well it answers this track's brief (Trading and DeFi) and solves a concrete problem for a real user. Credit the track's NEAR tech it uses; never mark down for tech it skips. A project not built on NEAR is the bottom band. Theme match counts only here.",
		),
	},
	{
		Slug:         "investment-thesis",
		ShortID:      "thesis",
		Name:         "Investment Thesis",
		Prize1st:     10000,
		Prize2nd:     3000,
		Prize3rd:     2000,
		Color:        "#1CB0F6",
		Emoji:        "📊",
		Description:  "Build a long-term investment thesis for NEAR and back it with data: onchain analytics, live dashboards and models anyone can re-run. Judged on the evidence, not the conviction.",
		Requirements: "Expected NEAR tech: the NEAR BigQuery public dataset (bigquery-public-data.crypto_near_mainnet_us) and the NEAR Intents Explorer API, with every number reproducible from one rebuild command.",
		TechMarkers:  append([]string{"crypto_near_mainnet_us", "near-intents.org", "bigquery"}, commonNEARTokens...),
		Keywords:     []string{"thesis", "investment", "analytics", "dashboard", "bigquery", "valuation", "onchain data", "metrics", "research", "report", "benchmark", "tokenomics", "fundamentals", "explorer api"},
		Criteria: []Criterion{
			{
				Name:        "NEAR Tech Usage",
				Weight:      35,
				Description: "This track's NEAR tech: the NEAR BigQuery public dataset, the NEAR Intents Explorer API. At least one must run in the critical path; using none is the bottom band. Each one used correctly earns more credit; never mark down for one it skips. Grep each call; check use against the knowledge graph. README-only mentions score zero.",
				Kind:        "code",
				SortOrder:   0,
			},
			{
				Name:        "Real, Not Simulated",
				Weight:      25,
				Description: "Are the thesis numbers computed from real NEAR data (the BigQuery public dataset or the Intents Explorer API), not hardcoded, synthetic or copied figures? Judge from the code, not the README. Every number should be reproducible from one rebuild command; numbers with no query or script behind them rank clearly lower. Data from another chain does not count.",
				Kind:        "code",
				SortOrder:   1,
			},
			{
				Name:        "Track Fit",
				Weight:      20,
				Description: "How well it answers this track's brief (Onchain data, dashboards, research) and solves a concrete problem for a real user. Credit the track's NEAR tech it uses; never mark down for tech it skips. A project not built on NEAR is the bottom band. Theme match counts only here.",
				Kind:        "code",
				SortOrder:   2,
			},
			{
				Name:        "Execution & Completeness",
				Weight:      20,
				Description: executionDesc,
				Kind:        "code",
				SortOrder:   3,
			},
		},
	},
	{
		Slug:         "privacy-private-ai",
		ShortID:      "privacy",
		Name:         "Privacy & Private AI",
		Prize1st:     10000,
		Prize2nd:     3000,
		Prize3rd:     2000,
		Color:        "#CE82FF",
		Emoji:        "🛡️",
		Description:  "Explore confidential computation, private finance and AI that protects sensitive data. Build intelligence without exposure.",
		Requirements: "Expected NEAR tech: NEAR AI Cloud (cloud-api.near.ai, TEE-hosted models) with attestation fetched with a fresh nonce and actually verified per the NEAR AI Cloud verification docs.",
		TechMarkers:  append([]string{"cloud-api.near.ai", "@near-intents-agent-api/sdk", "agentsonintents", "attestation", "tee", "enclave"}, commonNEARTokens...),
		Keywords:     []string{"privacy", "private", "confidential", "tee", "attestation", "zero-knowledge", "zk", "encrypt", "stealth", "shield", "veil", "enclave", "near ai cloud", "cloud-api.near.ai", "verifiable inference"},
		Criteria: standardCriteria(
			"Required: NEAR AI Cloud (cloud-api.near.ai) inference running in the critical path. Without it, score the bottom band, whatever other NEAR tech is used: OutLayer, other TEEs or Intents do not substitute. With it, credit more for attestation fetched with a fresh nonce and verified. Credit NEAR's Agent API for spending limits; a hand-rolled limit is no deduction. Grep each call; check use against the knowledge graph. README-only mentions score zero.",
			"How well it answers this track's brief (Private AI) and solves a concrete problem for a real user. Credit the track's NEAR tech it uses; never mark down for tech it skips. A project not built on NEAR is the bottom band. Theme match counts only here.",
		),
	},
	{
		Slug:         "autonomous-business",
		ShortID:      "business",
		Name:         "Autonomous Business",
		Prize1st:     10000,
		Prize2nd:     3000,
		Prize3rd:     2000,
		Color:        "#FF9600",
		Emoji:        "🏢",
		Description:  "Build AI-native businesses with treasury, sales, procurement, cross-chain payments via NEAR Intents and revenue sharing. Humans only set the constraints.",
		Requirements: "Expected NEAR tech: NEAR Intents / 1Click for payments, NEAR AI Cloud for inference, OutLayer agent custody or scoped function-call keys for the agent's account, PingPay Agent Pay for x402, Agent API for policies.",
		TechMarkers:  append([]string{"@near-intents-agent-api/sdk", "agentsonintents", "1click", "chaindefuser", "cloud-api.near.ai", "pingpay", "outlayer"}, commonNEARTokens...),
		Keywords:     []string{"autonomous business", "treasury", "treasurer", "procurement", "supplier", "revenue share", "company", "enterprise", "accounting", "operations", "ceo agent", "business agent", "vendor"},
		Criteria: standardCriteria(
			"This track's NEAR tech: the agent's own NEAR account with OutLayer custody or a scoped function-call key, NEAR Intents/1Click, NEAR AI Cloud, PingPay x402. At least one must run in the critical path; using none is the bottom band. Each one used correctly earns more credit; never mark down for one it skips. Credit NEAR's Agent API for spending limits; a hand-rolled limit is no deduction. Grep each call; check use against the knowledge graph. README-only mentions score zero.",
			"How well it answers this track's brief (AI agents running a business) and solves a concrete problem for a real user. Credit the track's NEAR tech it uses; never mark down for tech it skips. A project not built on NEAR is the bottom band. Theme match counts only here.",
		),
	},
	{
		Slug:         "ai-swarms",
		ShortID:      "swarms",
		Name:         "AI Swarms",
		Prize1st:     10000,
		Prize2nd:     3000,
		Prize3rd:     2000,
		Color:        "#2B70C9",
		Emoji:        "🐝",
		Description:  "Build coordination markets, bidding, collective purchasing, intent-based settlement and emergent economies between agents.",
		Requirements: "Expected NEAR tech: NEAR Intents for settlement, one NEAR sub-account per agent so actions trace on chain, NEAR MCP server for agent tooling, Agent API for policies.",
		TechMarkers:  append([]string{"@near-intents-agent-api/sdk", "agentsonintents", "intents.near", "1click", "chaindefuser", "near-mcp"}, commonNEARTokens...),
		Keywords:     []string{"swarm", "multi-agent", "multiagent", "hive", "coordination", "bidding", "collective", "orchestrat", "sub-account", "subaccount", "fleet", "consensus agents"},
		Criteria: standardCriteria(
			"This track's NEAR tech: one NEAR sub-account per agent so actions trace on chain, NEAR Intents settlement, NEAR MCP server. At least one must run in the critical path; using none is the bottom band. Each one used correctly earns more credit; never mark down for one it skips. Credit NEAR's Agent API for spending limits; a hand-rolled limit is no deduction. Grep each call; check use against the knowledge graph. README-only mentions score zero.",
			"How well it answers this track's brief (Multi-agent systems) and solves a concrete problem for a real user. Credit the track's NEAR tech it uses; never mark down for tech it skips. A project not built on NEAR is the bottom band. Theme match counts only here.",
		),
	},
	{
		Slug:         "ai-security-defense",
		ShortID:      "security",
		Name:         "AI Security & Defense",
		Prize1st:     10000,
		Prize2nd:     3000,
		Prize3rd:     2000,
		Color:        "#FF4B4B",
		Emoji:        "🔒",
		Description:  "Build spending limits, policy engines, sandboxed wallets, reputation and scam detection. Give AI money without giving it the keys to everything.",
		Requirements: "Expected NEAR tech: NEAR function-call access keys scoped to one contract, Agent API policies & limits, OutLayer custody, NEAR AI Cloud TEE attestation.",
		TechMarkers:  append([]string{"@near-intents-agent-api/sdk", "agentsonintents", "cloud-api.near.ai", "functioncall", "outlayer"}, commonNEARTokens...),
		Keywords:     []string{"security", "guard", "sentinel", "firewall", "spending limit", "policy engine", "sandbox", "scam", "fraud", "audit", "prompt injection", "defense", "access key", "function call key", "firewall", "revoke"},
		Criteria: standardCriteria(
			"This track's NEAR tech: function-call access keys scoped to one contract (a full-access key is not correct use), Agent API limits, OutLayer custody, NEAR AI Cloud TEE attestation. At least one must run in the critical path; using none is the bottom band. Each one used correctly earns more credit; never mark down for one it skips. Grep each call; check use against the knowledge graph. README-only mentions score zero.",
			"How well it answers this track's brief (Agent security) and solves a concrete problem for a real user. Credit the track's NEAR tech it uses; never mark down for tech it skips. A project not built on NEAR is the bottom band. Theme match counts only here.",
		),
	},
	{
		Slug:         "agent-economy",
		ShortID:      "agents",
		Name:         "Agent Economy",
		Prize1st:     10000,
		Prize2nd:     3000,
		Prize3rd:     2000,
		Color:        "#00CD9C",
		Emoji:        "🤖",
		Description:  "Build agents that earn, spend, negotiate, hire other agents and pay for APIs, compute or data — with crypto directly or through NEAR Intents.",
		Requirements: "Expected NEAR tech: NEAR Intents / 1Click for payments, NEAR AI Agent Market (market.near.ai) for hiring, NEAR MCP server, PingPay Agent Pay for x402, Chain Signatures, Agent API.",
		TechMarkers:  append([]string{"@near-intents-agent-api/sdk", "agentsonintents", "market.near.ai", "near-mcp", "1click", "chaindefuser", "pingpay", "intents.near", "v1.signer", "chainsig"}, commonNEARTokens...),
		Keywords:     []string{"agent economy", "x402", "paywall", "pingpay", "agent market", "market.near.ai", "mcp", "micropayment", "bounty", "hire agent", "compute market", "inference bid", "agent commerce", "api payment"},
		Criteria: standardCriteria(
			"This track's NEAR tech: NEAR AI Agent Market (market.near.ai) jobs, USDC or NEAR payments (direct or via Intents/1Click), NEAR MCP server, PingPay x402, Chain Signatures. At least one must run in the critical path; using none is the bottom band. Each one used correctly earns more credit; never mark down for one it skips. Credit NEAR's Agent API for spending limits; a hand-rolled limit is no deduction. Grep each call; check use against the knowledge graph. README-only mentions score zero.",
			"How well it answers this track's brief (Agent commerce) and solves a concrete problem for a real user. Credit the track's NEAR tech it uses; never mark down for tech it skips. A project not built on NEAR is the bottom band. Theme match counts only here.",
		),
	},
	{
		Slug:         "real-world-money",
		ShortID:      "realworld",
		Name:         "Real-World Money",
		Prize1st:     10000,
		Prize2nd:     3000,
		Prize3rd:     2000,
		Color:        "#FFC800",
		Emoji:        "💵",
		Description:  "Build payroll, invoicing, remittances, merchant payments and stablecoin rails for real businesses. Something a normal company could use tomorrow.",
		Requirements: "Expected NEAR tech: NEAR Intents via the 1Click API for any-chain payment, NEP-141 stablecoins (USDC on NEAR), a meta transaction relayer for gasless UX, PingPay.",
		TechMarkers:  append([]string{"1click", "chaindefuser", "nep141:", "pingpay", "relayer"}, commonNEARTokens...),
		Keywords:     []string{"payroll", "invoice", "invoicing", "remittance", "merchant", "stablecoin", "usdc", "pay any email", "checkout", "pos", "freelancer", "payout", "salary", "escrow", "bill", "meta transaction", "gasless"},
		Criteria: standardCriteria(
			"This track's NEAR tech: payments through the 1Click API, a meta-transaction relayer paying only for the project's own contract, NEP-141 stablecoins (USDC), PingPay. At least one must run in the critical path; using none is the bottom band. Each one used correctly earns more credit; never mark down for one it skips. Grep each call; check use against the knowledge graph. README-only mentions score zero.",
			"How well it answers this track's brief (Stablecoin payments for real-world use) and solves a concrete problem for a real user. Credit the track's NEAR tech it uses; never mark down for tech it skips. A project not built on NEAR is the bottom band. Theme match counts only here.",
		),
	},
	{
		Slug:         "games-real-economies",
		ShortID:      "games",
		Name:         "Games With Real Economies",
		Prize1st:     10000,
		Prize2nd:     3000,
		Prize3rd:     2000,
		Color:        "#FF86D0",
		Emoji:        "🎮",
		Description:  "Build NPCs with wallets, player-owned markets and economies that evolve without a dev patch. Judged on the game loop, not the token — bonus if players never notice the chain.",
		Requirements: "Expected NEAR tech: NEP-245 multi tokens for items, social/email login with no seed phrases or gas prompts, NEAR Intents, agent NPCs with their own NEAR accounts, NEAR AI Cloud.",
		TechMarkers:  append([]string{"nep245", "intents.near", "1click", "chaindefuser", "cloud-api.near.ai"}, commonNEARTokens...),
		Keywords:     []string{"game", "gaming", "npc", "rpg", "arena", "quest", "dungeon", "craft", "battle", "raid", "player", "arcade", "betting", "poker", "chess", "nep-245", "nep245", "virtual world"},
		Criteria: standardCriteria(
			"This track's NEAR tech: NEP-245 items, social/email login with no seed phrases, agent NPCs with their own NEAR accounts, NEAR Intents. REQUIRED: NEAR AI Cloud (cloud-api.near.ai) inference running in the critical path; missing it is the bottom band, whatever else is used. Of the others, each used correctly earns more credit; never mark down for one it skips. Grep each call; check use against the knowledge graph. README-only mentions score zero.",
			"How well it answers this track's brief: NPCs with wallets, player-owned markets and economies that evolve without a dev patch. Credit the track's NEAR tech it uses; never mark down for tech it skips. A project not built on NEAR is the bottom band. Theme match counts only here.",
		),
	},
	{
		Slug:         "nfts-that-do-something",
		ShortID:      "nfts",
		Name:         "NFTs That Do Something",
		Prize1st:     10000,
		Prize2nd:     3000,
		Prize3rd:     2000,
		Color:        "#A568CC",
		Emoji:        "🪪",
		Description:  "Build NFTs as accounts — assets that own money, earn royalties, hold inventory, carry credentials, memberships or access rights. Ownership with behavior.",
		Requirements: "Expected NEAR tech: NEP-171 NFTs tied to real NEAR (sub-)accounts, access keys for control transfer, the Top Level Accounts contracts (houseofstake/tla-contracts).",
		TechMarkers:  append([]string{"non_fungible_token", "nep171", "tla-contracts"}, commonNEARTokens...),
		Keywords:     []string{"nft", "nep-171", "nep171", "credential", "passport", "membership", "ticket", "royalty", "badge", "collectible", "tla", "top level account", "dynamic nft", "identity"},
		Criteria: standardCriteria(
			"This track's NEAR tech: NEP-171 tokens tied to real NEAR (sub-)accounts, access keys controlling what passes on transfer, the Top Level Accounts contracts. Grep each call; check use against the knowledge graph. README-only mentions score zero.",
			"How well it answers this track's brief (Dynamic NFTs that do something) and solves a concrete problem for a real user. Credit the track's NEAR tech it uses; never mark down for tech it skips. A project not built on NEAR is the bottom band. Theme match counts only here.",
		),
	},
	{
		Slug:         "memecoins-with-mechanics",
		ShortID:      "memecoins",
		Name:         "Memecoins With Mechanics",
		Prize1st:     10000,
		Prize2nd:     3000,
		Prize3rd:     2000,
		Color:        "#FF6B35",
		Emoji:        "🐸",
		Description:  "Build memecoins where the meme does something — supply that reacts to the community, treasuries with rules, onchain rituals and challenges. Judged on the mechanic, not the chart.",
		Requirements: "Expected NEAR tech: an NEP-141 token with the mechanic enforced in the NEAR contract (no admin key, no off-chain backend), meme.cooking launchpad.",
		TechMarkers:  append([]string{"nep141", "meme.cooking", "meme-cooking"}, commonNEARTokens...),
		Keywords:     []string{"meme", "memecoin", "meme.cooking", "bonding curve", "burn", "ritual", "rebasing", "shitcoin", "degen", "pump", "nep-141", "token mechanic", "supply reacts"},
		Criteria: standardCriteria(
			"This track's NEAR tech: an NEP-141 token with the mechanic enforced in the contract (no admin key, no off-chain backend). That is required, and done deeply it can reach the top band on its own. The meme.cooking launchpad is optional: never needed for any band, and never mark down a project that skips it. Using none of the token tech is the bottom band. Grep each call; check use against the knowledge graph. README-only mentions score zero.",
			"How well it answers this track's brief: a memecoin where the meme does something (supply that reacts to the community, treasuries with rules, onchain rituals and challenges). Judge the mechanic, not the chart. Credit the track's NEAR tech it uses; never mark down for tech it skips. A project not built on NEAR is the bottom band. Theme match counts only here.",
		),
	},
	{
		Slug:         "social-money",
		ShortID:      "social",
		Name:         "Social Money",
		Prize1st:     10000,
		Prize2nd:     3000,
		Prize3rd:     2000,
		Color:        "#1899D6",
		Emoji:        "🤝",
		Description:  "Build shared budgets, programmable rewards, collective ownership and reputation-based access on top of Sputnik DAO and Trezu. Don't rebuild the multisig — build what communities do with it.",
		Requirements: "Expected NEAR tech: Sputnik DAO or Trezu for treasury custody and approvals (no new multisig), named accounts, near.social for posts/reputation.",
		TechMarkers:  append([]string{"sputnik", "trezu", "social.near", "api2.near.social", "socialdb"}, commonNEARTokens...),
		Keywords:     []string{"social", "dao", "sputnik", "trezu", "community", "savings circle", "ajo", "rosca", "group", "collective", "crowdfund", "reputation", "tip", "creator", "patron", "near.social", "governance", "multisig"},
		Criteria: standardCriteria(
			"This track's NEAR tech: Sputnik DAO or Trezu for treasury custody and approvals, reputation tied to named accounts, near.social. At least one must run in the critical path; using none is the bottom band. Each one used correctly earns more credit; never mark down for one it skips. Grep each call; check use against the knowledge graph. README-only mentions score zero.",
			"How well it answers this track's brief (Community money, treasuries, reputation) and solves a concrete problem for a real user. Credit the track's NEAR tech it uses; never mark down for tech it skips. A project not built on NEAR is the bottom band. Theme match counts only here.",
		),
	},
	{
		Slug:         "open-innovation",
		ShortID:      "open",
		Name:         "Open Innovation",
		Prize1st:     10000,
		Prize2nd:     3000,
		Prize3rd:     2000,
		Color:        "#89E219",
		Emoji:        "🚀",
		Description:  "Have an idea that refuses to fit a category? Explore new ways for money, intelligence and ownership to work together.",
		Requirements: "Expected NEAR tech: Chain Signatures and chain abstraction, plus whichever NEAR primitives (Intents, AI Cloud, access keys, NEPs) the idea needs.",
		TechMarkers:  append([]string{"v1.signer", "chainsig", "intents.near", "1click", "chaindefuser"}, commonNEARTokens...),
		Keywords:     []string{"chain abstraction", "mpc", "wallet", "sdk", "developer", "cli", "infrastructure", "relayer", "bridge", "cross-chain", "experimental", "protocol", "signer"},
		Criteria: standardCriteria(
			"This track's NEAR tech: core rules in a NEAR contract anyone can read, Chain Signatures, chain abstraction, any other NEAR primitive the idea needs. At least one must run in the critical path; using none is the bottom band. Each one used correctly earns more credit; never mark down for one it skips. Grep each call; check use against the knowledge graph. README-only mentions score zero.",
			"How well it answers this track's brief: new ways for money, intelligence and ownership to work together. Credit the track's NEAR tech it uses; never mark down for tech it skips. A project not built on NEAR is the bottom band. Theme match counts only here.",
		),
	},
}

var (
	trackBySlug    map[string]Track
	trackByShortID map[string]Track
	trackCodes     = map[string]string{
		"unstoppable-defi":         "DFI",
		"investment-thesis":        "INV",
		"privacy-private-ai":       "PRV",
		"autonomous-business":      "BUS",
		"ai-swarms":                "SWM",
		"ai-security-defense":      "SEC",
		"agent-economy":            "AGT",
		"real-world-money":         "RWM",
		"games-real-economies":     "GAM",
		"nfts-that-do-something":   "NFT",
		"memecoins-with-mechanics": "MEM",
		"social-money":             "SOC",
		"open-innovation":          "NEW",
	}
)

func init() {
	trackBySlug = make(map[string]Track, len(Tracks))
	trackByShortID = make(map[string]Track, len(Tracks))
	for i := range Tracks {
		if code, ok := trackCodes[Tracks[i].Slug]; ok {
			Tracks[i].Code = code
		}
		trackBySlug[Tracks[i].Slug] = Tracks[i]
		if Tracks[i].ShortID != "" {
			trackByShortID[strings.ToLower(Tracks[i].ShortID)] = Tracks[i]
		}
	}
}

// GetTrack returns the Track definition for a slug (or shortID), defaulting to open-innovation.
func GetTrack(slug string) Track {
	key := strings.ToLower(strings.TrimSpace(slug))
	if t, ok := trackBySlug[key]; ok {
		return t
	}
	if t, ok := trackByShortID[key]; ok {
		return t
	}
	return trackBySlug["open-innovation"]
}

// NormalizeTrackSlug resolves either a canonical slug or nearhackathon.com shortId to a canonical slug.
func NormalizeTrackSlug(idOrSlug string) (string, bool) {
	key := strings.ToLower(strings.TrimSpace(idOrSlug))
	if key == "" {
		return "", false
	}
	if t, ok := trackBySlug[key]; ok {
		return t.Slug, true
	}
	if t, ok := trackByShortID[key]; ok {
		return t.Slug, true
	}
	return "", false
}

type trackRule struct {
	re  *regexp.Regexp
	pts float64
	cap int
}

var compiledTrackRules = map[string][]trackRule{
	"unstoppable-defi": {
		{regexp.MustCompile(`(?i)\b(?:unstoppable defi|perp dex|perpetuals?|orderbook|clmm|amm|defi|cross-chain swap|limit orders?|liquidity pools?|lending|borrowing|arbitrage|yield farming|defi harness)\b`), 4, 5},
		{regexp.MustCompile(`(?i)\b(?:dex|swaps?|swapping|vaults?|yields?|liquidity|collateral|hedging|staking|leverage|margin trading|rhea|ref\.finance|templar|defillama|trading bot|trading agent|portfolio rebalance)\b`), 2, 5},
	},
	"investment-thesis": {
		{regexp.MustCompile(`(?i)\b(?:investment thesis|valuation model|on-?chain analytics|bigquery|near thesis|crypto_near_mainnet_us|intents explorer api|reproducible thesis|tokenomics model)\b`), 5, 4},
		{regexp.MustCompile(`(?i)\b(?:thesis|valuation|fundamentals|cohort analysis|tvl|net inflows?|macro thesis|investor dashboard|benchmark report|rebuild\.mjs)\b`), 3, 4},
	},
	"privacy-private-ai": {
		{regexp.MustCompile(`(?i)\b(?:privacy & private ai|private ai|confidential ai|confidential compute|confidential inference|verifiable inference|tee attestation|zero[- ]knowledge|zk[- ]?proof|zk[- ]?snark|zk[- ]?stark|fhe|homomorphic encryption|sealed information)\b`), 5, 4},
		{regexp.MustCompile(`(?i)\b(?:enclave|phala|intel tdx|tdx|sgx|attestation|shielded|stealth address|mixer|zkp|circom|noir|cloud-api\.near\.ai|private inference)\b`), 3, 4},
		{regexp.MustCompile(`(?i)\b(?:tee|privacy|confidentiality|encrypted)\b`), 1.5, 3},
	},
	"autonomous-business": {
		{regexp.MustCompile(`(?i)\b(?:autonomous business|ai treasurer|treasurer|accounts payable|accounts receivable|procurement|revenue shar\w*|business agent|ai company|agent corp|company treasury|company's whole treasury)\b`), 6, 4},
		{regexp.MustCompile(`(?i)\b(?:treasury management|suppliers?|vendor payouts?|invoicing & payroll|bookkeeping|operating budget|enterprise treasury|owners'? vote)\b`), 3, 3},
	},
	"ai-swarms": {
		{regexp.MustCompile(`(?i)\b(?:ai swarms?|agent swarms?|multi[- ]?agent|swarmkit|collective purchasing|coordination markets?|coordination layer|sub[- ]?accounts? per agent|agent fleet|emergent econom\w*)\b`), 5, 4},
		{regexp.MustCompile(`(?i)\b(?:swarm|orchestrat\w*|hive|multiagent|agent[- ]to[- ]agent bidding|collaborating agents)\b`), 3, 3},
	},
	"ai-security-defense": {
		{regexp.MustCompile(`(?i)\b(?:ai security|sentinel|prompt injection|scam detection|fraud detection|phishing detection|anti[- ]?bot|captcha|sandboxed wallet|policy engine|scoped function[- ]?call|human verification)\b`), 5, 4},
		{regexp.MustCompile(`(?i)\b(?:security audit|vulnerability scanner|smart contract audit|exploit detection|firewall|guardrails?|reputation & scam|function[- ]?call access keys?|agent leash|spending limits?)\b`), 3, 4},
		{regexp.MustCompile(`(?i)\b(?:malicious|drainer|blacklist|honeypot|injection attack|security dashboard)\b`), 2, 3},
	},
	"agent-economy": {
		{regexp.MustCompile(`(?i)\b(?:agent economy|x402|paywall|agent market|market\.near\.ai|pingpay|agent commerce|compute market|inference marketplace|hire agents?|paid apis?)\b`), 5, 4},
		{regexp.MustCompile(`(?i)\b(?:micropayments?|pay[- ]per[- ]call|api payment|monetiz\w* workflows?|mcp server|citation rail|bounty marketplace|agent earnings)\b`), 3, 4},
	},
	"real-world-money": {
		{regexp.MustCompile(`(?i)\b(?:real[- ]world money|payroll|remittances?|merchant payments?|point[- ]of[- ]sale|pos terminal|pay any email|salaries|salary|freelancer payouts?|invoice financing|invoicing|local currency|pay a local|qris|promptpay|duitnow)\b`), 5, 4},
		{regexp.MustCompile(`(?i)\b(?:stablecoin rails?|merchant checkout|fiat on[- ]?ramp|fiat off[- ]?ramp|cross[- ]border payments?|bill pay|rent payment|everyday payments?|receipt scanner|shop online)\b`), 3, 4},
		{regexp.MustCompile(`(?i)\b(?:invoices?|payouts?|usdc payment)\b`), 2, 3},
	},
	"games-real-economies": {
		{regexp.MustCompile(`(?i)\b(?:games? with real econom\w*|turns that risk into a game|action[- ]rpg|mmorpg|roguelike|virtual world|game loop|player[- ]owned|nep[- ]?245|on[- ]?chain game|mini[- ]?game)\b`), 5, 4},
		{regexp.MustCompile(`(?i)\b(?:rpg|dungeon|arena|quests?|npc|npcs|multiplayer|poker|chess|blackjack|arcade|loot|craft(?:ing)?|boss fight|leaderboard game|betting game|trivia game)\b`), 3, 5},
		{regexp.MustCompile(`(?i)\b(?:game|gaming|players?)\b`), 1.5, 2},
	},
	"nfts-that-do-something": {
		{regexp.MustCompile(`(?i)\b(?:nfts? that do something|nep[- ]?171|non[- ]fungible|dynamic nft|nft as accounts?|tla[- ]contracts|top level accounts?|soulbound)\b`), 5, 4},
		{regexp.MustCompile(`(?i)\b(?:nfts?|collectibles?|digital passport|event tickets?|ticketing|royalties|badges?|membership pass|on[- ]?chain credentials?|minting nft)\b`), 3, 4},
	},
	"memecoins-with-mechanics": {
		{regexp.MustCompile(`(?i)\b(?:memecoins? with mechanics|memecoins?|meme\.cooking|meme[- ]cooking|meme token|bonding curve|shitcoin|token ritual)\b`), 6, 4},
		{regexp.MustCompile(`(?i)\b(?:meme coin|meme challenge|on[- ]?chain ritual|rebasing meme|community ritual|degen)\b`), 3, 3},
	},
	"social-money": {
		{regexp.MustCompile(`(?i)\b(?:social money|sputnik dao|sputnik|trezu|near\.social|savings circle|rosca|ajo|shared budgets?|collective ownership|community treasury)\b`), 5, 4},
		{regexp.MustCompile(`(?i)\b(?:dao governance|dao voting|multisig|crowdfund\w*|tipping|creator patronage|community payouts?|group treasury|social graph)\b`), 3, 4},
		{regexp.MustCompile(`(?i)\b(?:dao|patron|community fund)\b`), 2, 2},
	},
	"open-innovation": {
		{regexp.MustCompile(`(?i)\b(?:open innovation|chain abstraction|chain signatures?|v1\.signer|mpc signer|confidential key derivation|key derivation)\b`), 5, 4},
		{regexp.MustCompile(`(?i)\b(?:wallet assistant|seedless wallet|social login|google login|passkey|sdk|cli tool|developer tool\w*|devtool|smart contract framework|compiler|indexer|rpc|meta[- ]?transaction|relayer)\b`), 3, 4},
		{regexp.MustCompile(`(?i)\b(?:cross[- ]chain identity|hardware|chrome extension|vscode|browser extension|protocol)\b`), 2, 2},
	},
}

func scoreRuleMatches(re *regexp.Regexp, text string, pts float64, cap int) float64 {
	if text == "" {
		return 0
	}
	matches := re.FindAllString(text, -1)
	if len(matches) == 0 {
		return 0
	}
	uniq := make(map[string]struct{}, len(matches))
	for _, m := range matches {
		uniq[strings.ToLower(m)] = struct{}{}
		if len(uniq) >= cap {
			break
		}
	}
	return float64(len(uniq)) * pts
}

func scoreAllTracks(name, tagline, description, repoURL string) map[string]float64 {
	title := strings.TrimSpace(name + " " + tagline)
	lead := description
	rest := ""
	if len(description) > 240 {
		lead = description[:240]
		rest = description[240:]
	}
	if repoURL != "" {
		rest += " " + repoURL
	}

	scores := make(map[string]float64, len(compiledTrackRules))
	for slug, rules := range compiledTrackRules {
		score := 0.0
		for _, r := range rules {
			score += scoreRuleMatches(r.re, title, r.pts*2.5, r.cap)
			score += scoreRuleMatches(r.re, lead, r.pts*1.4, r.cap)
			score += scoreRuleMatches(r.re, rest, r.pts*1.0, r.cap)
		}
		if score > 0 {
			scores[slug] = score
		}
	}
	return scores
}

// ClassifyTracks infers the primary track and matching secondary tracks using whole-word regex matching.
// Used as fallback when a submission does not have official track tags from nearhackathon.com.
func ClassifyTracks(name, tagline, description, repoURL string) (primary string, all []string) {
	scores := scoreAllTracks(name, tagline, description, repoURL)

	type scored struct {
		slug  string
		score float64
	}
	hits := make([]scored, 0, len(scores))
	for slug, score := range scores {
		hits = append(hits, scored{slug: slug, score: score})
	}

	if len(hits) == 0 {
		return "open-innovation", []string{"open-innovation"}
	}

	sort.SliceStable(hits, func(i, j int) bool {
		if hits[i].score != hits[j].score {
			return hits[i].score > hits[j].score
		}
		return hits[i].slug < hits[j].slug
	})

	bestSlug := hits[0].slug
	bestScore := hits[0].score
	all = []string{bestSlug}
	threshold := bestScore * 0.45
	if threshold < 6.0 {
		threshold = 6.0
	}
	for _, h := range hits[1:] {
		if h.score >= threshold && len(all) < 3 {
			all = append(all, h.slug)
		}
	}
	return bestSlug, all
}

// ResolveTracks resolves canonical primary and full track lists using official nearhackathon.com
// track assignments when present, selecting the highest-scoring official track as primary
// (or honoring an explicit primaryOverride when valid) and falling back to ClassifyTracks if empty.
func ResolveTracks(primaryOverride string, explicitTracks []string, name, tagline, description, repoURL string) (primary string, all []string) {
	seen := make(map[string]struct{}, len(explicitTracks))
	resolved := make([]string, 0, len(explicitTracks))
	for _, raw := range explicitTracks {
		if slug, ok := NormalizeTrackSlug(raw); ok {
			if _, dup := seen[slug]; !dup {
				seen[slug] = struct{}{}
				resolved = append(resolved, slug)
			}
		}
	}
	if len(resolved) == 0 {
		return ClassifyTracks(name, tagline, description, repoURL)
	}

	chosen := resolved[0]
	if normOverride, ok := NormalizeTrackSlug(primaryOverride); ok {
		if _, inOfficial := seen[normOverride]; inOfficial {
			chosen = normOverride
		}
	} else if len(resolved) > 1 {
		scores := scoreAllTracks(name, tagline, description, repoURL)
		bestScore := -1.0
		for _, slug := range resolved {
			sc := scores[slug]
			if sc > bestScore {
				bestScore = sc
				chosen = slug
			}
		}
	}

	ordered := make([]string, 0, len(resolved))
	ordered = append(ordered, chosen)
	for _, slug := range resolved {
		if slug != chosen {
			ordered = append(ordered, slug)
		}
	}
	return chosen, ordered
}
