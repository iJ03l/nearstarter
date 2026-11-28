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
      {/* Tactile 3D bottom lip */}
      <rect x="3" y="6" width="58" height="55" rx="16" fill="#3B8E00" />
      {/* Vibrant Feather Green squircle body */}
      <rect x="3" y="2" width="58" height="54" rx="16" fill="#58CC02" />
      {/* Crisp top sheen */}
      <path
        d="M19 6.5H45C51.6 6.5 56 9.8 57.4 14C55.3 11 51.2 9.2 46 9.2H18C12.8 9.2 8.7 11 6.6 14C8 9.8 12.4 6.5 19 6.5Z"
        fill="#89E219"
        fillOpacity="0.72"
      />
      {/* Chunky white rounded N mark */}
      <path
        d="M17 43.5V19.5C17 17.3 18.8 15.5 21 15.5H22.2C23.8 15.5 25.2 16.4 26 17.8L38.2 38.1V19.5C38.2 17.3 40 15.5 42.2 15.5H43C45.2 15.5 47 17.3 47 19.5V43.5C47 45.7 45.2 47.5 43 47.5H41.8C40.2 47.5 38.8 46.6 38 45.2L25.8 24.9V43.5C25.8 45.7 24 47.5 21.8 47.5H21C18.8 47.5 17 45.7 17 43.5Z"
        fill="#FFFFFF"
      />
      {/* Golden AI Judge 4-point spark */}
      <path
        d="M51 8.5L52.8 13.7L58 15.5L52.8 17.3L51 22.5L49.2 17.3L44 15.5L49.2 13.7L51 8.5Z"
        fill="#FFC800"
      />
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
