import type { Metadata } from "next";
import { TikTokApp } from "@/components/TikTokApp";

interface ProjectMetaResponse {
  project?: {
    name?: string;
    aiScore?: number | null;
    aiJudgement?: {
      overallScore?: number;
      verdictTier?: string;
      headline?: string;
    } | null;
  };
}

async function fetchProjectMeta(slug: string): Promise<ProjectMetaResponse | null> {
  const path = `/api/projects/${encodeURIComponent(slug)}`;
  try {
    const mod = await import("cloudflare:workers").catch(() => null);
    const cfEnv = (mod?.env ?? {}) as {
      API?: { fetch(req: Request): Promise<Response> };
      API_BASE_URL?: string;
    };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1500);
    try {
      let res: Response;
      if (cfEnv.API && typeof cfEnv.API.fetch === "function") {
        res = await cfEnv.API.fetch(
          new Request(`https://nearstarter-api.internal${path}`, { signal: ctrl.signal }),
        );
      } else {
        const base = (cfEnv.API_BASE_URL || process.env.API_BASE_URL || "https://api.nearstarter.online").replace(
          /\/$/,
          "",
        );
        res = await fetch(`${base}${path}`, { signal: ctrl.signal });
      }
      if (!res.ok) return null;
      return (await res.json()) as ProjectMetaResponse;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const decoded = decodeURIComponent(slug);
  const data = await fetchProjectMeta(decoded);
  const proj = data?.project;
  const rawScore = proj?.aiJudgement?.overallScore ?? proj?.aiScore ?? null;
  const scoreLabel = rawScore !== null ? `${Math.round(rawScore)}/100` : null;

  const title = proj?.name
    ? `${proj.name}${scoreLabel ? ` (AI ${scoreLabel})` : ""} — Did the AI Judge Get It Right or Wrong? · nearstarter`
    : "Was the AI Judge Right or Wrong? · nearstarter";

  const description = proj?.name
    ? `Watch ${proj.name}'s NEAR Hackathon demo, inspect the Loops.house AI verdict${proj.aiJudgement?.headline ? ` (“${proj.aiJudgement.headline}”)` : ""}, and vote if the AI got it Right or Wrong.`
    : "Watch NEAR Hackathon demos like TikTok, check the Loops.house AI Judge score, and vote whether the AI got it Right or Wrong.";

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `https://nearstarter.online/p/${encodeURIComponent(decoded)}`,
      images: [
        {
          url: "/og-card.png",
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/og-card.png"],
    },
  };
}

export default async function ProjectDeepLinkPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <TikTokApp initialPinSlug={decodeURIComponent(slug)} />;
}
