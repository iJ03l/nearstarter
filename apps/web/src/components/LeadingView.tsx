"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  Trophy,
  Crown,
  Flame,
  MessageCircle,
  Check,
  X,
  Play,
  Sparkles,
} from "lucide-react";
import type { LeaderboardEntry, Project, TrackMeta, TrackStats } from "@/lib/types";
import { fetchLeading } from "@/lib/api";
import { formatCompact, initialsOf, scoreColor } from "@/lib/format";
import { NearstarterMascot } from "./BrandLogo";

interface LeadingViewProps {
  tracks: TrackMeta[];
  trackStats: TrackStats[];
  selectedTrack: string;
  onSelectTrack: (slug: string) => void;
  onJumpToProject: (project: Project) => void;
}

type SortKey = "composite" | "ai" | "human" | "disputed" | "discussed";

export function LeadingView({
  tracks,
  selectedTrack,
  onSelectTrack,
  onJumpToProject,
}: LeadingViewProps) {
  const [sort, setSort] = useState<SortKey>("composite");
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const trackBySlug = React.useMemo(() => {
    const m = new Map<string, TrackMeta>();
    for (const t of tracks) m.set(t.slug, t);
    return m;
  }, [tracks]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchLeading({
        sort,
        track: selectedTrack === "all" ? "" : selectedTrack,
        limit: 40,
      });
      setEntries(res.entries);
      setTotal(res.total);
    } catch {
      // keep current state
    } finally {
      setLoading(false);
    }
  }, [sort, selectedTrack]);

  useEffect(() => {
    void load();
  }, [load]);

  const podium = entries.slice(0, 3);
  const rest = entries.slice(3);

  return (
    <div className="no-scrollbar h-full w-full overflow-y-auto px-4 pb-24 pt-16 md:px-8 md:pb-12 md:pt-16">
      <div className="mx-auto max-w-[920px] space-y-5">
        {/* Hero Leading Header */}
        <div className="relative overflow-hidden rounded-3xl border-2 border-[#2A3E49] bg-gradient-to-br from-[#162730] via-[#131F24] to-[#111D15] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <NearstarterMascot size={52} mood="crown" className="shrink-0" />
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FFC800]/15 px-2.5 py-0.5 text-[10.5px] font-black uppercase tracking-[0.12em] text-[#FFC800]">
                  <Crown className="size-3" /> Leading · $250K NEAR Hackathon
                </div>
                <h1 className="mt-1 font-display text-[26px] font-bold leading-tight text-white sm:text-[32px]">
                  AI Judge × Human Consensus
                </h1>
                <p className="mt-0.5 text-[13px] font-semibold text-[#9EB3BF]">
                  Ranked by cached Loops.house rubric scores + live human Correct/Wrong verification ({total} ranked).
                </p>
              </div>
            </div>
          </div>

          {/* Sort Mode Pills */}
          <div className="mt-4 flex flex-wrap gap-2">
            {(
              [
                { id: "composite", label: "🏆 Leading", color: "bg-[#58CC02] text-[#0B1C04] border-[#46A302]" },
                { id: "ai", label: "🤖 Top AI Score", color: "bg-[#1CB0F6] text-[#062130] border-[#1899D6]" },
                { id: "human", label: "✓ Human Verified", color: "bg-[#89E219] text-[#0B1C04] border-[#58CC02]" },
                { id: "disputed", label: "🔥 Most Disputed", color: "bg-[#FF4B4B] text-white border-[#EA2B2B]" },
                { id: "discussed", label: "💬 Most Discussed", color: "bg-[#CE82FF] text-[#1D082E] border-[#A568CC]" },
              ] as const
            ).map((opt) => {
              const active = sort === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSort(opt.id)}
                  className={`rounded-2xl border-2 border-b-4 px-3.5 py-1.5 text-[12px] font-extrabold transition active:translate-y-[2px] active:border-b-2 ${
                    active
                      ? opt.color
                      : "border-[#2A3E49] bg-[#0E171D] text-[#9EB3BF] hover:border-[#3A5362] hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Track Filter Bar */}
          <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => onSelectTrack("all")}
              className={`shrink-0 rounded-full px-3 py-1 text-[11.5px] font-extrabold transition ${
                selectedTrack === "all"
                  ? "bg-white text-[#0E171D]"
                  : "bg-[#0E171D]/80 text-[#9EB3BF] hover:text-white"
              }`}
            >
              All 13 Tracks
            </button>
            {tracks.map((t) => (
              <button
                key={t.slug}
                type="button"
                onClick={() => onSelectTrack(t.slug)}
                className={`shrink-0 rounded-full px-3 py-1 text-[11.5px] font-extrabold transition ${
                  selectedTrack === t.slug
                    ? "text-[#0B1C04]"
                    : "bg-[#0E171D]/80 text-[#9EB3BF] hover:text-white"
                }`}
                style={selectedTrack === t.slug ? { backgroundColor: t.color } : undefined}
              >
                {t.emoji} {t.name}
              </button>
            ))}
          </div>
        </div>

        {/* Loading Skeleton */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4, 5].map((n) => (
              <div
                key={n}
                className="h-20 animate-pulse rounded-2xl border-2 border-[#20323C] bg-[#131F24]"
              />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="rounded-3xl border-2 border-dashed border-[#2A3E49] bg-[#131F24] p-10 text-center">
            <Trophy className="mx-auto size-10 text-[#FFC800]" />
            <p className="mt-3 font-display text-[20px] font-bold text-white">
              No projects in this filter yet
            </p>
            <p className="mt-1 text-[13px] font-semibold text-[#9EB3BF]">
              Scroll the AI Judge FYP and cast human ratings to populate this board!
            </p>
          </div>
        ) : (
          <>
            {/* Top-3 Duolingo Crown Podium */}
            {podium.length > 0 && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {podium.map((entry, idx) => {
                  const t = trackBySlug.get(entry.project.primaryTrack);
                  const medalColors = [
                    { border: "border-[#FFC800]", badge: "bg-[#FFC800] text-[#291E00]", crown: "🥇 #1" },
                    { border: "border-[#C0D1DC]", badge: "bg-[#C0D1DC] text-[#0E171D]", crown: "🥈 #2" },
                    { border: "border-[#FF9600]", badge: "bg-[#FF9600] text-[#291300]", crown: "🥉 #3" },
                  ][idx];
                  const aiScore = entry.project.aiJudgement?.overallScore ?? entry.project.aiScore ?? 0;

                  return (
                    <button
                      key={entry.project.id}
                      type="button"
                      onClick={() => onJumpToProject(entry.project)}
                      className={`group flex flex-col justify-between rounded-3xl border-2 border-b-[5px] ${medalColors.border} bg-[#131F24] p-4 text-left transition hover:-translate-y-0.5 hover:bg-[#182830] active:translate-y-0.5`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className={`rounded-xl px-2.5 py-0.5 text-[12px] font-black ${medalColors.badge}`}>
                            {medalColors.crown}
                          </span>
                          <span
                            className="font-display text-[22px] font-bold tabular-nums"
                            style={{ color: scoreColor(aiScore) }}
                          >
                            {Math.round(aiScore)}
                            <span className="text-[11px] text-[#6F8795]">/100</span>
                          </span>
                        </div>

                        <h3 className="mt-3 line-clamp-1 font-display text-[19px] font-bold text-white group-hover:text-[#58CC02]">
                          {entry.project.name}
                        </h3>
                        <p className="mt-1 line-clamp-2 text-[12px] font-semibold text-[#9EB3BF]">
                          {entry.project.aiJudgement?.headline || entry.project.description}
                        </p>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#20323C] pt-3 text-[11px] font-extrabold">
                        <span className="text-[#9EB3BF]">
                          {t ? `${t.emoji} ${t.name}` : entry.project.primaryTrack}
                        </span>
                        <span className="inline-flex items-center gap-2">
                          <span className="text-[#58CC02]">✓ {entry.project.humanCorrectCount}</span>
                          <span className="text-[#FF4B4B]">✗ {entry.project.humanIncorrectCount}</span>
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Ranked List Rows */}
            <div className="space-y-2.5">
              {rest.map((entry) => {
                const p = entry.project;
                const t = trackBySlug.get(p.primaryTrack);
                const aiScore = p.aiJudgement?.overallScore ?? p.aiScore ?? 0;

                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onJumpToProject(p)}
                    className="group flex w-full items-center gap-3.5 rounded-2xl border-2 border-[#20323C] bg-[#131F24] p-3.5 text-left transition hover:border-[#58CC02]/70 hover:bg-[#182730]"
                  >
                    {/* Rank Number */}
                    <span className="w-8 shrink-0 text-center font-display text-[18px] font-bold tabular-nums text-[#9EB3BF]">
                      #{entry.rank}
                    </span>

                    {/* Avatar */}
                    <div
                      className="flex size-11 shrink-0 items-center justify-center rounded-2xl font-display text-[15px] font-bold text-white"
                      style={{
                        background: `linear-gradient(135deg, ${t?.color || "#58CC02"}, #131F24)`,
                      }}
                    >
                      {initialsOf(p.name)}
                    </div>

                    {/* Info */}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-display text-[16px] font-bold text-white group-hover:text-[#58CC02]">
                          {p.name}
                        </span>
                        {t && (
                          <span className="rounded-full bg-[#1E2E36] px-2 py-0.5 text-[10px] font-extrabold text-[#B8CBD5]">
                            {t.emoji} {t.name}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-[12px] font-semibold text-[#9EB3BF]">
                        {p.aiJudgement?.headline || p.description}
                      </p>
                    </div>

                    {/* Metrics */}
                    <div className="hidden shrink-0 items-center gap-3 text-[12px] font-extrabold sm:flex">
                      <span className="inline-flex items-center gap-1 text-[#58CC02]" title="AI Correct votes">
                        <Check className="size-3.5" strokeWidth={3} />
                        {formatCompact(p.humanCorrectCount)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[#FF4B4B]" title="AI Wrong votes">
                        <X className="size-3.5" strokeWidth={3} />
                        {formatCompact(p.humanIncorrectCount)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[#1CB0F6]" title="Comments">
                        <MessageCircle className="size-3.5" />
                        {formatCompact(p.commentsCount)}
                      </span>
                    </div>

                    {/* AI Score Badge + Open in FYP */}
                    <div className="flex shrink-0 items-center gap-2">
                      <div className="text-right">
                        <div
                          className="font-display text-[19px] font-bold leading-none tabular-nums"
                          style={{ color: scoreColor(aiScore) }}
                        >
                          {Math.round(aiScore)}
                        </div>
                        <div className="mt-0.5 flex items-center justify-end gap-0.5 text-[9.5px] font-extrabold uppercase text-[#6F8795]">
                          {sort === "disputed" ? (
                            <>
                              <Flame className="size-2.5 text-[#FF4B4B]" /> {Math.round(entry.disputeRate)}%
                            </>
                          ) : (
                            <>
                              <Sparkles className="size-2.5 text-[#FFC800]" /> AI
                            </>
                          )}
                        </div>
                      </div>
                      <span className="flex size-9 items-center justify-center rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] text-[#58CC02] transition group-hover:border-[#58CC02] group-hover:bg-[#58CC02] group-hover:text-[#0B1C04]">
                        <Play className="size-4 fill-current" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
