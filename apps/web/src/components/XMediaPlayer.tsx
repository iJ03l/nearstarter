"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Pause,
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
 * immediately renders a playable embed even if backend media metadata wasn't attached.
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

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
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

  // If the card arrived with an unresolved X post (e.g. feed timeout), lazily resolve once when active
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
  const hasXIframe = Boolean(media.embedUrl && (media.tweetId || media.kind === "x_post" || media.kind === "x_video" || media.kind === "x_photo"));
  const isYouTube = media.kind === "youtube" && Boolean(media.embedUrl);

  // Default mode: playable native video when MP4 exists, else X iframe / YouTube iframe
  const defaultMode: PlayerMode = hasNativeVideo ? "native" : "iframe";
  const [mode, setMode] = useState<PlayerMode>(defaultMode);
  const [userChoseMode, setUserChoseMode] = useState(false);

  useEffect(() => {
    if (!userChoseMode) {
      setMode(hasNativeVideo ? "native" : "iframe");
    }
  }, [hasNativeVideo, userChoseMode]);

  // Native video resilience: 0 = direct video.twimg.com (no-referrer), 1 = Range proxy /api/media/stream, 2 = X iframe fallback
  const [srcStage, setSrcStage] = useState<0 | 1 | 2>(0);
  const [fillMode, setFillMode] = useState<"contain" | "cover">("contain");
  const [paused, setPaused] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(media.durationMs ? media.durationMs / 1000 : 0);
  const [iframeLoaded, setIframeLoaded] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Reset source stage when videoUrl changes
  useEffect(() => {
    setSrcStage(0);
    setPaused(false);
    setCurrentTime(0);
    setDuration(media.durationMs ? media.durationMs / 1000 : 0);
  }, [media.videoUrl, media.durationMs]);

  const resolvedVideoSrc = useMemo(() => {
    if (!media.videoUrl) return "";
    if (srcStage === 0) return media.videoUrl;
    return `/api/media/stream?url=${encodeURIComponent(media.videoUrl)}`;
  }, [media.videoUrl, srcStage]);

  // TikTok Snap Autoplay / Auto-Pause synced to isActive
  useEffect(() => {
    const v = videoRef.current;
    if (!v || mode !== "native" || !hasNativeVideo || srcStage === 2) return;
    v.muted = muted;

    if (isActive && !paused) {
      const p = v.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          // Browser blocked unmuted autoplay -> fall back to muted autoplay so video ALWAYS plays
          if (!v.muted) {
            v.muted = true;
            void v.play().catch(() => {});
          }
        });
      }
    } else {
      v.pause();
    }
  }, [isActive, paused, muted, mode, hasNativeVideo, srcStage, resolvedVideoSrc]);

  // Reset manual pause when swiping back into a reel
  useEffect(() => {
    if (isActive) {
      setPaused(false);
    }
  }, [isActive]);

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
    if (!v) return;
    if (v.paused) {
      setPaused(false);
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

  // Spacebar toggles play/pause on the active native video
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
    <div className="relative flex h-full w-full flex-col overflow-hidden rounded-2xl border-2 border-[#2A3E49] bg-[#080F14]">
      {/* Ambient Blurred Poster Backdrop for 16:9 demos inside 9:16 TikTok stage */}
      {media.posterUrl && mode === "native" && (
        <img
          src={media.posterUrl}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-2xl"
        />
      )}

      {/* Top Floating Media Toolbar: Native <-> X Iframe Switcher + Sound / Fit Controls */}
      <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1.5">
        {/* Left: Native Player vs X Iframe toggle */}
        <div className="pointer-events-auto inline-flex items-center gap-0.5 rounded-full border border-white/15 bg-[#0B141A]/85 p-0.5 shadow-lg backdrop-blur-md">
          {hasNativeVideo && srcStage < 2 && (
            <button
              type="button"
              onClick={() => {
                setUserChoseMode(true);
                setMode("native");
              }}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-extrabold transition ${
                mode === "native"
                  ? "bg-[#58CC02] text-[#0B1C04]"
                  : "text-[#B8CBD5] hover:text-white"
              }`}
            >
              <Film className="size-3" />
              <span>Video</span>
            </button>
          )}
          {hasPhoto && (
            <button
              type="button"
              onClick={() => {
                setUserChoseMode(true);
                setMode("photo");
              }}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-extrabold transition ${
                mode === "photo"
                  ? "bg-[#58CC02] text-[#0B1C04]"
                  : "text-[#B8CBD5] hover:text-white"
              }`}
            >
              <ImageIcon className="size-3" />
              <span>Photo</span>
            </button>
          )}
          {hasXIframe && (
            <button
              type="button"
              onClick={() => {
                setUserChoseMode(true);
                setMode("iframe");
              }}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-extrabold transition ${
                mode === "iframe"
                  ? "bg-white text-[#0B141A]"
                  : "text-[#B8CBD5] hover:text-white"
              }`}
            >
              <Tv className="size-3" />
              <span>𝕏 Embed</span>
            </button>
          )}
          {isYouTube && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#FF4B4B] px-2.5 py-1 text-[10.5px] font-extrabold text-white">
              <Tv className="size-3" />
              <span>YouTube</span>
            </span>
          )}
        </div>

        {/* Right: Sound, Fit/Fill & Open on X */}
        <div className="pointer-events-auto flex items-center gap-1">
          {mode === "native" && hasNativeVideo && srcStage < 2 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleMute();
                }}
                aria-label={muted ? "Unmute video" : "Mute video"}
                className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[10.5px] font-extrabold backdrop-blur-md transition ${
                  muted
                    ? "border-[#FFC800]/60 bg-[#0B141A]/85 text-[#FFC800] hover:bg-[#FFC800] hover:text-[#291E00]"
                    : "border-[#58CC02]/60 bg-[#58CC02]/20 text-[#89E219] hover:bg-[#58CC02]/35"
                }`}
              >
                {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
                <span>{muted ? "Unmute" : "Sound"}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFillMode((f) => (f === "contain" ? "cover" : "contain"));
                }}
                title={fillMode === "contain" ? "Zoom to fill frame" : "Fit full video"}
                aria-label="Toggle video fit or fill"
                className="flex size-7 items-center justify-center rounded-full border border-white/15 bg-[#0B141A]/85 text-[#B8CBD5] backdrop-blur-md transition hover:border-white/40 hover:text-white"
              >
                {fillMode === "contain" ? (
                  <Maximize2 className="size-3.5" />
                ) : (
                  <Minimize2 className="size-3.5" />
                )}
              </button>
            </>
          )}

          {xSourceUrl && (
            <a
              href={xSourceUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              title="Open original demo post"
              className="flex size-7 items-center justify-center rounded-full border border-white/15 bg-[#0B141A]/85 text-[#B8CBD5] backdrop-blur-md transition hover:border-[#1CB0F6] hover:text-[#1CB0F6]"
            >
              <ExternalLink className="size-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* ============================================================ */}
      {/* STAGE 1: PLAYABLE NATIVE HTML5 VIDEO (X MP4 / DIRECT VIDEO)  */}
      {/* ============================================================ */}
      {mode === "native" && hasNativeVideo && srcStage < 2 && (
        <div
          className="relative flex flex-1 cursor-pointer items-center justify-center overflow-hidden"
          onClick={togglePlayPause}
        >
          {isNearActive ? (
            <video
              ref={videoRef}
              key={resolvedVideoSrc}
              src={resolvedVideoSrc}
              poster={media.posterUrl || undefined}
              muted={muted}
              loop
              playsInline
              preload={isActive ? "auto" : "metadata"}
              onError={handleVideoError}
              onWaiting={() => setBuffering(true)}
              onPlaying={() => {
                setBuffering(false);
                setPaused(false);
              }}
              onCanPlay={() => setBuffering(false)}
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0) setDuration(d);
              }}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              className={`relative z-10 h-full w-full transition-all ${
                fillMode === "cover" ? "object-cover" : "object-contain"
              }`}
            />
          ) : media.posterUrl ? (
            <img
              src={media.posterUrl}
              alt={`${project.name} video preview`}
              referrerPolicy="no-referrer"
              className="relative z-10 h-full w-full object-contain opacity-85"
            />
          ) : null}

          {/* Centered Buffering Spinner */}
          {buffering && !paused && isActive && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <div className="flex size-14 items-center justify-center rounded-full bg-black/55 backdrop-blur-md">
                <Loader2 className="size-7 animate-spin text-[#58CC02]" />
              </div>
            </div>
          )}

          {/* Classic TikTok Centered Play Icon when Paused */}
          {paused && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/25">
              <div className="flex size-16 items-center justify-center rounded-full border-2 border-[#58CC02] bg-[#0E171D]/80 text-[#58CC02] shadow-2xl backdrop-blur-md">
                <Play className="ml-1 size-8 fill-[#58CC02]" />
              </div>
            </div>
          )}

          {/* Interactive Bottom Scrub Bar + Time Readout */}
          <div
            className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pb-2 pt-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-1 flex items-center justify-between text-[10.5px] font-extrabold text-white/90">
              <button
                type="button"
                onClick={togglePlayPause}
                className="inline-flex items-center gap-1 hover:text-[#58CC02]"
              >
                {paused ? <Play className="size-3 fill-current" /> : <Pause className="size-3 fill-current" />}
                <span>
                  {media.authorHandle ? `@${media.authorHandle}` : "X Demo"}
                </span>
              </button>
              <span className="font-mono-code tabular-nums text-[10px] text-[#B8CBD5]">
                {formatTime(currentTime)} / {formatTime(duration)}
              </span>
            </div>

            <div className="relative flex h-3 items-center">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/25">
                <div
                  className="h-full rounded-full bg-[#58CC02] transition-[width] duration-150"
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
        </div>
      )}

      {/* ============================================================ */}
      {/* STAGE 2: X PHOTO VIEWER (when X post has image screenshots)  */}
      {/* ============================================================ */}
      {mode === "photo" && hasPhoto && (
        <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-[#0A1218] p-2 pt-11">
          <img
            src={media.photoUrls![0]}
            alt={`${project.name} X demo`}
            referrerPolicy="no-referrer"
            className="max-h-full w-full rounded-xl object-contain"
          />
          {media.tweetText && (
            <p className="mt-2 line-clamp-2 px-2 text-center text-[11.5px] font-semibold text-[#B8CBD5]">
              {media.tweetText}
            </p>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* STAGE 3: OFFICIAL LIVE X TWEET IFRAME OR YOUTUBE IFRAME      */}
      {/* ============================================================ */}
      {(mode === "iframe" || isYouTube || srcStage === 2) && (
        <div className="relative flex flex-1 flex-col overflow-hidden bg-[#0E171D] pt-10">
          {!iframeLoaded && isNearActive && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#0B141A]/90">
              <Loader2 className="size-6 animate-spin text-[#1CB0F6]" />
              <span className="text-[11px] font-extrabold text-[#9EB3BF]">
                Loading playable {isYouTube ? "YouTube" : "𝕏"} embed...
              </span>
            </div>
          )}

          {isNearActive && media.embedUrl ? (
            <iframe
              key={`${media.embedUrl}-${isYouTube && isActive ? "play" : "idle"}`}
              src={
                isYouTube
                  ? `${media.embedUrl}${isActive ? `&autoplay=1&mute=${muted ? 1 : 0}` : ""}`
                  : media.embedUrl
              }
              title={`${project.name} demo embed`}
              onLoad={() => setIframeLoaded(true)}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              loading="lazy"
              className="h-full w-full flex-1 border-0 bg-transparent"
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center">
              {media.posterUrl && (
                <img
                  src={media.posterUrl}
                  alt={project.name}
                  referrerPolicy="no-referrer"
                  className="max-h-44 rounded-xl object-cover opacity-80"
                />
              )}
              <span className="text-[12px] font-bold text-[#9EB3BF]">
                Scroll into view to load playable embed
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
