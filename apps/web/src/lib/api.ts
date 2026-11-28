import type {
  Comment,
  FeedResponse,
  LeadingResponse,
  Project,
  TrackMeta,
  TracksResponse,
  UserProfile,
} from "./types";

const USER_ID_KEY = "nearstarter_judge_uid_v1";
const USER_HANDLE_KEY = "nearstarter_judge_handle_v1";
const SESSION_SEED_KEY = "nearstarter_fyp_seed_v1";

export function getOrCreateJudgeIdentity(): { userId: string; handle: string; seed: string } {
  if (typeof window === "undefined") {
    return { userId: "ssr-guest", handle: "judge.near", seed: "default" };
  }
  let userId = window.localStorage.getItem(USER_ID_KEY);
  if (!userId) {
    const rand =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().replace(/-/g, "").slice(0, 14)
        : Math.random().toString(36).slice(2, 16);
    userId = `u_${rand}`;
    window.localStorage.setItem(USER_ID_KEY, userId);
  }

  let handle = window.localStorage.getItem(USER_HANDLE_KEY);
  if (!handle) {
    handle = `judge_${userId.slice(-5)}.near`;
    window.localStorage.setItem(USER_HANDLE_KEY, handle);
  }

  let seed = window.sessionStorage.getItem(SESSION_SEED_KEY);
  if (!seed) {
    seed = String(Date.now()).slice(-6);
    window.sessionStorage.setItem(SESSION_SEED_KEY, seed);
  }
  return { userId, handle, seed };
}

export function saveLocalHandle(handle: string): void {
  if (typeof window !== "undefined" && handle.trim()) {
    window.localStorage.setItem(USER_HANDLE_KEY, handle.trim());
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const { userId, handle } = getOrCreateJudgeIdentity();
  const headers = new Headers(init?.headers);
  headers.set("X-User-Id", userId);
  headers.set("X-User-Handle", handle);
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
    throw new Error(text || `API error ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export async function fetchFeed(params: {
  mode?: "fyp" | "disputed";
  track?: string;
  limit?: number;
  exclude?: string[];
  pin?: string;
}): Promise<FeedResponse> {
  const { seed } = getOrCreateJudgeIdentity();
  const sp = new URLSearchParams();
  sp.set("seed", seed);
  if (params.mode) sp.set("mode", params.mode);
  if (params.track && params.track !== "all") sp.set("track", params.track);
  if (params.limit) sp.set("limit", String(params.limit));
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
  reason?: string,
): Promise<{
  projectId: string;
  slug: string;
  userVerdict: "correct" | "incorrect";
  humanCorrectCount: number;
  humanIncorrectCount: number;
  xpDelta: number;
  profile: UserProfile;
}> {
  const { handle } = getOrCreateJudgeIdentity();
  return apiFetch(`/projects/${encodeURIComponent(slug)}/verdict`, {
    method: "POST",
    body: JSON.stringify({ verdict, reason: reason ?? "", handle }),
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
  const { userId, handle } = getOrCreateJudgeIdentity();
  void fetch("/api/engagement", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-User-Id": userId,
      "X-User-Handle": handle,
    },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {});
}

export async function fetchProfile(): Promise<{
  profile: UserProfile;
  votedProjects: Project[];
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
