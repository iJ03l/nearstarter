import { TikTokApp } from "@/components/TikTokApp";

export default async function ProjectDeepLinkPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <TikTokApp initialPinSlug={decodeURIComponent(slug)} />;
}
