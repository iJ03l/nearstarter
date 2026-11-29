"use client";

import React from "react";
import { Rocket, Sparkles, ShieldCheck, Coins, ArrowUpRight, Flame, Plus } from "lucide-react";
import { NearstarterMascot } from "./BrandLogo";

interface LaunchViewProps {
  onExploreFeed: () => void;
  onPrepareProject: () => void;
}

export function LaunchView({ onExploreFeed, onPrepareProject }: LaunchViewProps) {
  return (
    <div className="no-scrollbar h-full w-full overflow-y-auto px-4 pb-24 pt-[92px] md:px-8 md:pb-12 md:pt-20">
      <div className="mx-auto max-w-[920px] space-y-5">
        {/* Hero Card */}
        <div className="relative overflow-hidden rounded-3xl border-2 border-[#FFC800]/45 bg-[radial-gradient(circle_at_15%_15%,rgba(255,200,0,0.16),transparent_48%),radial-gradient(circle_at_85%_80%,rgba(88,204,2,0.16),transparent_50%),#131F24] p-6 sm:p-8">
          <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
            <div className="max-w-[580px]">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#FFC800]/50 bg-[#FFC800]/15 px-3 py-1 text-[11px] font-black uppercase tracking-[0.14em] text-[#FFC800]">
                <span className="relative flex size-2">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#FFC800] opacity-75" />
                  <span className="relative inline-flex size-2 rounded-full bg-[#FFC800]" />
                </span>
                Coming Soon · NEAR Meme Launchpad
              </div>

              <h1 className="mt-3 font-display text-[30px] font-bold leading-[1.08] text-white sm:text-[40px]">
                Launch a Token-Backed Meme for Your Project
              </h1>

              <p className="mt-3 text-[14px] font-semibold leading-relaxed text-[#B8CBD5] sm:text-[15px]">
                Soon, verified NEAR builders on nearstarter will be able to launch community-owned,
                token-backed memes tied directly to real shipping demos, live repos, and human
                conviction on NEAR.
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={onPrepareProject}
                  className="btn-duo btn-duo-green h-11 px-5 text-[13.5px]"
                >
                  <Plus className="size-4" strokeWidth={3} />
                  Claim / Register Your Project
                </button>
                <button
                  type="button"
                  onClick={onExploreFeed}
                  className="btn-duo btn-duo-slate h-11 px-5 text-[13.5px]"
                >
                  <Sparkles className="size-4 text-[#58CC02]" />
                  Explore Live Demos
                </button>
              </div>
            </div>

            <div className="flex shrink-0 flex-col items-center self-center rounded-3xl border-2 border-[#2A3E49] bg-[#0E171D]/85 p-5 shadow-xl">
              <NearstarterMascot size={78} mood="happy" />
              <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#58CC02]/15 px-2.5 py-0.5 text-[10.5px] font-black uppercase tracking-wider text-[#58CC02]">
                <Rocket className="size-3" /> Launchpad v1
              </span>
            </div>
          </div>
        </div>

        {/* 3 Feature Preview Cards */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <div className="rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] p-5">
            <div className="flex size-11 items-center justify-center rounded-2xl border-2 border-[#58CC02]/45 bg-[#58CC02]/15 text-[#58CC02]">
              <ShieldCheck className="size-6" strokeWidth={2.5} />
            </div>
            <h2 className="mt-3.5 font-display text-[18px] font-bold text-white">
              Backed by Real Ships
            </h2>
            <p className="mt-1.5 text-[12.5px] font-semibold leading-relaxed text-[#9EB3BF]">
              Every token-backed meme links to a verified NEAR demo, GitHub repo, and AI + human
              verdict history — never anonymous vaporware.
            </p>
          </div>

          <div className="rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] p-5">
            <div className="flex size-11 items-center justify-center rounded-2xl border-2 border-[#FFC800]/45 bg-[#FFC800]/15 text-[#FFC800]">
              <Coins className="size-6" strokeWidth={2.5} />
            </div>
            <h2 className="mt-3.5 font-display text-[18px] font-bold text-white">
              Token-Backed Mechanics
            </h2>
            <p className="mt-1.5 text-[12.5px] font-semibold leading-relaxed text-[#9EB3BF]">
              Fair-launch NEAR token curves with transparent on-chain liquidity, community
              conviction rewards, and native NEAR account support.
            </p>
          </div>

          <div className="rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] p-5">
            <div className="flex size-11 items-center justify-center rounded-2xl border-2 border-[#1CB0F6]/45 bg-[#1CB0F6]/15 text-[#1CB0F6]">
              <Flame className="size-6" strokeWidth={2.5} />
            </div>
            <h2 className="mt-3.5 font-display text-[18px] font-bold text-white">
              Instant FYP Distribution
            </h2>
            <p className="mt-1.5 text-[12.5px] font-semibold leading-relaxed text-[#9EB3BF]">
              Launched project memes plug straight into the nearstarter feed so builders get
              discovery, community verdicts, and supporters from day one.
            </p>
          </div>
        </div>

        {/* Live Reference Token Banner */}
        <div className="flex flex-col items-start justify-between gap-4 rounded-3xl border-2 border-[#2A3E49] bg-[#0E171D] p-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.14em] text-[#58CC02]">
              Nearstarter Native Token
            </p>
            <h3 className="mt-1 font-display text-[20px] font-bold text-white">
              See how token-backed community assets trade on NEAR
            </h3>
            <p className="mt-1 text-[12.5px] font-semibold text-[#9EB3BF]">
              CA:{" "}
              <code className="rounded-md bg-[#131F24] px-2 py-0.5 text-[12px] font-bold text-[#DCE8EE]">
                starter.nearlytrade.near
              </code>
            </p>
          </div>

          <a
            href="https://nearly.trade/starter.nearlytrade.near"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-duo btn-duo-yellow h-11 shrink-0 px-5 text-[13px]"
          >
            <span>View on Nearly.trade</span>
            <ArrowUpRight className="size-4" strokeWidth={2.8} />
          </a>
        </div>
      </div>
    </div>
  );
}
