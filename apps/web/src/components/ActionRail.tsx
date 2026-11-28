"use client";

import React from "react";
import {
  Check,
  X,
  MessageCircle,
  Scale,
  Share2,
  ExternalLink,
} from "lucide-react";
import type { Project, TrackMeta } from "@/lib/types";
import { formatCompact, initialsOf } from "@/lib/format";

interface ActionRailProps {
  project: Project;
  track: TrackMeta;
  onVote: (verdict: "correct" | "incorrect") => void;
  onOpenComments: () => void;
  onOpenRubric: () => void;
  onShare: () => void;
  voting?: boolean;
  mobile?: boolean;
}

/**
 * Exact TikTok right-side vertical action column styled with Duolingo's tactile 3D button palette.
 */
export function ActionRail({
  project,
  track,
  onVote,
  onOpenComments,
  onOpenRubric,
  onShare,
  voting = false,
  mobile = false,
}: ActionRailProps) {
  const isCorrect = project.userVerdict === "correct";
  const isWrong = project.userVerdict === "incorrect";
  const btnSize = mobile ? "size-11" : "size-12";
  const iconSize = mobile ? "size-5" : "size-6";

  return (
    <div
      className={`flex flex-col items-center ${mobile ? "gap-3.5" : "gap-4"} select-none`}
      aria-label="Project actions"
    >
      {/* 1. Project / Builder Avatar (classic TikTok top circle + track pill badge) */}
      <button
        type="button"
        onClick={onOpenRubric}
        title={`${project.name} — Inspect AI Judge Report`}
        className="group relative mb-1 flex flex-col items-center focus:outline-none"
      >
        <div
          className={`${mobile ? "size-11" : "size-12"} relative overflow-hidden rounded-full border-2 border-white bg-[#1A2A32] shadow-lg transition-transform group-hover:scale-105`}
        >
          {project.logoUrl ? (
            <img
              src={project.logoUrl}
              alt={project.name}
              className="size-full object-cover"
            />
          ) : (
            <div
              className="flex size-full items-center justify-center font-display text-[15px] font-bold text-white"
              style={{
                background: `linear-gradient(135deg, ${track.color}, #131F24)`,
              }}
            >
              {initialsOf(project.name)}
            </div>
          )}
        </div>
        <span
          className="-mt-2.5 flex size-5 items-center justify-center rounded-full border-2 border-[#0E171D] text-[11px] shadow"
          style={{ backgroundColor: track.color }}
        >
          {track.emoji}
        </span>
      </button>

      {/* 2. Human Rating: AI Judge is CORRECT (Duolingo Feather Green) */}
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          disabled={voting}
          onClick={() => onVote("correct")}
          aria-pressed={isCorrect}
          aria-label="Rate AI Judge Correct"
          className={`${btnSize} flex items-center justify-center rounded-full border-2 border-b-4 transition-all active:translate-y-[2px] active:border-b-2 ${
            isCorrect
              ? "border-[#46A302] bg-[#58CC02] text-[#0B1C04] shadow-[0_0_20px_rgba(88,204,2,0.5)] scale-105"
              : "border-[#2A3E49] bg-[#131F24]/90 text-[#F3F8FA] hover:border-[#58CC02] hover:text-[#58CC02]"
          }`}
        >
          <Check className={iconSize} strokeWidth={3.2} />
        </button>
        <span
          className={`text-[12px] font-extrabold tabular-nums drop-shadow ${
            isCorrect ? "text-[#58CC02]" : "text-[#F3F8FA]"
          }`}
        >
          {formatCompact(project.humanCorrectCount)}
        </span>
      </div>

      {/* 3. Human Rating: AI Judge is WRONG (Duolingo Cardinal Red) */}
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          disabled={voting}
          onClick={() => onVote("incorrect")}
          aria-pressed={isWrong}
          aria-label="Rate AI Judge Wrong"
          className={`${btnSize} flex items-center justify-center rounded-full border-2 border-b-4 transition-all active:translate-y-[2px] active:border-b-2 ${
            isWrong
              ? "border-[#EA2B2B] bg-[#FF4B4B] text-white shadow-[0_0_20px_rgba(255,75,75,0.5)] scale-105"
              : "border-[#2A3E49] bg-[#131F24]/90 text-[#F3F8FA] hover:border-[#FF4B4B] hover:text-[#FF4B4B]"
          }`}
        >
          <X className={iconSize} strokeWidth={3.2} />
        </button>
        <span
          className={`text-[12px] font-extrabold tabular-nums drop-shadow ${
            isWrong ? "text-[#FF4B4B]" : "text-[#F3F8FA]"
          }`}
        >
          {formatCompact(project.humanIncorrectCount)}
        </span>
      </div>

      {/* 4. TikTok Comments Button */}
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={onOpenComments}
          aria-label="Open comments"
          className={`${btnSize} flex items-center justify-center rounded-full border-2 border-b-4 border-[#2A3E49] bg-[#131F24]/90 text-[#F3F8FA] transition-all hover:border-[#1CB0F6] hover:text-[#1CB0F6] active:translate-y-[2px] active:border-b-2`}
        >
          <MessageCircle className={iconSize} strokeWidth={2.5} />
        </button>
        <span className="text-[12px] font-extrabold tabular-nums text-[#F3F8FA] drop-shadow">
          {formatCompact(project.commentsCount)}
        </span>
      </div>

      {/* 5. Full Loops.house AI Judge Criteria Breakdown */}
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={onOpenRubric}
          aria-label="Inspect Loops.house rubric and AI evidence"
          className={`${btnSize} flex items-center justify-center rounded-full border-2 border-b-4 border-[#1899D6]/60 bg-[#131F24]/90 text-[#1CB0F6] transition-all hover:border-[#1CB0F6] hover:bg-[#1CB0F6]/15 active:translate-y-[2px] active:border-b-2`}
        >
          <Scale className={iconSize} strokeWidth={2.5} />
        </button>
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#1CB0F6] drop-shadow">
          Rubric
        </span>
      </div>

      {/* 6. Share Deep Link */}
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={onShare}
          aria-label="Share project"
          className={`${btnSize} flex items-center justify-center rounded-full border-2 border-b-4 border-[#2A3E49] bg-[#131F24]/90 text-[#F3F8FA] transition-all hover:border-[#FFC800] hover:text-[#FFC800] active:translate-y-[2px] active:border-b-2`}
        >
          <Share2 className={mobile ? "size-4.5" : "size-5"} strokeWidth={2.5} />
        </button>
        <span className="text-[12px] font-extrabold tabular-nums text-[#F3F8FA] drop-shadow">
          {formatCompact(project.sharesCount)}
        </span>
      </div>

      {/* 7. Classic TikTok Spinning Track Disc (opens loops.house source!) */}
      <a
        href={project.loopsUrl || `https://www.loops.house/explore-projects/${project.slug}`}
        target="_blank"
        rel="noreferrer"
        title="View original submission on loops.house"
        className="group relative mt-1 flex size-11 items-center justify-center rounded-full border-[3px] border-[#2A3E49] bg-gradient-to-tr from-[#0E171D] via-[#243944] to-[#0E171D] shadow-lg"
      >
        <span
          className="animate-spin-disc flex size-7 items-center justify-center rounded-full text-[13px] font-black text-[#0E171D]"
          style={{ backgroundColor: track.color }}
        >
          {track.emoji}
        </span>
        <span className="absolute -right-1 -top-1 hidden size-4 items-center justify-center rounded-full bg-[#131F24] text-white group-hover:flex">
          <ExternalLink className="size-2.5" />
        </span>
      </a>
    </div>
  );
}
