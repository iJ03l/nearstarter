import type { Metadata } from "next";
import { TikTokApp } from "@/components/TikTokApp";
import { fetchProjectServer } from "@/lib/project-server";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const decoded = decodeURIComponent(slug);
  const data = await fetchProjectServer(decoded);
  const proj = data?.project;
  const trackName = data?.track?.name;
  const rawScore = proj?.aiJudgement?.overallScore ?? proj?.aiScore ?? null;
  const scoreLabel = rawScore !== null ? `${Math.round(rawScore)}/100` : null;

  const sym = proj?.tokenSymbol ? ` ($${proj.tokenSymbol})` : "";
  const title = proj?.name
    ? `${proj.name}${sym}${scoreLabel ? ` · ${scoreLabel}/100` : ""} — Watch & Back on nearstarter`
    : "Watch Builders Ship. Back Them Early. · nearstarter";

  const tier = proj?.aiJudgement?.verdictTier;
  const description = proj?.name
    ? `${trackName ? `${trackName} · ` : ""}${tier ? `${tier}. ` : ""}Watch ${proj.name} ship on nearstarter, debate builders & backers, or back${sym} on NEAR.`
    : "Watch live builder demos from 𝕏 like TikTok, rate AI scores, and back builders directly on NEAR.";

  const ogImageUrl = `https://nearstarter.online/og/${encodeURIComponent(decoded)}.png`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `https://nearstarter.online/p/${encodeURIComponent(decoded)}`,
      images: [
        {
          url: ogImageUrl,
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
      images: [ogImageUrl],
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
