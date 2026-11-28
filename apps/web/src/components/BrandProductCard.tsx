"use client";

import React, { useEffect, useState } from "react";
import {
  ChevronDown,
  Copy,
  Check,
  Pencil,
  Sparkles,
  Play,
  Scale,
  CheckCircle2,
  Trophy,
} from "lucide-react";
import type { UserProfile } from "@/lib/types";
import {
  formatShortHexAccount,
  getOrCreateJudgeIdentity,
  updateProfile,
} from "@/lib/api";
import { NearstarterMark } from "./BrandLogo";

interface BrandProductCardProps {
  totalProjects: number;
  profile: UserProfile | null;
  onProfileUpdated: (profile: UserProfile) => void;
  onStartWatching: () => void;
  onOpenLeading: () => void;
}

/**
 * High-craft Brand & Product Showcase Card (Card #0 at the top of the TikTok FYP).
 * Introduces nearstarter, displays the visitor's auto-generated 64-char hex NEAR account
 * with instant inline rename, and ensures zero video plays until the viewer scrolls into Reel #1.
 */
export function BrandProductCard({
  totalProjects,
  profile,
  onProfileUpdated,
  onStartWatching,
  onOpenLeading,
}: BrandProductCardProps) {
  const [identity, setIdentity] = useState<{ userId: string; handle: string }>({
    userId: "",
    handle: "",
  });
  const [editing, setEditing] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const id = getOrCreateJudgeIdentity();
    setIdentity({ userId: id.userId, handle: profile?.handle || id.handle });
    setNameInput(profile?.handle || id.handle);
  }, [profile?.handle]);

  const handleCopy = () => {
    if (!identity.userId || !navigator.clipboard) return;
    void navigator.clipboard.writeText(identity.userId);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      const res = await updateProfile(trimmed, profile?.avatarColor || "#58CC02");
      onProfileUpdated(res.profile);
      setIdentity((prev) => ({ ...prev, handle: res.profile.handle }));
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const displayName = profile?.handle || identity.handle || "nearstarter";
  const shortHex = identity.userId ? formatShortHexAccount(identity.userId) : "…";

  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <article
        className="relative flex h-full w-full flex-col justify-between overflow-hidden bg-[#0B141A] px-4 pb-4 pt-14 sm:px-5 sm:pb-6 sm:pt-16 md:h-[calc(100dvh-28px)] md:max-h-[850px] md:w-full md:max-w-[468px] md:rounded-[28px] md:border-2 md:border-[#2A3E49] md:px-6 md:pb-6 md:pt-8 md:shadow-[0_24px_70px_-20px_rgba(0,0,0,0.8)]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 20% 10%, rgba(88,204,2,0.22), transparent 48%), radial-gradient(circle at 85% 85%, rgba(28,176,246,0.16), transparent 46%)",
        }}
      >
        {/* Top Brand Lockup */}
        <div className="flex flex-col items-start">
          <div className="flex items-center gap-3">
            <NearstarterMark
              size={46}
              className="shrink-0 drop-shadow-[0_6px_18px_rgba(88,204,2,0.45)] sm:size-[52px]"
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display text-[26px] font-bold leading-none tracking-[-0.03em] text-[#58CC02] sm:text-[30px]">
                  nearstarter
                </span>
              </div>
              <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-[#58CC02]/35 bg-[#58CC02]/12 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#89E219]">
                <Sparkles className="size-2.5 text-[#FFC800]" />
                nearstarter.online · NEAR Hackathon
              </span>
            </div>
          </div>

          {/* Crisp Product Headline */}
          <h1 className="mt-3.5 font-display text-[26px] font-bold leading-[1.08] tracking-[-0.02em] text-white sm:mt-5 sm:text-[32px]">
            Judge the <span className="text-[#58CC02]">AI Judge.</span>
          </h1>
          <p className="mt-1.5 text-[13px] font-semibold leading-snug text-[#A5BAC6] sm:mt-2 sm:text-[13.5px] sm:leading-relaxed">
            Watch playable 𝕏 demos across all {totalProjects.toLocaleString()} NEAR Hackathon ships,
            inspect the official Loops.house score, and decide whether the AI got it{" "}
            <strong className="text-[#89E219]">Right</strong> or{" "}
            <strong className="text-[#FF7A7A]">Wrong</strong>.
          </p>

          {/* 3 Visual Product Pillars */}
          <div className="mt-3 grid w-full grid-cols-3 gap-2 sm:mt-4">
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#131F24]/90 p-2 sm:p-2.5">
              <Play className="size-4 text-[#58CC02]" strokeWidth={2.8} />
              <p className="mt-1 text-[11.5px] font-extrabold text-white sm:text-[12px]">
                Playable 𝕏 Demos
              </p>
              <p className="text-[10px] font-semibold text-[#879EA9] sm:text-[10.5px]">
                One active reel
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#131F24]/90 p-2 sm:p-2.5">
              <Scale className="size-4 text-[#1CB0F6]" strokeWidth={2.6} />
              <p className="mt-1 text-[11.5px] font-extrabold text-white sm:text-[12px]">
                AI Score
              </p>
              <p className="text-[10px] font-semibold text-[#879EA9] sm:text-[10.5px]">
                Loops.house rubric
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#131F24]/90 p-2 sm:p-2.5">
              <CheckCircle2 className="size-4 text-[#FFC800]" strokeWidth={2.6} />
              <p className="mt-1 text-[11.5px] font-extrabold text-white sm:text-[12px]">
                Right or Wrong
              </p>
              <p className="text-[10px] font-semibold text-[#879EA9] sm:text-[10.5px]">
                Your vote counts
              </p>
            </div>
          </div>
        </div>

        {/* Visitor's Auto-Generated 64-Char Hex NEAR Account Card */}
        <div className="my-2 rounded-2xl border-2 border-[#2A3E49] bg-[#131F24]/95 p-3 shadow-lg sm:my-3 sm:p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#89E219]">
              Your NEAR Hex Account
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-lg border border-[#2A3E49] bg-[#0E171D] px-2 py-0.5 font-mono-code text-[10px] font-bold text-[#9EB3BF] transition hover:border-[#58CC02] hover:text-white"
              title="Copy full 64-character hex NEAR implicit account"
            >
              {copied ? <Check className="size-3 text-[#58CC02]" /> : <Copy className="size-3" />}
              <span>{copied ? "Copied hex" : shortHex}</span>
            </button>
          </div>

          {!editing ? (
            <div className="mt-1.5 flex items-center justify-between gap-2 sm:mt-2">
              <div className="min-w-0">
                <p className="truncate font-display text-[16px] font-bold text-white sm:text-[17px]">
                  {displayName}
                </p>
                <p className="text-[10.5px] font-semibold text-[#7A919E] sm:text-[11px]">
                  Auto-created for this browser · change your name anytime
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setNameInput(displayName);
                  setEditing(true);
                }}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] px-2.5 text-[11.5px] font-extrabold text-[#F3F8FA] transition hover:border-[#58CC02] hover:text-[#58CC02] sm:h-9 sm:px-3"
              >
                <Pencil className="size-3" />
                <span>Name</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleSaveName} className="mt-1.5 flex items-center gap-2 sm:mt-2">
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                maxLength={32}
                placeholder="yourname.near"
                autoFocus
                className="h-8 min-w-0 flex-1 rounded-xl border-2 border-[#58CC02] bg-[#0E171D] px-3 text-[13px] font-bold text-white focus:outline-none sm:h-9"
              />
              <button
                type="submit"
                disabled={saving}
                className="btn-duo btn-duo-green h-8 px-3.5 text-[12px] sm:h-9"
              >
                {saving ? "..." : "Save"}
              </button>
            </form>
          )}
        </div>

        {/* Bottom Primary CTA: Scroll into Reel #1 */}
        <div className="space-y-2">
          <button
            type="button"
            onClick={onStartWatching}
            className="btn-duo btn-duo-green h-11 w-full gap-2 text-[14.5px] tracking-wide sm:h-12 sm:text-[15px]"
          >
            <span>Start Watching Demos</span>
            <ChevronDown className="size-5" strokeWidth={3} />
          </button>

          <div className="flex items-center justify-between px-1 text-[11px] font-bold text-[#7A919E]">
            <span>Swipe up for Project #1</span>
            <button
              type="button"
              onClick={onOpenLeading}
              className="inline-flex items-center gap-1 font-extrabold text-[#FFC800] hover:underline"
            >
              <Trophy className="size-3" />
              See who&apos;s Leading
            </button>
          </div>
        </div>
      </article>
    </div>
  );
}
