"use client";

import React, { useState } from "react";
import {
  X,
  Scale,
  ShieldCheck,
  Github,
  Globe,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Cpu,
} from "lucide-react";
import type { Project, TrackMeta } from "@/lib/types";
import { scoreColor } from "@/lib/format";
import { NearstarterMascot } from "./BrandLogo";
import { TrackBadges } from "./TrackBadges";

interface RubricDrawerProps {
  project: Project;
  track: TrackMeta;
  trackBySlug?: Map<string, TrackMeta>;
  onSelectTrack?: (slug: string) => void;
  onClose: () => void;
  onVote: (verdict: "correct" | "incorrect", direction?: "higher" | "lower") => void;
}

export function RubricDrawer({
  project,
  track,
  trackBySlug,
  onSelectTrack,
  onClose,
  onVote,
}: RubricDrawerProps) {
  const [rubricTab, setRubricTab] = useState<"track" | "grand" | "overview">("track");
  const j = project.aiJudgement;

  const activeCriteria =
    rubricTab === "track" ? j?.trackCriteria ?? [] : j?.grandPrizeCriteria ?? [];
  const effectiveTrackMap = React.useMemo(
    () => trackBySlug ?? new Map([[track.slug, track]]),
    [trackBySlug, track],
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/55 backdrop-blur-[2px] lg:static lg:inset-auto lg:z-20 lg:h-dvh lg:w-[410px] lg:shrink-0 lg:bg-transparent lg:backdrop-blur-none">
      <div className="flex-1 lg:hidden" onClick={onClose} />

      <section className="flex h-[78dvh] w-full flex-col rounded-t-[28px] border-t-2 border-[#2A3E49] bg-[#131F24] shadow-2xl lg:h-full lg:rounded-none lg:border-l-2 lg:border-t-0">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b-2 border-[#20323C] px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <Scale className="size-5 shrink-0 text-[#1CB0F6]" strokeWidth={2.5} />
            <div className="min-w-0">
              <h3 className="font-display text-[17px] font-bold leading-none text-white">
                AI Judge Verdict
              </h3>
              <div
                title="Official track tags synced from nearhackathon.com (AI Judge scores primary track criteria)."
                className="mt-1.5"
              >
                <TrackBadges
                  primaryTrack={project.primaryTrack}
                  tracks={project.tracks}
                  trackBySlug={effectiveTrackMap}
                  fallbackTrack={track}
                  variant="drawer"
                  popoverPlacement="bottom"
                  alignPopover="left"
                  onSelectTrack={onSelectTrack}
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Judge report"
            className="flex size-8 items-center justify-center rounded-xl border border-[#2A3E49] bg-[#1A2A32] text-[#9EB3BF] hover:text-white"
          >
            <X className="size-4" strokeWidth={2.6} />
          </button>
        </div>

        {/* Scrollable Report Body */}
        <div className="no-scrollbar flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {/* AI Verdict Summary Card */}
          <div className="rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D] p-3.5">
            <div className="flex items-start gap-3">
              <NearstarterMascot size={40} mood="happy" className="shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-display text-[18px] font-bold text-white">
                    {project.name}
                  </span>
                  {j && (
                    <span
                      className="rounded-lg px-2 py-0.5 text-[11px] font-black text-[#0B1C04]"
                      style={{ backgroundColor: scoreColor(j.overallScore) }}
                    >
                      {Math.round(j.overallScore)}/100
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[12.5px] font-semibold leading-relaxed text-[#B8CBD5]">
                  {j?.summary ||
                    "Inspect the submission details, repo, and demo below to cast your verdict."}
                </p>
                {j?.verdictTier && (
                  <p className="mt-1.5 text-[11px] font-extrabold text-[#1CB0F6]">
                    {j.verdictTier}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* 3-Tab Switcher: Track Rubric | Grand Prize | Project Overview */}
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-1">
            <button
              type="button"
              onClick={() => setRubricTab("track")}
              className={`rounded-xl py-2 text-[11.5px] font-extrabold transition ${
                rubricTab === "track"
                  ? "bg-[#58CC02] text-[#0B1C04]"
                  : "text-[#9EB3BF] hover:text-white"
              }`}
            >
              {track.emoji} Track ({j ? Math.round(j.overallScore) : "–"})
            </button>
            <button
              type="button"
              onClick={() => setRubricTab("grand")}
              className={`rounded-xl py-2 text-[11.5px] font-extrabold transition ${
                rubricTab === "grand"
                  ? "bg-[#FFC800] text-[#291E00]"
                  : "text-[#9EB3BF] hover:text-white"
              }`}
            >
              🏆 Grand ({j ? Math.round(j.grandPrizeScore) : "–"})
            </button>
            <button
              type="button"
              onClick={() => setRubricTab("overview")}
              className={`rounded-xl py-2 text-[11.5px] font-extrabold transition ${
                rubricTab === "overview"
                  ? "bg-[#1CB0F6] text-[#062130]"
                  : "text-[#9EB3BF] hover:text-white"
              }`}
            >
              📄 Project
            </button>
          </div>

          {rubricTab === "overview" ? (
            <div className="space-y-3">
              {project.screenshotUrls && project.screenshotUrls.length > 0 && (
                <div className="overflow-hidden rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D]">
                  <img
                    src={project.screenshotUrls[0]}
                    alt={project.name}
                    className="max-h-44 w-full object-cover"
                  />
                </div>
              )}
              <div className="rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D] p-3.5">
                <p className="mb-1.5 text-[10.5px] font-extrabold uppercase tracking-wider text-[#58CC02]">
                  Loops.house Submission Overview
                </p>
                <p className="whitespace-pre-line text-[13px] font-semibold leading-relaxed text-[#E3EEF4]">
                  {project.description || project.pitch || "No description provided."}
                </p>
              </div>
              {project.team && project.team.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D] p-3">
                  <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    Builders:
                  </span>
                  {project.team.map((m) => (
                    <span
                      key={m.id || m.name}
                      className="rounded-lg bg-[#1A2A32] px-2 py-0.5 text-[11.5px] font-bold text-white"
                    >
                      {m.name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* Detailed Per-Criterion Breakdown */
            <div className="space-y-3">
              {activeCriteria.map((c) => {
                const col = scoreColor(c.score);
                return (
                  <div
                    key={c.name}
                    className="rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D]/85 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-black text-white">{c.name}</span>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-md bg-[#1A2A32] px-1.5 py-0.5 text-[10px] font-extrabold text-[#9EB3BF]">
                          {c.weight}% weight
                        </span>
                        <span
                          className="font-display text-[16px] font-bold tabular-nums"
                          style={{ color: col }}
                        >
                          {c.score}
                        </span>
                      </div>
                    </div>

                    <div className="my-2 h-2 w-full overflow-hidden rounded-full bg-[#1E2E36]">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${c.score}%`, backgroundColor: col }}
                      />
                    </div>

                    <p className="text-[12.5px] font-bold text-[#DCE8EE]">{c.rationale}</p>

                    {c.evidence && c.evidence.length > 0 && (
                      <ul className="mt-2 space-y-1 border-t border-[#20323C] pt-2">
                        {c.evidence.map((ev, idx) => (
                          <li
                            key={idx}
                            className="font-mono-code text-[11px] leading-snug text-[#9EB3BF]"
                          >
                            • {ev}
                          </li>
                        ))}
                      </ul>
                    )}

                    {c.description && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-[10.5px] font-extrabold uppercase tracking-wider text-[#6F8795] hover:text-[#1CB0F6]">
                          Official Loops.house rule
                        </summary>
                        <p className="mt-1 text-[11.5px] font-semibold leading-relaxed text-[#8EA5B3]">
                          {c.description}
                        </p>
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Tech Markers + Strengths / Weaknesses */}
          {j && (
            <>
              {j.techMarkersFound && j.techMarkersFound.length > 0 && (
                <div className="rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D] p-3.5">
                  <p className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#58CC02]">
                    <Cpu className="size-3.5" />
                    Detected NEAR Tech Markers
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {j.techMarkersFound.map((m) => (
                      <span
                        key={m}
                        className="font-mono-code rounded-lg border border-[#58CC02]/35 bg-[#58CC02]/10 px-2 py-0.5 text-[11px] font-bold text-[#89E219]"
                      >
                        {m}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5">
                <div className="rounded-2xl border-2 border-[#58CC02]/30 bg-[#58CC02]/8 p-3.5">
                  <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#58CC02]">
                    <CheckCircle2 className="size-3.5" /> Strengths
                  </p>
                  <ul className="space-y-1 text-[12.5px] font-semibold text-[#E3EEF4]">
                    {j.strengths.map((s, i) => (
                      <li key={i}>• {s}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-2xl border-2 border-[#FF4B4B]/30 bg-[#FF4B4B]/8 p-3.5">
                  <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#FF8080]">
                    <AlertTriangle className="size-3.5" /> Weaknesses / Verify in Code
                  </p>
                  <ul className="space-y-1 text-[12.5px] font-semibold text-[#E3EEF4]">
                    {j.weaknesses.map((w, i) => (
                      <li key={i}>• {w}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          )}

          {/* Source Verification Links */}
          <div className="flex flex-wrap gap-2">
            {project.repoUrl && (
              <a
                href={project.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-duo btn-duo-slate h-10 flex-1 gap-1.5 px-3 text-[12px]"
              >
                <Github className="size-4" /> GitHub
              </a>
            )}
            {project.demoUrl && (
              <a
                href={project.demoUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-duo btn-duo-slate h-10 flex-1 gap-1.5 px-3 text-[12px]"
              >
                <Globe className="size-4" /> Demo
              </a>
            )}
            <a
              href={project.loopsUrl || `https://www.loops.house/explore-projects/${project.slug}`}
              target="_blank"
              rel="noreferrer"
              className="btn-duo btn-duo-blue h-10 flex-1 gap-1.5 px-3 text-[12px]"
            >
              <ExternalLink className="size-4" /> loops.house
            </a>
          </div>
        </div>

        {/* Footer Human Check CTA */}
        <div className="shrink-0 border-t-2 border-[#20323C] bg-[#0E171D] p-3.5 pb-[max(0.85rem,env(safe-area-inset-bottom))]">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
              <ShieldCheck className="size-3.5 text-[#58CC02]" />
              Was the AI right about {project.name}?
            </p>
            {((project.humanTooLowCount ?? 0) > 0 || (project.humanTooHighCount ?? 0) > 0) && (
              <span className="text-[10.5px] font-extrabold text-[#9EB3BF]">
                <span className="text-[#7AD9FF]">{project.humanTooLowCount ?? 0}↑ Higher</span>
                {" · "}
                <span className="text-[#FF8080]">{project.humanTooHighCount ?? 0}↓ Lower</span>
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onVote("correct")}
              className={`btn-duo h-11 text-[13px] uppercase ${
                project.userVerdict === "correct"
                  ? "btn-duo-green"
                  : "border-[#46A302] bg-[#58CC02]/15 text-[#89E219] hover:bg-[#58CC02] hover:text-[#0B1C04]"
              }`}
            >
              ✓ AI Right
            </button>
            <button
              type="button"
              onClick={() =>
                onVote(
                  "incorrect",
                  project.userVerdictDirection === "higher" || project.userVerdictDirection === "lower"
                    ? project.userVerdictDirection
                    : undefined,
                )
              }
              className={`btn-duo h-11 text-[13px] uppercase ${
                project.userVerdict === "incorrect"
                  ? "btn-duo-red"
                  : "border-[#EA2B2B] bg-[#FF4B4B]/15 text-[#FF8080] hover:bg-[#FF4B4B] hover:text-white"
              }`}
            >
              ✗ AI Wrong
            </button>
          </div>
          {project.userVerdict === "incorrect" && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onVote("incorrect", "higher")}
                className={`h-9 rounded-xl border-2 px-2.5 text-[11.5px] font-black transition ${
                  project.userVerdictDirection === "higher"
                    ? "border-[#1CB0F6] bg-[#1CB0F6]/20 text-[#7AD9FF]"
                    : "border-[#2A3E49] bg-[#131F24] text-[#9EB3BF] hover:border-[#1CB0F6] hover:text-white"
                }`}
              >
                ↑ Underrated (Higher)
              </button>
              <button
                type="button"
                onClick={() => onVote("incorrect", "lower")}
                className={`h-9 rounded-xl border-2 px-2.5 text-[11.5px] font-black transition ${
                  project.userVerdictDirection === "lower"
                    ? "border-[#FF4B4B] bg-[#FF4B4B]/20 text-[#FF8080]"
                    : "border-[#2A3E49] bg-[#131F24] text-[#9EB3BF] hover:border-[#FF4B4B] hover:text-white"
                }`}
              >
                ↓ Overrated (Lower)
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
