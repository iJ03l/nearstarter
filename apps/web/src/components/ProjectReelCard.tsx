"use client";

import React, { useState } from "react";
import {
  Check,
  X,
  Github,
  Globe,
  ExternalLink,
  Sparkles,
  ShieldCheck,
  Database,
  Code2,
  ChevronRight,
  Users,
  Cpu,
} from "lucide-react";
import type { Project, TrackMeta } from "@/lib/types";
import {
  builderHandle,
  formatCompact,
  formatRelativeTime,
  scoreColor,
  shortHost,
} from "@/lib/format";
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
  xpPop?: { key: number; label: string } | null;
}

type CardSlide = "demo" | "verdict" | "overview" | "evidence";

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
  xpPop = null,
}: ProjectReelCardProps) {
  const playable = hasPlayableMedia(project);
  const [slide, setSlide] = useState<CardSlide>(playable ? "demo" : "verdict");
  const judgement = project.aiJudgement;
  const aiScore = judgement?.overallScore ?? project.aiScore ?? 0;
  const grandScore = judgement?.grandPrizeScore ?? 0;
  const ringColor = scoreColor(aiScore);

  const totalVotes = project.humanCorrectCount + project.humanIncorrectCount;
  const agreePct =
    totalVotes > 0 ? Math.round((project.humanCorrectCount / totalVotes) * 100) : null;

  const isCorrect = project.userVerdict === "correct";
  const isWrong = project.userVerdict === "incorrect";

  // SVG circular gauge geometry
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (Math.min(100, Math.max(0, aiScore)) / 100) * circumference;

  const slideTabs: ReadonlyArray<{ id: CardSlide; label: string }> = playable
    ? [
        { id: "demo", label: "𝕏 Demo" },
        { id: "verdict", label: "AI Verdict" },
        { id: "overview", label: "Project" },
        { id: "evidence", label: "Code Proof" },
      ]
    : [
        { id: "verdict", label: "AI Verdict" },
        { id: "overview", label: "Project" },
        { id: "evidence", label: "Code Proof" },
      ];

  const handleSlideChange = (next: CardSlide) => {
    setSlide(next);
    if (next !== "demo") {
      sendEngagement({
        projectId: project.id,
        eventType: "deep_inspect",
        trackSlug: project.primaryTrack,
      });
    }
  };

  return (
    <div className="relative flex h-full w-full items-center justify-center md:gap-4">
      {/* Main TikTok Reel Stage Frame */}
      <article
        className="reel-grid-bg relative flex h-full w-full flex-col overflow-hidden bg-[#131F24] md:h-[calc(100dvh-28px)] md:max-h-[850px] md:w-full md:max-w-[468px] md:rounded-[28px] md:border-2 md:border-[#2A3E49] md:shadow-[0_24px_70px_-20px_rgba(0,0,0,0.75)]"
        style={{
          backgroundImage: `radial-gradient(circle at 18% 12%, ${track.color}26, transparent 48%), radial-gradient(circle at 85% 84%, rgba(28,176,246,0.16), transparent 45%), linear-gradient(rgba(255,255,255,0.024) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.024) 1px, transparent 1px)`,
          backgroundSize: "100% 100%, 100% 100%, 26px 26px, 26px 26px",
        }}
      >
        {/* Floating XP burst on rating */}
        {xpPop && (
          <div
            key={xpPop.key}
            className="animate-xp-pop pointer-events-none absolute left-1/2 top-1/2 z-40 -translate-x-1/2 rounded-full border-2 border-[#D9A500] bg-[#FFC800] px-4 py-1.5 font-display text-[17px] font-bold text-[#291E00] shadow-xl"
          >
            {xpPop.label}
          </div>
        )}

        {/* Top TikTok Carousel Progress Bars + FYP/Cache Badges */}
        <div className="relative z-10 shrink-0 px-4 pt-14 md:pt-3.5">
          {/* TikTok Story/Carousel indicator bars */}
          <div className={`mb-2 grid gap-1.5 ${playable ? "grid-cols-4" : "grid-cols-3"}`}>
            {slideTabs.map((tab) => {
              const active = slide === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSlideChange(tab.id)}
                  className="group flex flex-col gap-1 text-left focus:outline-none"
                >
                  <span
                    className={`h-1 w-full rounded-full transition-all ${
                      active ? "bg-[#58CC02]" : "bg-white/20 group-hover:bg-white/35"
                    }`}
                  />
                  <span
                    className={`truncate text-[10px] font-extrabold uppercase tracking-[0.08em] transition-colors ${
                      active ? "text-[#F3F8FA]" : "text-[#9EB3BF]/75 group-hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Top Meta Pills: FYP Algorithm Reason + Cached 1-AI-Judge Badge */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex max-w-[60%] items-center gap-1.5 truncate rounded-full border border-white/15 bg-[#0E171D]/75 px-2.5 py-1 text-[11px] font-extrabold text-[#F3F8FA] backdrop-blur-md">
              <Sparkles className="size-3 shrink-0 text-[#FFC800]" />
              <span className="truncate">{project.fypReason || `${track.emoji} ${track.name}`}</span>
            </span>

            <button
              type="button"
              onClick={() => onOpenRubric(project)}
              className="inline-flex items-center gap-1 rounded-full border border-[#1CB0F6]/45 bg-[#1CB0F6]/15 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#7AD9FF] transition hover:bg-[#1CB0F6]/25"
              title="Single canonical AI Judge cached globally for everyone"
            >
              <Database className="size-3" />
              <span>{judgement?.cached ? "1 AI Judge · Cached" : "1 AI Judge · Live"}</span>
            </button>
          </div>
        </div>

        {/* Center Stage Body (leaves safe room for Mobile right ActionRail!) */}
        <div
          className={`relative z-10 flex min-h-0 flex-1 flex-col px-4 pb-2.5 pt-2 pr-[74px] md:pr-4 ${
            slide === "demo" ? "overflow-hidden" : "no-scrollbar overflow-y-auto"
          }`}
        >
          {slide === "demo" && playable && (
            <div className="flex min-h-0 flex-1 flex-col gap-2">
              {/* HERO: Playable X Video / Official X Iframe / YouTube Player */}
              <div className="min-h-0 flex-1">
                <XMediaPlayer
                  project={project}
                  isActive={isActive && slide === "demo"}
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
              </div>

              {/* Compact Pip AI Judge Verdict Pill Strip (1-tap jump to full Loops.house Rubric!) */}
              <button
                type="button"
                onClick={() => handleSlideChange("verdict")}
                className="group relative shrink-0 overflow-hidden rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D]/90 px-3 py-2 text-left backdrop-blur-md transition hover:border-[#58CC02]"
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className="flex size-10 shrink-0 flex-col items-center justify-center rounded-xl border-2 font-display leading-none"
                    style={{
                      borderColor: ringColor,
                      backgroundColor: `${ringColor}18`,
                      color: ringColor,
                    }}
                  >
                    <span className="text-[16px] font-bold tabular-nums">
                      {Math.round(aiScore)}
                    </span>
                    <span className="text-[7.5px] font-black uppercase text-[#9EB3BF]">AI</span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <NearstarterMascot
                        size={16}
                        mood={aiScore >= 75 ? "happy" : "thinking"}
                        className="shrink-0"
                      />
                      <span
                        className="rounded-md px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-wider text-[#0B1C04]"
                        style={{ backgroundColor: ringColor }}
                      >
                        {judgement?.verdictTier || "Judging"}
                      </span>
                      {agreePct !== null ? (
                        <span
                          className={`text-[10px] font-extrabold ${
                            agreePct >= 50 ? "text-[#58CC02]" : "text-[#FF4B4B]"
                          }`}
                        >
                          · {agreePct}% agree
                        </span>
                      ) : (
                        <span className="text-[10px] font-extrabold text-[#FFC800]">
                          · Rate AI +15 XP
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-[11.5px] font-bold text-[#E3EEF4]">
                      {judgement?.headline || "Tap to inspect full Loops.house criteria breakdown"}
                    </p>
                  </div>

                  <ChevronRight className="size-4 shrink-0 text-[#9EB3BF] transition-transform group-hover:translate-x-0.5 group-hover:text-[#58CC02]" />
                </div>

                {/* Micro Human Agreement Progress Edge */}
                {totalVotes > 0 && agreePct !== null && (
                  <div className="mt-1.5 flex h-1 w-full overflow-hidden rounded-full bg-[#20323C]">
                    <div className="h-full bg-[#58CC02]" style={{ width: `${agreePct}%` }} />
                    <div className="h-full bg-[#FF4B4B]" style={{ width: `${100 - agreePct}%` }} />
                  </div>
                )}
              </button>
            </div>
          )}

          {slide === "verdict" && (
            <div className="flex flex-col gap-3">
              {/* Hero Score + Mascot Verdict Card */}
              <div className="rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D]/85 p-3.5 backdrop-blur-md">
                <div className="flex items-center gap-3.5">
                  {/* Duolingo Circular Score Ring */}
                  <div className="relative flex size-[86px] shrink-0 items-center justify-center">
                    <svg className="-rotate-90 size-[86px]" viewBox="0 0 84 84">
                      <circle
                        cx="42"
                        cy="42"
                        r={radius}
                        stroke="#20323C"
                        strokeWidth="8"
                        fill="none"
                      />
                      <circle
                        cx="42"
                        cy="42"
                        r={radius}
                        stroke={ringColor}
                        strokeWidth="8"
                        strokeLinecap="round"
                        fill="none"
                        strokeDasharray={circumference}
                        strokeDashoffset={dashOffset}
                        className="transition-all duration-700 ease-out"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span
                        className="font-display text-[25px] font-bold leading-none tabular-nums"
                        style={{ color: ringColor }}
                      >
                        {Math.round(aiScore)}
                      </span>
                      <span className="mt-0.5 text-[9px] font-extrabold uppercase tracking-[0.12em] text-[#9EB3BF]">
                        / 100
                      </span>
                    </div>
                  </div>

                  {/* Verdict Tier & Grand Prize Readout */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="inline-flex items-center rounded-xl px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-[#0B1C04]"
                        style={{ backgroundColor: ringColor }}
                      >
                        {judgement?.verdictTier || "Evaluating..."}
                      </span>
                      {grandScore > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-xl border border-[#FFC800]/40 bg-[#FFC800]/15 px-2 py-0.5 text-[10.5px] font-extrabold text-[#FFC800]">
                          🏆 Grand {Math.round(grandScore)}
                        </span>
                      )}
                    </div>

                    {/* Pip Mascot Speech Quote */}
                    <div className="mt-2 flex items-start gap-2">
                      <NearstarterMascot
                        size={24}
                        mood={aiScore >= 75 ? "happy" : "thinking"}
                        className="mt-0.5 shrink-0"
                      />
                      <p className="text-[13px] font-bold leading-snug text-[#F3F8FA]">
                        {judgement?.headline || "Scanning public repo & Loops.house criteria..."}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Human Consensus Progress Bar */}
                <div className="mt-3 border-t border-[#20323C] pt-2.5">
                  <div className="mb-1 flex items-center justify-between text-[11px] font-extrabold">
                    <span className="text-[#9EB3BF]">HUMAN CONSENSUS ON AI JUDGE</span>
                    {agreePct !== null ? (
                      <span className={agreePct >= 50 ? "text-[#58CC02]" : "text-[#FF4B4B]"}>
                        {agreePct}% Agree ({totalVotes} {totalVotes === 1 ? "vote" : "votes"})
                      </span>
                    ) : (
                      <span className="text-[#FFC800]">Be the 1st human judge! +15 XP</span>
                    )}
                  </div>
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#20323C]">
                    {totalVotes > 0 ? (
                      <>
                        <div
                          className="h-full bg-[#58CC02] transition-all duration-300"
                          style={{ width: `${agreePct}%` }}
                        />
                        <div
                          className="h-full bg-[#FF4B4B] transition-all duration-300"
                          style={{ width: `${100 - (agreePct ?? 0)}%` }}
                        />
                      </>
                    ) : (
                      <div className="h-full w-full bg-gradient-to-r from-[#58CC02]/30 via-[#1CB0F6]/30 to-[#FF4B4B]/30" />
                    )}
                  </div>
                </div>
              </div>

              {/* Loops.house Official Weighted Track Criteria Bars */}
              {judgement?.trackCriteria && judgement.trackCriteria.length > 0 && (
                <div className="rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D]/80 p-3.5 backdrop-blur-md">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-[0.11em] text-[#9EB3BF]">
                      Loops.house Rubric · {track.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenRubric(project)}
                      className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-[#1CB0F6] hover:underline"
                    >
                      Full evidence <ChevronRight className="size-3.5" />
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {judgement.trackCriteria.map((c) => {
                      const col = scoreColor(c.score);
                      return (
                        <div key={c.name}>
                          <div className="mb-1 flex items-center justify-between text-[12px]">
                            <span className="font-extrabold text-[#F3F8FA]">
                              {c.name}{" "}
                              <span className="text-[10.5px] font-bold text-[#6F8795]">
                                ({c.weight}%)
                              </span>
                            </span>
                            <span className="font-extrabold tabular-nums" style={{ color: col }}>
                              {c.score}
                            </span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#1E2E36]">
                            <div
                              className="h-full rounded-full transition-all duration-500"
                              style={{ width: `${c.score}%`, backgroundColor: col }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Detected NEAR Tech Markers + Quick External Links */}
              <div className="flex flex-wrap items-center gap-1.5">
                {judgement?.techMarkersFound && judgement.techMarkersFound.length > 0 ? (
                  judgement.techMarkersFound.slice(0, 5).map((m) => (
                    <span
                      key={m}
                      className="font-mono-code inline-flex items-center gap-1 rounded-xl border border-[#58CC02]/35 bg-[#58CC02]/12 px-2 py-0.5 text-[10.5px] font-bold text-[#89E219]"
                    >
                      <Cpu className="size-2.5" />
                      {m}
                    </span>
                  ))
                ) : (
                  <span className="font-mono-code rounded-xl border border-[#2A3E49] bg-[#1A2A32] px-2 py-0.5 text-[10.5px] font-bold text-[#9EB3BF]">
                    #NEARHackathon
                  </span>
                )}

                {project.repoUrl && (
                  <a
                    href={project.repoUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() =>
                      sendEngagement({
                        projectId: project.id,
                        eventType: "open_repo",
                        trackSlug: project.primaryTrack,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-[#2A3E49] bg-[#1A2A32] px-2.5 py-0.5 text-[11px] font-extrabold text-[#F3F8FA] transition hover:border-[#1CB0F6] hover:text-[#1CB0F6]"
                  >
                    <Github className="size-3" /> Repo
                  </a>
                )}
                {project.demoUrl && (
                  <a
                    href={project.demoUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() =>
                      sendEngagement({
                        projectId: project.id,
                        eventType: "open_demo",
                        trackSlug: project.primaryTrack,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-[#2A3E49] bg-[#1A2A32] px-2.5 py-0.5 text-[11px] font-extrabold text-[#F3F8FA] transition hover:border-[#FFC800] hover:text-[#FFC800]"
                  >
                    <Globe className="size-3" /> Demo
                  </a>
                )}
              </div>
            </div>
          )}

          {slide === "overview" && (
            <div className="flex flex-col gap-3">
              {/* Screenshot if present */}
              {project.screenshotUrls && project.screenshotUrls.length > 0 && (
                <div className="overflow-hidden rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D]">
                  <img
                    src={project.screenshotUrls[0]}
                    alt={`${project.name} preview`}
                    className="max-h-40 w-full object-cover"
                  />
                </div>
              )}

              {/* Full Enriched Loops.house Description */}
              <div className="rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D]/85 p-4 backdrop-blur-md">
                <p className="mb-2 text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#58CC02]">
                  Submission Overview (loops.house)
                </p>
                <p className="whitespace-pre-line text-[13.5px] font-semibold leading-relaxed text-[#E3EEF4]">
                  {project.description || project.pitch || "No detailed overview provided."}
                </p>
              </div>

              {/* Links & Team */}
              <div className="grid grid-cols-1 gap-2">
                {project.repoUrl && (
                  <a
                    href={project.repoUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() =>
                      sendEngagement({
                        projectId: project.id,
                        eventType: "open_repo",
                        trackSlug: project.primaryTrack,
                      })
                    }
                    className="flex items-center justify-between gap-3 rounded-2xl border-2 border-[#2A3E49] bg-[#1A2A32] px-3.5 py-2.5 transition hover:border-[#1CB0F6]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Github className="size-4 shrink-0 text-[#1CB0F6]" />
                      <div className="min-w-0">
                        <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                          Public Repository
                        </p>
                        <p className="font-mono-code truncate text-[12px] font-bold text-[#F3F8FA]">
                          {shortHost(project.repoUrl)}
                        </p>
                      </div>
                    </div>
                    <ExternalLink className="size-4 shrink-0 text-[#9EB3BF]" />
                  </a>
                )}

                {project.demoUrl && (
                  <a
                    href={project.demoUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() =>
                      sendEngagement({
                        projectId: project.id,
                        eventType: "open_demo",
                        trackSlug: project.primaryTrack,
                      })
                    }
                    className="flex items-center justify-between gap-3 rounded-2xl border-2 border-[#2A3E49] bg-[#1A2A32] px-3.5 py-2.5 transition hover:border-[#FFC800]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Globe className="size-4 shrink-0 text-[#FFC800]" />
                      <div className="min-w-0">
                        <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                          Demo Post / App
                        </p>
                        <p className="font-mono-code truncate text-[12px] font-bold text-[#F3F8FA]">
                          {shortHost(project.demoUrl)}
                        </p>
                      </div>
                    </div>
                    <ExternalLink className="size-4 shrink-0 text-[#9EB3BF]" />
                  </a>
                )}

                {project.team && project.team.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D]/75 px-3.5 py-2.5">
                    <Users className="size-4 text-[#CE82FF]" />
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                      Builders:
                    </span>
                    {project.team.map((m) => (
                      <span
                        key={m.id || m.name}
                        className="rounded-lg bg-[#1A2A32] px-2 py-0.5 text-[12px] font-bold text-[#F3F8FA]"
                      >
                        {m.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {slide === "evidence" && (
            <div className="flex flex-col gap-3">
              {/* Grand Prize Criteria ($55,000) */}
              {judgement?.grandPrizeCriteria && (
                <div className="rounded-2xl border-2 border-[#FFC800]/35 bg-[#0E171D]/85 p-3.5">
                  <p className="mb-2.5 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.11em] text-[#FFC800]">
                    <ShieldCheck className="size-3.5" />
                    Grand Prize Criteria ($55K · Loops.house)
                  </p>
                  <div className="space-y-2.5">
                    {judgement.grandPrizeCriteria.map((c) => (
                      <div key={c.name}>
                        <div className="mb-0.5 flex items-center justify-between text-[12px]">
                          <span className="font-extrabold text-[#F3F8FA]">
                            {c.name}{" "}
                            <span className="text-[10.5px] text-[#9EB3BF]">({c.weight}%)</span>
                          </span>
                          <span
                            className="font-extrabold tabular-nums"
                            style={{ color: scoreColor(c.score) }}
                          >
                            {c.score}/100
                          </span>
                        </div>
                        <p className="text-[11.5px] font-semibold text-[#9EB3BF]">{c.rationale}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Strengths & Weaknesses */}
              {judgement && (
                <div className="grid grid-cols-1 gap-2.5 rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D]/85 p-3.5">
                  <div>
                    <p className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#58CC02]">
                      AI Found Strengths
                    </p>
                    <ul className="space-y-1 text-[12px] font-semibold text-[#E3EEF4]">
                      {judgement.strengths.map((s, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <span className="mt-0.5 text-[#58CC02]">✓</span>
                          <span>{s}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="border-t border-[#20323C] pt-2.5">
                    <p className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#FF4B4B]">
                      AI Flagged Risks / Gaps
                    </p>
                    <ul className="space-y-1 text-[12px] font-semibold text-[#E3EEF4]">
                      {judgement.weaknesses.map((w, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <span className="mt-0.5 text-[#FF4B4B]">!</span>
                          <span>{w}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {/* GitHub Code Scan Metadata */}
              {judgement?.repoEvidence && (
                <div className="rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D]/85 p-3.5">
                  <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#1CB0F6]">
                    <Code2 className="size-3.5" />
                    Code Scan Telemetry
                  </p>
                  <p className="text-[12px] font-semibold text-[#9EB3BF]">
                    {judgement.repoEvidence.inspectionSummary}
                  </p>
                  {judgement.repoEvidence.sampleFiles &&
                    judgement.repoEvidence.sampleFiles.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {judgement.repoEvidence.sampleFiles.slice(0, 6).map((f) => (
                          <span
                            key={f}
                            className="font-mono-code rounded-lg bg-[#1A2A32] px-2 py-0.5 text-[10px] text-[#9EB3BF]"
                          >
                            {f}
                          </span>
                        ))}
                      </div>
                    )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom TikTok Caption + Duolingo Tactile Human Verdict Bar */}
        <div className="relative z-10 shrink-0 border-t border-white/10 bg-gradient-to-t from-[#0B1217] via-[#0E171D]/95 to-[#0E171D]/75 px-4 pb-3.5 pt-3 pr-[74px] md:pr-4">
          {/* Builder Handle + Track Chip + Date */}
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <span className="font-extrabold text-white">{builderHandle(project.team)}</span>
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-black uppercase tracking-wide text-[#0B1C04]"
              style={{ backgroundColor: track.color }}
            >
              {track.emoji} {track.name}
            </span>
            <span className="text-[11px] font-bold text-[#6F8795]">
              · {formatRelativeTime(project.submittedAt)}
            </span>
          </div>

          {/* Project Title & 2-Line Pitch */}
          <h2 className="mt-1 line-clamp-1 font-display text-[21px] font-bold leading-tight tracking-[-0.02em] text-white">
            {project.name}
          </h2>
          <p className="mt-0.5 line-clamp-2 text-[12.5px] font-semibold leading-snug text-[#B8CBD5]">
            {project.description || project.pitch}
          </p>

          {/* Duolingo Tactile Human Verdict Buttons: "Rate AI Judge Correct or Not" */}
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={voting}
              onClick={() => onVote(project, "correct")}
              className={`btn-duo h-11 gap-1.5 px-3 text-[13px] uppercase ${
                isCorrect
                  ? "btn-duo-green ring-2 ring-[#89E219]/60"
                  : "border-[#46A302]/70 bg-[#58CC02]/15 text-[#89E219] hover:bg-[#58CC02] hover:text-[#0B1C04]"
              }`}
            >
              <Check className="size-4" strokeWidth={3.2} />
              <span>AI Right</span>
              <span className="ml-0.5 rounded-full bg-black/20 px-1.5 py-0.5 text-[11px] tabular-nums">
                {formatCompact(project.humanCorrectCount)}
              </span>
            </button>

            <button
              type="button"
              disabled={voting}
              onClick={() => onVote(project, "incorrect")}
              className={`btn-duo h-11 gap-1.5 px-3 text-[13px] uppercase ${
                isWrong
                  ? "btn-duo-red ring-2 ring-[#FF7A7A]/60"
                  : "border-[#EA2B2B]/70 bg-[#FF4B4B]/15 text-[#FF8080] hover:bg-[#FF4B4B] hover:text-white"
              }`}
            >
              <X className="size-4" strokeWidth={3.2} />
              <span>AI Wrong</span>
              <span className="ml-0.5 rounded-full bg-black/20 px-1.5 py-0.5 text-[11px] tabular-nums">
                {formatCompact(project.humanIncorrectCount)}
              </span>
            </button>
          </div>
        </div>

        {/* MOBILE ONLY: Exact TikTok overlaid bottom-right vertical ActionRail */}
        <div className="pointer-events-auto absolute bottom-5 right-2.5 z-20 md:hidden">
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

      {/* DESKTOP / TABLET: Exact TikTok Web right-adjacent vertical ActionRail */}
      <div className="hidden h-[calc(100dvh-28px)] max-h-[850px] flex-col justify-end pb-4 md:flex">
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
