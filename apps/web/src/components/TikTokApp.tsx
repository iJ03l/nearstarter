"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Sparkles,
  Users,
  Flame,
  Compass,
  User,
  Search,
  ChevronUp,
  ChevronDown,
  Scale,
  X,
  Eye,
  Rocket,
  Plus,
  Layers,
} from "lucide-react";
import type {
  Project,
  TrackCriterionMeta,
  TrackMeta,
  TrackStats,
  UserProfile,
  VisitorStats,
} from "@/lib/types";
import {
  fetchFeed,
  fetchProfile,
  fetchProject,
  fetchTracks,
  formatShortHexAccount,
  getOrCreateJudgeIdentity,
  getRecentlySeenIds,
  pingVisitors,
  recordSeenProjectId,
  sendEngagement,
  submitHumanVerdict,
} from "@/lib/api";
import {
  buyTokenOnRhea,
  getNearBalance,
  parseNearToYocto,
  quoteRheaSwap,
  WRAP_NEAR,
} from "@/lib/nearly";
import { recordBackedReceipt } from "@/lib/social";
import { logAppError } from "@/lib/error-logger";
import { BrandLogo, NearstarterMascot } from "./BrandLogo";
import { BrandProductCard } from "./BrandProductCard";
import { ProjectReelCard } from "./ProjectReelCard";
import { CommentsDrawer } from "./CommentsDrawer";
import { RubricDrawer } from "./RubricDrawer";
import { TracksView } from "./TracksView";
import { LaunchView } from "./LaunchView";
import { ProfileView } from "./ProfileView";
import { SearchOverlay } from "./SearchOverlay";
import { ShareCardModal } from "./ShareCardModal";
import { ClaimProjectModal } from "./ClaimProjectModal";
import { TokenDrawer } from "./TokenDrawer";

type MainTab = "fyp" | "community" | "near-projects" | "launch" | "tracks" | "profile";
type SideDrawer = "none" | "comments" | "rubric" | "token";

const FALLBACK_TRACK: TrackMeta = {
  slug: "open-innovation",
  shortId: "open",
  name: "Open Innovation",
  prize1stUsd: 10000,
  prize2ndUsd: 3000,
  prize3rdUsd: 2000,
  color: "#58CC02",
  emoji: "🚀",
  description: "Explore new ways for money, intelligence and ownership to work together on NEAR.",
  requirements: "",
  techMarkers: [],
  judgingCriteria: [],
};

export function TikTokApp({ initialPinSlug = "" }: { initialPinSlug?: string }) {
  const [activeTab, setActiveTab] = useState<MainTab>("fyp");
  const [communityFilter, setCommunityFilter] = useState<"top" | "disputed">("top");
  const [selectedTrack, setSelectedTrack] = useState<string>("all");
  const [pinSlug, setPinSlug] = useState<string>(initialPinSlug);

  // Feed state
  const [feed, setFeed] = useState<Project[]>([]);
  const [totalProjects, setTotalProjects] = useState<number>(2465);
  const [loadingFeed, setLoadingFeed] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [hasMore, setHasMore] = useState<boolean>(true);
  const [feedError, setFeedError] = useState<string>("");

  // Active reel index + watch-time telemetry
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [jumpSeq, setJumpSeq] = useState<number>(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const watchStartRef = useRef<{ projectId: string; trackSlug: string; ts: number } | null>(null);
  const impressedRef = useRef<Set<string>>(new Set());
  const skipReloadSlugRef = useRef<string | null>(null);
  const jumpRequestIdRef = useRef<number>(0);

  // Right drawers & overlays
  const [drawer, setDrawer] = useState<SideDrawer>("none");
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [shareProject, setShareProject] = useState<Project | null>(null);
  const [claimModal, setClaimModal] = useState<{
    open: boolean;
    mode: "claim" | "new";
    project: Project | null;
  }>({ open: false, mode: "claim", project: null });
  const [launchTargetProject, setLaunchTargetProject] = useState<Project | null>(null);

  // Metadata, judge profile & live visitor stats
  const [tracks, setTracks] = useState<TrackMeta[]>([]);
  const [trackStats, setTrackStats] = useState<TrackStats[]>([]);
  const [grandCriteria, setGrandCriteria] = useState<TrackCriterionMeta[]>([]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [visitors, setVisitors] = useState<VisitorStats | null>(null);

  // Optimistic voting, audio, visibility & toast feedback
  const [muted, setMuted] = useState<boolean>(true);
  const [pageVisible, setPageVisible] = useState<boolean>(true);
  const [localHexId, setLocalHexId] = useState<string>("");
  const [votingMap, setVotingMap] = useState<Record<string, boolean>>({});
  const [backingMap, setBackingMap] = useState<Record<string, boolean>>({});
  const [xpPop, setXpPop] = useState<{ projectId: string; key: number; label: string } | null>(null);
  const [backBubble, setBackBubble] = useState<{ projectId: string; key: number; label: string } | null>(null);
  const [toast, setToast] = useState<string>("");

  const showBrandCard = activeTab === "fyp" && !pinSlug && selectedTrack === "all";
  const projectOffset = showBrandCard ? 1 : 0;
  const totalReels = feed.length + projectOffset;

  const trackBySlug = useMemo(() => {
    const m = new Map<string, TrackMeta>();
    for (const t of tracks) m.set(t.slug, t);
    return m;
  }, [tracks]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? "" : prev));
    }, 2400);
  }, []);

  // Pause active video whenever browser tab loses visibility
  useEffect(() => {
    const onVis = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Load hex NEAR account, tracks rubric metadata, judge profile & live visitors
  useEffect(() => {
    const id = getOrCreateJudgeIdentity();
    setLocalHexId(id.userId);

    void fetchTracks()
      .then((res) => {
        setTracks(res.tracks);
        setTrackStats(res.stats);
        setGrandCriteria(res.grandPrizeCriteria);
      })
      .catch(() => {});

    void fetchProfile()
      .then((res) => setProfile(res.profile))
      .catch(() => {});

    const beat = () => {
      if (document.visibilityState === "hidden") return;
      void pingVisitors()
        .then((res) => setVisitors(res))
        .catch(() => {});
    };
    beat();
    const timer = window.setInterval(beat, 45_000);
    window.addEventListener("focus", beat);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", beat);
    };
  }, []);

  const feedMode: "fyp" | "community" | "disputed" | "near-projects" =
    activeTab === "community"
      ? communityFilter === "disputed"
        ? "disputed"
        : "community"
      : activeTab === "near-projects"
        ? "near-projects"
        : "fyp";

  const resetScrollToTop = useCallback(() => {
    const root = scrollRef.current;
    if (!root) return;
    root.style.scrollBehavior = "auto";
    root.scrollTop = 0;
    window.requestAnimationFrame(() => {
      if (scrollRef.current) {
        scrollRef.current.scrollTop = 0;
        scrollRef.current.style.scrollBehavior = "";
      }
    });
  }, []);

  // Initial feed load whenever mode, track filter, or pinned project changes
  const loadInitialFeed = useCallback(async () => {
    setLoadingFeed(true);
    setFeedError("");
    setActiveIndex(0);
    setDrawer("none");
    try {
      const useOffset = feedMode === "community" || feedMode === "near-projects";
      const recentExclude =
        feedMode === "fyp" ? getRecentlySeenIds(80) : undefined;
      const res = await fetchFeed({
        mode: feedMode,
        track: selectedTrack,
        limit: 8,
        offset: useOffset ? 0 : undefined,
        exclude: recentExclude,
        pin: pinSlug || undefined,
      });
      setFeed(res.items);
      if (feedMode !== "near-projects") {
        setTotalProjects(res.totalProjects || 2465);
      }
      setHasMore(res.hasMore);
      setJumpSeq((s) => s + 1);
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : "Failed to load feed");
    } finally {
      setLoadingFeed(false);
    }
  }, [feedMode, selectedTrack, pinSlug]);

  useEffect(() => {
    if (activeTab === "fyp" || activeTab === "community" || activeTab === "near-projects") {
      if (skipReloadSlugRef.current && skipReloadSlugRef.current === pinSlug && activeTab === "fyp") {
        skipReloadSlugRef.current = null;
        return;
      }
      void loadInitialFeed();
    }
  }, [activeTab, pinSlug, loadInitialFeed]);

  // Ensure scroll viewport reliably snaps to top reel after initial load or search jump
  useEffect(() => {
    if (!loadingFeed && jumpSeq > 0) {
      resetScrollToTop();
    }
  }, [loadingFeed, jumpSeq, resetScrollToTop]);

  // Load more projects as viewer approaches end of feed
  const loadMoreFeed = useCallback(async () => {
    if (loadingMore || !hasMore || feed.length === 0) return;
    setLoadingMore(true);
    try {
      const useOffset = feedMode === "community" || feedMode === "near-projects";
      const exclude = useOffset
        ? undefined
        : Array.from(
            new Set([
              ...(feedMode === "fyp" ? getRecentlySeenIds(60) : []),
              ...feed.map((p) => p.id),
            ]),
          );
      const res = await fetchFeed({
        mode: feedMode,
        track: selectedTrack,
        limit: 8,
        offset: useOffset ? feed.length : undefined,
        exclude,
      });
      if (res.items.length === 0) {
        setHasMore(false);
      } else {
        setFeed((prev) => {
          const existing = new Set(prev.map((x) => x.id));
          const unique = res.items.filter((x) => !existing.has(x.id));
          return [...prev, ...unique];
        });
        setHasMore(res.hasMore);
      }
    } catch {
      // retry next scroll
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, feed, feedMode, selectedTrack]);

  // Prefetch next batch when within 3 reels of bottom
  useEffect(() => {
    if (
      (activeTab === "fyp" || activeTab === "community" || activeTab === "near-projects") &&
      feed.length > 0 &&
      activeIndex >= totalReels - 3
    ) {
      void loadMoreFeed();
    }
  }, [activeIndex, totalReels, feed.length, activeTab, loadMoreFeed]);

  // Flush watch / quick_skip telemetry when leaving active reel
  const flushWatchSignal = useCallback(() => {
    const cur = watchStartRef.current;
    if (!cur) return;
    const elapsed = Date.now() - cur.ts;
    watchStartRef.current = null;
    if (elapsed < 400) return;
    sendEngagement({
      projectId: cur.projectId,
      eventType: elapsed < 1500 ? "quick_skip" : "watch",
      watchMs: elapsed,
      trackSlug: cur.trackSlug,
    });
  }, []);

  // Bulletproof single-active-reel detection: IntersectionObserver + rAF scroll position sync
  useEffect(() => {
    if (activeTab !== "fyp" && activeTab !== "community" && activeTab !== "near-projects") return;
    const root = scrollRef.current;
    if (!root || totalReels === 0 || loadingFeed) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0.55;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= bestRatio) {
            const idx = Number(entry.target.getAttribute("data-reel-index"));
            if (!Number.isNaN(idx)) {
              bestRatio = entry.intersectionRatio;
              bestIdx = idx;
            }
          }
        }
        if (bestIdx >= 0) {
          setActiveIndex(bestIdx);
        }
      },
      { root, threshold: [0.55, 0.75, 0.9] },
    );

    root.querySelectorAll("[data-reel-index]").forEach((el) => observer.observe(el));

    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const h = root.clientHeight;
        if (h <= 0) return;
        const idx = Math.max(0, Math.min(totalReels - 1, Math.round(root.scrollTop / h)));
        setActiveIndex((prev) => (prev === idx ? prev : idx));
      });
    };

    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      root.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [loadingFeed, feed.length, projectOffset, totalReels, activeTab]);

  // Record impression + start dwell timer whenever activeIndex changes
  useEffect(() => {
    if (activeTab !== "fyp" && activeTab !== "community" && activeTab !== "near-projects") {
      flushWatchSignal();
      return;
    }
    const projectIdx = activeIndex - projectOffset;
    const proj = projectIdx >= 0 ? feed[projectIdx] : null;
    if (!proj) {
      flushWatchSignal();
      return;
    }

    flushWatchSignal();
    watchStartRef.current = {
      projectId: proj.id,
      trackSlug: proj.primaryTrack,
      ts: Date.now(),
    };

    if (!impressedRef.current.has(proj.id)) {
      impressedRef.current.add(proj.id);
      recordSeenProjectId(proj.id);
      sendEngagement({
        projectId: proj.id,
        eventType: "impression",
        trackSlug: proj.primaryTrack,
      });
    }
  }, [activeIndex, projectOffset, feed, activeTab, flushWatchSignal]);

  // Flush dwell time on page unload
  useEffect(() => {
    const onHide = () => flushWatchSignal();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      flushWatchSignal();
    };
  }, [flushWatchSignal]);

  const scrollToIndex = useCallback(
    (nextIdx: number) => {
      const bounded = Math.max(0, Math.min(totalReels - 1, nextIdx));
      const el = cardRefs.current.get(bounded);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [totalReels],
  );

  // TikTok Desktop Keyboard Shortcuts (↑ / ↓ / J / K / C / R / Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        setDrawer("none");
        setSearchOpen(false);
        setShareProject(null);
        return;
      }
      if (activeTab !== "fyp" && activeTab !== "community" && activeTab !== "near-projects") return;

      if (e.key === "ArrowDown" || e.key.toLowerCase() === "j") {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === "ArrowUp" || e.key.toLowerCase() === "k") {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      } else if (e.key.toLowerCase() === "c") {
        setDrawer((d) => (d === "comments" ? "none" : "comments"));
      } else if (e.key.toLowerCase() === "r") {
        setDrawer((d) => (d === "rubric" ? "none" : "rubric"));
      } else if (e.key.toLowerCase() === "m") {
        setMuted((m) => !m);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTab, activeIndex, scrollToIndex]);

  // Handle human rating: AI Right vs AI Wrong
  const handleVote = useCallback(
    async (project: Project, verdict: "correct" | "incorrect", direction?: "higher" | "lower") => {
      if (votingMap[project.id]) return;
      setVotingMap((m) => ({ ...m, [project.id]: true }));
      try {
        const res = await submitHumanVerdict(project.slug, verdict, direction);
        setFeed((prev) =>
          prev.map((p) =>
            p.id === project.id
              ? {
                  ...p,
                  userVerdict: res.userVerdict,
                  userVerdictDirection: res.userVerdictDirection,
                  humanCorrectCount: res.humanCorrectCount,
                  humanIncorrectCount: res.humanIncorrectCount,
                  humanTooLowCount: res.humanTooLowCount,
                  humanTooHighCount: res.humanTooHighCount,
                }
              : p,
          ),
        );
        if (res.profile) {
          setProfile(res.profile);
        }
        const dirLabel =
          direction === "higher"
            ? "↑ Marked Underrated!"
            : direction === "lower"
              ? "↓ Marked Overrated!"
              : verdict === "correct"
                ? "✓ Switched to AI Right"
                : "✗ Disputed — pick ↑ or ↓";
        setXpPop({
          projectId: project.id,
          key: Date.now(),
          label:
            res.xpDelta > 0
              ? `+${res.xpDelta} XP · ${verdict === "correct" ? "AI Verified!" : direction === "higher" ? "Underrated ↑" : direction === "lower" ? "Overrated ↓" : "AI Disputed!"}`
              : dirLabel,
        });
      } catch {
        showToast("Could not save rating — check connection.");
      } finally {
        setVotingMap((m) => ({ ...m, [project.id]: false }));
      }
    },
    [votingMap, showToast],
  );

  const triggerBackCelebration = useCallback(
    (project: Project, nearSpent: number, txHash: string) => {
      const sym = (project.tokenSymbol || project.tokenAccount?.split(".")[0] || "TOKEN").toUpperCase();
      if (project.tokenAccount) {
        recordBackedReceipt({
          projectId: project.id,
          projectSlug: project.slug,
          projectName: project.name,
          tokenAccount: project.tokenAccount,
          tokenSymbol: sym,
          nearSpent,
          txHash,
          backedAt: new Date().toISOString(),
        });
      }
      const actor = profile?.xHandle
        ? `@${profile.xHandle}`
        : profile?.handle || formatShortHexAccount(localHexId || "you");
      const msg = `${actor} backed $${sym} +${nearSpent} Ⓝ`;
      setBackBubble({ projectId: project.id, key: Date.now(), label: msg });
      showToast(`⚡ ${msg} confirmed on NEAR!`);
    },
    [profile?.xHandle, profile?.handle, localHexId, showToast],
  );

  const handleQuickBack = useCallback(
    async (project: Project) => {
      const tokenAccount = project.tokenAccount?.trim();
      const poolId = project.tokenPoolId?.trim();
      if (!tokenAccount || !poolId || backingMap[project.id]) return;

      const sym = (project.tokenSymbol || tokenAccount.split(".")[0]).toUpperCase();
      setBackingMap((m) => ({ ...m, [project.id]: true }));
      try {
        const id = getOrCreateJudgeIdentity();
        const bal = await getNearBalance(id.userId);
        // 0.1 NEAR swap + ~0.215 NEAR upfront gas/storage lock
        const minUpfront = 315_000_000_000_000_000_000_000n;
        if (BigInt(bal.availableYocto || bal.yocto || "0") < minUpfront) {
          showToast(
            `Need ~0.32 Ⓝ free to 1-tap back $${sym} (0.1 Ⓝ + gas lock). Fund ${formatShortHexAccount(id.userId)} in Profile.`,
          );
          setDrawer("token");
          return;
        }

        const nearYocto = parseNearToYocto("0.1");
        let minOut = "1";
        try {
          const q = await quoteRheaSwap({
            poolId,
            inputToken: WRAP_NEAR,
            outputToken: tokenAccount,
            inputAmount: nearYocto,
          });
          if (q && q !== "0") {
            minOut = ((BigInt(q) * 95n) / 100n).toString();
          }
        } catch {
          // fallback to minOut = "1"
        }

        const txHash = await buyTokenOnRhea({
          tokenAccount,
          poolId,
          nearAmountYocto: nearYocto,
          minOutputAmount: minOut,
        });
        triggerBackCelebration(project, 0.1, txHash);
      } catch (err) {
        const parsed = logAppError(err, "quickBack", { tokenAccount, poolId });
        showToast(parsed.message);
      } finally {
        setBackingMap((m) => ({ ...m, [project.id]: false }));
      }
    },
    [backingMap, showToast, triggerBackCelebration],
  );

  const handleShare = useCallback((project: Project) => {
    const shareUrl = `${window.location.origin}/p/${encodeURIComponent(project.slug)}`;
    sendEngagement({
      projectId: project.id,
      eventType: "share",
      trackSlug: project.primaryTrack,
    });
    setFeed((prev) =>
      prev.map((p) => (p.id === project.id ? { ...p, sharesCount: p.sharesCount + 1 } : p)),
    );
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(shareUrl);
    }
    setShareProject(project);
  }, []);

  const handleJumpToProject = useCallback(
    (project: Project) => {
      const reqId = ++jumpRequestIdRef.current;
      const willTriggerReload =
        feedMode !== "fyp" || selectedTrack !== "all" || pinSlug !== project.slug;
      skipReloadSlugRef.current = willTriggerReload ? project.slug : null;

      const needsFeedTail = activeTab !== "fyp" || selectedTrack !== "all" || feed.length < 3;

      setDrawer("none");
      setFeedError("");
      setLoadingFeed(false);
      setActiveIndex(0);
      setSelectedTrack("all");
      setPinSlug(project.slug);
      setActiveTab("fyp");

      // Immediately move/promote the clicked project to top of the feed (index 0)
      setFeed((prev) => [
        { ...project, fypReason: "Selected project" },
        ...prev.filter((x) => x.id !== project.id),
      ]);
      setJumpSeq((s) => s + 1);
      window.requestAnimationFrame(() => resetScrollToTop());

      // Hydrate full AI Judge rubric, user verdict & playable X media cleanly into index 0
      void fetchProject(project.slug)
        .then((res) => {
          if (jumpRequestIdRef.current !== reqId || !res.project) return;
          setFeed((prev) => {
            const hydrated = { ...res.project, fypReason: "Selected project" };
            const rest = prev.filter((x) => x.id !== res.project.id);
            return [hydrated, ...rest];
          });
        })
        .catch(() => {});

      // Refresh trailing recommendations if jumping in from another tab/track filter
      if (needsFeedTail) {
        void fetchFeed({
          mode: "fyp",
          track: "all",
          limit: 8,
          pin: project.slug,
        })
          .then((res) => {
            if (jumpRequestIdRef.current !== reqId) return;
            setTotalProjects(res.totalProjects || 2465);
            setHasMore(res.hasMore);
            setFeed((prev) => {
              const head = prev[0]?.id === project.id ? prev[0] : res.items[0] || project;
              const tail = res.items.filter((x) => x.id !== head.id);
              return [head, ...tail];
            });
          })
          .catch(() => {});
      }
    },
    [activeTab, feedMode, selectedTrack, pinSlug, feed.length, resetScrollToTop],
  );

  const handleLaunchTrack = useCallback((slug: string) => {
    setPinSlug("");
    setSelectedTrack(slug);
    setActiveTab("fyp");
  }, []);

  const handleCommentPosted = useCallback((projectId: string, xpDelta: number) => {
    setFeed((prev) =>
      prev.map((p) => (p.id === projectId ? { ...p, commentsCount: p.commentsCount + 1 } : p)),
    );
    setProfile((prev) =>
      prev
        ? { ...prev, xp: prev.xp + xpDelta, commentsCount: prev.commentsCount + 1 }
        : prev,
    );
  }, []);

  const activeProjectIdx = activeIndex - projectOffset;
  const activeProject = activeProjectIdx >= 0 ? feed[activeProjectIdx] ?? null : null;
  const activeTrackMeta = activeProject
    ? trackBySlug.get(activeProject.primaryTrack) ?? FALLBACK_TRACK
    : FALLBACK_TRACK;
  const isFeedView =
    activeTab === "fyp" ||
    activeTab === "community" ||
    activeTab === "near-projects";

  return (
    <div className="relative flex h-dvh w-screen overflow-hidden bg-[#0E171D] text-[#F3F8FA]">
      {/* ===================================================================== */}
      {/* DESKTOP / TABLET LEFT SIDEBAR (EXACT TIKTOK WEB NAVIGATION RAIL)      */}
      {/* ===================================================================== */}
      <aside className="hidden h-dvh shrink-0 flex-col border-r-2 border-[#20323C] bg-[#131F24] md:flex md:w-[76px] lg:w-[248px]">
        {/* Logo */}
        <div className="flex h-[68px] items-center justify-center px-3 lg:justify-start lg:px-5">
          <button
            type="button"
            onClick={() => {
              setPinSlug("");
              setSelectedTrack("all");
              setActiveTab("fyp");
            }}
            className="focus:outline-none"
          >
            <div className="hidden lg:block">
              <BrandLogo />
            </div>
            <div className="lg:hidden">
              <BrandLogo compact />
            </div>
          </button>
        </div>

        {/* TikTok Web Search Pill */}
        <div className="px-3 pb-3 lg:px-4">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex h-11 w-full items-center justify-center gap-2.5 rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D] px-3 text-[13px] font-bold text-[#9EB3BF] transition hover:border-[#58CC02] hover:text-white lg:justify-start"
          >
            <Search className="size-4 shrink-0 text-[#58CC02]" strokeWidth={2.8} />
            <span className="hidden truncate lg:inline">Search ships &amp; $TOKENS...</span>
          </button>
        </div>

        {/* Primary TikTok Vertical Nav */}
        <nav className="flex-1 space-y-1.5 px-2.5 lg:px-3" aria-label="Main navigation">
          {(
            [
              { id: "fyp", label: "For You", icon: Sparkles, accent: "#58CC02" },
              { id: "community", label: "Community", icon: Users, accent: "#FFC800" },
              { id: "near-projects", label: "NEAR Projects", icon: Layers, accent: "#00EC97" },
              { id: "launch", label: "Launch", icon: Rocket, accent: "#FF9600" },
              { id: "tracks", label: "Tracks", icon: Compass, accent: "#1CB0F6" },
              { id: "profile", label: "Profile", icon: User, accent: "#CE82FF" },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === "fyp" || item.id === "community" || item.id === "near-projects") {
                    setPinSlug("");
                  }
                  setActiveTab(item.id);
                }}
                className={`group flex w-full items-center justify-center gap-3.5 rounded-2xl border-2 px-3 py-3 transition lg:justify-start ${
                  active
                    ? "border-[#58CC02]/45 bg-[#58CC02]/12 text-white"
                    : "border-transparent text-[#9EB3BF] hover:bg-[#1A2A32] hover:text-white"
                }`}
              >
                <Icon
                  className="size-6 shrink-0 transition-transform group-hover:scale-110"
                  style={active ? { color: item.accent } : undefined}
                  strokeWidth={2.5}
                />
                <span className="hidden font-display text-[17px] font-bold tracking-[-0.01em] lg:inline">
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Duolingo-style Judge Streak & XP Mini Card (Desktop) */}
        <div className="hidden border-t-2 border-[#20323C] p-3.5 lg:block">
          <button
            type="button"
            onClick={() => setActiveTab("profile")}
            className="w-full rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D] p-3 text-left transition hover:border-[#FFC800]"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-[12px] font-black text-[#FF9600]">
                <Flame className="size-4 fill-[#FF9600]" />
                {profile?.streakDays ?? 1} Day Streak
              </span>
              <span className="rounded-lg bg-[#FFC800]/20 px-2 py-0.5 text-[11px] font-black text-[#FFC800]">
                {profile?.xp ?? 0} XP
              </span>
            </div>
            <p className="mt-1.5 truncate text-[12px] font-bold text-[#9EB3BF]">
              {profile?.handle || formatShortHexAccount(localHexId || "000000000000")} ·{" "}
              {profile?.votesCount ?? 0} rated
            </p>
          </button>
          <p className="mt-2.5 text-center text-[10.5px] font-bold text-[#6F8795]">
            {totalProjects.toLocaleString()} crypto ships · Proof-of-Ship Social
          </p>
        </div>
      </aside>

      {/* ===================================================================== */}
      {/* CENTER STAGE: FLOATING TIKTOK TOP TABS + SNAP FEED                    */}
      {/* ===================================================================== */}
      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* FLOATING TOP HEADER: Responsive Switcher + Live & All-Time Visitor HUD */}
        <header
          className={`pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-col items-center gap-1.5 px-3 pt-2 md:pt-3 ${
            drawer === "none"
              ? "md:grid md:grid-cols-[1fr_auto_1fr] md:items-center md:gap-2 md:px-5"
              : "md:px-4"
          }`}
        >
          {/* Row 1 on Mobile (Centered Switcher + Optional Left Spacer on Desktop) */}
          {drawer === "none" && <div className="hidden md:block" />}

          <div className="flex w-full items-center justify-between md:w-auto md:justify-center">
            {/* Mobile Left: Compact Track filter shortcut icon */}
            <button
              type="button"
              onClick={() => setActiveTab("tracks")}
              aria-label="Filter NEAR Tracks"
              className="pointer-events-auto flex size-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md md:hidden"
            >
              {selectedTrack === "all" ? (
                <Compass className="size-4 text-[#58CC02]" strokeWidth={2.5} />
              ) : (
                <span className="text-[13px]">{trackBySlug.get(selectedTrack)?.emoji || "🎯"}</span>
              )}
            </button>

            {/* Center TikTok Top Tab Switcher: Community | For You | NEAR Projects */}
            <div className="pointer-events-auto inline-flex items-center gap-0.5 rounded-full border border-white/15 bg-black/55 p-0.5 shadow-xl backdrop-blur-md sm:gap-1 sm:border-2 sm:border-[#2A3E49] sm:bg-[#0E171D]/85 sm:p-1">
              <button
                type="button"
                onClick={() => {
                  setPinSlug("");
                  setActiveTab("community");
                }}
                className={`whitespace-nowrap rounded-full px-2.5 py-1 font-display text-[11.5px] font-bold transition sm:px-3.5 sm:py-1.5 sm:text-[13.5px] ${
                  activeTab === "community"
                    ? "bg-[#FFC800] text-[#291E00] shadow"
                    : "text-[#D0E0E9] hover:text-white"
                }`}
              >
                👥 Community
              </button>
              <button
                type="button"
                onClick={() => {
                  setPinSlug("");
                  setActiveTab("fyp");
                }}
                className={`whitespace-nowrap rounded-full px-2.5 py-1 font-display text-[11.5px] font-bold transition sm:px-3.5 sm:py-1.5 sm:text-[13.5px] ${
                  activeTab === "fyp"
                    ? "bg-[#58CC02] text-[#0B1C04] shadow"
                    : "text-[#D0E0E9] hover:text-white"
                }`}
              >
                ✨ For You
              </button>
              <button
                type="button"
                onClick={() => {
                  setPinSlug("");
                  setActiveTab("near-projects");
                }}
                className={`whitespace-nowrap rounded-full px-2.5 py-1 font-display text-[11.5px] font-bold transition sm:px-3.5 sm:py-1.5 sm:text-[13.5px] ${
                  activeTab === "near-projects"
                    ? "bg-[#00EC97] text-[#062218] shadow"
                    : "text-[#D0E0E9] hover:text-white"
                }`}
              >
                🚀 NEAR Projects
              </button>
              {selectedTrack !== "all" && isFeedView && (
                <button
                  type="button"
                  onClick={() => setSelectedTrack("all")}
                  className="inline-flex items-center gap-1 rounded-full bg-[#1CB0F6]/20 px-2 py-1 text-[10.5px] font-extrabold text-[#7AD9FF] hover:bg-[#1CB0F6]/35"
                  title="Clear track filter"
                >
                  <span>{trackBySlug.get(selectedTrack)?.emoji}</span>
                  <X className="size-3" />
                </button>
              )}
            </div>

            {/* Mobile Right: Compact Search button */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search projects"
              className="pointer-events-auto flex size-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md md:hidden"
            >
              <Search className="size-4 text-[#58CC02]" strokeWidth={2.6} />
            </button>
          </div>

          {/* All-Time Visitors & Current Live Visitors HUD Pill + Community Disputed Filter */}
          <div
            className={`flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 ${drawer === "none" ? "md:justify-end" : ""}`}
          >
            {activeTab === "community" && (
              <div className="pointer-events-auto inline-flex items-center gap-0.5 rounded-full border border-white/15 bg-black/60 p-0.5 shadow-lg backdrop-blur-md sm:border-2 sm:border-[#2A3E49] sm:bg-[#0E171D]/88">
                <button
                  type="button"
                  onClick={() => setCommunityFilter("top")}
                  className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10.5px] font-black transition sm:text-[11px] ${
                    communityFilter === "top"
                      ? "bg-[#FFC800] text-[#291E00]"
                      : "text-[#B8CBD5] hover:text-white"
                  }`}
                >
                  🏆 Top
                </button>
                <button
                  type="button"
                  onClick={() => setCommunityFilter("disputed")}
                  className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10.5px] font-black transition sm:text-[11px] ${
                    communityFilter === "disputed"
                      ? "bg-[#FF4B4B] text-white"
                      : "text-[#B8CBD5] hover:text-white"
                  }`}
                >
                  🔥 Disputed
                </button>
              </div>
            )}
            {activeTab === "near-projects" && (
              <button
                type="button"
                onClick={() => setClaimModal({ open: true, mode: "new", project: null })}
                className="pointer-events-auto inline-flex items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#00EC97] bg-[#00EC97]/20 px-3 py-1 font-display text-[11.5px] font-bold text-[#00EC97] shadow-lg backdrop-blur-md transition hover:bg-[#00EC97] hover:text-[#062218]"
              >
                <Plus className="size-3.5" strokeWidth={3} />
                <span>Claim / Launch</span>
              </button>
            )}
            <div
              title="Live visitors (active in last 3 mins) and all-time unique visitors on nearstarter"
              className="pointer-events-auto inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-white/15 bg-black/60 px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#D0E0E9] shadow-lg backdrop-blur-md sm:border-2 sm:border-[#2A3E49] sm:bg-[#0E171D]/88 sm:px-3 sm:py-1 sm:text-[11.5px]"
            >
              <span className="inline-flex items-center gap-1.5 text-[#89E219]">
                <span className="relative flex size-2">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#58CC02] opacity-75" />
                  <span className="relative inline-flex size-2 rounded-full bg-[#58CC02]" />
                </span>
                <span className="tabular-nums text-white">
                  {visitors ? visitors.currentVisitors.toLocaleString() : "—"}
                </span>
                <span>online</span>
              </span>
              <span className="text-[#455F6E]">·</span>
              <span className="inline-flex items-center gap-1 text-[#9EB3BF]">
                <Eye className="size-3 text-[#1CB0F6]" />
                <span className="tabular-nums text-white">
                  {visitors ? visitors.allTimeVisitors.toLocaleString() : "—"}
                </span>
                <span className={drawer === "none" ? "hidden lg:inline" : ""}>all-time</span>
                <span className={drawer === "none" ? "lg:hidden" : "hidden"}>total</span>
              </span>
            </div>
          </div>
        </header>

        {/* Active View Content */}
        {isFeedView && (
          <div className="relative h-full w-full pb-[64px] md:pb-0">
            {loadingFeed ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-4 px-6 text-center">
                <NearstarterMascot size={68} mood="thinking" className="animate-bounce" />
                <div>
                  <p className="font-display text-[22px] font-bold text-white">
                    {activeTab === "community"
                      ? "Loading Community picks..."
                      : activeTab === "near-projects"
                        ? "Loading NEAR Projects..."
                        : "Loading demos..."}
                  </p>
                  <p className="mt-1 text-[13px] font-semibold text-[#9EB3BF]">
                    {activeTab === "community"
                      ? "Top ships backed & rated by real people"
                      : activeTab === "near-projects"
                        ? "Live builder ship updates & new projects across NEAR and beyond"
                        : `${totalProjects.toLocaleString()} builder demos to watch, rate & back`}
                  </p>
                </div>
              </div>
            ) : feedError ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-4 px-6 text-center">
                <p className="font-display text-[20px] font-bold text-[#FF4B4B]">
                  Couldn&apos;t load the feed
                </p>
                <p className="max-w-sm text-[13px] font-semibold text-[#9EB3BF]">{feedError}</p>
                <button
                  type="button"
                  onClick={() => void loadInitialFeed()}
                  className="btn-duo btn-duo-green h-11 px-6 text-[14px]"
                >
                  Retry
                </button>
              </div>
            ) : feed.length === 0 ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-4 px-6 text-center">
                <NearstarterMascot size={64} mood="happy" />
                <p className="font-display text-[22px] font-bold text-white">
                  {activeTab === "community"
                    ? "No community-ranked ships yet"
                    : activeTab === "near-projects"
                      ? "Be the first in NEAR Projects!"
                      : "No projects match this track"}
                </p>
                <p className="max-w-md text-[13px] font-semibold text-[#9EB3BF]">
                  {activeTab === "community"
                    ? "Watch demos in For You, rate ✓ Right or ✗ Wrong, message builders, or back tokens — top community picks rank here."
                    : activeTab === "near-projects"
                      ? "Claim your project by connecting your X account and dropping a new X video link — or add any NEAR or outside-NEAR project."
                      : "Try switching back to All Tracks."}
                </p>
                {activeTab === "near-projects" ? (
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setClaimModal({ open: true, mode: "claim", project: null })}
                      className="btn-duo btn-duo-green h-11 gap-1.5 px-5 text-[13.5px]"
                    >
                      <Rocket className="size-4" />
                      <span>Claim Hackathon Video</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setClaimModal({ open: true, mode: "new", project: null })}
                      className="btn-duo btn-duo-blue h-11 gap-1.5 px-5 text-[13.5px]"
                    >
                      <Plus className="size-4" />
                      <span>Start New NEAR Project</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTrack("all");
                      setActiveTab("fyp");
                    }}
                    className="btn-duo btn-duo-green h-11 px-6 text-[14px]"
                  >
                    Explore For You
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* EXACT TIKTOK VERTICAL FULL-VIEWPORT SNAP CONTAINER */}
                <div
                  ref={scrollRef}
                  className="no-scrollbar h-full w-full snap-y snap-mandatory overflow-y-scroll scroll-smooth"
                >
                  {showBrandCard && (
                    <div
                      key="brand-product-card"
                      data-reel-index={0}
                      ref={(el) => {
                        if (el) cardRefs.current.set(0, el);
                        else cardRefs.current.delete(0);
                      }}
                      className="flex h-full w-full shrink-0 snap-start snap-always items-center justify-center md:px-4 md:py-3.5"
                    >
                      <BrandProductCard
                        totalProjects={totalProjects}
                        profile={profile}
                        onProfileUpdated={setProfile}
                        onStartWatching={() => scrollToIndex(1)}
                        onOpenCommunity={() => setActiveTab("community")}
                      />
                    </div>
                  )}

                  {feed.map((project, index) => {
                    const reelIdx = index + projectOffset;
                    const tr = trackBySlug.get(project.primaryTrack) ?? FALLBACK_TRACK;
                    return (
                      <div
                        key={project.id}
                        data-reel-index={reelIdx}
                        ref={(el) => {
                          if (el) cardRefs.current.set(reelIdx, el);
                          else cardRefs.current.delete(reelIdx);
                        }}
                        className="flex h-full w-full shrink-0 snap-start snap-always items-center justify-center md:px-4 md:py-3.5"
                      >
                        <ProjectReelCard
                          project={project}
                          track={tr}
                          trackBySlug={trackBySlug}
                          isActive={reelIdx === activeIndex && pageVisible}
                          isNearActive={Math.abs(reelIdx - activeIndex) <= 1}
                          muted={muted}
                          onToggleMute={() => setMuted((m) => !m)}
                          voting={Boolean(votingMap[project.id])}
                          backing={Boolean(backingMap[project.id])}
                          rankBadge={activeTab === "community" ? `#${index + 1}` : undefined}
                          xpPop={
                            xpPop && xpPop.projectId === project.id
                              ? { key: xpPop.key, label: xpPop.label }
                              : null
                          }
                          backBubble={
                            backBubble && backBubble.projectId === project.id
                              ? { key: backBubble.key, label: backBubble.label }
                              : null
                          }
                          onVote={handleVote}
                          onOpenComments={() => setDrawer((d) => (d === "comments" ? "none" : "comments"))}
                          onOpenRubric={() => setDrawer((d) => (d === "rubric" ? "none" : "rubric"))}
                          onShare={handleShare}
                          onSelectTrack={handleLaunchTrack}
                          currentUserId={localHexId}
                          onClaimProject={(p) =>
                            setClaimModal({ open: true, mode: "claim", project: p })
                          }
                          onOpenToken={() =>
                            setDrawer((d) => (d === "token" ? "none" : "token"))
                          }
                          onQuickBack={(p) => void handleQuickBack(p)}
                          onLaunchToken={(p) => {
                            setLaunchTargetProject(p);
                            setActiveTab("launch");
                          }}
                        />
                      </div>
                    );
                  })}

                  {loadingMore && (
                    <div className="flex h-24 snap-start items-center justify-center gap-2 text-[13px] font-extrabold text-[#9EB3BF]">
                      <Sparkles className="size-4 animate-spin text-[#58CC02]" />
                      <span>Loading more demos...</span>
                    </div>
                  )}
                </div>

                {/* DESKTOP FAR-RIGHT TIKTOK UP / DOWN NAVIGATION CHEVRONS */}
                <div className="pointer-events-none absolute right-4 top-1/2 z-20 hidden -translate-y-1/2 flex-col gap-2.5 md:flex">
                  <button
                    type="button"
                    disabled={activeIndex <= 0}
                    onClick={() => scrollToIndex(activeIndex - 1)}
                    aria-label="Previous reel"
                    className="pointer-events-auto flex size-11 items-center justify-center rounded-full border-2 border-b-4 border-[#2A3E49] bg-[#131F24]/90 text-white shadow-lg transition hover:border-[#58CC02] hover:text-[#58CC02] active:translate-y-[2px] disabled:opacity-30"
                  >
                    <ChevronUp className="size-6" strokeWidth={2.8} />
                  </button>
                  <button
                    type="button"
                    disabled={activeIndex >= totalReels - 1}
                    onClick={() => scrollToIndex(activeIndex + 1)}
                    aria-label="Next reel"
                    className="pointer-events-auto flex size-11 items-center justify-center rounded-full border-2 border-b-4 border-[#2A3E49] bg-[#131F24]/90 text-white shadow-lg transition hover:border-[#58CC02] hover:text-[#58CC02] active:translate-y-[2px] disabled:opacity-30"
                  >
                    <ChevronDown className="size-6" strokeWidth={2.8} />
                  </button>
                  <span className="text-center text-[10px] font-extrabold tabular-nums text-[#6F8795]">
                    {activeIndex + 1}/{totalReels}
                  </span>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === "launch" && (
          <LaunchView
            initialProject={launchTargetProject}
            onExploreFeed={() => {
              setPinSlug("");
              setActiveTab("fyp");
            }}
            onPrepareProject={() => setClaimModal({ open: true, mode: "new", project: null })}
            onTokenAttached={(updatedProj, updatedProfile) => {
              setProfile(updatedProfile);
              setFeed((prev) =>
                prev.map((p) =>
                  p.id === updatedProj.id ||
                  p.slug === updatedProj.slug ||
                  (updatedProj.parentProjectSlug && p.parentProjectSlug === updatedProj.parentProjectSlug)
                    ? {
                        ...p,
                        tokenAccount: updatedProj.tokenAccount,
                        tokenSymbol: updatedProj.tokenSymbol,
                        tokenPoolId: updatedProj.tokenPoolId,
                        tokenLaunchId: updatedProj.tokenLaunchId,
                      }
                    : p,
                ),
              );
              showToast(`🪙 $${updatedProj.tokenSymbol || "TOKEN"} linked to ${updatedProj.name}! (+100 XP)`);
            }}
          />
        )}

        {activeTab === "tracks" && (
          <TracksView
            tracks={tracks}
            stats={trackStats}
            grandPrizeCriteria={grandCriteria}
            onLaunchTrack={handleLaunchTrack}
          />
        )}

        {activeTab === "profile" && (
          <ProfileView
            onJumpToProject={handleJumpToProject}
            onProfileUpdated={setProfile}
            onOpenClaimModal={(mode) => setClaimModal({ open: true, mode, project: null })}
            onPostVideoForProject={(p) =>
              setClaimModal({ open: true, mode: "claim", project: p })
            }
            onLaunchTokenForProject={(p) => {
              setLaunchTargetProject(p);
              setActiveTab("launch");
            }}
          />
        )}
      </main>

      {/* ===================================================================== */}
      {/* TIKTOK MESSAGES, RUBRIC, OR LIVE TOKEN DRAWER                         */}
      {/* (Docked right on lg+, Slide-up sheet on mobile/tablet!)               */}
      {/* ===================================================================== */}
      {isFeedView && activeProject && drawer === "comments" && (
        <CommentsDrawer
          key={`msg-${activeProject.id}`}
          project={activeProject}
          onClose={() => setDrawer("none")}
          onCommentPosted={handleCommentPosted}
        />
      )}

      {isFeedView && activeProject && drawer === "rubric" && (
        <RubricDrawer
          key={`rubric-${activeProject.id}`}
          project={activeProject}
          track={activeTrackMeta}
          trackBySlug={trackBySlug}
          onSelectTrack={(slug) => {
            setDrawer("none");
            handleLaunchTrack(slug);
          }}
          onClose={() => setDrawer("none")}
          onVote={(v, dir) => void handleVote(activeProject, v, dir)}
        />
      )}

      {isFeedView && activeProject && activeProject.tokenAccount && drawer === "token" && (
        <TokenDrawer
          key={`token-${activeProject.id}`}
          project={activeProject}
          onClose={() => setDrawer("none")}
          onBackedSuccess={triggerBackCelebration}
        />
      )}

      {/* ===================================================================== */}
      {/* MOBILE FIXED 5-TAB TIKTOK BOTTOM NAVIGATION BAR                       */}
      {/* ===================================================================== */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 flex h-[64px] items-center justify-around border-t-2 border-[#20323C] bg-[#0E171D]/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
      >
        <button
          type="button"
          onClick={() => {
            setPinSlug("");
            setActiveTab("fyp");
          }}
          className={`flex flex-1 flex-col items-center gap-0.5 py-1 ${
            activeTab === "fyp" ? "text-[#58CC02]" : "text-[#9EB3BF]"
          }`}
        >
          <Sparkles className="size-5" strokeWidth={2.5} />
          <span className="text-[10px] font-extrabold">For You</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setPinSlug("");
            setActiveTab("community");
          }}
          className={`flex flex-1 flex-col items-center gap-0.5 py-1 ${
            activeTab === "community" ? "text-[#FFC800]" : "text-[#9EB3BF]"
          }`}
        >
          <Users className="size-5" strokeWidth={2.5} />
          <span className="text-[10px] font-extrabold">Community</span>
        </button>

        {/* Center TikTok-iconic tactile Duolingo Judge Pill */}
        <button
          type="button"
          onClick={() => {
            if (!isFeedView) {
              setActiveTab("fyp");
            } else if (!activeProject && totalReels > 1) {
              scrollToIndex(1);
            } else {
              setDrawer((d) => (d === "rubric" ? "none" : "rubric"));
            }
          }}
          aria-label="Inspect AI Judge Rubric"
          className="btn-duo btn-duo-green mx-1 h-10 w-14 rounded-2xl"
        >
          <Scale className="size-5" strokeWidth={2.8} />
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("launch")}
          className={`flex flex-1 flex-col items-center gap-0.5 py-1 ${
            activeTab === "launch" ? "text-[#FF9600]" : "text-[#9EB3BF]"
          }`}
        >
          <Rocket className="size-5" strokeWidth={2.5} />
          <span className="text-[10px] font-extrabold">Launch</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("profile")}
          className={`flex flex-1 flex-col items-center gap-0.5 py-1 ${
            activeTab === "profile" ? "text-[#CE82FF]" : "text-[#9EB3BF]"
          }`}
        >
          <User className="size-5" strokeWidth={2.5} />
          <span className="text-[10px] font-extrabold">Profile</span>
        </button>
      </nav>

      {/* Search Overlay Modal */}
      {searchOpen && (
        <SearchOverlay
          tracks={tracks}
          onClose={() => setSearchOpen(false)}
          onSelectProject={handleJumpToProject}
        />
      )}

      {/* Bespoke Project Share Card Modal */}
      {shareProject && (
        <ShareCardModal
          project={shareProject}
          track={trackBySlug.get(shareProject.primaryTrack) ?? FALLBACK_TRACK}
          onClose={() => setShareProject(null)}
        />
      )}

      {/* Claim Hackathon Video / Launch New NEAR Project Modal */}
      {claimModal.open && (
        <ClaimProjectModal
          initialMode={claimModal.mode}
          initialProject={claimModal.project}
          tracks={tracks}
          profile={profile}
          onClose={() => setClaimModal({ open: false, mode: "claim", project: null })}
          onProfileUpdated={setProfile}
          onPublished={(created, updatedProfile) => {
            setProfile(updatedProfile);
            setClaimModal({ open: false, mode: "claim", project: null });
            setSelectedTrack("all");
            setPinSlug("");
            if (activeTab === "near-projects") {
              setFeed((prev) => [created, ...prev.filter((x) => x.id !== created.id)]);
              setActiveIndex(0);
              resetScrollToTop();
            } else {
              setActiveTab("near-projects");
            }
            showToast(`🚀 "${created.name}" is live in NEAR Projects! (+50 XP)`);
          }}
        />
      )}

      {/* Subtle Toast Banner */}
      {toast && (
        <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-2xl border-2 border-[#58CC02] bg-[#131F24] px-4 py-2 text-[13px] font-extrabold text-white shadow-2xl md:bottom-6">
          {toast}
        </div>
      )}
    </div>
  );
}
