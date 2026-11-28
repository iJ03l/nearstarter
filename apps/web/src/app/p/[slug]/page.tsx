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

  const title = proj?.name
    ? `${proj.name}${scoreLabel ? ` · AI Scored ${scoreLabel}` : ""} — Right or Wrong? · nearstarter`
    : "Judge the AI Judge: Right or Wrong? · nearstarter";

  const tier = proj?.aiJudgement?.verdictTier;
  const description = proj?.name
    ? `${trackName ? `${trackName} · ` : ""}${tier ? `${tier}. ` : ""}Watch ${proj.name} on nearstarter and vote whether the AI Judge got it Right or Wrong.`
    : "Watch NEAR Hackathon demos like TikTok and vote whether the AI Judge got each ship Right or Wrong.";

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
