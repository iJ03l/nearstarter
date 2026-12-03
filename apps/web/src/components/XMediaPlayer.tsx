"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  ExternalLink,
  Loader2,
  Tv,
  Film,
  Image as ImageIcon,
} from "lucide-react";
import type { Project, ProjectMedia } from "@/lib/types";
import { fetchProjectMedia } from "@/lib/api";

const RE_X_STATUS = /https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/(?:[^/\s]+|i\/web)\/status\/(\d+)/i;
const RE_YOUTUBE = /(?:youtu\.be\/|youtube\.com\/(?:watch\?[^#\s]*v=|shorts\/|embed\/))([A-Za-z0-9_-]{11})/i;
const RE_GH_VIDEO = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+\.(?:mp4|webm|mov))(?:\?.*)?$/i;
const RE_DIRECT_VID = /\.(?:mp4|webm|mov)(?:\?.*)?$/i;

/**
 * Pure client-side fallback media parser so every project with an X, YouTube, or MP4 link
 * immediately knows its embed/video URL.
 */
export function extractFallbackMedia(project: Project): ProjectMedia {
  if (project.media && project.media.kind !== "none") {
    return project.media;
  }
  const urls = [project.videoUrl, project.demoUrl, ...(project.links ?? [])].filter(Boolean);

  for (const u of urls) {
    const gh = u.match(RE_GH_VIDEO);
    if (gh) {
      return {
        projectId: project.id,
        kind: "direct_video",
        videoUrl: `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/${gh[3]}`,
      };
    }
    if (RE_DIRECT_VID.test(u)) {
      return {
        projectId: project.id,
        kind: "direct_video",
        videoUrl: u,
      };
    }
  }

  for (const u of urls) {
    const m = u.match(RE_X_STATUS);
    if (m) {
      const tweetId = m[1];
      return {
        projectId: project.id,
        kind: "x_post",
        tweetId,
        xUrl: u.split("?")[0],
        embedUrl: `https://platform.twitter.com/embed/Tweet.html?id=${tweetId}&theme=dark&dnt=true&frame=false&hideCard=false&hideThread=true`,
      };
    }
  }

  for (const u of urls) {
    const m = u.match(RE_YOUTUBE);
    if (m) {
      const ytId = m[1];
      return {
        projectId: project.id,
        kind: "youtube",
        embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}?playsinline=1&rel=0&modestbranding=1`,
        posterUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      };
    }
  }

  return { projectId: project.id, kind: "none" };
}

export function hasPlayableMedia(project: Project): boolean {
  return extractFallbackMedia(project).kind !== "none";
}

/**
 * Global DOM safeguard: guarantees strictly ONE video can ever play at a time across the entire feed.
 */
function pauseAllOtherVideos(keep: HTMLVideoElement | null) {
  if (typeof document === "undefined") return;
  document.querySelectorAll("video").forEach((el) => {
    if (el !== keep && !el.paused) {
      el.pause();
    }
  });
}

interface XMediaPlayerProps {
  project: Project;
  isActive: boolean;
  isNearActive: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onVideoEngage?: () => void;
}

type PlayerMode = "native" | "iframe" | "photo";

export function XMediaPlayer({
  project,
  isActive,
  isNearActive,
  muted,
  onToggleMute,
  onVideoEngage,
}: XMediaPlayerProps) {
  const initialMedia = useMemo(() => extractFallbackMedia(project), [project]);
  const [media, setMedia] = useState<ProjectMedia>(initialMedia);

  useEffect(() => {
    setMedia(initialMedia);
  }, [initialMedia]);

  // Lazily resolve X post once when active if backend returned unresolved x_post
  const fetchedSlugRef = useRef<string>("");
  useEffect(() => {
    if (
      isActive &&
      media.kind === "x_post" &&
      media.tweetId &&
      !media.cached &&
      !media.videoUrl &&
      fetchedSlugRef.current !== project.slug
    ) {
      fetchedSlugRef.current = project.slug;
      void fetchProjectMedia(project.slug)
        .then((res) => {
          if (res.media && res.media.kind !== "none") {
            setMedia(res.media);
          }
        })
        .catch(() => {});
    }
  }, [isActive, media.kind, media.tweetId, media.cached, media.videoUrl, project.slug]);

  const hasNativeVideo =
    (media.kind === "x_video" || media.kind === "direct_video") && Boolean(media.videoUrl);
  const hasPhoto = media.kind === "x_photo" && Boolean(media.photoUrls && media.photoUrls.length > 0);
  const hasXIframe = Boolean(
    media.embedUrl &&
      (media.tweetId || media.kind === "x_post" || media.kind === "x_video" || media.kind === "x_photo"),
  );
  const isYouTube = media.kind === "youtube" && Boolean(media.embedUrl);

  const defaultMode: PlayerMode = hasNativeVideo ? "native" : hasPhoto ? "photo" : "iframe";
  const [mode, setMode] = useState<PlayerMode>(defaultMode);
  const [userChoseMode, setUserChoseMode] = useState(false);

  useEffect(() => {
    if (!userChoseMode) {
      setMode(hasNativeVideo ? "native" : hasPhoto ? "photo" : "iframe");
    }
  }, [hasNativeVideo, hasPhoto, userChoseMode]);

  // Resilience: 0 = direct Twimg (no-referrer), 1 = /api/media/stream Range proxy, 2 = X iframe
  const [srcStage, setSrcStage] = useState<0 | 1 | 2>(0);
  const [fillMode, setFillMode] = useState<"contain" | "cover">("contain");
  const [paused, setPaused] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(media.durationMs ? media.durationMs / 1000 : 0);
  const [iframeLoaded, setIframeLoaded] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setSrcStage(0);
    setPaused(false);
    setCurrentTime(0);
    setDuration(media.durationMs ? media.durationMs / 1000 : 0);
    setIframeLoaded(false);
  }, [media.videoUrl, media.durationMs, project.id]);

  const resolvedVideoSrc = useMemo(() => {
    if (!media.videoUrl) return "";
    if (srcStage === 0) return media.videoUrl;
    return `/api/media/stream?url=${encodeURIComponent(media.videoUrl)}`;
  }, [media.videoUrl, srcStage]);

  // Strict single-active playback control: ONLY play when isActive === true!
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.defaultMuted = muted;
    v.muted = muted;

    if (!isActive || mode !== "native" || !hasNativeVideo || srcStage === 2) {
      if (!v.paused) {
        v.pause();
      }
      return;
    }

    if (paused) {
      if (!v.paused) v.pause();
      return;
    }

    pauseAllOtherVideos(v);
    const p = v.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        if (!v.muted) {
          v.muted = true;
          void v.play().catch(() => {});
        }
      });
    }
  }, [isActive, paused, muted, mode, hasNativeVideo, srcStage, resolvedVideoSrc]);

  // Pause immediately on unmount or when swiping away; clear manual pause when entering
  useEffect(() => {
    if (isActive) {
      setPaused(false);
    } else if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
  }, [isActive]);

  useEffect(() => {
    return () => {
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
      }
    };
  }, []);

  const handleVideoError = () => {
    if (srcStage === 0) {
      setSrcStage(1);
      return;
    }
    if (hasXIframe) {
      setSrcStage(2);
      setMode("iframe");
    }
  };

  const togglePlayPause = () => {
    const v = videoRef.current;
    if (!v || !isActive) return;
    if (v.paused) {
      setPaused(false);
      pauseAllOtherVideos(v);
      void v.play().catch(() => {});
      onVideoEngage?.();
    } else {
      setPaused(true);
      v.pause();
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Number(e.target.value);
    const v = videoRef.current;
    if (v && Number.isFinite(next)) {
      v.currentTime = next;
      setCurrentTime(next);
    }
  };

  // Spacebar toggles play/pause ONLY on the active native video
  useEffect(() => {
    if (!isActive || mode !== "native" || !hasNativeVideo) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        const v = videoRef.current;
        if (!v) return;
        if (v.paused) {
          setPaused(false);
          pauseAllOtherVideos(v);
          void v.play().catch(() => {});
        } else {
          setPaused(true);
          v.pause();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isActive, mode, hasNativeVideo]);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const xSourceUrl = media.xUrl || project.demoUrl;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#060B0E]">
      {/* Subtle Ambient Blurred Backdrop behind 16:9 screen recordings */}
      {media.posterUrl && (mode === "native" || mode === "photo") && (
        <img
          src={media.posterUrl}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-30 blur-2xl"
        />
      )}

      {/* Minimal Unobtrusive Top-Right Floating Controls (below mobile header) */}
      <div className="pointer-events-auto absolute right-2.5 top-[86px] z-20 flex items-center gap-1.5 md:right-3 md:top-14">
        {mode === "native" && hasNativeVideo && srcStage < 2 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleMute();
              }}
              aria-label={muted ? "Unmute video" : "Mute video"}
              className={`flex size-10 items-center justify-center rounded-full border backdrop-blur-md transition md:size-8 ${
                muted
                  ? "border-[#FFC800]/60 bg-black/45 text-[#FFC800]"
                  : "border-[#58CC02]/60 bg-black/45 text-[#89E219]"
              }`}
              title={muted ? "Unmute (M)" : "Mute (M)"}
            >
              {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setFillMode((f) => (f === "contain" ? "cover" : "contain"));
              }}
              aria-label="Toggle fit or fill"
              title={fillMode === "contain" ? "Fill screen" : "Fit full video"}
              className="flex size-10 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/85 backdrop-blur-md transition hover:text-white md:size-8"
            >
              {fillMode === "contain" ? (
                <Maximize2 className="size-3.5" />
              ) : (
                <Minimize2 className="size-3.5" />
              )}
            </button>
          </>
        )}

        {/* 1-Tap Switch between Native Video / Photo and Official Live 𝕏 Iframe */}
        {hasXIframe && (hasNativeVideo || hasPhoto) && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setUserChoseMode(true);
              setMode((cur) =>
                cur === "iframe" ? (hasNativeVideo && srcStage < 2 ? "native" : "photo") : "iframe",
              );
            }}
            title={mode === "iframe" ? "Switch to native player" : "Switch to live X iframe embed"}
            className={`inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-extrabold backdrop-blur-md transition ${
              mode === "iframe"
                ? "border-white/50 bg-white text-[#0B141A]"
                : "border-white/15 bg-black/45 text-white/90 hover:border-white/40"
            }`}
          >
            {mode === "iframe" ? (
              hasNativeVideo && srcStage < 2 ? (
                <>
                  <Film className="size-3" />
                  <span>Video</span>
                </>
              ) : (
                <>
                  <ImageIcon className="size-3" />
                  <span>Photo</span>
                </>
              )
            ) : (
              <>
                <Tv className="size-3" />
                <span>𝕏</span>
              </>
            )}
          </button>
        )}

        {xSourceUrl && mode === "iframe" && (
          <a
            href={xSourceUrl}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            title="Open original post on X"
            className="flex size-8 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/85 backdrop-blur-md hover:text-[#1CB0F6]"
          >
            <ExternalLink className="size-3.5" />
          </a>
        )}
      </div>

      {/* ============================================================ */}
      {/* MODE 1: FULL-BLEED PLAYABLE NATIVE VIDEO (STRICTLY ACTIVE)   */}
      {/* ============================================================ */}
      {mode === "native" && hasNativeVideo && srcStage < 2 && (
        <div
          className="relative flex h-full w-full cursor-pointer items-center justify-center"
          onClick={togglePlayPause}
        >
          {isNearActive ? (
            <video
              ref={videoRef}
              key={resolvedVideoSrc}
              src={resolvedVideoSrc}
              poster={media.posterUrl || undefined}
              autoPlay={false}
              muted={muted}
              loop
              playsInline
              preload={isActive ? "auto" : "metadata"}
              onError={handleVideoError}
              onPlay={(e) => {
                if (!isActive) {
                  e.currentTarget.pause();
                  return;
                }
                pauseAllOtherVideos(e.currentTarget);
                setBuffering(false);
                setPaused(false);
              }}
              onPlaying={(e) => {
                if (!isActive) {
                  e.currentTarget.pause();
                  return;
                }
                pauseAllOtherVideos(e.currentTarget);
              }}
              onWaiting={() => setBuffering(true)}
              onCanPlay={(e) => {
                setBuffering(false);
                const el = e.currentTarget;
                if (!isActive) {
                  if (!el.paused) el.pause();
                  return;
                }
                if (!paused && el.paused) {
                  pauseAllOtherVideos(el);
                  void el.play().catch(() => {});
                }
              }}
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0) setDuration(d);
              }}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              className={`relative z-10 h-full w-full ${
                fillMode === "cover" ? "object-cover" : "object-contain"
              }`}
            />
          ) : media.posterUrl ? (
            <img
              src={media.posterUrl}
              alt={`${project.name} preview`}
              referrerPolicy="no-referrer"
              className="relative z-10 h-full w-full object-contain opacity-85"
            />
          ) : null}

          {buffering && !paused && isActive && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <div className="flex size-12 items-center justify-center rounded-full bg-black/50 backdrop-blur-md">
                <Loader2 className="size-6 animate-spin text-[#58CC02]" />
              </div>
            </div>
          )}

          {paused && isActive && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <div className="flex size-16 items-center justify-center rounded-full bg-black/55 text-white shadow-2xl backdrop-blur-md">
                <Play className="ml-1 size-8 fill-white" />
              </div>
            </div>
          )}

          {/* Slim TikTok Bottom Scrub Bar with generous mobile touch strip */}
          <div
            className="absolute inset-x-0 bottom-0 z-30 h-6 px-0 pt-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-[3px] w-full overflow-hidden bg-white/20">
              <div
                className="h-full bg-[#58CC02] transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.1}
              value={currentTime}
              onChange={handleSeek}
              aria-label="Seek demo video"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODE 2: CLEAN FULL-BLEED PHOTO (X PHOTO POSTS)               */}
      {/* ============================================================ */}
      {mode === "photo" && hasPhoto && (
        <div className="relative flex h-full w-full items-center justify-center">
          <img
            src={media.photoUrls![0]}
            alt={`${project.name} demo`}
            referrerPolicy="no-referrer"
            className="relative z-10 h-full w-full object-contain"
          />
        </div>
      )}

      {/* ============================================================ */}
      {/* MODE 3: LIVE X / YOUTUBE IFRAME (STRICTLY MOUNTED IF ACTIVE) */}
      {/* ============================================================ */}
      {(mode === "iframe" || isYouTube || srcStage === 2) && (
        <div className="relative flex h-full w-full flex-col bg-[#0B141A] pb-24 pl-1 pr-14 pt-[86px] md:px-3 md:pb-24 md:pt-14">
          {isActive && media.embedUrl ? (
            <>
              {!iframeLoaded && (
                <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#0B141A]/90">
                  <Loader2 className="size-6 animate-spin text-[#58CC02]" />
                  <span className="text-[11px] font-extrabold text-[#9EB3BF]">
                    Loading {isYouTube ? "YouTube" : "𝕏"} demo...
                  </span>
                </div>
              )}
              <iframe
                key={media.embedUrl}
                src={
                  isYouTube
                    ? `${media.embedUrl}&autoplay=1&mute=${muted ? 1 : 0}`
                    : media.embedUrl
                }
                title={`${project.name} demo embed`}
                onLoad={() => setIframeLoaded(true)}
                allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                allowFullScreen
                className="h-full w-full flex-1 border-0 bg-transparent"
              />
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
              {media.posterUrl ? (
                <img
                  src={media.posterUrl}
                  alt={project.name}
                  referrerPolicy="no-referrer"
                  className="max-h-56 rounded-2xl object-contain opacity-75"
                />
              ) : (
                <div className="flex size-16 items-center justify-center rounded-full border-2 border-white/15 bg-white/5 text-white/75">
                  <Play className="ml-1 size-7 fill-current" />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
