"use client";

import React from "react";

interface MascotProps {
  size?: number;
  mood?: "happy" | "thinking" | "crown";
  className?: string;
}

/**
 * Original Nearstarter geometric mascot ("Pip" the AI Judge Bot).
 * Inspired by joyful flat-vector rounded branding without copying any third-party owl/mascot.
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
      {/* Golden spark / judge antenna */}
      <rect x="29.5" y="7" width="5" height="9" rx="2.5" fill="#46A302" />
      <circle cx="32" cy="7.5" r="5" fill="#FFC800" />
      <circle cx="30.5" cy="6" r="1.6" fill="#FFF2B2" />

      {/* Crown accent for Leading mode */}
      {mood === "crown" && (
        <path
          d="M20 15L24 8L32 13L40 8L44 15H20Z"
          fill="#FFC800"
          stroke="#D9A500"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      )}

      {/* Side ear-pods (bot vibe) */}
      <rect x="5" y="26" width="8" height="14" rx="4" fill="#46A302" />
      <rect x="51" y="26" width="8" height="14" rx="4" fill="#46A302" />

      {/* Plump rounded emerald bot head/body */}
      <rect x="10" y="14" width="44" height="42" rx="18" fill="#58CC02" />
      {/* Tactile bottom shade lip */}
      <path
        d="M12 43C12 49.5 18.5 56 28 56H36C45.5 56 52 49.5 52 43V46C52 52.6 46.6 58 40 58H24C17.4 58 12 52.6 12 46V43Z"
        fill="#46A302"
      />
      {/* Bright top sheen */}
      <ellipse cx="32" cy="20" rx="14" ry="4" fill="#89E219" fillOpacity="0.65" />

      {/* Playful visor face plate */}
      <rect x="15" y="23" width="34" height="20" rx="10" fill="#131F24" />

      {/* Big expressive bright eyes */}
      <circle cx="24.5" cy="33" r="5.5" fill="#FFFFFF" />
      <circle cx="39.5" cy="33" r="5.5" fill="#FFFFFF" />
      <circle cx={mood === "thinking" ? 26 : 25.3} cy="32.8" r="2.9" fill="#0E171D" />
      <circle cx={mood === "thinking" ? 41 : 40.3} cy="32.8" r="2.9" fill="#0E171D" />
      <circle cx="23.6" cy="31.2" r="1.2" fill="#FFFFFF" />
      <circle cx="38.6" cy="31.2" r="1.2" fill="#FFFFFF" />

      {/* Cheerful smile / NEAR spark pill */}
      {mood === "thinking" ? (
        <rect x="28" y="46.5" width="8" height="3.2" rx="1.6" fill="#0B1C04" />
      ) : (
        <path
          d="M26 46.5C27.8 49.5 36.2 49.5 38 46.5"
          stroke="#0B1C04"
          strokeWidth="3"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <NearstarterMascot size={compact ? 32 : 38} className="shrink-0 drop-shadow-[0_4px_10px_rgba(88,204,2,0.35)]" />
      {!compact && (
        <div className="flex flex-col leading-none">
          <span className="font-display text-[24px] font-bold tracking-[-0.03em] text-[#58CC02]">
            nearstarter
          </span>
          <span className="mt-0.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#9EB3BF]">
            AI Judge · NEAR
          </span>
        </div>
      )}
    </div>
  );
}
