"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  KeyRound,
  Download,
  Check,
  ShieldAlert,
  ExternalLink,
  Rocket,
  Search,
  Sparkles,
  CheckCircle2,
  Globe,
} from "lucide-react";
import type { Project, TrackMeta, UserProfile, XVerification } from "@/lib/types";
import {
  claimProjectVideo,
  createNearProject,
  createXChallenge,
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

  const scrollBodyRef = useRef<HTMLFormElement | null>(null);
  const keySectionRef = useRef<HTMLElement | null>(null);
  const xSectionRef = useRef<HTMLElement | null>(null);

  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState<Project[]>([]);
  const [searching, setSearching] = useState(false);

  // NEAR Ed25519 keypair + export check
  const [accountId, setAccountId] = useState("");
  const [publicKey, setPublicKey] = useState("");
  const [hasRealKey, setHasRealKey] = useState(false);
  const [keyExported, setKeyExported] = useState(false);
  const [confirmedSaved, setConfirmedSaved] = useState(false);
  const [downloadedBackup, setDownloadedBackup] = useState(false);
  const [upgradingKey, setUpgradingKey] = useState(false);
  const [keyError, setKeyError] = useState("");

  // X Verification (public verification post; auto-links projects)
  const suggestedHandle = useMemo(() => extractHandleFromProject(selectedProject), [selectedProject]);
  const [xHandleInput, setXHandleInput] = useState(profile?.xHandle || suggestedHandle || "");
  const [challenge, setChallenge] = useState<XVerification | null>(null);
  const [intentText, setIntentText] = useState("");
  const [verifyTweetUrl, setVerifyTweetUrl] = useState("");
  const [xLoading, setXLoading] = useState(false);
  const [xError, setXError] = useState("");
  const [verifiedXHandle, setVerifiedXHandle] = useState(profile?.xHandle || "");
  const [autoLinkedBanner, setAutoLinkedBanner] = useState("");

  // Claim / Add Project fields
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

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    setSelectedProject(initialProject);
  }, [initialProject]);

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
        .catch(() => {
          setKeyError("Could not initialize browser keypair. Check site storage settings.");
        })
        .finally(() => setUpgradingKey(false));
    }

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

  // Debounced manual project search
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

  const switchMode = (nextMode: "claim" | "new") => {
    setMode(nextMode);
    setSubmitError("");
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleDownloadKey = () => {
    setKeyError("");
    const { handle } = getOrCreateJudgeIdentity();
    downloadRawKeyFile(handle);
    setKeyExported(true);
    setDownloadedBackup(true);
    setTimeout(() => setDownloadedBackup(false), 2500);
  };

  const handleGenerateChallenge = async () => {
    const clean = xHandleInput.trim().replace(/^@/, "");
    if (!clean) {
      setXError("Enter your X username first.");
      return;
    }
    setXError("");
    setXLoading(true);
    try {
      const res = await createXChallenge(clean);
      setChallenge(res.verification);
      setIntentText(res.intentText);
    } catch (err) {
      setXError(err instanceof Error ? err.message : "Failed to create code");
    } finally {
      setXLoading(false);
    }
  };

  const handleVerifyX = async () => {
    const clean = xHandleInput.trim().replace(/^@/, "");
    if (!verifyTweetUrl.trim()) {
      setXError("Paste your X verification post link.");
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
          `Linked ${deduped.length} project${deduped.length > 1 ? "s" : ""} for @${res.xHandle}.`,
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
    if (!newVideoUrl.trim()) {
      setSubmitError("Paste your 𝕏 video link.");
      return;
    }
    if (mode === "claim" && !selectedProject) {
      setSubmitError("Pick a project first.");
      return;
    }
    if (mode === "new" && !projectName.trim()) {
      setSubmitError("Enter a project name.");
      return;
    }
    if (!step1Done) {
      setSubmitError("Download and confirm your NEAR key backup below first.");
      keySectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (!step2Done) {
      setSubmitError("Connect or verify your 𝕏 handle below first.");
      xSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "claim") {
        const res = await claimProjectVideo(selectedProject!.slug, {
          xHandle: (verifiedXHandle || xHandleInput).trim().replace(/^@/, ""),
          newVideoUrl: newVideoUrl.trim(),
          updatePitch: updatePitch.trim(),
          keysExported: true,
        });
        onPublished(res.nearProject, res.profile);
      } else {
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
      setSubmitError(err instanceof Error ? err.message : "Publish failed");
    } finally {
      setSubmitting(false);
    }
  };

  const tweetIntentHref = intentText
    ? `https://x.com/intent/tweet?text=${encodeURIComponent(intentText)}`
    : "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-md sm:items-center sm:p-5"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[92dvh] w-full max-w-[560px] flex-col overflow-hidden rounded-t-[28px] border-2 border-[#2A3E49] bg-[#131F24] shadow-2xl overscroll-contain sm:rounded-[28px]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Top Header + Mode Tabs (always tappable & immediately switches view below) */}
        <div className="shrink-0 border-b border-[#20323C] bg-[#131F24] px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-[20px] font-bold leading-tight text-white">
                {isOwnerPostingMore
                  ? `Post to ${selectedProject?.name}`
                  : mode === "claim"
                    ? "Claim / Post 𝕏 Video"
                    : "Add Project"}
              </h2>
              <p className="mt-0.5 text-[12px] font-semibold text-[#9EB3BF]">
                {mode === "claim"
                  ? "Link an existing entry and drop a new 𝕏 video."
                  : "List a NEAR or outside project."}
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

          <div
            role="tablist"
            aria-label="Modal mode"
            className="mt-3 grid grid-cols-2 gap-2 rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "claim"}
              onClick={() => switchMode("claim")}
              className={`min-h-[42px] rounded-xl px-2 py-2 font-display text-[13px] font-bold transition ${
                mode === "claim"
                  ? "bg-[#58CC02] text-[#0B1C04] shadow"
                  : "text-[#9EB3BF] hover:text-white"
              }`}
            >
              {linkedProjects.length > 0 ? "🎬 Post Video" : "🎬 Claim Video"}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "new"}
              onClick={() => switchMode("new")}
              className={`min-h-[42px] rounded-xl px-2 py-2 font-display text-[13px] font-bold transition ${
                mode === "new"
                  ? "bg-[#00EC97] text-[#062218] shadow"
                  : "text-[#9EB3BF] hover:text-white"
              }`}
            >
              🚀 Add New Project
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <form
          ref={scrollBodyRef}
          onSubmit={handleSubmit}
          className="no-scrollbar flex-1 overflow-y-auto px-4 py-4 sm:px-6"
        >
          <div className="space-y-3.5 pb-[env(safe-area-inset-bottom)]">
            {/* =============================================================== */}
            {/* ACTIVE TAB FORM FIRST (IMMEDIATELY VISIBLE WHEN TAPPING TABS)   */}
            {/* =============================================================== */}
            <section className="rounded-2xl border-2 border-[#00EC97]/40 bg-[#0E171D] p-3.5 sm:p-4">
              {mode === "claim" ? (
                <div className="space-y-3">
                  {linkedProjects.length > 0 && !showManualSearch ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                          Your Projects
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowManualSearch(true)}
                          className="min-h-[28px] px-1 text-[11px] font-bold text-[#1CB0F6] hover:underline"
                        >
                          Search other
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
                              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-[12.5px] font-bold transition ${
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
                          {suggestedHandle ? `@${suggestedHandle}` : selectedProject.slug}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowManualSearch(true)}
                        className="min-h-[34px] shrink-0 rounded-lg border border-[#2A3E49] px-2.5 py-1 text-[11px] font-bold text-[#9EB3BF] hover:text-white"
                      >
                        Change
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                          Find Project
                        </label>
                        {linkedProjects.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowManualSearch(false)}
                            className="min-h-[28px] text-[11px] font-bold text-[#00EC97] hover:underline"
                          >
                            Back to linked
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#6C8493]" />
                        <input
                          type="text"
                          value={searchQ}
                          onChange={(e) => setSearchQ(e.target.value)}
                          placeholder="Search project name..."
                          className="h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] pl-9 pr-3 text-[13px] font-bold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                        />
                      </div>
                      {searching && (
                        <p className="text-[11px] font-bold text-[#7A919E]">Searching...</p>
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
                              className="flex min-h-[38px] w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-bold text-white hover:bg-[#1A2A32]"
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
                      value={newVideoUrl}
                      onChange={(e) => setNewVideoUrl(e.target.value)}
                      placeholder="https://x.com/handle/status/..."
                      className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] px-3 text-[13px] font-semibold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                      Caption (Optional)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={280}
                      value={updatePitch}
                      onChange={(e) => setUpdatePitch(e.target.value)}
                      placeholder="What shipped in this clip?"
                      className="mt-1 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] p-2.5 text-[12.5px] font-semibold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                      Ecosystem
                    </label>
                    <div className="mt-1 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setEcosystem("near")}
                        className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-[12.5px] font-extrabold transition ${
                          ecosystem === "near"
                            ? "border-[#00EC97] bg-[#00EC97]/15 text-white"
                            : "border-[#2A3E49] bg-[#131F24] text-[#9EB3BF] hover:text-white"
                        }`}
                      >
                        <Rocket className="size-3.5 text-[#00EC97]" />
                        <span>NEAR</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEcosystem("outside")}
                        className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-[12.5px] font-extrabold transition ${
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
                        maxLength={80}
                        value={projectName}
                        onChange={(e) => setProjectName(e.target.value)}
                        placeholder="Project name"
                        className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] px-3 text-[13px] font-bold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                      />
                    </div>
                    {ecosystem === "near" && (
                      <div>
                        <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                          Track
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
                      value={newVideoUrl}
                      onChange={(e) => setNewVideoUrl(e.target.value)}
                      placeholder="https://x.com/handle/status/..."
                      className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] px-3 text-[13px] font-semibold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                      Pitch
                    </label>
                    <textarea
                      rows={2}
                      maxLength={280}
                      value={projectTagline}
                      onChange={(e) => setProjectTagline(e.target.value)}
                      placeholder="1-line description"
                      className="mt-1 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] p-2.5 text-[12.5px] font-semibold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                        Repo (Optional)
                      </label>
                      <input
                        type="url"
                        value={projectRepoUrl}
                        onChange={(e) => setProjectRepoUrl(e.target.value)}
                        placeholder="https://github.com/..."
                        className="mt-1 h-10 w-full rounded-xl border border-[#2A3E49] bg-[#131F24] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                        Website (Optional)
                      </label>
                      <input
                        type="url"
                        value={projectDemoUrl}
                        onChange={(e) => setProjectDemoUrl(e.target.value)}
                        placeholder="https://..."
                        className="mt-1 h-10 w-full rounded-xl border border-[#2A3E49] bg-[#131F24] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#00EC97] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* =============================================================== */}
            {/* GATE 1: NEAR KEY BACKUP (COMPACT WHEN NEEDED, COLLAPSES DONE)   */}
            {/* =============================================================== */}
            {step1Done ? (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#58CC02]/40 bg-[#58CC02]/10 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <CheckCircle2 className="size-4 shrink-0 text-[#58CC02]" />
                  <span className="truncate text-[12.5px] font-extrabold text-white">
                    NEAR Key Saved
                  </span>
                  {accountId && (
                    <span className="font-mono-code hidden text-[11px] font-bold text-[#89E219] sm:inline">
                      {formatShortHexAccount(accountId)}
                    </span>
                  )}
                </div>
                <span className="shrink-0 rounded-full bg-[#0E171D]/80 px-2.5 py-0.5 text-[10.5px] font-bold text-[#9EB3BF]">
                  Profile
                </span>
              </div>
            ) : (
              <section
                ref={keySectionRef}
                className="rounded-2xl border-2 border-[#FFC800]/55 bg-[#FFC800]/8 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="size-4 shrink-0 text-[#FFC800]" />
                    <h3 className="font-display text-[14px] font-bold text-white">
                      1. Export NEAR Key
                    </h3>
                  </div>
                  {accountId && (
                    <span className="font-mono-code text-[11px] font-bold text-[#89E219]">
                      {formatShortHexAccount(accountId)}
                    </span>
                  )}
                </div>

                <p className="mt-1.5 text-[11.5px] font-semibold text-[#D0E0E9]">
                  Keys stay in this browser. Download and keep a backup before publishing.
                </p>

                {publicKey && (
                  <p className="font-mono-code mt-1 truncate text-[10px] text-[#7A919E]">
                    {publicKey}
                  </p>
                )}

                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={upgradingKey || !hasRealKey}
                    onClick={handleDownloadKey}
                    className="btn-duo btn-duo-yellow h-10 flex-1 gap-1.5 px-3 text-[12px]"
                  >
                    <Download className="size-3.5" />
                    <span>{downloadedBackup ? "Saved!" : "Download Key (.json)"}</span>
                  </button>
                </div>

                <label className="mt-2.5 flex min-h-[36px] cursor-pointer items-center gap-2.5 text-[12px] font-bold text-[#D0E0E9]">
                  <input
                    type="checkbox"
                    checked={confirmedSaved}
                    disabled={!keyExported}
                    onChange={(e) => setConfirmedSaved(e.target.checked)}
                    className="size-4 shrink-0 rounded border-[#2A3E49] accent-[#58CC02]"
                  />
                  <span className={!keyExported ? "opacity-60" : ""}>
                    I saved my NEAR key backup
                  </span>
                </label>
                {keyError && <p className="mt-1 text-[11px] font-extrabold text-[#FF4B4B]">{keyError}</p>}
              </section>
            )}

            {/* =============================================================== */}
            {/* GATE 2: CONNECT X ACCOUNT (COLLAPSES ONCE VERIFIED)             */}
            {/* =============================================================== */}
            {verifiedXHandle ? (
              <div className="rounded-2xl border border-[#1CB0F6]/40 bg-[#1CB0F6]/10 px-3.5 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="size-4 shrink-0 text-[#1CB0F6]" />
                    <span className="text-[12.5px] font-extrabold text-white">
                      𝕏 @{verifiedXHandle}
                    </span>
                  </div>
                  {linkedProjects.length > 0 && (
                    <span className="rounded-full bg-[#1CB0F6]/20 px-2.5 py-0.5 text-[10.5px] font-black text-[#7AD9FF]">
                      {linkedProjects.length} linked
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
                      Video posted by @{suggestedHandle}. Connect @{suggestedHandle} to claim.
                    </p>
                  )}
              </div>
            ) : (
              <section
                ref={xSectionRef}
                className="rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-[14px] font-bold text-white">
                    2. Verify 𝕏 Account
                  </h3>
                  {challenge && (
                    <span className="font-mono-code text-[12px] font-black text-[#1CB0F6]">
                      {challenge.code}
                    </span>
                  )}
                </div>

                <div className="mt-2.5 space-y-2.5">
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
                      {xLoading ? "..." : challenge ? "New Code" : "Get Code"}
                    </button>
                  </div>

                  {challenge && (
                    <div className="space-y-2 rounded-xl border border-[#1CB0F6]/35 bg-[#131F24] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-mono-code text-[16px] font-black tracking-wider text-[#1CB0F6]">
                          {challenge.code}
                        </p>
                        {tweetIntentHref && (
                          <a
                            href={tweetIntentHref}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#1CB0F6]/50 bg-[#1CB0F6]/15 px-3 text-[11.5px] font-extrabold text-[#7AD9FF] transition hover:bg-[#1CB0F6]/25"
                          >
                            Post on 𝕏 <ExternalLink className="size-3" />
                          </a>
                        )}
                      </div>

                      <p className="text-[11px] font-semibold leading-snug text-[#9EB3BF]">
                        Post <code className="rounded bg-[#0E171D] px-1 text-[#7AD9FF]">{challenge.code}</code> on 𝕏 and paste the tweet link, or include it in your video tweet above.
                      </p>

                      <div className="flex gap-2">
                        <input
                          type="url"
                          value={verifyTweetUrl}
                          onChange={(e) => {
                            setVerifyTweetUrl(e.target.value);
                            setXError("");
                          }}
                          placeholder="https://x.com/handle/status/..."
                          className="h-10 flex-1 rounded-xl border border-[#2A3E49] bg-[#0E171D] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#1CB0F6] focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={xLoading || !verifyTweetUrl.trim()}
                          onClick={() => void handleVerifyX()}
                          className="h-10 rounded-xl bg-[#1CB0F6] px-3.5 text-[12px] font-black text-[#041824] disabled:opacity-40"
                        >
                          Verify
                        </button>
                      </div>
                    </div>
                  )}

                  {xError && <p className="text-[11.5px] font-extrabold text-[#FF4B4B]">{xError}</p>}
                </div>
              </section>
            )}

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
                disabled={submitting}
                className="btn-duo btn-duo-green h-11 flex-1 gap-2 px-5 text-[13.5px] disabled:opacity-45 sm:flex-none"
              >
                {submitting ? (
                  <>
                    <Sparkles className="size-4 animate-spin" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="size-4" />
                    <span>
                      {isOwnerPostingMore
                        ? "Post Video"
                        : mode === "claim"
                          ? "Claim & Publish"
                          : "Publish Project"}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
