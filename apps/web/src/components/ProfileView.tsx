"use client";

import React, { useEffect, useState } from "react";
import {
  Flame,
  Check,
  X,
  MessageCircle,
  Award,
  Play,
  Save,
  Copy,
  KeyRound,
  Download,
  Upload,
  Rocket,
  ShieldAlert,
  CheckCircle2,
  Compass,
  Coins,
  ExternalLink,
  Zap,
} from "lucide-react";
import type { Project, UserProfile } from "@/lib/types";
import {
  downloadNearBackupFile,
  ensureNearKeypair,
  downloadRawKeyFile,
  fetchProfile,
  formatShortHexAccount,
  getOrCreateJudgeIdentity,
  getStoredNearKeypair,
  hasRealNearKeypairForActiveAccount,
  importJudgeBackup,
  isKeyBackupExported,
  updateProfile,
} from "@/lib/api";
import { levelFromXP, scoreColor } from "@/lib/format";
import { getBackedReceipts, scoutRankFromProfile, type BackedReceipt } from "@/lib/social";
import { NearstarterMascot } from "./BrandLogo";

interface ProfileViewProps {
  onJumpToProject: (project: Project) => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onOpenClaimModal?: (mode: "claim" | "new") => void;
  onPostVideoForProject?: (project: Project) => void;
  onLaunchTokenForProject?: (project: Project) => void;
}

const AVATAR_COLORS = ["#58CC02", "#1CB0F6", "#FFC800", "#CE82FF", "#FF4B4B", "#FF9600"];

export function ProfileView({
  onJumpToProject,
  onProfileUpdated,
  onOpenClaimModal,
  onPostVideoForProject,
  onLaunchTokenForProject,
}: ProfileViewProps) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [hexAccount, setHexAccount] = useState("");
  const [publicKey, setPublicKey] = useState("");
  const [hasRealKey, setHasRealKey] = useState(false);
  const [keyBackedUp, setKeyBackedUp] = useState(false);
  const [copiedHex, setCopiedHex] = useState(false);
  const [voted, setVoted] = useState<Project[]>([]);
  const [owned, setOwned] = useState<Project[]>([]);
  const [backed, setBacked] = useState<BackedReceipt[]>([]);
  const [handleInput, setHandleInput] = useState("");
  const [color, setColor] = useState("#58CC02");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");

  const [showImport, setShowImport] = useState(false);
  const [importInput, setImportInput] = useState("");
  const [importErr, setImportErr] = useState("");
  const [importSuccess, setImportSuccess] = useState("");
  const [exportedMsg, setExportedMsg] = useState("");
  const [downloadedMsg, setDownloadedMsg] = useState("");

  const syncLocalKeyState = () => {
    const id = getOrCreateJudgeIdentity();
    setHexAccount(id.userId);
    const kp = getStoredNearKeypair();
    const real = hasRealNearKeypairForActiveAccount();
    setHasRealKey(real);
    setPublicKey(real && kp ? kp.publicKey : "");
    setKeyBackedUp(isKeyBackupExported(id.userId));
  };

  useEffect(() => {
    syncLocalKeyState();
    setBacked(getBackedReceipts());
    const id = getOrCreateJudgeIdentity();
    setHandleInput(id.handle);
    void fetchProfile()
      .then((res) => {
        setProfile(res.profile);
        setVoted(res.votedProjects);
        setOwned(res.ownedProjects || []);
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

  const handleUpgradeKeypair = async () => {
    const kp = await ensureNearKeypair();
    setHexAccount(kp.nearAccountId);
    setPublicKey(kp.publicKey);
    setHasRealKey(true);
    setKeyBackedUp(isKeyBackupExported(kp.nearAccountId));
    try {
      const res = await fetchProfile();
      setProfile(res.profile);
      setVoted(res.votedProjects);
      setOwned(res.ownedProjects || []);
      onProfileUpdated(res.profile);
    } catch {
      // ok
    }
  };

  const handleDownloadBackup = () => {
    const { handle } = getOrCreateJudgeIdentity();
    downloadRawKeyFile(handle);
    setKeyBackedUp(true);
    setDownloadedMsg("Downloaded!");
    setTimeout(() => setDownloadedMsg(""), 2200);
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportErr("");
    setImportSuccess("");
    const result = await importJudgeBackup(importInput);
    if (!result.success || !result.accountId) {
      setImportErr(result.error || "Invalid backup JSON, ed25519 private key, or 64-character hex NEAR account.");
      return;
    }
    syncLocalKeyState();
    const currentIdentity = getOrCreateJudgeIdentity();
    setHandleInput(currentIdentity.handle);
    setImportSuccess(result.hasPrivateKey ? "Keypair restored!" : "Account restored (read-only hex).");
    try {
      const res = await fetchProfile();
      setProfile(res.profile);
      setVoted(res.votedProjects);
      setOwned(res.ownedProjects || []);
      setHandleInput(res.profile.handle);
      setColor(res.profile.avatarColor || "#58CC02");
      onProfileUpdated(res.profile);
      setTimeout(() => {
        setShowImport(false);
        setImportSuccess("");
        setImportInput("");
      }, 1500);
    } catch {
      // Identity was set in localStorage anyway
    }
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
  const scout = scoutRankFromProfile(profile, backed.length);
  const scoutShareText = `My @nearstarter Scout Card: ${scout.badge} ${scout.title} (${scout.score} Scout Score · ${profile?.xp ?? 0} XP · ${backed.length} Backed).\n\nWatch crypto builders ship & back them early on NEAR 👇`;
  const scoutShareUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(scoutShareText)}&url=${encodeURIComponent("https://nearstarter.online")}`;

  return (
    <div className="no-scrollbar h-full w-full overflow-y-auto px-4 pb-24 pt-[78px] md:px-8 md:pb-12 md:pt-16">
      <div className="mx-auto max-w-[780px] space-y-5">
        {/* Duolingo-style Scout & Builder Card */}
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
                <span className="rounded-xl border border-[#1CB0F6]/45 bg-[#1CB0F6]/15 px-2.5 py-0.5 text-[11px] font-black text-[#7AD9FF]">
                  {scout.badge} {scout.title}
                </span>
              </div>

              {/* Auto-generated 64-char NEAR Implicit Hex Account */}
              {hexAccount && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-lg border border-[#58CC02]/35 bg-[#58CC02]/10 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#89E219]">
                    <KeyRound className="size-3" /> NEAR Account
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyHex}
                    title="Click to copy your full 64-character NEAR hex account"
                    className="font-mono-code inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#2A3E49] bg-[#0E171D] px-2.5 py-0.5 text-[11px] font-bold text-[#B8CBD5] transition hover:border-[#58CC02] hover:text-white"
                  >
                    <span className="truncate max-w-[210px] sm:max-w-[360px]">{hexAccount}</span>
                    {copiedHex ? (
                      <Check className="size-3 shrink-0 text-[#58CC02]" />
                    ) : (
                      <Copy className="size-3 shrink-0" />
                    )}
                  </button>
                  <a
                    href={scoutShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#1CB0F6]/40 bg-[#1CB0F6]/12 px-2 py-0.5 text-[10.5px] font-extrabold text-[#7AD9FF] hover:bg-[#1CB0F6]/25"
                  >
                    <span>Share Scout Card</span>
                    <ExternalLink className="size-2.5" />
                  </a>
                </div>
              )}

              {/* XP Bar */}
              <div className="mt-2.5 max-w-md">
                <div className="mb-1 flex justify-between text-[11.5px] font-extrabold text-[#9EB3BF]">
                  <span>{profile?.xp ?? 0} Total XP</span>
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

          {/* 5 Gamified Scout & Builder Stats */}
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-2xl border-2 border-[#1CB0F6]/40 bg-[#0E171D] p-3">
              <p className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-[#7AD9FF]">
                <Compass className="size-3.5" /> Scout
              </p>
              <p className="mt-1 font-display text-[22px] font-bold text-white">
                {scout.score}
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3">
              <p className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-[#FF9600]">
                <Flame className="size-3.5" /> Streak
              </p>
              <p className="mt-1 font-display text-[22px] font-bold text-white">
                {profile?.streakDays ?? 1}d
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3">
              <p className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-[#58CC02]">
                <Check className="size-3.5" /> Right
              </p>
              <p className="mt-1 font-display text-[22px] font-bold text-white">
                {profile?.correctVotes ?? 0}
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3">
              <p className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-[#FF4B4B]">
                <X className="size-3.5" /> Disputed
              </p>
              <p className="mt-1 font-display text-[22px] font-bold text-white">
                {profile?.incorrectVotes ?? 0}
              </p>
            </div>
            <div className="col-span-2 rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3 sm:col-span-1">
              <p className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-[#FFC800]">
                <Award className="size-3.5" /> Match
              </p>
              <p className="mt-1 font-display text-[22px] font-bold text-white">
                {Math.round(profile?.consensusMatch ?? 0)}%
              </p>
            </div>
          </div>

          {/* Display Name Customization */}
          <form onSubmit={handleSave} className="mt-5 border-t border-[#20323C] pt-4">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
              Display Name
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

          {/* Export & Import Identity Section */}
          <div className="mt-5 border-t border-[#20323C] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    NEAR Keypair Backup &amp; Import
                  </p>
                  {hasRealKey ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#58CC02]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#89E219]">
                      <CheckCircle2 className="size-3" /> Ed25519 Keypair
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FFC800]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#FFC800]">
                      <ShieldAlert className="size-3" /> Legacy Hex (No Private Key)
                    </span>
                  )}
                  {profile?.xHandle && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#1CB0F6]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#7AD9FF]">
                      ✓ 𝕏 @{profile.xHandle}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11.5px] font-semibold text-[#6C8493]">
                  Keys are generated locally and NEVER stored on our server — export &amp; save before claiming videos.
                </p>
                {publicKey && (
                  <p className="font-mono-code mt-1 truncate text-[10.5px] text-[#5F7886]">
                    {publicKey}
                  </p>
                )}
              </div>
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
                <div className="flex flex-wrap items-center gap-2">
                {!hasRealKey && (
                  <button
                    type="button"
                    onClick={() => void handleUpgradeKeypair()}
                    className="btn-duo btn-duo-yellow h-9 gap-1.5 px-3 text-[12px]"
                  >
                    <KeyRound className="size-3.5" />
                    <span>Generate Real Keypair</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border-2 border-[#FFC800]/50 bg-[#FFC800]/10 px-3 text-[12px] font-extrabold text-[#FFD94A] transition hover:border-[#FFC800] hover:bg-[#FFC800]/20"
                  title="Download your key backup file"
                >
                  <Download className="size-3.5" />
                  <span>{downloadedMsg || (keyBackedUp ? "Download Key (.json)" : "Save Key (.json)")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowImport(!showImport)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] px-3 text-[12px] font-extrabold text-[#9EB3BF] transition hover:border-[#1CB0F6] hover:text-white"
                >
                  <Upload className="size-3.5" />
                  <span>Import</span>
                </button>
              </div>
              </div>
            </div>

            {/* Import Expandable Input */}
            {showImport && (
              <form onSubmit={handleImportSubmit} className="mt-3 space-y-2 rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D] p-3">
                <p className="text-[11px] font-bold text-[#A5BAC6]">
                  Paste your exported Nearstarter backup JSON, <code className="text-[#7AD9FF]">ed25519:...</code> private key, or 64-char hex account:
                </p>
                <textarea
                  value={importInput}
                  onChange={(e) => {
                    setImportInput(e.target.value);
                    setImportErr("");
                  }}
                  rows={2}
                  placeholder='ed25519:... or { "nearAccountId": "...", "privateKey": "ed25519:..." }'
                  className="font-mono-code w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] p-2.5 text-[12px] font-bold text-white placeholder:text-[#526976] focus:border-[#1CB0F6] focus:outline-none"
                />
                {importErr && (
                  <p className="text-[11px] font-extrabold text-[#FF4B4B]">{importErr}</p>
                )}
                {importSuccess && (
                  <p className="text-[11px] font-extrabold text-[#58CC02]">{importSuccess}</p>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowImport(false);
                      setImportErr("");
                    }}
                    className="h-8 rounded-xl border border-[#2A3E49] px-3 text-[11.5px] font-bold text-[#7A919E]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn-duo btn-duo-blue h-8 px-4 text-[11.5px]"
                  >
                    Restore Account
                  </button>
                </div>
              </form>
            )}

            {/* Self-Custody + Zero Gas Notice */}
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#FFC800]/25 bg-[#FFC800]/8 p-2.5">
              <ShieldAlert className="mt-0.5 size-4 shrink-0 text-[#FFC800]" />
              <p className="text-[11px] font-semibold leading-relaxed text-[#A5BAC6]">
                <strong className="text-white">Self-Custody &amp; Zero Gas:</strong> Your Ed25519 private key is AES-GCM encrypted at rest in your browser (non-extractable device key), is never copied to the clipboard, and is <strong className="text-[#FFC800]">never stored on our servers</strong>. Your key lives only in this browser — if you clear your browser data or site storage, it will be deleted. Download &amp; save your key file before claiming videos or launching on NEAR Projects.
              </p>
            </div>
          </div>
        </div>

        {/* Claimed Videos & Launched NEAR Projects */}
        <div className="rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-[19px] font-bold text-white">
                Your Claimed &amp; Launched NEAR Projects ({owned.length})
              </h2>
              <p className="text-[12px] font-semibold text-[#9EB3BF]">
                {profile?.xHandle
                  ? `Verified on 𝕏 as @${profile.xHandle}`
                  : "Connect the 𝕏 account you posted with to claim videos or start a new NEAR project."}
              </p>
            </div>
            {onOpenClaimModal && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenClaimModal("claim")}
                  className="btn-duo btn-duo-green h-9 gap-1.5 px-3 text-[12px]"
                >
                  <Rocket className="size-3.5" />
                  <span>Claim Video</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenClaimModal("new")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border-2 border-[#00EC97]/45 bg-[#00EC97]/10 px-3 text-[12px] font-extrabold text-[#00EC97] transition hover:bg-[#00EC97]/20"
                >
                  <span>+ New Project</span>
                </button>
              </div>
            )}
          </div>

          {owned.length === 0 ? (
            <p className="mt-3 text-[13px] font-semibold text-[#9EB3BF]">
              No claimed or launched NEAR projects yet. Export your keys, verify your 𝕏 handle, and publish a new 𝕏 video link!
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {owned.map((p) => (
                <div
                  key={p.id}
                  className="flex w-full items-center justify-between gap-2 rounded-2xl border-2 border-[#20323C] bg-[#0E171D] px-3.5 py-2.5 transition hover:border-[#00EC97]"
                >
                  <button
                    type="button"
                    onClick={() => onJumpToProject(p)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <p className="truncate font-display text-[15px] font-bold text-white">
                        {p.name}
                      </p>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${
                          p.eventName === "OUTSIDE NEAR"
                            ? "bg-[#1CB0F6]/15 text-[#7AD9FF]"
                            : "bg-[#00EC97]/15 text-[#00EC97]"
                        }`}
                      >
                        {p.eventName === "OUTSIDE NEAR"
                          ? "Outside NEAR"
                          : p.eventSlug === "near-projects"
                            ? "NEAR Projects"
                            : "Claimed"}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11.5px] font-semibold text-[#9EB3BF]">
                      @{p.ownerXHandle || profile?.xHandle} · {p.tagline || p.description}
                    </p>
                  </button>
                  <div className="flex shrink-0 items-center gap-2">
                    {onPostVideoForProject && (
                      <button
                        type="button"
                        onClick={() => onPostVideoForProject(p)}
                        className="inline-flex h-8 items-center gap-1 rounded-xl border border-[#00EC97]/50 bg-[#00EC97]/15 px-2.5 text-[11px] font-extrabold text-[#00EC97] transition hover:bg-[#00EC97] hover:text-[#062218]"
                      >
                        <span>+ Post Video</span>
                      </button>
                    )}
                    {p.tokenAccount ? (
                      <a
                        href={`https://nearly.trade/${encodeURIComponent(p.tokenAccount)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1 rounded-xl border border-[#FFC800]/50 bg-[#FFC800]/15 px-2.5 text-[11px] font-black text-[#FFD94A] transition hover:bg-[#FFC800] hover:text-[#291E00]"
                      >
                        <span>${p.tokenSymbol || p.tokenAccount.split(".")[0].toUpperCase()}</span>
                      </a>
                    ) : onLaunchTokenForProject ? (
                      <button
                        type="button"
                        onClick={() => onLaunchTokenForProject(p)}
                        className="inline-flex h-8 items-center gap-1 rounded-xl border border-[#FFC800]/50 bg-[#FFC800]/15 px-2.5 text-[11px] font-extrabold text-[#FFD94A] transition hover:bg-[#FFC800] hover:text-[#291E00]"
                      >
                        <span>🪙 Launch Token</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onJumpToProject(p)}
                      aria-label={`Watch ${p.name}`}
                      className="flex size-8 items-center justify-center rounded-xl border border-[#2A3E49] text-[#00EC97] hover:border-[#00EC97]"
                    >
                      <Play className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Backed Builders & Scout Receipts */}
        <div className="rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-[19px] font-bold text-white">
              <Zap className="size-5 text-[#58CC02]" /> Backed Projects &amp; Receipts ({backed.length})
            </h2>
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#FFC800]">
              On-Chain NEAR Swaps
            </span>
          </div>
          {backed.length === 0 ? (
            <p className="mt-3 text-[13px] font-semibold text-[#9EB3BF]">
              No on-chain backs yet — tap <strong className="text-[#89E219]">Back 0.1 Ⓝ</strong> or any <strong className="text-[#FFC800]">$SYMBOL</strong> pill on the feed to back a builder early!
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {backed.map((r, idx) => (
                <div
                  key={`${r.txHash}-${idx}`}
                  className="flex items-center justify-between gap-3 rounded-2xl border-2 border-[#20323C] bg-[#0E171D] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-[15px] font-bold text-[#FFC800]">
                        ${r.tokenSymbol}
                      </span>
                      <span className="truncate text-[13px] font-bold text-white">
                        {r.projectName}
                      </span>
                    </div>
                    <p className="font-mono-code mt-0.5 truncate text-[11px] font-bold text-[#7A919E]">
                      {r.nearSpent} Ⓝ backed · {r.tokenAccount}
                    </p>
                  </div>
                  <a
                    href={`https://nearly.trade/${encodeURIComponent(r.tokenAccount)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-[#FFC800]/50 bg-[#FFC800]/15 px-2.5 text-[11px] font-extrabold text-[#FFD94A] hover:bg-[#FFC800] hover:text-[#291E00]"
                  >
                    <Coins className="size-3" />
                    <span>Trade</span>
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Rated Projects History */}
        <div className="rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[19px] font-bold text-white">
              Your Recent Ship Ratings ({voted.length})
            </h2>
            <span className="inline-flex items-center gap-1 text-[12px] font-extrabold text-[#1CB0F6]">
              <MessageCircle className="size-3.5" /> {profile?.commentsCount ?? 0} messages
            </span>
          </div>

          {voted.length === 0 ? (
            <p className="mt-4 text-[13px] font-semibold text-[#9EB3BF]">
              Rate any demo with ✓ Right or ✗ Wrong while scrolling to track your Scout calls here.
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
                          ? "✓ AI Right"
                          : p.userVerdictDirection === "higher"
                            ? "✗ Too Low ↑"
                            : p.userVerdictDirection === "lower"
                              ? "✗ Too High ↓"
                              : "✗ AI Wrong"}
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
