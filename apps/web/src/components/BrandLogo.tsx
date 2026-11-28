"use client";

import React from "react";

interface MarkProps {
  size?: number;
  className?: string;
}

/**
 * Primary Nearstarter geometric squircle emblem (matches favicon.svg).
 * Bold rounded Feather Green squircle with 3D tactile bevel, white geometric N mark, and golden AI judge spark.
 */
export function NearstarterMark({ size = 36, className = "" }: MarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="markBgGrad" x1="32" y1="4" x2="32" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00EC97" />
          <stop offset="50%" stopColor="#00C77B" />
          <stop offset="100%" stopColor="#008F56" />
        </linearGradient>
        <linearGradient id="markSparkGrad" x1="52" y1="8" x2="55.5" y2="18.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF58A" />
          <stop offset="45%" stopColor="#FFC800" />
          <stop offset="100%" stopColor="#FF9600" />
        </linearGradient>
      </defs>
      {/* 3D Tactile bottom bevel */}
      <rect x="5" y="7" width="54" height="53" rx="13" fill="#005C37" />
      {/* Vibrant NEAR electric green body */}
      <rect x="5" y="4" width="54" height="53" rx="13" fill="url(#markBgGrad)" />
      {/* Top sheen highlight */}
      <path
        d="M18.5 5.8H45.5C51.5 5.8 55.5 8.5 57 12.8C54.8 9.8 50.2 7.8 44.5 7.8H19.5C13.8 7.8 9.2 9.8 7 12.8C8.5 8.5 12.5 5.8 18.5 5.8Z"
        fill="#FFFFFF"
        fillOpacity="0.38"
      />
      {/* Chunky white geometric N */}
      <path
        d="M17.2 45V19C17.2 16.9 18.9 15.2 21 15.2H22C23.6 15.2 25.1 16.2 25.6 17.8L38.9 41V19C38.9 16.9 40.6 15.2 42.7 15.2H43.3C45.4 15.2 47.1 16.9 47.1 19V45C47.1 47.1 45.4 48.8 43.3 48.8H42.3C40.7 48.8 39.2 47.8 38.7 46.2L25.4 23V45C25.4 47.1 23.7 48.8 21.6 48.8H21C18.9 48.8 17.2 47.1 17.2 45Z"
        fill="#FFFFFF"
      />
      {/* Golden AI Judge Spark */}
      <path
        d="M53 8L54.4 12.2L58.7 13.6L54.4 15L53 19.3L51.6 15L47.3 13.6L51.6 12.2Z"
        fill="url(#markSparkGrad)"
      />
      <circle cx="53" cy="13.6" r="0.8" fill="#FFFFFF" />
    </svg>
  );
}

interface MascotProps {
  size?: number;
  mood?: "happy" | "thinking" | "crown";
  className?: string;
}

/**
 * Friendly geometric AI Judge buddy ("Pip") for verdicts, streaks, and celebrations.
 */
export function NearstarterMascot({ size = 36, mood = "happy", className = "" }: MascotProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Crown for Leading podium */}
      {mood === "crown" && (
        <path
          d="M21 14L25 6L32 11.5L39 6L43 14H21Z"
          fill="#FFC800"
          stroke="#D9A500"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      )}
      {/* 3D shadow base */}
      <rect x="8" y="16" width="48" height="44" rx="18" fill="#3B8E00" />
      {/* Plump rounded emerald body */}
      <rect x="8" y="12" width="48" height="44" rx="18" fill="#58CC02" />
      {/* Soft top highlight */}
      <ellipse cx="32" cy="18" rx="14" ry="3.5" fill="#89E219" fillOpacity="0.65" />
      {/* Dark visor */}
      <rect x="14" y="22" width="36" height="21" rx="10.5" fill="#131F24" />
      {/* Expressive eyes */}
      <circle cx="24" cy="32.5" r="5.3" fill="#FFFFFF" />
      <circle cx="40" cy="32.5" r="5.3" fill="#FFFFFF" />
      <circle cx={mood === "thinking" ? 25.5 : 24.8} cy="32.3" r="2.7" fill="#0E171D" />
      <circle cx={mood === "thinking" ? 41.5 : 40.8} cy="32.3" r="2.7" fill="#0E171D" />
      <circle cx="23.1" cy="30.8" r="1.2" fill="#FFFFFF" />
      <circle cx="39.1" cy="30.8" r="1.2" fill="#FFFFFF" />
      {/* Cheerful mouth */}
      {mood === "thinking" ? (
        <rect x="28" y="46.5" width="8" height="3.2" rx="1.6" fill="#0B1C04" />
      ) : (
        <path
          d="M25.5 46.5C27.5 49.8 36.5 49.8 38.5 46.5"
          stroke="#0B1C04"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <NearstarterMark
        size={compact ? 34 : 38}
        className="shrink-0 drop-shadow-[0_4px_12px_rgba(88,204,2,0.35)]"
      />
      {!compact && (
        <div className="flex flex-col leading-none">
          <span className="font-display text-[23px] font-bold tracking-[-0.03em] text-[#58CC02]">
            nearstarter
          </span>
          <span className="mt-0.5 text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-[#9EB3BF]">
            NEAR · AI JUDGE FYP
          </span>
        </div>
      )}
    </div>
  );
}
