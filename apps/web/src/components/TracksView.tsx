"use client";

import React from "react";
import { Compass, Trophy, ArrowRight, ShieldCheck } from "lucide-react";
import type { TrackCriterionMeta, TrackMeta, TrackStats } from "@/lib/types";

interface TracksViewProps {
  tracks: TrackMeta[];
  stats: TrackStats[];
  grandPrizeCriteria: TrackCriterionMeta[];
  onLaunchTrack: (slug: string) => void;
}

export function TracksView({
  tracks,
  stats,
  grandPrizeCriteria,
  onLaunchTrack,
}: TracksViewProps) {
  const statsMap = React.useMemo(() => {
    const m = new Map<string, TrackStats>();
    for (const s of stats) m.set(s.slug, s);
    return m;
  }, [stats]);

  return (
    <div className="no-scrollbar h-full w-full overflow-y-auto px-4 pb-24 pt-[78px] md:px-8 md:pb-12 md:pt-16">
      <div className="mx-auto max-w-[960px] space-y-6">
        {/* Header */}
        <div className="rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] p-5 sm:p-6">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#58CC02]/15 px-3 py-1 text-[11px] font-black uppercase tracking-[0.12em] text-[#58CC02]">
            <Compass className="size-3.5" /> Official Loops.house Tracks & Criteria
          </div>
          <h1 className="mt-2 font-display text-[28px] font-bold text-white sm:text-[34px]">
            13 NEAR Hackathon Tracks · $250,000 Pool
          </h1>
          <p className="mt-1 text-[13.5px] font-semibold text-[#9EB3BF]">
            Every demo is auto-categorized from its submission and repo (Loops.house public pages do not publish track tags per project) and scored against these official NEAR Hackathon criteria.
          </p>

          {/* Grand Prize Banner */}
          <div className="mt-4 rounded-2xl border-2 border-[#FFC800]/45 bg-[#FFC800]/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-display text-[18px] font-bold text-[#FFC800]">
                <Trophy className="size-5" /> Grand Prize — $55,000 (NEAR Protocol)
              </span>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#FFE27A]">
                Auto-considered for every ship
              </span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {grandPrizeCriteria.map((c) => (
                <div
                  key={c.name}
                  className="rounded-xl border border-[#FFC800]/25 bg-[#0E171D]/80 p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-black text-white">{c.name}</span>
                    <span className="rounded-lg bg-[#FFC800] px-1.5 py-0.5 text-[10.5px] font-black text-[#291E00]">
                      {c.weight}%
                    </span>
                  </div>
                  <p className="mt-1.5 line-clamp-3 text-[11.5px] font-semibold leading-snug text-[#9EB3BF]">
                    {c.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 13 Tracks Grid */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {tracks.map((t) => {
            const st = statsMap.get(t.slug);
            return (
              <div
                key={t.slug}
                className="flex flex-col justify-between rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] p-4 transition hover:border-[#58CC02]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex size-11 items-center justify-center rounded-2xl text-[22px]"
                        style={{ backgroundColor: `${t.color}25`, border: `2px solid ${t.color}66` }}
                      >
                        {t.emoji}
                      </span>
                      <div>
                        <h3 className="font-display text-[18px] font-bold leading-tight text-white">
                          {t.name}
                        </h3>
                        <span className="text-[11px] font-extrabold text-[#9EB3BF]">
                          {st?.projectCount ?? 0} projects · $10K / $3K / $2K
                        </span>
                      </div>
                    </div>
                  </div>

                  <p className="mt-3 text-[12.5px] font-semibold leading-relaxed text-[#B8CBD5]">
                    {t.description}
                  </p>

                  {/* Criteria Weights Strip */}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {t.judgingCriteria.map((c) => (
                      <span
                        key={c.name}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0E171D] px-2 py-0.5 text-[10.5px] font-extrabold text-[#9EB3BF]"
                      >
                        <ShieldCheck className="size-3 text-[#58CC02]" />
                        {c.name} ({c.weight}%)
                      </span>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onLaunchTrack(t.slug)}
                  className="btn-duo btn-duo-slate mt-4 h-10 w-full justify-between px-4 text-[12.5px]"
                >
                  <span>Scroll {t.name} FYP</span>
                  <ArrowRight className="size-4 text-[#58CC02]" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
