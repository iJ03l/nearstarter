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
  Users,
  Coins,
  ExternalLink,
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
  onOpenCommunity: () => void;
}

const TOKEN_CA = "starter.nearlytrade.near";
const TOKEN_URL = "https://nearly.trade/starter.nearlytrade.near";

/**
 * High-craft Brand & Product Showcase Card (Card #0 at the top of the TikTok FYP).
 * Introduces nearstarter, displays the token & CA (starter.nearlytrade.near),
 * the visitor's 64-char hex NEAR account, and keeps videos paused until Reel #1.
 */
export function BrandProductCard({
  totalProjects,
  profile,
  onProfileUpdated,
  onStartWatching,
  onOpenCommunity,
}: BrandProductCardProps) {
  const [identity, setIdentity] = useState<{ userId: string; handle: string }>({
    userId: "",
    handle: "",
  });
  const [editing, setEditing] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedCA, setCopiedCA] = useState(false);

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

  const handleCopyCA = () => {
    if (!navigator.clipboard) return;
    void navigator.clipboard.writeText(TOKEN_CA);
    setCopiedCA(true);
    setTimeout(() => setCopiedCA(false), 1800);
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
        className="no-scrollbar relative flex h-full w-full flex-col justify-between gap-2 overflow-y-auto bg-[#0B141A] px-3.5 pb-3 pt-[74px] sm:px-5 sm:pb-5 sm:pt-[78px] md:h-[calc(100dvh-28px)] md:max-h-[850px] md:w-full md:max-w-[468px] md:rounded-[28px] md:border-2 md:border-[#2A3E49] md:px-6 md:pb-6 md:pt-7 md:shadow-[0_24px_70px_-20px_rgba(0,0,0,0.8)]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 20% 10%, rgba(88,204,2,0.22), transparent 48%), radial-gradient(circle at 85% 85%, rgba(28,176,246,0.16), transparent 46%)",
        }}
      >
        {/* Top Brand Lockup */}
        <div className="flex flex-col items-start">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <NearstarterMark
              size={42}
              className="shrink-0 drop-shadow-[0_6px_18px_rgba(88,204,2,0.45)] sm:size-[50px]"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display text-[24px] font-bold leading-none tracking-[-0.03em] text-[#58CC02] sm:text-[29px]">
                  nearstarter
                </span>
              </div>
              <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-[#58CC02]/35 bg-[#58CC02]/12 px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-[0.11em] text-[#89E219] sm:px-2.5 sm:text-[10px]">
                <Sparkles className="size-2.5 text-[#FFC800]" />
                Proof-of-Ship Social · {totalProjects.toLocaleString()} Ships
              </span>
            </div>
          </div>

          {/* Crisp Product Headline */}
          <h1 className="mt-2.5 font-display text-[23px] font-bold leading-[1.08] tracking-[-0.02em] text-white sm:mt-4 sm:text-[30px]">
            Watch Builders Ship.{" "}
            <span className="text-[#58CC02]">Back Them Early.</span>
          </h1>
          <p className="mt-1 text-[12px] font-semibold leading-snug text-[#A5BAC6] sm:mt-1.5 sm:text-[13.5px] sm:leading-relaxed">
            Scroll real 𝕏 demos like TikTok. Challenge AI verdicts{" "}
            <strong className="text-[#89E219]">Right</strong> or{" "}
            <strong className="text-[#FF7A7A]">Wrong</strong>, back builders in 1 tap, or launch
            your own token on NEAR.
          </p>

          {/* 3 Visual Product Pillars */}
          <div className="mt-2.5 grid w-full grid-cols-3 gap-1.5 sm:mt-3.5 sm:gap-2">
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#131F24]/90 p-2 sm:p-2.5">
              <Play className="size-3.5 text-[#58CC02] sm:size-4" strokeWidth={2.8} />
              <p className="mt-1 text-[11px] font-extrabold text-white sm:text-[12px]">
                Watch Ships
              </p>
              <p className="text-[9.5px] font-semibold text-[#879EA9] sm:text-[10.5px]">
                Live 𝕏 build reels
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#131F24]/90 p-2 sm:p-2.5">
              <Coins className="size-3.5 text-[#FFC800] sm:size-4" strokeWidth={2.6} />
              <p className="mt-1 text-[11px] font-extrabold text-white sm:text-[12px]">
                1-Tap Back
              </p>
              <p className="text-[9.5px] font-semibold text-[#879EA9] sm:text-[10.5px]">
                Trade &amp; launch tokens
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#131F24]/90 p-2 sm:p-2.5">
              <Scale className="size-3.5 text-[#1CB0F6] sm:size-4" strokeWidth={2.6} />
              <p className="mt-1 text-[11px] font-extrabold text-white sm:text-[12px]">
                Scout Clout
              </p>
              <p className="text-[9.5px] font-semibold text-[#879EA9] sm:text-[10.5px]">
                Early calls win XP
              </p>
            </div>
          </div>

          {/* Official Project Token & Contract Address Card */}
          <div className="mt-2.5 flex w-full items-center justify-between gap-2 rounded-2xl border-2 border-[#00C77B]/35 bg-[#00C77B]/10 px-3 py-2 sm:mt-3 sm:px-3.5 sm:py-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <Coins className="size-3.5 shrink-0 text-[#FFC800]" />
                <span className="text-[9.5px] font-extrabold uppercase tracking-[0.11em] text-[#89E219]">
                  Project Token & CA
                </span>
              </div>
              <p className="mt-0.5 truncate font-mono-code text-[11.5px] font-bold text-white sm:text-[12.5px]">
                {TOKEN_CA}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyCA}
                title={`Copy ${TOKEN_CA}`}
                className="inline-flex h-8 items-center gap-1 rounded-xl border border-[#2A3E49] bg-[#0E171D] px-2.5 text-[11px] font-extrabold text-[#B8CBD5] transition hover:border-[#58CC02] hover:text-white"
              >
                {copiedCA ? (
                  <Check className="size-3 text-[#58CC02]" />
                ) : (
                  <Copy className="size-3" />
                )}
                <span>{copiedCA ? "Copied" : "CA"}</span>
              </button>
              <a
                href={TOKEN_URL}
                target="_blank"
                rel="noreferrer"
                className="btn-duo btn-duo-gold h-8 gap-1 px-2.5 text-[11px]"
              >
                <span>nearly.trade</span>
                <ExternalLink className="size-3" />
              </a>
            </div>
          </div>
        </div>

        {/* Visitor's 64-Char Hex NEAR Account Card */}
        <div className="rounded-2xl border-2 border-[#2A3E49] bg-[#131F24]/95 p-2.5 shadow-lg sm:p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[9.5px] font-extrabold uppercase tracking-[0.12em] text-[#89E219] sm:text-[10px]">
              Your NEAR Account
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
            <div className="mt-1 flex items-center justify-between gap-2 sm:mt-1.5">
              <div className="min-w-0">
                <p className="truncate font-display text-[15px] font-bold text-white sm:text-[17px]">
                  {displayName}
                </p>
                <p className="text-[10px] font-semibold text-[#7A919E] sm:text-[11px]">
                  Your hex ID · tap Name to customize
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
            <form onSubmit={handleSaveName} className="mt-1.5 flex items-center gap-2">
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
        <div className="space-y-1.5 sm:space-y-2">
          <button
            type="button"
            onClick={onStartWatching}
            className="btn-duo btn-duo-green h-10 w-full gap-2 text-[14px] tracking-wide sm:h-12 sm:text-[15px]"
          >
            <span>Start Watching Demos</span>
            <ChevronDown className="size-5" strokeWidth={3} />
          </button>

          <div className="flex items-center justify-between px-1 text-[10.5px] font-bold text-[#7A919E] sm:text-[11px]">
            <span>Swipe up to watch</span>
            <button
              type="button"
              onClick={onOpenCommunity}
              className="inline-flex items-center gap-1 font-extrabold text-[#FFC800] hover:underline"
            >
              <Users className="size-3" />
              Watch Community
            </button>
          </div>
        </div>
      </article>
    </div>
  );
}
