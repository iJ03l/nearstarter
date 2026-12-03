"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, X, MessageCircle, Share2, ArrowUp, ArrowDown } from "lucide-react";
import type { Project, TrackMeta } from "@/lib/types";
import { formatCompact, initialsOf, scoreColor } from "@/lib/format";

interface ActionRailProps {
  project: Project;
  track: TrackMeta;
  onVote: (verdict: "correct" | "incorrect", direction?: "higher" | "lower") => void;
  onOpenComments: () => void;
  onOpenRubric: () => void;
  onShare: () => void;
  voting?: boolean;
  mobile?: boolean;
}

/**
 * Clean, uncluttered TikTok right-side vertical action column styled with Duolingo's tactile palette.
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
  const dir = project.userVerdictDirection || "";
  const aiScore = project.aiJudgement?.overallScore ?? project.aiScore ?? null;
  const [showDirPicker, setShowDirPicker] = useState(false);
  const wrongWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setShowDirPicker(false);
  }, [project.id]);

  useEffect(() => {
    if (!showDirPicker) return;
    const onDown = (e: PointerEvent) => {
      if (wrongWrapRef.current && !wrongWrapRef.current.contains(e.target as Node)) {
        setShowDirPicker(false);
      }
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [showDirPicker]);
  const ringColor = aiScore !== null ? scoreColor(aiScore) : "#1CB0F6";

  const btnSize = mobile ? "size-10" : "size-12";
  const iconSize = mobile ? "size-[18px]" : "size-6";

  return (
    <div
      className={`flex flex-col items-center ${mobile ? "gap-2" : "gap-3.5"} select-none`}
      aria-label="Project actions"
    >
      {/* 1. Project Avatar + Track Badge (opens project & rubric details) */}
      <button
        type="button"
        onClick={onOpenRubric}
        title={`${project.name}: Inspect AI Judge`}
        className="group relative mb-0.5 flex flex-col items-center focus:outline-none"
      >
        <div
          className={`${mobile ? "size-10" : "size-12"} relative overflow-hidden rounded-full border-2 border-white/90 bg-[#1A2A32] shadow-lg transition-transform group-hover:scale-105`}
        >
          {project.logoUrl ? (
            <img src={project.logoUrl} alt={project.name} className="size-full object-cover" />
          ) : (
            <div
              className="flex size-full items-center justify-center font-display text-[14px] font-bold text-white"
              style={{ background: `linear-gradient(135deg, ${track.color}, #131F24)` }}
            >
              {initialsOf(project.name)}
            </div>
          )}
        </div>
        <span
          className="-mt-2 flex size-4 items-center justify-center rounded-full border border-[#0E171D] text-[9px] shadow sm:size-5 sm:border-2 sm:text-[10px]"
          style={{ backgroundColor: track.color }}
        >
          {track.emoji}
        </span>
      </button>

      {/* 2. Human Rating: AI Judge is RIGHT (Duolingo Feather Green) */}
      <div className="flex flex-col items-center gap-0.5">
        <button
          type="button"
          disabled={voting}
          onClick={() => { setShowDirPicker(false); onVote("correct"); }}
          aria-pressed={isCorrect}
          aria-label="Rate AI Judge Right"
          className={`${btnSize} flex items-center justify-center rounded-full border-2 border-b-4 backdrop-blur-md transition-all active:translate-y-[2px] active:border-b-2 ${
            isCorrect
              ? "scale-105 border-[#46A302] bg-[#58CC02] text-[#0B1C04] shadow-[0_0_18px_rgba(88,204,2,0.55)]"
              : "border-white/20 bg-black/55 text-white hover:border-[#58CC02] hover:text-[#58CC02]"
          }`}
        >
          <Check className={iconSize} strokeWidth={3.2} />
        </button>
        <span
          className={`text-[11px] font-extrabold tabular-nums drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] ${
            isCorrect ? "text-[#58CC02]" : "text-white"
          }`}
        >
          {formatCompact(project.humanCorrectCount)}
        </span>
      </div>

      {/* 3. Human Rating: AI Judge is WRONG + Directional Signal (Underrated ↑ vs Overrated ↓) */}
      <div ref={wrongWrapRef} className="relative flex flex-col items-center gap-0.5">
        <button
          type="button"
          disabled={voting}
          onClick={() => {
            if (isWrong && showDirPicker) {
              setShowDirPicker(false);
              return;
            }
            onVote("incorrect", dir === "higher" || dir === "lower" ? dir : undefined);
            setShowDirPicker(true);
          }}
          aria-pressed={isWrong}
          aria-expanded={showDirPicker}
          aria-label="Rate AI Judge Wrong"
          className={`${btnSize} relative flex items-center justify-center rounded-full border-2 border-b-4 backdrop-blur-md transition-all active:translate-y-[2px] active:border-b-2 ${
            isWrong
              ? "scale-105 border-[#EA2B2B] bg-[#FF4B4B] text-white shadow-[0_0_18px_rgba(255,75,75,0.55)]"
              : "border-white/20 bg-black/55 text-white hover:border-[#FF4B4B] hover:text-[#FF4B4B]"
          }`}
        >
          <X className={iconSize} strokeWidth={3.2} />
          {isWrong && dir && (
            <span
              className={`absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full border border-[#0E171D] text-[9px] font-black shadow ${
                dir === "higher" ? "bg-[#1CB0F6] text-[#062130]" : "bg-[#FFC800] text-[#291E00]"
              }`}
              title={dir === "higher" ? "Deserves Higher" : "Deserves Lower"}
            >
              {dir === "higher" ? "↑" : "↓"}
            </span>
          )}
        </button>
        <span
          className={`text-[11px] font-extrabold tabular-nums drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] ${
            isWrong ? "text-[#FF4B4B]" : "text-white"
          }`}
        >
          {formatCompact(project.humanIncorrectCount)}
        </span>

        {showDirPicker && (
          <>
            <div
              className="fixed inset-0 z-30 md:hidden"
              onClick={() => setShowDirPicker(false)}
              aria-hidden="true"
            />
            <div
              role="dialog"
              aria-label="Which way was AI wrong?"
              className="absolute right-full top-1/2 z-50 mr-2.5 w-[196px] -translate-y-1/2 rounded-2xl border-2 border-[#2A3E49] bg-[#131F24]/95 p-2.5 shadow-2xl backdrop-blur-md sm:w-[212px]"
            >
              <p className="mb-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                {aiScore !== null ? `AI ${Math.round(aiScore)}: pick direction` : "Pick direction"}
              </p>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  disabled={voting}
                  onClick={() => {
                    onVote("incorrect", "higher");
                    setShowDirPicker(false);
                  }}
                  className={`flex min-h-[44px] items-center justify-between rounded-xl border-2 px-2.5 py-2 text-left transition ${
                    dir === "higher"
                      ? "border-[#1CB0F6] bg-[#1CB0F6]/20 text-white"
                      : "border-[#2A3E49] bg-[#0E171D] text-[#DCE8EE] hover:border-[#1CB0F6]"
                  }`}
                >
                  <div>
                    <p className="text-[12px] font-black text-[#7AD9FF]">Underrated</p>
                    <p className="text-[10px] font-semibold text-[#9EB3BF]">Higher score</p>
                  </div>
                  <ArrowUp className="size-4 shrink-0 text-[#1CB0F6]" strokeWidth={3} />
                </button>
                <button
                  type="button"
                  disabled={voting}
                  onClick={() => {
                    onVote("incorrect", "lower");
                    setShowDirPicker(false);
                  }}
                  className={`flex min-h-[44px] items-center justify-between rounded-xl border-2 px-2.5 py-2 text-left transition ${
                    dir === "lower"
                      ? "border-[#FF4B4B] bg-[#FF4B4B]/20 text-white"
                      : "border-[#2A3E49] bg-[#0E171D] text-[#DCE8EE] hover:border-[#FF4B4B]"
                  }`}
                >
                  <div>
                    <p className="text-[12px] font-black text-[#FF8080]">Overrated</p>
                    <p className="text-[10px] font-semibold text-[#9EB3BF]">Lower score</p>
                  </div>
                  <ArrowDown className="size-4 shrink-0 text-[#FF4B4B]" strokeWidth={3} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* 4. Messages & Thread */}
      <div className="flex flex-col items-center gap-0.5">
        <button
          type="button"
          onClick={onOpenComments}
          aria-label="Open project messages"
          className={`${btnSize} flex items-center justify-center rounded-full border-2 border-b-4 border-white/20 bg-black/55 text-white backdrop-blur-md transition-all hover:border-[#1CB0F6] hover:text-[#1CB0F6] active:translate-y-[2px] active:border-b-2`}
        >
          <MessageCircle className={iconSize} strokeWidth={2.5} />
        </button>
        <span className="text-[11px] font-extrabold tabular-nums text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
          {formatCompact(project.commentsCount)}
        </span>
      </div>

      {/* 5. Circular AI Judge Score Badge -> Opens Full Loops.house Rubric & Project Info */}
      <div className="flex flex-col items-center gap-0.5">
        <button
          type="button"
          onClick={onOpenRubric}
          aria-label="Inspect Loops.house AI Judge Rubric"
          className={`${btnSize} flex flex-col items-center justify-center rounded-full border-2 border-b-4 bg-black/65 font-display leading-none backdrop-blur-md transition-all hover:scale-105 active:translate-y-[2px] active:border-b-2`}
          style={{ borderColor: ringColor, color: ringColor }}
        >
          <span className={`${mobile ? "text-[14px]" : "text-[16px]"} font-bold tabular-nums`}>
            {aiScore !== null ? Math.round(aiScore) : "AI"}
          </span>
        </button>
        <span
          className="text-[9.5px] font-extrabold uppercase tracking-wider drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] sm:text-[10px]"
          style={{ color: ringColor }}
        >
          Judge
        </span>
      </div>

      {/* 6. Share Deep Link */}
      <div className="flex flex-col items-center gap-0.5">
        <button
          type="button"
          onClick={onShare}
          aria-label="Share project"
          className={`${btnSize} flex items-center justify-center rounded-full border-2 border-b-4 border-white/20 bg-black/55 text-white backdrop-blur-md transition-all hover:border-[#FFC800] hover:text-[#FFC800] active:translate-y-[2px] active:border-b-2`}
        >
          <Share2 className={mobile ? "size-4.5" : "size-5"} strokeWidth={2.5} />
        </button>
        <span className="text-[11px] font-extrabold tabular-nums text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
          {formatCompact(project.sharesCount)}
        </span>
      </div>
    </div>
  );
}
