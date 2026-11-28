"use client";

import React from "react";
import { ChevronRight, Github, Globe } from "lucide-react";
import type { Project, TrackMeta } from "@/lib/types";
import { builderHandle, scoreColor } from "@/lib/format";
import { NearstarterMascot } from "./BrandLogo";
import { ActionRail } from "./ActionRail";
import { XMediaPlayer, hasPlayableMedia } from "./XMediaPlayer";
import { sendEngagement } from "@/lib/api";

interface ProjectReelCardProps {
  project: Project;
  track: TrackMeta;
  isActive: boolean;
  isNearActive: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onVote: (project: Project, verdict: "correct" | "incorrect") => void;
  onOpenComments: (project: Project) => void;
  onOpenRubric: (project: Project) => void;
  onShare: (project: Project) => void;
  voting?: boolean;
  rankBadge?: string;
  xpPop?: { key: number; label: string } | null;
}

/**
 * Clean, distraction-free full-bleed TikTok Reel Card.
 * Video fills 100% of the mobile viewport and desktop vertical frame with minimal floating overlays.
 */
export function ProjectReelCard({
  project,
  track,
  isActive,
  isNearActive,
  muted,
  onToggleMute,
  onVote,
  onOpenComments,
  onOpenRubric,
  onShare,
  voting = false,
  rankBadge,
  xpPop = null,
}: ProjectReelCardProps) {
  const playable = hasPlayableMedia(project);
  const judgement = project.aiJudgement;
  const aiScore = judgement?.overallScore ?? project.aiScore ?? null;
  const ringColor = aiScore !== null ? scoreColor(aiScore) : "#1CB0F6";

  const totalVotes = project.humanCorrectCount + project.humanIncorrectCount;
  const agreePct =
    totalVotes > 0 ? Math.round((project.humanCorrectCount / totalVotes) * 100) : null;

  return (
    <div className="relative flex h-full w-full items-center justify-center md:gap-4">
      {/* Main Full-Bleed TikTok Reel Stage Frame */}
      <article className="relative h-full w-full overflow-hidden bg-[#060B0E] md:h-[calc(100dvh-28px)] md:max-h-[850px] md:w-full md:max-w-[468px] md:rounded-[28px] md:border-2 md:border-[#2A3E49] md:shadow-[0_24px_70px_-20px_rgba(0,0,0,0.75)]">
        {/* Floating XP burst on vote */}
        {xpPop && (
          <div
            key={xpPop.key}
            className="animate-xp-pop pointer-events-none absolute left-1/2 top-1/2 z-40 -translate-x-1/2 rounded-full border-2 border-[#D9A500] bg-[#FFC800] px-4 py-1.5 font-display text-[16px] font-bold text-[#291E00] shadow-xl"
          >
            {xpPop.label}
          </div>
        )}

        {/* 100% FULL-BLEED MEDIA LAYER */}
        <div className="absolute inset-0">
          {playable ? (
            <XMediaPlayer
              project={project}
              isActive={isActive}
              isNearActive={isNearActive}
              muted={muted}
              onToggleMute={onToggleMute}
              onVideoEngage={() =>
                sendEngagement({
                  projectId: project.id,
                  eventType: "open_demo",
                  trackSlug: project.primaryTrack,
                })
              }
            />
          ) : (
            /* Clean Fallback Card for projects without X/YouTube video */
            <div
              className="flex h-full w-full flex-col items-center justify-center px-5 pb-28 pt-14 text-center"
              style={{
                backgroundImage: `radial-gradient(circle at 25% 20%, ${track.color}30, transparent 55%), linear-gradient(180deg, #131F24 0%, #091015 100%)`,
              }}
            >
              {project.screenshotUrls && project.screenshotUrls.length > 0 ? (
                <img
                  src={project.screenshotUrls[0]}
                  alt={project.name}
                  className="mb-4 max-h-52 w-full rounded-2xl border-2 border-[#2A3E49] object-cover shadow-xl"
                />
              ) : (
                <NearstarterMascot size={64} mood="happy" className="mb-4" />
              )}
              <p className="line-clamp-4 max-w-sm text-[14px] font-semibold leading-relaxed text-[#D0E0E9]">
                {project.description || project.pitch}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {project.repoUrl && (
                  <a
                    href={project.repoUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-black/50 px-3 py-1.5 text-[12px] font-extrabold text-white hover:border-[#1CB0F6]"
                  >
                    <Github className="size-3.5" /> Repo
                  </a>
                )}
                {project.demoUrl && (
                  <a
                    href={project.demoUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-black/50 px-3 py-1.5 text-[12px] font-extrabold text-white hover:border-[#FFC800]"
                  >
                    <Globe className="size-3.5" /> Demo
                  </a>
                )}
              </div>
            </div>
          )}
        </div>

        {/* MINIMAL TIKTOK-EXACT BOTTOM-LEFT FLOATING OVERLAY (never squeezes the video!) */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-3.5 pb-3.5 pt-10 pr-[60px] md:px-5 md:pb-5 md:pr-5">
          {/* 1-Line Clickable AI Judge Verdict Pill */}
          <button
            type="button"
            onClick={() => {
              sendEngagement({
                projectId: project.id,
                eventType: "deep_inspect",
                trackSlug: project.primaryTrack,
              });
              onOpenRubric(project);
            }}
            className="pointer-events-auto mb-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/20 bg-black/55 py-0.5 pl-1 pr-2 text-left backdrop-blur-md transition hover:border-[#58CC02]"
          >
            {rankBadge && (
              <span className="rounded-full bg-[#FFC800] px-1.5 py-0.5 font-display text-[10px] font-bold text-[#291E00] tabular-nums">
                {rankBadge}
              </span>
            )}
            <span
              className="flex h-5 min-w-[24px] items-center justify-center rounded-full px-1.5 font-display text-[10.5px] font-bold text-[#0B1C04] tabular-nums"
              style={{ backgroundColor: ringColor }}
            >
              {aiScore !== null ? Math.round(aiScore) : "AI"}
            </span>
            <span className="truncate text-[11px] font-extrabold text-white">
              {judgement?.verdictTier
                ? `${judgement.verdictTier}${agreePct !== null ? ` · ${agreePct}% agree` : ""}`
                : "Inspect AI Score"}
            </span>
            <ChevronRight className="size-3 shrink-0 text-white/75" />
          </button>

          {/* Builder Handle + Track Tag */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
            <span className="font-extrabold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
              {builderHandle(project.team)}
            </span>
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wide text-[#0B1C04]"
              style={{ backgroundColor: track.color }}
            >
              {track.emoji} {track.name}
            </span>
          </div>

          {/* Project Title + 1-Line Pitch (tappable for full overview & rubric) */}
          <button
            type="button"
            onClick={() => onOpenRubric(project)}
            className="pointer-events-auto mt-0.5 block w-full text-left focus:outline-none"
          >
            <h2 className="line-clamp-1 font-display text-[17px] font-bold leading-tight tracking-[-0.01em] text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] sm:text-[19px]">
              {project.name}
            </h2>
            <p className="mt-0.5 line-clamp-1 text-[12px] font-semibold text-white/85 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
              {judgement?.headline || project.description || project.pitch}
            </p>
          </button>
        </div>

        {/* MOBILE ONLY: Exact TikTok Right-Edge Floating ActionRail */}
        <div className="pointer-events-auto absolute bottom-3.5 right-2 z-30 md:hidden">
          <ActionRail
            project={project}
            track={track}
            mobile
            voting={voting}
            onVote={(v) => onVote(project, v)}
            onOpenComments={() => onOpenComments(project)}
            onOpenRubric={() => onOpenRubric(project)}
            onShare={() => onShare(project)}
          />
        </div>
      </article>

      {/* DESKTOP / TABLET: Exact TikTok Web Right-Adjacent ActionRail */}
      <div className="hidden h-[calc(100dvh-28px)] max-h-[850px] flex-col justify-end pb-5 md:flex">
        <ActionRail
          project={project}
          track={track}
          voting={voting}
          onVote={(v) => onVote(project, v)}
          onOpenComments={() => onOpenComments(project)}
          onOpenRubric={() => onOpenRubric(project)}
          onShare={() => onShare(project)}
        />
      </div>
    </div>
  );
}
