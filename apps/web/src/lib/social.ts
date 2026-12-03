/**
 * Client-side crypto-social utilities for Nearstarter:
 * - On-chain backing receipts & Early Scout portfolio
 * - Scout tier/rank progression
 * - X clip / post URL detection inside social messages
 */
import type { UserProfile } from "./types";

const BACKED_STORAGE_KEY = "nearstarter_backed_receipts_v1";
const RE_X_POST = /https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15}|i\/web)\/status\/(\d+)(?:\S*)?/i;

export interface BackedReceipt {
  projectId: string;
  projectSlug: string;
  projectName: string;
  tokenAccount: string;
  tokenSymbol: string;
  nearSpent: number;
  txHash: string;
  backedAt: string;
}

export function getBackedReceipts(): BackedReceipt[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(BACKED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BackedReceipt[]) : [];
  } catch {
    return [];
  }
}

export function recordBackedReceipt(entry: BackedReceipt): BackedReceipt[] {
  if (typeof window === "undefined") return [];
  const current = getBackedReceipts();
  const next = [entry, ...current].slice(0, 50);
  try {
    window.localStorage.setItem(BACKED_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}

export function getBackedProjectStats(projectId: string, tokenAccount?: string): {
  totalNear: number;
  count: number;
} {
  const list = getBackedReceipts();
  let totalNear = 0;
  let count = 0;
  for (const r of list) {
    if (
      r.projectId === projectId ||
      (tokenAccount && r.tokenAccount.toLowerCase() === tokenAccount.toLowerCase())
    ) {
      totalNear += Number(r.nearSpent) || 0;
      count += 1;
    }
  }
  return { totalNear: Math.round(totalNear * 1000) / 1000, count };
}

export function scoutRankFromProfile(profile: UserProfile | null, backedCount = 0): {
  score: number;
  title: string;
  badge: string;
  earlyCalls: number;
} {
  const xp = profile?.xp ?? 0;
  const earlyCalls = profile?.earlyCallsCount ?? Math.round((profile?.votesCount ?? 0) * ((profile?.consensusMatch ?? 0) / 100));
  const score = (profile?.scoutScore ?? xp) + backedCount * 40;

  if (score >= 2500) {
    return { score, title: "Apex Syndicate", badge: "🦅", earlyCalls };
  }
  if (score >= 900) {
    return { score, title: "Alpha Scout", badge: "🧭", earlyCalls };
  }
  if (score >= 300) {
    return { score, title: "Gem Hunter", badge: "💎", earlyCalls };
  }
  if (score >= 75) {
    return { score, title: "Early Backer", badge: "⚡", earlyCalls };
  }
  return { score, title: "Fresh Scout", badge: "🌱", earlyCalls };
}

export function extractXClipFromMessage(body: string): {
  url: string;
  authorHandle: string;
  tweetId: string;
} | null {
  const m = body.match(RE_X_POST);
  if (!m) return null;
  const rawHandle = m[1];
  return {
    url: m[0],
    authorHandle: rawHandle && rawHandle.toLowerCase() !== "i/web" ? `@${rawHandle}` : "𝕏 clip",
    tweetId: m[2],
  };
}
