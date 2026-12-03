"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import type { TrackMeta } from "@/lib/types";

const FALLBACK_CODES: Record<string, string> = {
  "unstoppable-defi": "DFI",
  "investment-thesis": "INV",
  "privacy-private-ai": "PRV",
  "autonomous-business": "BUS",
  "ai-swarms": "SWM",
  "ai-security-defense": "SEC",
  "agent-economy": "AGT",
  "real-world-money": "RWM",
  "games-real-economies": "GAM",
  "nfts-that-do-something": "NFT",
  "memecoins-with-mechanics": "MEM",
  "social-money": "SOC",
  "open-innovation": "NEW",
};

export function trackCodeOf(track: TrackMeta): string {
  return track.code || FALLBACK_CODES[track.slug] || track.shortId?.toUpperCase() || "TRK";
}

interface TrackBadgesProps {
  primaryTrack: string;
  tracks?: string[];
  trackBySlug: Map<string, TrackMeta>;
  fallbackTrack: TrackMeta;
  variant?: "overlay" | "compact" | "drawer";
  popoverPlacement?: "top" | "bottom";
  alignPopover?: "left" | "right";
  nestedInButton?: boolean;
  onSelectTrack?: (slug: string) => void;
}

/**
 * Renders the primary official track pill plus an interactive "+N" chip when a
 * project competes in multiple tracks. Hovering, focusing, or tapping "+N"
 * reveals the remaining tracks in a responsive popover.
 */
export function TrackBadges({
  primaryTrack,
  tracks,
  trackBySlug,
  fallbackTrack,
  variant = "overlay",
  popoverPlacement = "top",
  alignPopover = "left",
  nestedInButton = false,
  onSelectTrack,
}: TrackBadgesProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const popoverId = useId();

  const resolvedTracks = useMemo(() => {
    const orderedSlugs: string[] = [];
    const seen = new Set<string>();
    const addSlug = (slug?: string) => {
      const clean = slug?.trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      orderedSlugs.push(clean);
    };
    addSlug(primaryTrack);
    if (tracks) {
      for (const s of tracks) addSlug(s);
    }
    const list = orderedSlugs
      .map((slug) => trackBySlug.get(slug))
      .filter((t): t is TrackMeta => Boolean(t));
    if (list.length === 0) {
      return [trackBySlug.get(primaryTrack) ?? fallbackTrack];
    }
    return list;
  }, [primaryTrack, tracks, trackBySlug, fallbackTrack]);

  const primary = resolvedTracks[0];
  const others = resolvedTracks.slice(1);

  const cancelClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openMenu = () => {
    cancelClose();
    setOpen(true);
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
      closeTimerRef.current = null;
    }, 120);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => () => cancelClose(), []);

  const code = trackCodeOf(primary);
  const isCompact = variant === "compact";
  const isDrawer = variant === "drawer";

  const handleToggle = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
    cancelClose();
    setOpen((prev) => !prev);
  };

  const handleBadgeKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      handleToggle(e);
    }
  };

  const handleTrackPick = (e: React.SyntheticEvent, slug: string) => {
    if (!onSelectTrack) return;
    e.stopPropagation();
    e.preventDefault();
    setOpen(false);
    onSelectTrack(slug);
  };

  const pillClasses = isCompact
    ? "inline-flex max-w-full items-center gap-1 rounded-full bg-[#1A2A32] px-2 py-0.5 text-[10px] font-extrabold text-[#DCE8EE]"
    : isDrawer
      ? "inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-black uppercase tracking-wider text-[#0B1C04]"
      : "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wide text-[#0B1C04]";

  const plusClasses = isCompact
    ? "inline-flex min-h-[26px] min-w-[28px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#36505E] bg-[#131F24] px-2 py-0.5 text-[10px] font-black text-[#58CC02] transition hover:border-[#58CC02] hover:bg-[#192A32] focus:outline-none focus:ring-2 focus:ring-[#58CC02]/60"
    : "inline-flex min-h-[28px] min-w-[30px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/30 bg-[#0E171D]/90 px-2.5 py-0.5 text-[9.5px] font-black tracking-wide text-white shadow-sm backdrop-blur-md transition hover:border-[#58CC02] hover:text-[#58CC02] focus:outline-none focus:ring-2 focus:ring-[#58CC02]/70";

  const popoverPositionClasses =
    popoverPlacement === "bottom"
      ? `top-full pt-2 ${alignPopover === "right" ? "right-0" : "left-0"}`
      : `bottom-full pb-2 ${alignPopover === "right" ? "right-0" : "left-0"}`;

  const handleTriggerFocus = (e: React.FocusEvent<HTMLElement>) => {
    if (e.currentTarget.matches(":focus-visible")) {
      openMenu();
    }
  };

  return (
    <div
      ref={rootRef}
      className="pointer-events-auto relative inline-flex max-w-full flex-wrap items-center gap-1"
    >
      <span
        className={pillClasses}
        style={isCompact ? undefined : { backgroundColor: primary.color }}
        title={`${primary.name} (${code})`}
      >
        <span aria-hidden="true">{primary.emoji}</span>
        {isCompact ? (
          <>
            <span className="sm:hidden">{code}</span>
            <span className="hidden max-w-[140px] truncate sm:inline">{primary.name}</span>
          </>
        ) : (
          <span className="truncate">{primary.name}</span>
        )}
      </span>

      {others.length > 0 &&
        (nestedInButton ? (
          <span
            role="button"
            tabIndex={0}
            aria-expanded={open}
            aria-controls={open ? popoverId : undefined}
            aria-label={`Show ${others.length} other tracks`}
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") openMenu();
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") scheduleClose();
            }}
            onFocus={handleTriggerFocus}
            onClick={handleToggle}
            onKeyDown={handleBadgeKeyDown}
            className={plusClasses}
          >
            +{others.length}
          </span>
        ) : (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? popoverId : undefined}
            aria-label={`Show ${others.length} other tracks`}
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") openMenu();
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") scheduleClose();
            }}
            onFocus={handleTriggerFocus}
            onClick={handleToggle}
            className={plusClasses}
          >
            +{others.length}
          </button>
        ))}

      {open && others.length > 0 && (
        <div
          id={popoverId}
          role="region"
          aria-label="Other tracks"
          onPointerEnter={(e) => {
            if (e.pointerType === "mouse") openMenu();
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") scheduleClose();
          }}
          onClick={(e) => e.stopPropagation()}
          className={`absolute z-50 w-max min-w-[210px] max-w-[min(290px,calc(100vw-40px))] ${popoverPositionClasses}`}
        >
          <div className="rounded-2xl border-2 border-[#2F4653] bg-[#0F1B21]/98 p-2.5 shadow-[0_14px_34px_rgba(0,0,0,0.82)] backdrop-blur-xl">
            <div className="mb-1.5 flex items-center justify-between gap-2 px-1 text-[9.5px] font-black uppercase tracking-[0.12em] text-[#8FA7B3]">
              <span>Tracks</span>
              <span className="text-[#58CC02]">+{others.length}</span>
            </div>
            <div className="flex flex-col gap-1">
              {others.map((t) => {
                const tCode = trackCodeOf(t);
                const rowClasses =
                  "flex items-center justify-between gap-2 rounded-xl border border-[#22343F] bg-[#14232B] px-2.5 py-1.5 text-left transition";
                const inner = (
                  <>
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span aria-hidden="true" className="shrink-0 text-[13px] leading-none">
                        {t.emoji}
                      </span>
                      <span className="truncate text-[11.5px] font-bold text-white">
                        {t.name}
                      </span>
                    </span>
                    <span
                      className="shrink-0 rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#0B1C04]"
                      style={{ backgroundColor: t.color }}
                    >
                      {tCode}
                    </span>
                  </>
                );

                if (onSelectTrack && !nestedInButton) {
                  return (
                    <button
                      key={t.slug}
                      type="button"
                      onClick={(e) => handleTrackPick(e, t.slug)}
                      className={`${rowClasses} hover:border-[#58CC02] hover:bg-[#192C35]`}
                    >
                      {inner}
                    </button>
                  );
                }

                return (
                  <div key={t.slug} className={rowClasses}>
                    {inner}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
