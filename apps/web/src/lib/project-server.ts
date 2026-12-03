export interface ServerTrackMeta {
  slug?: string;
  name?: string;
  color?: string;
  emoji?: string;
}

export interface ServerProjectResponse {
  project?: {
    id?: string;
    slug?: string;
    name?: string;
    tagline?: string;
    pitch?: string;
    description?: string;
    repoUrl?: string;
    demoUrl?: string;
    primaryTrack?: string;
    tracks?: string[];
    aiScore?: number | null;
    humanCorrectCount?: number;
    humanIncorrectCount?: number;
    commentsCount?: number;
    tokenAccount?: string;
    tokenSymbol?: string;
    team?: Array<{ name?: string; isOwner?: boolean }>;
    aiJudgement?: {
      overallScore?: number;
      grandPrizeScore?: number;
      verdictTier?: string;
      headline?: string;
      summary?: string;
      techMarkersFound?: string[];
      trackCriteria?: Array<{ name?: string; weight?: number; score?: number }>;
      repoEvidence?: {
        accessible?: boolean;
        primaryLanguage?: string;
        fileCount?: number;
        hasContracts?: boolean;
        hasTests?: boolean;
      };
    } | null;
  };
  track?: ServerTrackMeta;
}

export async function fetchProjectServer(slug: string): Promise<ServerProjectResponse | null> {
  const path = `/api/projects/${encodeURIComponent(slug)}`;
  try {
    const mod = await import("cloudflare:workers").catch(() => null);
    const cfEnv = (mod?.env ?? {}) as {
      API?: { fetch(req: Request): Promise<Response> };
      API_BASE_URL?: string;
    };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    try {
      let res: Response;
      if (cfEnv.API && typeof cfEnv.API.fetch === "function") {
        res = await cfEnv.API.fetch(
          new Request(`https://nearstarter-api.internal${path}`, { signal: ctrl.signal }),
        );
      } else {
        const base = (
          cfEnv.API_BASE_URL ||
          process.env.API_BASE_URL ||
          "https://api.nearstarter.online"
        ).replace(/\/$/, "");
        res = await fetch(`${base}${path}`, { signal: ctrl.signal });
      }
      if (!res.ok) return null;
      return (await res.json()) as ServerProjectResponse;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}
