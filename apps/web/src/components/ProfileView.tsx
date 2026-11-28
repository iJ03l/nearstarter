"use client";

import React, { useEffect, useState } from "react";
import { Flame, Check, X, MessageCircle, Award, Play, Save, Copy, KeyRound } from "lucide-react";
import type { Project, UserProfile } from "@/lib/types";
import {
  fetchProfile,
  formatShortHexAccount,
  getOrCreateJudgeIdentity,
  updateProfile,
} from "@/lib/api";
import { levelFromXP, scoreColor } from "@/lib/format";
import { NearstarterMascot } from "./BrandLogo";

interface ProfileViewProps {
  onJumpToProject: (project: Project) => void;
  onProfileUpdated: (profile: UserProfile) => void;
}

const AVATAR_COLORS = ["#58CC02", "#1CB0F6", "#FFC800", "#CE82FF", "#FF4B4B", "#FF9600"];

export function ProfileView({ onJumpToProject, onProfileUpdated }: ProfileViewProps) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [hexAccount, setHexAccount] = useState("");
  const [copiedHex, setCopiedHex] = useState(false);
  const [voted, setVoted] = useState<Project[]>([]);
  const [handleInput, setHandleInput] = useState("");
  const [color, setColor] = useState("#58CC02");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");

  useEffect(() => {
    const id = getOrCreateJudgeIdentity();
    setHexAccount(id.userId);
    setHandleInput(id.handle);
    void fetchProfile()
      .then((res) => {
        setProfile(res.profile);
        setVoted(res.votedProjects);
        setHandleInput(res.profile.handle);
        setColor(res.profile.avatarColor || "#58CC02");
        onProfileUpdated(res.profile);
      })
      .catch(() => {});
  }, [onProfileUpdated]);

  const handleCopyHex = () => {
    if (!hexAccount || !navigator.clipboard) return;
    void navigator.clipboard.writeText(hexAccount);
    setCopiedHex(true);
    setTimeout(() => setCopiedHex(false), 1800);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handleInput.trim() || saving) return;
    setSaving(true);
    try {
      const res = await updateProfile(handleInput.trim(), color);
      setProfile(res.profile);
      onProfileUpdated(res.profile);
      setSavedMsg("Saved!");
      setTimeout(() => setSavedMsg(""), 2000);
    } finally {
      setSaving(false);
    }
  };

  const lvl = levelFromXP(profile?.xp ?? 0);

  return (
    <div className="no-scrollbar h-full w-full overflow-y-auto px-4 pb-24 pt-16 md:px-8 md:pb-12 md:pt-16">
      <div className="mx-auto max-w-[780px] space-y-5">
        {/* Duolingo-style Judge Level & Streak Card */}
        <div className="rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-4">
            <div
              className="flex size-16 items-center justify-center rounded-3xl border-2 border-white/15 shadow-lg"
              style={{ backgroundColor: `${color}28` }}
            >
              <NearstarterMascot size={46} mood="happy" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-[24px] font-bold text-white">
                  {profile?.handle || formatShortHexAccount(hexAccount || "000000000000")}
                </h1>
                <span className="rounded-xl bg-[#FFC800] px-2.5 py-0.5 text-[11px] font-black uppercase text-[#291E00]">
                  LVL {lvl.level} · {lvl.title}
                </span>
              </div>

              {/* Auto-generated 64-char NEAR Implicit Hex Account */}
              {hexAccount && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-lg border border-[#58CC02]/35 bg-[#58CC02]/10 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#89E219]">
                    <KeyRound className="size-3" /> NEAR Hex Account
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyHex}
                    title="Click to copy your full 64-character NEAR hex implicit account"
                    className="font-mono-code inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#2A3E49] bg-[#0E171D] px-2.5 py-0.5 text-[11px] font-bold text-[#B8CBD5] transition hover:border-[#58CC02] hover:text-white"
                  >
                    <span className="truncate max-w-[210px] sm:max-w-[360px]">{hexAccount}</span>
                    {copiedHex ? (
                      <Check className="size-3 shrink-0 text-[#58CC02]" />
                    ) : (
                      <Copy className="size-3 shrink-0" />
                    )}
                  </button>
                </div>
              )}

              {/* XP Bar */}
              <div className="mt-2.5 max-w-md">
                <div className="mb-1 flex justify-between text-[11.5px] font-extrabold text-[#9EB3BF]">
                  <span>{profile?.xp ?? 0} Total Judge XP</span>
                  <span>
                    {lvl.current}/{lvl.next} XP to LVL {lvl.level + 1}
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-[#0E171D]">
                  <div
                    className="h-full rounded-full bg-[#58CC02] transition-all duration-500"
                    style={{ width: `${Math.max(6, (lvl.current / lvl.next) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 4 Gamified Judge Stats */}
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3">
              <p className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-[#FF9600]">
                <Flame className="size-3.5" /> Streak
              </p>
              <p className="mt-1 font-display text-[24px] font-bold text-white">
                {profile?.streakDays ?? 1}d
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3">
              <p className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-[#58CC02]">
                <Check className="size-3.5" /> AI Right
              </p>
              <p className="mt-1 font-display text-[24px] font-bold text-white">
                {profile?.correctVotes ?? 0}
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3">
              <p className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-[#FF4B4B]">
                <X className="size-3.5" /> Disputed
              </p>
              <p className="mt-1 font-display text-[24px] font-bold text-white">
                {profile?.incorrectVotes ?? 0}
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3">
              <p className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-[#1CB0F6]">
                <Award className="size-3.5" /> Consensus
              </p>
              <p className="mt-1 font-display text-[24px] font-bold text-white">
                {Math.round(profile?.consensusMatch ?? 0)}%
              </p>
            </div>
          </div>

          {/* Display Name Customization */}
          <form onSubmit={handleSave} className="mt-5 border-t border-[#20323C] pt-4">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
              Change Your Display Name (linked to your NEAR hex account)
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={handleInput}
                onChange={(e) => setHandleInput(e.target.value)}
                maxLength={36}
                placeholder="yourname.near"
                className="h-11 min-w-[200px] flex-1 rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D] px-3.5 text-[14px] font-bold text-white focus:border-[#58CC02] focus:outline-none"
              />
              <div className="flex items-center gap-1.5">
                {AVATAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`size-7 rounded-full border-2 transition ${
                      color === c ? "scale-110 border-white" : "border-transparent opacity-70"
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Avatar color ${c}`}
                  />
                ))}
              </div>
              <button
                type="submit"
                disabled={saving}
                className="btn-duo btn-duo-green h-11 gap-1.5 px-4 text-[13px]"
              >
                <Save className="size-4" />
                <span>{savedMsg || "Save"}</span>
              </button>
            </div>
          </form>
        </div>

        {/* Voted Projects History */}
        <div className="rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[19px] font-bold text-white">
              Your Recent AI Judge Ratings ({voted.length})
            </h2>
            <span className="inline-flex items-center gap-1 text-[12px] font-extrabold text-[#1CB0F6]">
              <MessageCircle className="size-3.5" /> {profile?.commentsCount ?? 0} comments
            </span>
          </div>

          {voted.length === 0 ? (
            <p className="mt-4 text-[13px] font-semibold text-[#9EB3BF]">
              You haven&apos;t rated any AI Judge verdicts yet. Scroll the FYP and tap ✓ AI Right or ✗ AI Wrong!
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {voted.map((p) => {
                const score = p.aiJudgement?.overallScore ?? p.aiScore ?? 0;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onJumpToProject(p)}
                    className="flex w-full items-center justify-between gap-3 rounded-2xl border-2 border-[#20323C] bg-[#0E171D] px-3.5 py-2.5 text-left transition hover:border-[#58CC02]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-[15px] font-bold text-white">
                        {p.name}
                      </p>
                      <span
                        className={`mt-0.5 inline-block text-[11px] font-extrabold ${
                          p.userVerdict === "correct" ? "text-[#58CC02]" : "text-[#FF4B4B]"
                        }`}
                      >
                        {p.userVerdict === "correct"
                          ? "✓ You rated AI Judge Correct"
                          : "✗ You disputed AI Judge"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span
                        className="font-display text-[18px] font-bold tabular-nums"
                        style={{ color: scoreColor(score) }}
                      >
                        {Math.round(score)}
                      </span>
                      <Play className="size-4 text-[#58CC02]" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
