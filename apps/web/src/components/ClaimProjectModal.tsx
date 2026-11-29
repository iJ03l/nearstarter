"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  X,
  KeyRound,
  Download,
  Copy,
  Check,
  ShieldAlert,
  ExternalLink,
  Rocket,
  Search,
  Sparkles,
  CheckCircle2,
  Lock,
  Globe,
} from "lucide-react";
import type { Project, TrackMeta, UserProfile, XVerification } from "@/lib/types";
import {
  claimProjectVideo,
  createNearProject,
  createXChallenge,
  downloadNearBackupFile,
  ensureNearKeypair,
  downloadRawKeyFile,
  fetchProfile,
  formatShortHexAccount,
  getOrCreateJudgeIdentity,
  getStoredNearKeypair,
  hasRealNearKeypairForActiveAccount,
  isKeyBackupExported,
  searchProjects,
  verifyXAccount,
} from "@/lib/api";

interface ClaimProjectModalProps {
  initialMode?: "claim" | "new";
  initialProject?: Project | null;
  tracks: TrackMeta[];
  profile: UserProfile | null;
  onClose: () => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onPublished: (project: Project, profile: UserProfile) => void;
}

function extractHandleFromProject(p: Project | null): string {
  if (!p) return "";
  if (p.ownerXHandle) return p.ownerXHandle.replace(/^@/, "");
  if (p.media?.authorHandle) return p.media.authorHandle.replace(/^@/, "");
  const urls = [p.videoUrl, p.demoUrl, ...(p.links || [])];
  for (const u of urls) {
    const m = (u || "").match(/https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})\/status\/\d+/i);
    if (m && m[1] && m[1].toLowerCase() !== "i" && m[1].toLowerCase() !== "web") {
      return m[1];
    }
  }
  return "";
}

/** Deduplicate owned projects by their root project (parentProjectSlug || slug) so each project shows once. */
function dedupeLinkedProjects(list: Project[]): Project[] {
  const seen = new Set<string>();
  const out: Project[] = [];
  for (const p of list) {
    const key = (p.parentProjectSlug || p.slug || p.id).toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(p);
    }
  }
  return out;
}

export function ClaimProjectModal({
  initialMode = "claim",
  initialProject = null,
  tracks,
  profile,
  onClose,
  onProfileUpdated,
  onPublished,
}: ClaimProjectModalProps) {
  const [mode, setMode] = useState<"claim" | "new">(initialMode);
  const [selectedProject, setSelectedProject] = useState<Project | null>(initialProject);
  const [linkedProjects, setLinkedProjects] = useState<Project[]>([]);
  const [showManualSearch, setShowManualSearch] = useState(false);

  // Project search fallback (only if user wants to search an unlinked hackathon project)
  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState<Project[]>([]);
  const [searching, setSearching] = useState(false);

  // Step 1: Real Ed25519 Keypair + Export-before-claim gate (collapses once saved!)
  const [accountId, setAccountId] = useState("");
  const [publicKey, setPublicKey] = useState("");
  const [hasRealKey, setHasRealKey] = useState(false);
  const [keyExported, setKeyExported] = useState(false);
  const [confirmedSaved, setConfirmedSaved] = useState(false);
  const [copiedBackup, setCopiedBackup] = useState(false);
  const [downloadedBackup, setDownloadedBackup] = useState(false);
  const [upgradingKey, setUpgradingKey] = useState(false);

  // Step 2: X Account Connection (zero API keys — public verification post; auto-links projects!)
  const suggestedHandle = useMemo(() => extractHandleFromProject(selectedProject), [selectedProject]);
  const [xHandleInput, setXHandleInput] = useState(profile?.xHandle || suggestedHandle || "");
  const [challenge, setChallenge] = useState<XVerification | null>(null);
  const [intentText, setIntentText] = useState("");
  const [verifyTweetUrl, setVerifyTweetUrl] = useState("");
  const [xLoading, setXLoading] = useState(false);
  const [xError, setXError] = useState("");
  const [verifiedXHandle, setVerifiedXHandle] = useState(profile?.xHandle || "");
  const [autoLinkedBanner, setAutoLinkedBanner] = useState("");

  // Step 3: New X Video Link / New Project Form
  const [newVideoUrl, setNewVideoUrl] = useState("");
  const [updatePitch, setUpdatePitch] = useState("");
  const [ecosystem, setEcosystem] = useState<"near" | "outside">("near");
  const [projectName, setProjectName] = useState("");
  const [projectTagline, setProjectTagline] = useState("");
  const [projectTrack, setProjectTrack] = useState("open-innovation");
  const [projectRepoUrl, setProjectRepoUrl] = useState("");
  const [projectDemoUrl, setProjectDemoUrl] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  // Sync keypair & fetch auto-linked projects on open
  useEffect(() => {
    const id = getOrCreateJudgeIdentity();
    setAccountId(id.userId);
    const kp = getStoredNearKeypair();
    const real = hasRealNearKeypairForActiveAccount();
    setHasRealKey(real);
    if (real && kp) {
      setPublicKey(kp.publicKey);
      const alreadyExported = isKeyBackupExported(kp.nearAccountId);
      setKeyExported(alreadyExported);
      setConfirmedSaved(alreadyExported);
    } else {
      setUpgradingKey(true);
      void ensureNearKeypair()
        .then((newKp) => {
          setAccountId(newKp.nearAccountId);
          setPublicKey(newKp.publicKey);
          setHasRealKey(true);
          const alreadyExported = isKeyBackupExported(newKp.nearAccountId);
          setKeyExported(alreadyExported);
          setConfirmedSaved(alreadyExported);
        })
        .finally(() => setUpgradingKey(false));
    }

    // Load any already-linked projects automatically so the user never has to re-pick
    void fetchProfile()
      .then((res) => {
        if (res.profile) {
          onProfileUpdated(res.profile);
          if (res.profile.xHandle) {
            setVerifiedXHandle(res.profile.xHandle);
            setXHandleInput(res.profile.xHandle);
          }
        }
        const deduped = dedupeLinkedProjects(res.ownedProjects || []);
        setLinkedProjects(deduped);
        if (!initialProject && deduped.length > 0) {
          setSelectedProject(deduped[0]);
        }
      })
      .catch(() => {});
  }, [initialProject, onProfileUpdated]);

  useEffect(() => {
    if (profile?.xHandle) {
      setVerifiedXHandle(profile.xHandle);
      setXHandleInput(profile.xHandle);
    } else if (suggestedHandle && !xHandleInput) {
      setXHandleInput(suggestedHandle);
    }
  }, [profile?.xHandle, suggestedHandle, xHandleInput]);

  // Debounced manual project search fallback
  useEffect(() => {
    if (mode !== "claim" || !showManualSearch) return;
    const q = searchQ.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const t = window.setTimeout(() => {
      setSearching(true);
      void searchProjects(q)
        .then((res) =>
          setSearchResults(
            res.items
              .filter(
                (p) =>
                  p.eventSlug !== "near-projects" ||
                  (accountId && p.ownerUserId?.toLowerCase() === accountId.toLowerCase()),
              )
              .slice(0, 8),
          ),
        )
        .catch(() => setSearchResults([]))
        .finally(() => setSearching(false));
    }, 250);
    return () => window.clearTimeout(t);
  }, [mode, showManualSearch, searchQ, accountId]);

  const isOwnerPostingMore = Boolean(
    mode === "claim" &&
      selectedProject &&
      selectedProject.ownerUserId &&
      accountId &&
      selectedProject.ownerUserId.toLowerCase() === accountId.toLowerCase(),
  );
  const step1Done = hasRealKey && keyExported && confirmedSaved;
  const step2Done = Boolean(verifiedXHandle) || Boolean(challenge?.code);

  const [backupPass, setBackupPass] = useState("");
  const [backupErr, setBackupErr] = useState("");

  const handleDownloadKey = async () => {
    const { handle } = getOrCreateJudgeIdentity();
    if (backupPass.length < 8) {
      setBackupErr("Enter a passphrase of at least 8 characters to encrypt the backup.");
      return;
    }
    try {
      await downloadNearBackupFile(handle, backupPass);
    } catch {
      setBackupErr("Could not create encrypted backup.");
      return;
    }
    setBackupPass("");
    setKeyExported(true);
    setDownloadedBackup(true);
    setTimeout(() => setDownloadedBackup(false), 2500);
  };

  const handleCopyKey = () => {
    if (!window.confirm("This downloads your UNENCRYPTED private key. Anyone with the file controls your account. Continue?")) return;
    const { handle } = getOrCreateJudgeIdentity();
    downloadRawKeyFile(handle);
    setKeyExported(true);
    setCopiedBackup(true);
    setTimeout(() => setCopiedBackup(false), 2500);
  };

  const handleGenerateChallenge = async () => {
    const clean = xHandleInput.trim().replace(/^@/, "");
    if (!clean) {
      setXError("Enter your X username first (e.g. @yourhandle).");
      return;
    }
    setXError("");
    setXLoading(true);
    try {
      const res = await createXChallenge(clean);
      setChallenge(res.verification);
      setIntentText(res.intentText);
    } catch (err) {
      setXError(err instanceof Error ? err.message : "Could not create verification code");
    } finally {
      setXLoading(false);
    }
  };

  const handleVerifyX = async () => {
    const clean = xHandleInput.trim().replace(/^@/, "");
    if (!verifyTweetUrl.trim()) {
      setXError("Paste the link to your public X verification post.");
      return;
    }
    setXError("");
    setXLoading(true);
    try {
      const res = await verifyXAccount(clean, verifyTweetUrl.trim());
      setVerifiedXHandle(res.xHandle);
      onProfileUpdated(res.profile);
      const deduped = dedupeLinkedProjects(res.linkedProjects || []);
      setLinkedProjects(deduped);
      if (deduped.length > 0) {
        if (!selectedProject) {
          setSelectedProject(deduped[0]);
        }
        setShowManualSearch(false);
        setAutoLinkedBanner(
          `Automatically linked ${deduped.length} project${deduped.length > 1 ? "s" : ""} from @${res.xHandle} to your account!`,
        );
      }
    } catch (err) {
      setXError(err instanceof Error ? err.message : "X verification failed");
    } finally {
      setXLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError("");
    if (!step1Done) {
      setSubmitError("Export and save your NEAR key backup in Step 1 first.");
      return;
    }
    if (!newVideoUrl.trim()) {
      setSubmitError("Paste your new X video post link.");
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "claim") {
        if (!selectedProject) {
          setSubmitError("Select a linked project (or search your hackathon project) first.");
          setSubmitting(false);
          return;
        }
        const res = await claimProjectVideo(selectedProject.slug, {
          xHandle: (verifiedXHandle || xHandleInput).trim().replace(/^@/, ""),
          newVideoUrl: newVideoUrl.trim(),
          updatePitch: updatePitch.trim(),
          keysExported: true,
        });
        onPublished(res.nearProject, res.profile);
      } else {
        if (!projectName.trim()) {
          setSubmitError("Enter your project name.");
          setSubmitting(false);
          return;
        }
        const res = await createNearProject({
          name: projectName.trim(),
          tagline: projectTagline.trim(),
          description: projectTagline.trim(),
          trackSlug: ecosystem === "outside" ? "open-innovation" : projectTrack,
          ecosystem,
          videoUrl: newVideoUrl.trim(),
          repoUrl: projectRepoUrl.trim(),
          demoUrl: projectDemoUrl.trim(),
          xHandle: (verifiedXHandle || xHandleInput).trim().replace(/^@/, ""),
          keysExported: true,
        });
        onPublished(res.project, res.profile);
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  const tweetIntentHref = intentText
    ? `https://x.com/intent/tweet?text=${encodeURIComponent(intentText)}`
    : "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md sm:p-5"
      onClick={onClose}
    >
      <div
        className="no-scrollbar relative max-h-[92dvh] w-full max-w-[580px] overflow-y-auto rounded-[28px] border-2 border-[#2A3E49] bg-[#131F24] p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#00EC97]/40 bg-[#00EC97]/15 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-[#00EC97]">
              <Rocket className="size-3.5" /> NEAR Projects
            </div>
            <h2 className="mt-1.5 font-display text-[22px] font-bold leading-tight text-white">
              {isOwnerPostingMore
                ? `Post Another 𝕏 Video for ${selectedProject?.name}`
                : mode === "claim"
                  ? "Claim & Post 𝕏 Videos"
                  : "Add a New Project"}
            </h2>
            <p className="mt-0.5 text-[12.5px] font-semibold text-[#9EB3BF]">
              {isOwnerPostingMore
                ? "Just paste your new 𝕏 video link — your previous videos stay live in NEAR Projects."
                : mode === "claim"
                  ? "Connect your 𝕏 once — your projects link automatically so you can drop new 𝕏 video links anytime."
                  : "Launch any NEAR project (or a project outside NEAR) — it links automatically to your account."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex size-9 shrink-0 items-center justify-center rounded-full border border-[#2A3E49] bg-[#0E171D] text-[#9EB3BF] transition hover:border-white hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-1">
          <button
            type="button"
            onClick={() => {
              setMode("claim");
              setSubmitError("");
            }}
            className={`rounded-xl py-2 font-display text-[13px] font-bold transition ${
              mode === "claim"
                ? "bg-[#58CC02] text-[#0B1C04] shadow"
                : "text-[#9EB3BF] hover:text-white"
            }`}
          >
            {linkedProjects.length > 0 ? "🎬 Post 𝕏 Video" : "🎬 Claim / Post Video"}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("new");
              setSubmitError("");
            }}
            className={`rounded-xl py-2 font-display text-[13px] font-bold transition ${
              mode === "new"
                ? "bg-[#00EC97] text-[#062218] shadow"
                : "text-[#9EB3BF] hover:text-white"
            }`}
          >
            🚀 Add New Project
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {/* =============================================================== */}
          {/* STEP 1: KEY EXPORT (AUTO-COLLAPSES ONCE SAVED; REMAINS IN PROFILE) */}
          {/* =============================================================== */}
          {step1Done ? (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#58CC02]/40 bg-[#58CC02]/10 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <CheckCircle2 className="size-4 shrink-0 text-[#58CC02]" />
                <span className="truncate text-[12.5px] font-extrabold text-white">
                  NEAR Keys Saved
                </span>
                {accountId && (
                  <span className="font-mono-code hidden text-[11px] font-bold text-[#89E219] sm:inline">
                    {formatShortHexAccount(accountId)}
                  </span>
                )}
              </div>
              <span className="shrink-0 rounded-full bg-[#0E171D]/80 px-2.5 py-0.5 text-[10.5px] font-bold text-[#9EB3BF]">
                Manage anytime in Profile
              </span>
            </div>
          ) : (
            <section className="rounded-2xl border-2 border-[#FFC800]/55 bg-[#FFC800]/8 p-4">
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-[#FFC800] font-display text-[12px] font-bold text-[#291E00]">
                  1
                </span>
                <h3 className="font-display text-[15px] font-bold text-white">
                  Export &amp; Save Your NEAR Keys First
                </h3>
              </div>

              <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-[#FFC800]/30 bg-[#0E171D]/85 p-2.5">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-[#FFC800]" />
                <p className="text-[11.5px] font-semibold leading-relaxed text-[#D0E0E9]">
                  <strong className="text-[#FFC800]">Keys are NOT stored on our server.</strong> Your
                  Ed25519 private key lives only in this browser. Export and save your backup file now —
                  you can also manage or re-export it anytime in <strong className="text-white">Profile</strong>.
                </p>
              </div>

              {accountId && (
                <div className="mt-2.5 rounded-xl border border-[#2A3E49] bg-[#0E171D] px-3 py-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold uppercase tracking-wider text-[#6C8493]">
                      NEAR Implicit Account
                    </span>
                    <span className="font-mono-code font-bold text-[#89E219]">
                      {formatShortHexAccount(accountId)}
                    </span>
                  </div>
                  {publicKey && (
                    <p className="font-mono-code mt-1 truncate text-[10.5px] text-[#7A919E]">
                      {publicKey}
                    </p>
                  )}
                </div>
              )}

              <input
                type="password"
                autoComplete="new-password"
                value={backupPass}
                onChange={(e) => { setBackupPass(e.target.value); setBackupErr(""); }}
                placeholder="Backup passphrase (min 8 chars) — encrypts your key file"
                className="mt-3 h-9 w-full rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] px-3 text-[12px] font-bold text-white placeholder:text-[#526976] focus:border-[#FFC800] focus:outline-none"
              />
              {backupErr && <p className="mt-1 text-[11px] font-extrabold text-[#FF4B4B]">{backupErr}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={upgradingKey || !hasRealKey}
                  onClick={() => void handleDownloadKey()}
                  className="btn-duo btn-duo-yellow h-9 flex-1 gap-1.5 px-3 text-[12px]"
                >
                  <Download className="size-3.5" />
                  <span>{downloadedBackup ? "Downloaded .json!" : "Download Encrypted Backup"}</span>
                </button>
                <button
                  type="button"
                  disabled={upgradingKey || !hasRealKey}
                  onClick={handleCopyKey}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] px-3 text-[12px] font-extrabold text-[#D0E0E9] transition hover:border-[#58CC02] hover:text-white"
                >
                  {copiedBackup ? <Check className="size-3.5 text-[#58CC02]" /> : <Copy className="size-3.5" />}
                  <span>{copiedBackup ? "Saved!" : "Raw key"}</span>
                </button>
              </div>

              <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-[12px] font-bold text-[#D0E0E9]">
                <input
                  type="checkbox"
                  checked={confirmedSaved}
                  disabled={!keyExported}
                  onChange={(e) => setConfirmedSaved(e.target.checked)}
                  className="mt-0.5 size-4 rounded border-[#2A3E49] accent-[#58CC02]"
                />
                <span className={!keyExported ? "opacity-60" : ""}>
                  I have exported and saved my NEAR private key backup safely.
                </span>
              </label>
            </section>
          )}

          {/* =============================================================== */}
          {/* STEP 2: CONNECT X ACCOUNT (COLLAPSES ONCE VERIFIED!)            */}
          {/* =============================================================== */}
          {verifiedXHandle ? (
            <div className="rounded-2xl border border-[#1CB0F6]/40 bg-[#1CB0F6]/10 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 shrink-0 text-[#1CB0F6]" />
                  <span className="text-[12.5px] font-extrabold text-white">
                    Connected 𝕏 @{verifiedXHandle}
                  </span>
                </div>
                {linkedProjects.length > 0 && (
                  <span className="rounded-full bg-[#1CB0F6]/20 px-2.5 py-0.5 text-[10.5px] font-black text-[#7AD9FF]">
                    {linkedProjects.length} auto-linked project{linkedProjects.length > 1 ? "s" : ""}
                  </span>
                )}
              </div>
              {autoLinkedBanner && (
                <p className="mt-1 text-[11.5px] font-bold text-[#89E219]">{autoLinkedBanner}</p>
              )}
              {mode === "claim" &&
                suggestedHandle &&
                suggestedHandle.toLowerCase() !== verifiedXHandle.toLowerCase() && (
                  <p className="mt-1 text-[11.5px] font-bold text-[#FF7B7B]">
                    Note: This video was posted by @{suggestedHandle}. Connect @{suggestedHandle} to claim it.
                  </p>
                )}
            </div>
          ) : (
            <section
              className={`rounded-2xl border-2 p-4 transition ${
                !step1Done
                  ? "pointer-events-none border-[#20323C] bg-[#0E171D]/60 opacity-50"
                  : "border-[#2A3E49] bg-[#0E171D]"
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-[#2A3E49] font-display text-[12px] font-bold text-white">
                  {!step1Done ? <Lock className="size-3" /> : "2"}
                </span>
                <h3 className="font-display text-[15px] font-bold text-white">
                  Connect the 𝕏 Account You Posted With
                </h3>
              </div>

              <div className="mt-3 space-y-2.5">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] font-extrabold text-[#6C8493]">
                      @
                    </span>
                    <input
                      type="text"
                      value={xHandleInput.replace(/^@/, "")}
                      onChange={(e) => {
                        setXHandleInput(e.target.value.replace(/^@/, ""));
                        setXError("");
                      }}
                      placeholder={suggestedHandle || "your_x_handle"}
                      className="h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] pl-7 pr-3 text-[13px] font-bold text-white placeholder:text-[#526976] focus:border-[#1CB0F6] focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={xLoading}
                    onClick={() => void handleGenerateChallenge()}
                    className="btn-duo btn-duo-blue h-10 shrink-0 px-3.5 text-[12px]"
                  >
                    {xLoading ? "..." : challenge ? "Refresh Code" : "Get Code"}
                  </button>
                </div>

                {challenge && (
                  <div className="space-y-2.5 rounded-xl border border-[#1CB0F6]/35 bg-[#131F24] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                          Your 𝕏 Verification Code
                        </p>
                        <p className="font-mono-code text-[18px] font-black tracking-wider text-[#1CB0F6]">
                          {challenge.code}
                        </p>
                      </div>
                      {tweetIntentHref && (
                        <a
                          href={tweetIntentHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[#1CB0F6]/50 bg-[#1CB0F6]/15 px-3 text-[11.5px] font-extrabold text-[#7AD9FF] transition hover:bg-[#1CB0F6]/25"
                        >
                          Post on 𝕏 <ExternalLink className="size-3" />
                        </a>
                      )}
                    </div>

                    <p className="text-[11px] font-semibold leading-relaxed text-[#9EB3BF]">
                      <strong className="text-white">Option A (Auto-Link Now):</strong> Post on 𝕏, paste the link below, and click <strong className="text-white">Verify 𝕏</strong> — all your hackathon projects auto-link immediately.
                      <br />
                      <strong className="text-white">Option B (1-Step):</strong> Include{" "}
                      <code className="rounded bg-[#0E171D] px-1 py-0.5 text-[#7AD9FF]">{challenge.code}</code>{" "}
                      directly inside your new 𝕏 video post below.
                    </p>

                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={verifyTweetUrl}
                        onChange={(e) => {
                          setVerifyTweetUrl(e.target.value);
                          setXError("");
                        }}
                        placeholder="https://x.com/yourhandle/status/..."
                        className="h-9 flex-1 rounded-xl border border-[#2A3E49] bg-[#0E171D] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#1CB0F6] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={xLoading || !verifyTweetUrl.trim()}
                        onClick={() => void handleVerifyX()}
                        className="h-9 rounded-xl bg-[#1CB0F6] px-3 text-[12px] font-black text-[#041824] disabled:opacity-40"
                      >
                        Verify 𝕏
                      </button>
                    </div>
                  </div>
                )}

                {xError && <p className="text-[11.5px] font-extrabold text-[#FF4B4B]">{xError}</p>}
              </div>
            </section>
          )}

          {/* =============================================================== */}
          {/* STEP 3: POST NEW X VIDEO OR ADD NEW PROJECT (NEAR OR OUTSIDE)   */}
          {/* =============================================================== */}
          <section
            className={`rounded-2xl border-2 p-4 transition ${
              !step1Done || !step2Done
                ? "pointer-events-none border-[#20323C] bg-[#0E171D]/60 opacity-50"
                : "border-[#00EC97]/45 bg-[#0E171D]"
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="flex size-6 items-center justify-center rounded-full bg-[#00EC97] font-display text-[12px] font-bold text-[#062218]">
                {step1Done && verifiedXHandle ? "✓" : "3"}
              </span>
              <h3 className="font-display text-[15px] font-bold text-white">
                {mode === "claim" ? "Drop Your New 𝕏 Video Link" : "Project Details & 𝕏 Video Link"}
              </h3>
            </div>

            {mode === "claim" ? (
              <div className="mt-3 space-y-3">
                {/* Auto-linked Projects (1-tap selection — no re-searching!) */}
                {linkedProjects.length > 0 && !showManualSearch ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                        Your Linked Project{linkedProjects.length > 1 ? "s" : ""}
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowManualSearch(true)}
                        className="text-[11px] font-bold text-[#1CB0F6] hover:underline"
                      >
                        Link another project
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {linkedProjects.map((p) => {
                        const active = selectedProject?.slug === p.slug;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setSelectedProject(p)}
                            className={`inline-flex items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-[12.5px] font-bold transition ${
                              active
                                ? "border-[#00EC97] bg-[#00EC97]/15 text-white"
                                : "border-[#2A3E49] bg-[#131F24] text-[#9EB3BF] hover:border-[#58CC02] hover:text-white"
                            }`}
                          >
                            {active && <Check className="size-3.5 text-[#00EC97]" />}
                            <span>{p.name}</span>
                            {p.eventName === "OUTSIDE NEAR" && (
                              <span className="rounded bg-[#1CB0F6]/20 px-1.5 py-0.5 text-[9.5px] font-black text-[#7AD9FF]">
                                Outside NEAR
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : selectedProject && !showManualSearch ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#2A3E49] bg-[#131F24] p-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-display text-[14px] font-bold text-white">
                        {selectedProject.name}
                      </p>
                      <p className="truncate text-[11px] font-semibold text-[#9EB3BF]">
                        {suggestedHandle ? `Posted by @${suggestedHandle} on 𝕏` : selectedProject.slug}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowManualSearch(true)}
                      className="shrink-0 rounded-lg border border-[#2A3E49] px-2.5 py-1 text-[11px] font-bold text-[#9EB3BF] hover:text-white"
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                        Find Your Project
                      </label>
                      {linkedProjects.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowManualSearch(false)}
                          className="text-[11px] font-bold text-[#00EC97] hover:underline"
                        >
                          Back to linked projects
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#6C8493]" />
                      <input
                        type="text"
                        value={searchQ}
                        onChange={(e) => setSearchQ(e.target.value)}
                        placeholder="Search your hackathon project by name..."
                        className="h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] pl-9 pr-3 text-[13px] font-bold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                      />
                    </div>
                    {searching && (
                      <p className="text-[11px] font-bold text-[#7A919E]">Searching projects...</p>
                    )}
                    {searchResults.length > 0 && (
                      <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-[#2A3E49] bg-[#131F24] p-1.5">
                        {searchResults.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setSelectedProject(p);
                              setShowManualSearch(false);
                              const h = extractHandleFromProject(p);
                              if (h && !verifiedXHandle) setXHandleInput(h);
                            }}
                            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-bold text-white hover:bg-[#1A2A32]"
                          >
                            <span className="truncate">{p.name}</span>
                            <span className="ml-2 shrink-0 text-[10.5px] font-extrabold text-[#58CC02]">
                              Select
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    New 𝕏 Video Link *
                  </label>
                  <input
                    type="url"
                    required
                    value={newVideoUrl}
                    onChange={(e) => setNewVideoUrl(e.target.value)}
                    placeholder="https://x.com/yourhandle/status/..."
                    className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] px-3 text-[13px] font-semibold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    Caption / What&apos;s New (Optional)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={280}
                    value={updatePitch}
                    onChange={(e) => setUpdatePitch(e.target.value)}
                    placeholder="New feature, mainnet launch, demo clip..."
                    className="mt-1 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] p-2.5 text-[12.5px] font-semibold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                {/* Ecosystem Picker: NEAR Ecosystem vs Outside NEAR Ecosystem */}
                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    Ecosystem
                  </label>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setEcosystem("near")}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-[12.5px] font-extrabold transition ${
                        ecosystem === "near"
                          ? "border-[#00EC97] bg-[#00EC97]/15 text-white"
                          : "border-[#2A3E49] bg-[#131F24] text-[#9EB3BF] hover:text-white"
                      }`}
                    >
                      <Rocket className="size-3.5 text-[#00EC97]" />
                      <span>NEAR Ecosystem</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEcosystem("outside")}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-[12.5px] font-extrabold transition ${
                        ecosystem === "outside"
                          ? "border-[#1CB0F6] bg-[#1CB0F6]/15 text-white"
                          : "border-[#2A3E49] bg-[#131F24] text-[#9EB3BF] hover:text-white"
                      }`}
                    >
                      <Globe className="size-3.5 text-[#1CB0F6]" />
                      <span>Outside NEAR</span>
                    </button>
                  </div>
                </div>

                <div className={`grid grid-cols-1 gap-2.5 ${ecosystem === "near" ? "sm:grid-cols-2" : ""}`}>
                  <div>
                    <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                      Project Name *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={projectName}
                      onChange={(e) => setProjectName(e.target.value)}
                      placeholder={ecosystem === "near" ? "e.g. NearFlow" : "e.g. My Awesome App"}
                      className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] px-3 text-[13px] font-bold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                    />
                  </div>
                  {ecosystem === "near" && (
                    <div>
                      <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                        NEAR Category
                      </label>
                      <select
                        value={projectTrack}
                        onChange={(e) => setProjectTrack(e.target.value)}
                        className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] px-2.5 text-[12.5px] font-bold text-white focus:border-[#00EC97] focus:outline-none"
                      >
                        {tracks.length > 0 ? (
                          tracks.map((t) => (
                            <option key={t.slug} value={t.slug}>
                              {t.emoji} {t.name}
                            </option>
                          ))
                        ) : (
                          <option value="open-innovation">🚀 Open Innovation</option>
                        )}
                      </select>
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    𝕏 Demo Video Link *
                  </label>
                  <input
                    type="url"
                    required
                    value={newVideoUrl}
                    onChange={(e) => setNewVideoUrl(e.target.value)}
                    placeholder="https://x.com/yourhandle/status/..."
                    className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] px-3 text-[13px] font-semibold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    Short Pitch / Description
                  </label>
                  <textarea
                    rows={2}
                    maxLength={280}
                    value={projectTagline}
                    onChange={(e) => setProjectTagline(e.target.value)}
                    placeholder={
                      ecosystem === "near"
                        ? "What are you building on NEAR?"
                        : "What are you building? (Links automatically to your account)"
                    }
                    className="mt-1 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] p-2.5 text-[12.5px] font-semibold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                      GitHub Repo (Optional)
                    </label>
                    <input
                      type="url"
                      value={projectRepoUrl}
                      onChange={(e) => setProjectRepoUrl(e.target.value)}
                      placeholder="https://github.com/..."
                      className="mt-1 h-9 w-full rounded-xl border border-[#2A3E49] bg-[#131F24] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                      Live App / Website (Optional)
                    </label>
                    <input
                      type="url"
                      value={projectDemoUrl}
                      onChange={(e) => setProjectDemoUrl(e.target.value)}
                      placeholder="https://..."
                      className="mt-1 h-9 w-full rounded-xl border border-[#2A3E49] bg-[#131F24] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {submitError && (
            <div className="rounded-xl border border-[#FF4B4B]/40 bg-[#FF4B4B]/12 px-3.5 py-2.5 text-[12px] font-extrabold text-[#FF7B7B]">
              {submitError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-11 rounded-2xl border-2 border-[#2A3E49] px-4 text-[13px] font-extrabold text-[#9EB3BF] transition hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !step1Done || !step2Done}
              className="btn-duo btn-duo-green h-11 gap-2 px-5 text-[13.5px] disabled:opacity-45"
            >
              {submitting ? (
                <>
                  <Sparkles className="size-4 animate-spin" />
                  <span>Verifying &amp; Publishing...</span>
                </>
              ) : (
                <>
                  <KeyRound className="size-4" />
                  <span>
                    {isOwnerPostingMore
                      ? "Publish New 𝕏 Video"
                      : mode === "claim"
                        ? "Claim & Publish to NEAR Projects"
                        : ecosystem === "outside"
                          ? "Publish Outside-NEAR Project"
                          : "Publish NEAR Project"}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
