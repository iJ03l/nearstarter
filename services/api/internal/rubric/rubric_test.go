package rubric

import "testing"

func TestClassifyTracksNoFalseSubstrings(t *testing.T) {
	cases := []struct {
		name string
		desc string
		want string
	}{
		{
			name: "Held",
			desc: "Held is an on-chain CAPTCHA system designed to address a gap in Web3: bots can bypass website-level CAPTCHAs by interacting directly with smart contracts. Applications can independently define their verification windows through is_fresh.",
			want: "ai-security-defense",
		},
		{
			name: "Ori",
			desc: "ORI is an AI-powered wallet assistant designed to make managing and sending digital assets across different blockchains simpler. Users can explore recipient-based payment flows across multiple chains using NEAR Intents.",
			want: "open-innovation",
		},
		{
			name: "Harbor",
			desc: "Harbor: DeFi Harness that unifies research and execution for cross-chain DeFi, built on NEAR Intents. Compare lending yields, swap across chains, and configure vault budgets.",
			want: "unstoppable-defi",
		},
		{
			name: "Citario",
			desc: "Citario is a citation rail for AI agents on NEAR. An agent asks for what it needs, takes payment and credits the author, and agents plug in via MCP.",
			want: "agent-economy",
		},
		{
			name: "Journear Passport",
			desc: "Journear Passport is a chain-abstracted Privy built on NEAR: one social login gives native wallets via NEAR MPC Confidential Key Derivation and Chain Signatures.",
			want: "open-innovation",
		},
		{
			name: "NearPocket",
			desc: "Crypto holders can pay a local warung, shop online, or pay abroad with stablecoins using local currency QRIS and PromptPay via NEAR Intents and spending limits.",
			want: "real-world-money",
		},
		{
			name: "SPHINX",
			desc: "Sphinx is a market for sealed information on NEAR. A seller locks a secret research finding in an encrypted TEE enclave using attestation.",
			want: "privacy-private-ai",
		},
		{
			name: "SwarmKit",
			desc: "SwarmKit - .TS SDK for coordination and settlement layer for agent economics and multi-agent collective bidding.",
			want: "ai-swarms",
		},
	}

	for _, tc := range cases {
		got, _ := ClassifyTracks(tc.name, "", tc.desc, "")
		if got != tc.want {
			t.Errorf("ClassifyTracks(%q): got %q, want %q", tc.name, got, tc.want)
		}
	}
}
