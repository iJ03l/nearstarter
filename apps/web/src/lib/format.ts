export function formatCompact(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(Math.round(n));
}

export function formatRelativeTime(iso: string): string {
  if (!iso) return "Nov 2026";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 86400 * 14) return `${Math.floor(diffSec / 86400)}d`;
  return new Date(ts).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

export function scoreColor(score: number): string {
  if (score >= 82) return "#58CC02";
  if (score >= 68) return "#1CB0F6";
  if (score >= 54) return "#FFC800";
  return "#FF4B4B";
}

export function scoreLipColor(score: number): string {
  if (score >= 82) return "#46A302";
  if (score >= 68) return "#1899D6";
  if (score >= 54) return "#D9A500";
  return "#EA2B2B";
}

export function initialsOf(name: string): string {
  const parts = (name || "NP").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "NP";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function builderHandle(team: Array<{ name: string; isOwner: boolean }>): string {
  const owner = team?.find((t) => t.isOwner) ?? team?.[0];
  if (!owner?.name) return "@nearbuilder";
  const slug = owner.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 20);
  return `@${slug || "nearbuilder"}`;
}

export function shortHost(rawUrl: string): string {
  if (!rawUrl) return "";
  try {
    const u = new URL(rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`);
    return u.hostname.replace(/^www\./, "") + (u.pathname.length > 1 ? u.pathname.slice(0, 28) : "");
  } catch {
    return rawUrl.slice(0, 32);
  }
}

export function levelFromXP(xp: number): { level: number; current: number; next: number; title: string } {
  const level = Math.floor(xp / 100) + 1;
  const current = xp % 100;
  const titles = [
    "Rookie Reviewer",
    "Code Scout",
    "Rubric Ranger",
    "Chain Verifier",
    "NEAR Sentinel",
    "Grand Juror",
  ];
  return {
    level,
    current,
    next: 100,
    title: titles[Math.min(level - 1, titles.length - 1)],
  };
}
