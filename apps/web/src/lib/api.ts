import type {
  Comment,
  FeedResponse,
  LeadingResponse,
  Project,
  TrackMeta,
  TracksResponse,
  UserProfile,
  XVerification,
} from "./types";
import {
  buildNearBackupJson,
  downloadNearBackupFile,
  downloadRawKeyFile,
  initKeyVault,
  ensureNearKeypair,
  generateAndStoreNearKeypair,
  getStoredNearKeypair,
  hasRealNearKeypairForActiveAccount,
  importNearKeyBackup,
  isKeyBackupExported,
  markKeyBackupExported,
  signNearAction,
} from "./near-keys";

export {
  buildNearBackupJson,
  downloadNearBackupFile,
  downloadRawKeyFile,
  initKeyVault,
  ensureNearKeypair,
  generateAndStoreNearKeypair,
  getStoredNearKeypair,
  hasRealNearKeypairForActiveAccount,
  importNearKeyBackup,
  isKeyBackupExported,
  markKeyBackupExported,
};

const NEAR_ACCOUNT_KEY = "nearstarter_near_hex_account_v1";
const USER_HANDLE_KEY = "nearstarter_judge_handle_v1";
const SEEN_IDS_KEY = "nearstarter_seen_ids_v1";
const MAX_SEEN_IDS = 200;
const RE_HEX_64 = /^[0-9a-f]{64}$/;

// Fresh per-page-load FYP session seed so every reload genuinely explores new projects
let runtimeSessionSeed: string | null = null;

function getRuntimeSessionSeed(): string {
  if (!runtimeSessionSeed) {
    const rand = Math.floor(Math.random() * 1e9).toString(36);
    runtimeSessionSeed = `${Date.now().toString(36)}-${rand}`;
  }
  return runtimeSessionSeed;
}

export function recordSeenProjectId(projectId: string): void {
  if (typeof window === "undefined" || !projectId) return;
  try {
    const raw = window.localStorage.getItem(SEEN_IDS_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    const next = list.filter((id) => id !== projectId);
    next.push(projectId);
    if (next.length > MAX_SEEN_IDS) {
      next.splice(0, next.length - MAX_SEEN_IDS);
    }
    window.localStorage.setItem(SEEN_IDS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota issues
  }
}

export function getRecentlySeenIds(limit = 80): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SEEN_IDS_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list.slice(-limit);
  } catch {
    return [];
  }
}

export function formatShortHexAccount(accountId: string): string {
  const clean = accountId.trim().toLowerCase();
  if (clean.length <= 12) return clean;
  return `${clean.slice(0, 6)}...${clean.slice(-4)}`;
}

function generateRandomNearHexAccount(): string {
  const bytes = new Uint8Array(32);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function toAsciiHeaderSafe(value: string, fallback: string): string {
  const ascii = value.replace(/[^\x20-\x7E]/g, "").trim();
  return ascii || fallback;
}

export function getOrCreateJudgeIdentity(): { userId: string; handle: string; seed: string } {
  if (typeof window === "undefined") {
    return {
      userId: "0000000000000000000000000000000000000000000000000000000000000000",
      handle: "000000...0000",
      seed: "default",
    };
  }
  const storedKp = getStoredNearKeypair();
  let userId = (window.localStorage.getItem(NEAR_ACCOUNT_KEY) || "").trim().toLowerCase();
  if (!RE_HEX_64.test(userId)) {
    if (storedKp) {
      userId = storedKp.nearAccountId;
    } else {
      userId = generateRandomNearHexAccount();
      // Immediately bootstrap a real Ed25519 keypair asynchronously for brand-new visitors
      void ensureNearKeypair();
    }
    window.localStorage.setItem(NEAR_ACCOUNT_KEY, userId);
  }

  let handle = (window.localStorage.getItem(USER_HANDLE_KEY) || "").trim();
  if (!handle || handle.startsWith("judge_")) {
    handle = formatShortHexAccount(userId);
    window.localStorage.setItem(USER_HANDLE_KEY, handle);
  } else if (handle.includes("\u2026")) {
    handle = handle.replaceAll("\u2026", "...");
    window.localStorage.setItem(USER_HANDLE_KEY, handle);
  }

  return { userId, handle, seed: getRuntimeSessionSeed() };
}

export function saveLocalHandle(handle: string): void {
  if (typeof window !== "undefined" && handle.trim()) {
    window.localStorage.setItem(USER_HANDLE_KEY, handle.trim());
  }
}

export async function importJudgeBackup(raw: string, passphrase?: string): Promise<{
  success: boolean;
  accountId?: string;
  hasPrivateKey?: boolean;
  error?: string;
}> {
  return importNearKeyBackup(raw, passphrase);
}

function buildIdentityHeaders(base?: HeadersInit): Headers {
  const { userId, handle } = getOrCreateJudgeIdentity();
  const headers = new Headers(base);
  headers.set("X-User-Id", userId);
  headers.set("X-User-Handle", toAsciiHeaderSafe(handle, formatShortHexAccount(userId)));
  headers.set("X-User-Handle-Uri", encodeURIComponent(handle));
  return headers;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = buildIdentityHeaders(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`/api${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let msg = text || `API error ${res.status}`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed && typeof parsed.error === "string" && parsed.error.trim()) {
        msg = parsed.error.trim();
      }
    } catch {
      // plain text error
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export async function fetchFeed(params: {
  mode?: "fyp" | "community" | "disputed" | "near-projects";
  track?: string;
  limit?: number;
  offset?: number;
  exclude?: string[];
  pin?: string;
}): Promise<FeedResponse> {
  const { seed } = getOrCreateJudgeIdentity();
  const sp = new URLSearchParams();
  sp.set("seed", seed);
  if (params.mode) sp.set("mode", params.mode);
  if (params.track && params.track !== "all") sp.set("track", params.track);
  if (params.limit) sp.set("limit", String(params.limit));
  if (params.offset && params.offset > 0) sp.set("offset", String(params.offset));
  if (params.exclude && params.exclude.length > 0) {
    sp.set("exclude", params.exclude.slice(-120).join(","));
  }
  if (params.pin) sp.set("pin", params.pin);
  return apiFetch<FeedResponse>(`/feed?${sp.toString()}`);
}

export async function fetchLeading(params: {
  sort?: "composite" | "ai" | "human" | "disputed" | "discussed";
  track?: string;
  limit?: number;
  offset?: number;
}): Promise<LeadingResponse> {
  const sp = new URLSearchParams();
  if (params.sort) sp.set("sort", params.sort);
  if (params.track && params.track !== "all") sp.set("track", params.track);
  if (params.limit) sp.set("limit", String(params.limit));
  if (params.offset) sp.set("offset", String(params.offset));
  return apiFetch<LeadingResponse>(`/leading?${sp.toString()}`);
}

export async function fetchTracks(): Promise<TracksResponse> {
  return apiFetch<TracksResponse>("/tracks");
}

export async function fetchProject(slug: string): Promise<{ project: Project; track: TrackMeta }> {
  return apiFetch<{ project: Project; track: TrackMeta }>(`/projects/${encodeURIComponent(slug)}`);
}

export async function fetchProjectMedia(slug: string): Promise<{ media: import("./types").ProjectMedia | null }> {
  return apiFetch<{ media: import("./types").ProjectMedia | null }>(`/projects/${encodeURIComponent(slug)}/media`);
}

export async function searchProjects(query: string, track?: string): Promise<{ items: Project[]; total: number }> {
  const sp = new URLSearchParams();
  sp.set("q", query);
  if (track && track !== "all") sp.set("track", track);
  sp.set("limit", "24");
  return apiFetch<{ items: Project[]; total: number }>(`/search?${sp.toString()}`);
}

export async function submitHumanVerdict(
  slug: string,
  verdict: "correct" | "incorrect",
  direction?: "" | "higher" | "lower",
  reason?: string,
): Promise<{
  projectId: string;
  slug: string;
  userVerdict: "correct" | "incorrect";
  userVerdictDirection: "" | "higher" | "lower";
  humanCorrectCount: number;
  humanIncorrectCount: number;
  humanTooLowCount: number;
  humanTooHighCount: number;
  xpDelta: number;
  profile: UserProfile;
}> {
  const { handle } = getOrCreateJudgeIdentity();
  return apiFetch(`/projects/${encodeURIComponent(slug)}/verdict`, {
    method: "POST",
    body: JSON.stringify({
      verdict,
      direction: verdict === "incorrect" ? (direction ?? "") : "",
      reason: reason ?? "",
      handle,
    }),
  });
}

export async function fetchComments(
  slug: string,
  sort: "top" | "newest" = "top",
): Promise<{ comments: Comment[]; total: number }> {
  return apiFetch(`/projects/${encodeURIComponent(slug)}/comments?sort=${sort}&limit=50`);
}

export async function postComment(
  slug: string,
  body: string,
  parentId?: string,
): Promise<{ comment: Comment; xpDelta: number }> {
  const { handle } = getOrCreateJudgeIdentity();
  return apiFetch(`/projects/${encodeURIComponent(slug)}/comments`, {
    method: "POST",
    body: JSON.stringify({ body, parentId: parentId ?? "", handle }),
  });
}

export async function toggleCommentLike(
  commentId: string,
): Promise<{ commentId: string; likedByMe: boolean; likesCount: number }> {
  return apiFetch(`/comments/${encodeURIComponent(commentId)}/like`, {
    method: "POST",
  });
}

export function sendEngagement(payload: {
  projectId: string;
  eventType:
    | "impression"
    | "watch"
    | "quick_skip"
    | "deep_inspect"
    | "share"
    | "open_repo"
    | "open_demo";
  watchMs?: number;
  trackSlug?: string;
}): void {
  if (typeof window === "undefined") return;
  const headers = buildIdentityHeaders({ "Content-Type": "application/json" });
  void fetch("/api/engagement", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {});
}

export async function fetchProfile(): Promise<{
  profile: UserProfile;
  votedProjects: Project[];
  ownedProjects: Project[];
  trackAffinity: Record<string, number>;
}> {
  return apiFetch("/profile");
}

export async function updateProfile(handle: string, avatarColor: string): Promise<{ profile: UserProfile }> {
  saveLocalHandle(handle);
  return apiFetch("/profile", {
    method: "PATCH",
    body: JSON.stringify({ handle, avatarColor }),
  });
}

export async function pingVisitors(): Promise<import("./types").VisitorStats> {
  return apiFetch<import("./types").VisitorStats>("/visitors/ping", {
    method: "POST",
  });
}

export async function fetchVisitors(): Promise<import("./types").VisitorStats> {
  return apiFetch<import("./types").VisitorStats>("/visitors");
}

export async function createXChallenge(xHandle: string): Promise<{
  verification: XVerification;
  intentText: string;
}> {
  return apiFetch("/x/challenge", {
    method: "POST",
    body: JSON.stringify({ xHandle }),
  });
}

export async function verifyXAccount(
  xHandle: string,
  tweetUrl: string,
): Promise<{
  verified: boolean;
  xHandle: string;
  profile: UserProfile;
  linkedProjects?: Project[];
}> {
  return apiFetch("/x/verify", {
    method: "POST",
    body: JSON.stringify({ xHandle, tweetUrl }),
  });
}

export async function claimProjectVideo(
  slug: string,
  payload: {
    xHandle?: string;
    newVideoUrl: string;
    updatePitch?: string;
    keysExported: boolean;
  },
): Promise<{
  claimed: boolean;
  originalSlug: string;
  nearProject: Project;
  ownerXHandle: string;
  profile: UserProfile;
}> {
  const sig = await signNearAction("claim");
  return apiFetch(`/projects/${encodeURIComponent(slug)}/claim`, {
    method: "POST",
    headers: {
      "X-User-Id": sig.userId,
      "X-Near-Signature": sig.signature,
      "X-Near-Timestamp": sig.timestamp,
    },
    body: JSON.stringify(payload),
  });
}

export async function createNearProject(payload: {
  name: string;
  tagline?: string;
  description?: string;
  trackSlug?: string;
  ecosystem?: "near" | "outside";
  videoUrl: string;
  repoUrl?: string;
  demoUrl?: string;
  xHandle?: string;
  keysExported: boolean;
}): Promise<{ project: Project; profile: UserProfile; linkedProjects?: Project[] }> {
  const sig = await signNearAction("create");
  return apiFetch("/near-projects", {
    method: "POST",
    headers: {
      "X-User-Id": sig.userId,
      "X-Near-Signature": sig.signature,
      "X-Near-Timestamp": sig.timestamp,
    },
    body: JSON.stringify(payload),
  });
}

export async function fetchNearProjects(params?: {
  track?: string;
  limit?: number;
  offset?: number;
}): Promise<FeedResponse> {
  const sp = new URLSearchParams();
  if (params?.track && params.track !== "all") sp.set("track", params.track);
  if (params?.limit) sp.set("limit", String(params.limit));
  if (params?.offset && params.offset > 0) sp.set("offset", String(params.offset));
  const qs = sp.toString();
  return apiFetch<FeedResponse>(`/near-projects${qs ? `?${qs}` : ""}`);
}

export async function attachProjectToken(
  slug: string,
  payload: {
    tokenAccount: string;
    tokenSymbol: string;
    tokenPoolId?: string;
    tokenLaunchId?: number;
  },
): Promise<{ project: Project; profile: UserProfile }> {
  const sig = await signNearAction("token");
  return apiFetch(`/projects/${encodeURIComponent(slug)}/token`, {
    method: "POST",
    headers: {
      "X-User-Id": sig.userId,
      "X-Near-Signature": sig.signature,
      "X-Near-Timestamp": sig.timestamp,
    },
    body: JSON.stringify(payload),
  });
}


