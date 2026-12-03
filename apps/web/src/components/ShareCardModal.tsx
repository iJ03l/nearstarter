"use client";

import React, { useState } from "react";
import { Check, Copy, Download, ExternalLink, Sparkles, X } from "lucide-react";
import type { Project, TrackMeta } from "@/lib/types";

interface ShareCardModalProps {
  project: Project;
  track: TrackMeta;
  onClose: () => void;
}

/**
 * Displays the project's bespoke on-brand 1200x630 Nearstarter Share Card PNG
 * with 1-click Copy Link, PNG Download, and Post on X actions.
 */
export function ShareCardModal({ project, track, onClose }: ShareCardModalProps) {
  const [copied, setCopied] = useState(true);
  const [imgLoaded, setImgLoaded] = useState(false);

  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/p/${encodeURIComponent(project.slug)}`
      : `https://nearstarter.online/p/${encodeURIComponent(project.slug)}`;
  const cardSrc = `/og/${encodeURIComponent(project.slug)}.png`;

  const score = project.aiJudgement?.overallScore ?? project.aiScore ?? null;
  const tokLabel = project.tokenSymbol ? ` ($${project.tokenSymbol})` : "";
  const tweetText = project.tokenSymbol
    ? `Watching ${project.name}${tokLabel} ship on @nearstarter${score !== null ? ` (AI ${Math.round(score)}/100)` : ""}.\n\nWatch the demo & back $${project.tokenSymbol} directly on NEAR 👇`
    : score !== null
      ? `Spotted ${project.name} (${track.name}) on @nearstarter — AI scored ${Math.round(score)}/100.\n\nWatch the demo & drop your verdict 👇`
      : `Watch ${project.name} ship on @nearstarter and rate whether the AI got it Right or Wrong 👇`;
  const xIntentUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(tweetText)}&url=${encodeURIComponent(shareUrl)}`;

  const handleCopy = () => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(shareUrl);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[600px] overflow-hidden rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b-2 border-[#20323C] px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="size-4 shrink-0 text-[#58CC02]" />
            <h3 className="truncate font-display text-[17px] font-bold text-white">
              Share {project.name}
            </h3>
            <span className="shrink-0 rounded-full bg-[#58CC02]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#89E219]">
              Link Copied ✓
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share card preview"
            className="flex size-8 items-center justify-center rounded-xl bg-[#1A2A32] text-[#9EB3BF] hover:text-white"
          >
            <X className="size-4" strokeWidth={2.6} />
          </button>
        </div>

        {/* Branded Project OG Card Preview */}
        <div className="p-4 sm:p-5">
          <div className="relative aspect-[1200/630] w-full overflow-hidden rounded-2xl border-2 border-[#2A3E49] bg-[#0B141A] shadow-xl">
            {!imgLoaded && (
              <div className="absolute inset-0 flex items-center justify-center text-[12px] font-extrabold text-[#9EB3BF]">
                Rendering {project.name} share card…
              </div>
            )}
            <img
              src={cardSrc}
              alt={`${project.name} share card`}
              onLoad={() => setImgLoaded(true)}
              className={`size-full object-cover transition-opacity duration-300 ${
                imgLoaded ? "opacity-100" : "opacity-0"
              }`}
            />
          </div>

          <p className="mt-2.5 truncate rounded-xl border border-[#20323C] bg-[#0E171D] px-3 py-1.5 font-mono-code text-[11.5px] font-bold text-[#9EB3BF]">
            {shareUrl}
          </p>

          {/* Action Row */}
          <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              onClick={handleCopy}
              className="btn-duo btn-duo-slate h-11 gap-1.5 px-3 text-[12.5px]"
            >
              {copied ? <Check className="size-4 text-[#58CC02]" /> : <Copy className="size-4" />}
              <span>{copied ? "Copied Link" : "Copy Link"}</span>
            </button>

            <a
              href={cardSrc}
              download={`${project.slug}-nearstarter.png`}
              className="btn-duo btn-duo-blue h-11 gap-1.5 px-3 text-[12.5px]"
            >
              <Download className="size-4" />
              <span>Save Card PNG</span>
            </a>

            <a
              href={xIntentUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-duo btn-duo-green h-11 gap-1.5 px-3 text-[12.5px]"
            >
              <ExternalLink className="size-4" />
              <span>Post on 𝕏</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
