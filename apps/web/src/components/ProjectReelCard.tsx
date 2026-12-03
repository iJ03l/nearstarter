"use client";

import React from "react";
import { CheckCircle2, ChevronRight, Coins, Flame, Github, Globe, Loader2, Plus, Rocket, Zap } from "lucide-react";
import type { Project, TrackMeta } from "@/lib/types";
import { builderHandle, scoreColor } from "@/lib/format";
import { NearstarterMascot } from "./BrandLogo";
import { ActionRail } from "./ActionRail";
import { XMediaPlayer, hasPlayableMedia } from "./XMediaPlayer";
import { TrackBadges } from "./TrackBadges";
import { sendEngagement } from "@/lib/api";

interface ProjectReelCardProps {
  project: Project;
  track: TrackMeta;
  trackBySlug: Map<string, TrackMeta>;
  isActive: boolean;
  isNearActive: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onVote: (project: Project, verdict: "correct" | "incorrect", direction?: "higher" | "lower") => void;
  onOpenComments: (project: Project) => void;
  onOpenRubric: (project: Project) => void;
  onShare: (project: Project) => void;
  onSelectTrack?: (slug: string) => void;
  onClaimProject?: (project: Project) => void;
  onOpenToken?: (project: Project) => void;
  onQuickBack?: (project: Project) => void;
  onLaunchToken?: (project: Project) => void;
  currentUserId?: string;
  voting?: boolean;
  backing?: boolean;
  rankBadge?: string;
  xpPop?: { key: number; label: string } | null;
  backBubble?: { key: number; label: string } | null;
}

/**
 * Clean, distraction-free full-bleed TikTok Reel Card.
 * Video fills 100% of the mobile viewport and desktop vertical frame with minimal floating overlays.
 */
export function ProjectReelCard({
  project,
  track,
  trackBySlug,
  isActive,
  isNearActive,
  muted,
  onToggleMute,
  onVote,
  onOpenComments,
  onOpenRubric,
  onShare,
  onSelectTrack,
  onClaimProject,
  onOpenToken,
  onQuickBack,
  onLaunchToken,
  currentUserId,
  voting = false,
  backing = false,
  rankBadge,
  xpPop = null,
  backBubble = null,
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

        {/* Live On-Reel Backer Bubble */}
        {backBubble && (
          <div
            key={backBubble.key}
            className="animate-xp-pop pointer-events-none absolute left-4 top-[110px] z-40 inline-flex items-center gap-1.5 rounded-full border-2 border-[#58CC02] bg-[#0E171D]/92 px-3.5 py-1.5 text-[12px] font-black text-[#89E219] shadow-2xl backdrop-blur-md"
          >
            <Zap className="size-3.5 fill-[#FFC800] text-[#FFC800]" />
            <span>{backBubble.label}</span>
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
          {/* 1-Line Clickable AI Judge Verdict Pill + Ship Streak + On-Video Disputed Notice */}
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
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
              className="pointer-events-auto inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/20 bg-black/55 py-0.5 pl-1 pr-2 text-left backdrop-blur-md transition hover:border-[#58CC02]"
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

            {(project.updatesCount ?? 0) > 1 && (
              <span
                title={`Builder shipped ${project.updatesCount} demo videos on Nearstarter`}
                className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-[#FF9600]/65 bg-[#FF9600]/20 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-[#FFD085] backdrop-blur-md"
              >
                <Flame className="size-3 fill-[#FF9600] text-[#FF9600]" />
                <span>{project.updatesCount} Ships</span>
              </span>
            )}

            {project.humanIncorrectCount > 0 &&
              (project.humanIncorrectCount >= 2 ||
                (totalVotes > 0 && project.humanIncorrectCount / totalVotes >= 0.35)) && (
                <button
                  type="button"
                  onClick={() => onOpenRubric(project)}
                  title={`${project.humanIncorrectCount} community member${project.humanIncorrectCount === 1 ? "" : "s"} disputed the AI Judge verdict (${project.humanTooLowCount ?? 0} say higher, ${project.humanTooHighCount ?? 0} say lower)`}
                  className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-[#FF4B4B]/70 bg-[#FF4B4B]/25 px-2 py-0.5 text-[10.5px] font-black uppercase tracking-wide text-[#FFD4D4] shadow-md backdrop-blur-md transition hover:bg-[#FF4B4B]/40"
                >
                  <span aria-hidden="true">🔥</span>
                  <span>
                    Disputed · {project.humanIncorrectCount}
                    {((project.humanTooLowCount ?? 0) > 0 || (project.humanTooHighCount ?? 0) > 0)
                      ? ` (${project.humanTooLowCount ?? 0}↑ ${project.humanTooHighCount ?? 0}↓)`
                      : ""}
                  </span>
                </button>
              )}
          </div>

          {/* Builder Handle + Track Tag + Claim Status/CTA + Token & 1-Tap Back */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
            <span className="font-extrabold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
              {project.ownerXHandle ? `@${project.ownerXHandle}` : builderHandle(project.team)}
            </span>
            <TrackBadges
              primaryTrack={project.primaryTrack}
              tracks={project.tracks}
              trackBySlug={trackBySlug}
              fallbackTrack={track}
              variant="overlay"
              popoverPlacement="top"
              alignPopover="left"
              onSelectTrack={onSelectTrack}
            />
            {project.eventSlug === "near-projects" ? (
              project.eventName === "OUTSIDE NEAR" ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#1CB0F6]/50 bg-[#1CB0F6]/20 px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wide text-[#7AD9FF] backdrop-blur-md">
                  <Globe className="size-2.5" /> Outside NEAR
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#00EC97]/50 bg-[#00EC97]/20 px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wide text-[#00EC97] backdrop-blur-md">
                  <Rocket className="size-2.5" />
                  {project.parentProjectSlug ? "Claimed Update" : "NEAR Project"}
                </span>
              )
            ) : project.ownerXHandle ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#58CC02]/45 bg-[#58CC02]/20 px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wide text-[#89E219] backdrop-blur-md">
                <CheckCircle2 className="size-2.5" /> Claimed
              </span>
            ) : onClaimProject ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClaimProject(project);
                }}
                className="pointer-events-auto inline-flex min-h-[28px] items-center gap-1 rounded-full border border-white/25 bg-black/55 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-[#00EC97] backdrop-blur-md transition hover:border-[#00EC97] hover:bg-[#00EC97]/20"
              >
                <Rocket className="size-2.5" /> Claim
              </button>
            ) : null}
            {project.tokenAccount && onOpenToken && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenToken(project);
                }}
                className="pointer-events-auto inline-flex min-h-[28px] items-center gap-1 rounded-full border border-[#FFC800]/65 bg-[#FFC800]/20 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-[#FFD94A] shadow backdrop-blur-md transition hover:bg-[#FFC800] hover:text-[#291E00]"
              >
                <Coins className="size-2.5" /> $
                {project.tokenSymbol || project.tokenAccount.split(".")[0].toUpperCase()}
              </button>
            )}
            {project.tokenAccount && project.tokenPoolId && onQuickBack && (
              <button
                type="button"
                disabled={backing}
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickBack(project);
                }}
                title="Instant 0.1 NEAR buy"
                className="pointer-events-auto inline-flex min-h-[28px] items-center gap-1 rounded-full border border-[#58CC02]/75 bg-[#58CC02]/25 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-[#9EFF4A] shadow backdrop-blur-md transition hover:bg-[#58CC02] hover:text-[#0B1C04] disabled:opacity-55"
              >
                {backing ? (
                  <Loader2 className="size-2.5 animate-spin" />
                ) : (
                  <Zap className="size-2.5 fill-current" />
                )}
                <span>{backing ? "Buying..." : "Back 0.1 Ⓝ"}</span>
              </button>
            )}
            {onClaimProject &&
              currentUserId &&
              project.ownerUserId &&
              project.ownerUserId.toLowerCase() === currentUserId.toLowerCase() && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onClaimProject(project);
                    }}
                    className="pointer-events-auto inline-flex min-h-[28px] items-center gap-1 rounded-full border border-[#00EC97]/60 bg-[#00EC97]/20 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-white backdrop-blur-md transition hover:bg-[#00EC97] hover:text-[#062218]"
                  >
                    <Plus className="size-2.5" strokeWidth={3} /> Video
                  </button>
                  {!project.tokenAccount && onLaunchToken && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onLaunchToken(project);
                      }}
                      className="pointer-events-auto inline-flex min-h-[28px] items-center gap-1 rounded-full border border-[#FFC800]/60 bg-[#FFC800]/20 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-[#FFD94A] backdrop-blur-md transition hover:bg-[#FFC800] hover:text-[#291E00]"
                    >
                      <Coins className="size-2.5" /> Token
                    </button>
                  )}
                </>
              )}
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
            onVote={(v, dir) => onVote(project, v, dir)}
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
          onVote={(v, dir) => onVote(project, v, dir)}
          onOpenComments={() => onOpenComments(project)}
          onOpenRubric={() => onOpenRubric(project)}
          onShare={() => onShare(project)}
        />
      </div>
    </div>
  );
}
