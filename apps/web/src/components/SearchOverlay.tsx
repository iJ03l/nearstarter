"use client";

import React, { useEffect, useState } from "react";
import { Search, X, Play } from "lucide-react";
import type { Project, TrackMeta } from "@/lib/types";
import { searchProjects } from "@/lib/api";
import { initialsOf, scoreColor } from "@/lib/format";
import { TrackBadges } from "./TrackBadges";

interface SearchOverlayProps {
  tracks: TrackMeta[];
  onClose: () => void;
  onSelectProject: (project: Project) => void;
}

export function SearchOverlay({ tracks, onClose, onSelectProject }: SearchOverlayProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Project[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  const trackMap = React.useMemo(() => {
    const m = new Map<string, TrackMeta>();
    for (const t of tracks) m.set(t.slug, t);
    return m;
  }, [tracks]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true);
      void searchProjects(query)
        .then((res) => {
          setResults(res.items);
          setTotal(res.total);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 180);
    return () => clearTimeout(timer);
  }, [query]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 p-4 pt-12 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80dvh] w-full max-w-[620px] flex-col overflow-hidden rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] shadow-2xl overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-2.5 border-b-2 border-[#20323C] px-4 py-3">
          <Search className="size-5 shrink-0 text-[#58CC02]" strokeWidth={2.6} />
          <input
            autoFocus
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search ships, $TOKENS, builders..."
            className="min-w-0 flex-1 bg-transparent text-[15px] font-bold text-white placeholder:text-[#6F8795] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="flex size-9 items-center justify-center rounded-xl bg-[#1A2A32] text-[#9EB3BF] hover:text-white"
            aria-label="Close search"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Status Bar */}
        <div className="border-b border-[#20323C] bg-[#0E171D] px-4 py-2 text-[11.5px] font-extrabold text-[#9EB3BF]">
          {loading ? "Searching..." : `${total.toLocaleString()} projects`}
        </div>

        {/* Results */}
        <div className="no-scrollbar flex-1 space-y-2 overflow-y-auto p-3">
          {results.map((p, idx) => {
            const t = trackMap.get(p.primaryTrack);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  onSelectProject(p);
                  onClose();
                }}
                className="group relative flex w-full items-center gap-3 rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3 text-left transition hover:z-20 hover:border-[#58CC02]"
              >
                <div
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl font-display text-[13px] font-bold text-white"
                  style={{ background: `linear-gradient(135deg, ${t?.color || "#58CC02"}, #131F24)` }}
                >
                  {initialsOf(p.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="truncate font-display text-[15px] font-bold text-white group-hover:text-[#58CC02]">
                      {p.name}
                    </span>
                    {p.tokenSymbol && (
                      <span className="rounded-full border border-[#FFC800]/45 bg-[#FFC800]/15 px-2 py-0.5 text-[10px] font-black text-[#FFC800]">
                        ${p.tokenSymbol}
                      </span>
                    )}
                    {t && (
                      <TrackBadges
                        primaryTrack={p.primaryTrack}
                        tracks={p.tracks}
                        trackBySlug={trackMap}
                        fallbackTrack={t}
                        variant="compact"
                        popoverPlacement={idx === 0 ? "bottom" : "top"}
                        alignPopover="left"
                        nestedInButton
                      />
                    )}
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-[12px] font-semibold text-[#9EB3BF]">
                    {p.description || p.pitch}
                  </p>
                </div>
                {p.aiScore != null && (
                  <span
                    className="font-display text-[17px] font-bold tabular-nums"
                    style={{ color: scoreColor(p.aiScore) }}
                  >
                    {Math.round(p.aiScore)}
                  </span>
                )}
                <Play className="size-4 shrink-0 text-[#58CC02]" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
