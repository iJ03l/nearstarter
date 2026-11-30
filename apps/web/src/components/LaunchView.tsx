"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Rocket,
  Sparkles,
  Coins,
  ArrowUpRight,
  Plus,
  Copy,
  Check,
  RefreshCw,
  Wallet,
  Link2,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import type { Project, UserProfile } from "@/lib/types";
import {
  attachProjectToken,
  fetchProfile,
  formatShortHexAccount,
  getOrCreateJudgeIdentity,
} from "@/lib/api";
import {
  formatYoctoToNear,
  getNearBalance,
  getNearlyLaunchByToken,
  launchTokenOnNearly,
  parseNearToYocto,
  quoteNearlyLaunch,
} from "@/lib/nearly";
import { NearstarterMascot } from "./BrandLogo";

interface LaunchViewProps {
  initialProject?: Project | null;
  onExploreFeed: () => void;
  onPrepareProject: () => void;
  onTokenAttached?: (project: Project, profile: UserProfile) => void;
}

function dedupeProjects(list: Project[]): Project[] {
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

function suggestSymbol(name: string): string {
  const alnum = name.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return alnum.slice(0, 8) || "NEAR";
}

export function LaunchView({
  initialProject = null,
  onExploreFeed,
  onPrepareProject,
  onTokenAttached,
}: LaunchViewProps) {
  const [launchMode, setLaunchMode] = useState<"create" | "link">("create");
  const [accountId, setAccountId] = useState("");
  const [balanceYocto, setBalanceYocto] = useState("0");
  const [balanceNear, setBalanceNear] = useState("0");
  const [loadingBal, setLoadingBal] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);

  const [ownedProjects, setOwnedProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState<Project | null>(initialProject);

  // Launch form fields
  const [name, setName] = useState(initialProject?.name?.slice(0, 32) || "");
  const [symbol, setSymbol] = useState(initialProject ? suggestSymbol(initialProject.name) : "");
  const [description, setDescription] = useState(
    (initialProject?.tagline || initialProject?.description || "").slice(0, 500),
  );
  const [iconUrl, setIconUrl] = useState(initialProject?.logoUrl || "");
  const [website, setWebsite] = useState(
    initialProject?.demoUrl ||
      (initialProject ? `https://nearstarter.online/p/${initialProject.slug}` : ""),
  );
  const [twitter, setTwitter] = useState(
    initialProject?.ownerXHandle ? `https://x.com/${initialProject.ownerXHandle}` : "",
  );
  const [feeMode, setFeeMode] = useState<"creator" | "burn" | "holders">("creator");
  const [devBuyNear, setDevBuyNear] = useState("");
  const [feeTo, setFeeTo] = useState("");

  // Live on-chain quote
  const [quoteTotalYocto, setQuoteTotalYocto] = useState("");
  const [quoting, setQuoting] = useState(false);

  // Existing token link input
  const [existingTokenInput, setExistingTokenInput] = useState("");

  // Execution state
  const [busy, setBusy] = useState(false);
  const [progressMsg, setProgressMsg] = useState("");
  const [error, setError] = useState("");
  const [launchedResult, setLaunchedResult] = useState<{
    tokenAccount: string;
    symbol: string;
    txHash?: string;
    projectName?: string;
  } | null>(null);

  const refreshBalance = useCallback(async (acc: string) => {
    if (!acc) return;
    setLoadingBal(true);
    try {
      const b = await getNearBalance(acc);
      setBalanceYocto(b.yocto);
      setBalanceNear(b.nearFormatted);
    } finally {
      setLoadingBal(false);
    }
  }, []);

  useEffect(() => {
    const id = getOrCreateJudgeIdentity();
    setAccountId(id.userId);
    void refreshBalance(id.userId);

    void fetchProfile()
      .then((res) => {
        const deduped = dedupeProjects(res.ownedProjects || []);
        setOwnedProjects(deduped);
        if (!initialProject && deduped.length > 0) {
          const first = deduped.find((p) => !p.tokenAccount) || deduped[0];
          applyProjectPrefill(first);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialProject, refreshBalance]);

  const applyProjectPrefill = (p: Project | null) => {
    setSelectedProject(p);
    if (!p) return;
    setName((p.name || "").slice(0, 32));
    setSymbol(suggestSymbol(p.name || ""));
    setDescription((p.tagline || p.description || "").slice(0, 500));
    setIconUrl(p.logoUrl || "");
    setWebsite(p.demoUrl || `https://nearstarter.online/p/${p.slug}`);
    setTwitter(p.ownerXHandle ? `https://x.com/${p.ownerXHandle}` : "");
  };

  // Compute UTF-8 byte lengths for quote_launch
  const { textBytes, iconBytes } = useMemo(() => {
    const enc = new TextEncoder();
    const tb =
      enc.encode(name.trim()).length +
      enc.encode(symbol.trim().toUpperCase()).length +
      enc.encode(description.trim()).length +
      enc.encode(website.trim()).length +
      enc.encode(twitter.trim()).length;
    const ib = enc.encode(iconUrl.trim()).length;
    return { textBytes: Math.max(4, tb), iconBytes: ib };
  }, [name, symbol, description, website, twitter, iconUrl]);

  // Live quote_launch RPC call
  useEffect(() => {
    if (launchMode !== "create") return;
    const t = window.setTimeout(() => {
      setQuoting(true);
      const devBuyYocto = devBuyNear.trim() ? parseNearToYocto(devBuyNear) : null;
      void quoteNearlyLaunch({
        iconBytes,
        devBuyYocto,
        tax: false,
        textBytes,
      })
        .then((q) => setQuoteTotalYocto(q.total || ""))
        .catch(() => setQuoteTotalYocto(""))
        .finally(() => setQuoting(false));
    }, 350);
    return () => window.clearTimeout(t);
  }, [launchMode, iconBytes, textBytes, devBuyNear]);

  const hasEnoughBalance = useMemo(() => {
    if (!quoteTotalYocto) return true;
    try {
      return BigInt(balanceYocto || "0") >= BigInt(quoteTotalYocto);
    } catch {
      return false;
    }
  }, [balanceYocto, quoteTotalYocto]);

  const handleCopyAddr = () => {
    if (!accountId || !navigator.clipboard) return;
    void navigator.clipboard.writeText(accountId);
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1800);
  };

  const handleLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLaunchedResult(null);

    const cleanName = name.trim();
    const cleanSymbol = symbol.trim().toUpperCase();
    if (cleanName.length < 1 || cleanName.length > 32) {
      setError("Token name must be 1–32 characters.");
      return;
    }
    if (!/^[A-Z0-9]{2,12}$/.test(cleanSymbol)) {
      setError("Symbol must be 2–12 uppercase letters or digits.");
      return;
    }
    if (!quoteTotalYocto) {
      setError("Waiting for live NEAR mainnet quote — try again in a second.");
      return;
    }
    if (!hasEnoughBalance) {
      setError(
        `Insufficient NEAR balance. Need at least ${formatYoctoToNear(quoteTotalYocto, 4)} NEAR — fund your implicit account above first.`,
      );
      return;
    }

    setBusy(true);
    setProgressMsg("Preparing NEAR mainnet launch transaction...");
    try {
      const devBuyYocto = devBuyNear.trim() ? parseNearToYocto(devBuyNear) : null;
      const res = await launchTokenOnNearly(
        {
          name: cleanName,
          symbol: cleanSymbol,
          description: description.trim() || undefined,
          icon: iconUrl.trim() || undefined,
          links: {
            website: website.trim() || null,
            twitter: twitter.trim() || null,
            telegram: null,
          },
          dev_buy: devBuyYocto && devBuyYocto !== "0" ? devBuyYocto : null,
          fee_mode: feeMode,
          fee_to: feeTo.trim() || null,
        },
        quoteTotalYocto,
        setProgressMsg,
      );

      // Attach the launched token to the selected Nearstarter project!
      if (selectedProject) {
        setProgressMsg("Linking live token to your project on Nearstarter...");
        const attached = await attachProjectToken(selectedProject.slug, {
          tokenAccount: res.tokenAccount,
          tokenSymbol: res.symbol,
          tokenPoolId: res.poolId,
          tokenLaunchId: res.launchId,
        });
        onTokenAttached?.(attached.project, attached.profile);
      }

      setLaunchedResult({
        tokenAccount: res.tokenAccount,
        symbol: res.symbol,
        txHash: res.txHash,
        projectName: selectedProject?.name,
      });
      void refreshBalance(accountId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Token launch failed");
    } finally {
      setBusy(false);
      setProgressMsg("");
    }
  };

  const handleLinkExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLaunchedResult(null);
    if (!selectedProject) {
      setError("Claim or add a project first so you can link a token to it.");
      return;
    }
    const cleanToken = existingTokenInput.trim().toLowerCase();
    if (!cleanToken || !cleanToken.includes(".")) {
      setError("Enter a valid nearly.trade token contract (e.g. starter.nearlytrade.near).");
      return;
    }

    setBusy(true);
    setProgressMsg("Verifying token on nearlytrade.near...");
    try {
      const rec = await getNearlyLaunchByToken(cleanToken);
      if (!rec) {
        throw new Error(`Token ${cleanToken} was not found on nearlytrade.near`);
      }
      const sym = (rec.symbol || cleanToken.split(".")[0]).toUpperCase();
      const attached = await attachProjectToken(selectedProject.slug, {
        tokenAccount: rec.token || cleanToken,
        tokenSymbol: sym,
        tokenPoolId: rec.pool_id || "",
        tokenLaunchId: rec.id ?? rec.launch_id ?? 0,
      });
      onTokenAttached?.(attached.project, attached.profile);
      setLaunchedResult({
        tokenAccount: rec.token || cleanToken,
        symbol: sym,
        projectName: selectedProject.name,
      });
      setExistingTokenInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not link token");
    } finally {
      setBusy(false);
      setProgressMsg("");
    }
  };

  return (
    <div className="no-scrollbar h-full w-full overflow-y-auto px-4 pb-24 pt-[92px] md:px-8 md:pb-12 md:pt-20">
      <div className="mx-auto max-w-[820px] space-y-5">
        {/* Hero Header */}
        <div className="relative overflow-hidden rounded-3xl border-2 border-[#FFC800]/45 bg-[radial-gradient(circle_at_15%_15%,rgba(255,200,0,0.16),transparent_48%),radial-gradient(circle_at_85%_80%,rgba(88,204,2,0.16),transparent_50%),#131F24] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="max-w-[540px]">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#58CC02]/50 bg-[#58CC02]/15 px-3 py-0.5 text-[11px] font-black uppercase tracking-[0.12em] text-[#89E219]">
                <Rocket className="size-3.5" /> 100% Frontend · NEAR Mainnet
              </div>
              <h1 className="mt-2 font-display text-[26px] font-bold leading-tight text-white sm:text-[32px]">
                Launch a Token Directly for Your Project
              </h1>
              <p className="mt-1.5 text-[13px] font-semibold leading-relaxed text-[#B8CBD5]">
                Signed directly in your browser against{" "}
                <code className="rounded bg-[#0E171D] px-1.5 py-0.5 text-[#FFC800]">nearlytrade.near</code>{" "}
                with instant Rhea DCL liquidity. Zero API keys, zero custody — you keep creator pool fees.
              </p>
            </div>
            <NearstarterMascot size={62} mood="happy" className="hidden shrink-0 sm:block" />
          </div>

          {/* Built-in NEAR Implicit Account & Live Balance Bar */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D]/90 px-4 py-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                <Wallet className="size-3.5 text-[#FFC800]" /> Your Signing NEAR Account
              </p>
              <button
                type="button"
                onClick={handleCopyAddr}
                title="Copy full 64-char NEAR implicit account to fund with NEAR"
                className="font-mono-code mt-0.5 inline-flex items-center gap-1.5 text-[12.5px] font-bold text-white hover:text-[#58CC02]"
              >
                <span>{accountId ? formatShortHexAccount(accountId) : "Loading..."}</span>
                {copiedAddr ? (
                  <Check className="size-3.5 text-[#58CC02]" />
                ) : (
                  <Copy className="size-3.5 text-[#7A919E]" />
                )}
              </button>
            </div>
            <div className="flex items-center gap-2.5">
              <div className="text-right">
                <p className="text-[10.5px] font-extrabold uppercase text-[#6C8493]">Mainnet Balance</p>
                <p className="font-display text-[17px] font-bold tabular-nums text-[#58CC02]">
                  {balanceNear} Ⓝ
                </p>
              </div>
              <button
                type="button"
                onClick={() => void refreshBalance(accountId)}
                aria-label="Refresh NEAR balance"
                className="flex size-9 items-center justify-center rounded-xl border border-[#2A3E49] bg-[#131F24] text-[#9EB3BF] hover:border-[#58CC02] hover:text-white"
              >
                <RefreshCw className={`size-4 ${loadingBal ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>
        </div>

        {/* Success Banner */}
        {launchedResult && (
          <div className="rounded-3xl border-2 border-[#58CC02] bg-[#58CC02]/12 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="size-6 text-[#58CC02]" />
                <div>
                  <h2 className="font-display text-[18px] font-bold text-white">
                    ${launchedResult.symbol} is Live on NEAR!
                  </h2>
                  <p className="font-mono-code text-[12px] font-bold text-[#89E219]">
                    {launchedResult.tokenAccount}
                    {launchedResult.projectName ? ` · Linked to ${launchedResult.projectName}` : ""}
                  </p>
                </div>
              </div>
              <a
                href={`https://nearly.trade/${encodeURIComponent(launchedResult.tokenAccount)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-duo btn-duo-yellow h-10 px-4 text-[12.5px]"
              >
                <span>Open on Nearly.trade</span>
                <ArrowUpRight className="size-4" />
              </a>
            </div>
          </div>
        )}

        {/* Linked Project Picker */}
        <div className="rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-[17px] font-bold text-white">
                1. Choose Your Linked Project
              </h2>
              <p className="text-[12px] font-semibold text-[#9EB3BF]">
                Launching attaches the live token badge &amp; trade drawer directly to your project videos.
              </p>
            </div>
            <button
              type="button"
              onClick={onPrepareProject}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border-2 border-[#00EC97]/45 bg-[#00EC97]/10 px-3 text-[12px] font-extrabold text-[#00EC97] hover:bg-[#00EC97]/20"
            >
              <Plus className="size-3.5" /> Claim / Add Project
            </button>
          </div>

          {ownedProjects.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {ownedProjects.map((p) => {
                const active = selectedProject?.slug === p.slug;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyProjectPrefill(p)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border-2 px-3 py-2 text-[12.5px] font-bold transition ${
                      active
                        ? "border-[#FFC800] bg-[#FFC800]/15 text-white"
                        : "border-[#2A3E49] bg-[#0E171D] text-[#9EB3BF] hover:border-[#58CC02] hover:text-white"
                    }`}
                  >
                    {active && <Check className="size-3.5 text-[#FFC800]" />}
                    <span>{p.name}</span>
                    {p.tokenSymbol && (
                      <span className="rounded-full bg-[#FFC800]/20 px-1.5 py-0.5 text-[10px] font-black text-[#FFC800]">
                        ${p.tokenSymbol}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setSelectedProject(null)}
                className={`rounded-xl border-2 px-3 py-2 text-[12px] font-bold transition ${
                  !selectedProject
                    ? "border-[#1CB0F6] bg-[#1CB0F6]/15 text-white"
                    : "border-[#2A3E49] bg-[#0E171D] text-[#7A919E] hover:text-white"
                }`}
              >
                Standalone Token
              </button>
            </div>
          ) : (
            <p className="mt-2.5 text-[12px] font-semibold text-[#7A919E]">
              No linked projects yet — click <strong className="text-white">Claim / Add Project</strong> above to tie your token to your videos, or launch a standalone token below.
            </p>
          )}
        </div>

        {/* Mode Switcher: Launch New vs Link Existing */}
        <div className="rounded-3xl border-2 border-[#2A3E49] bg-[#131F24] p-5">
          <div className="grid grid-cols-2 gap-2 rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-1">
            <button
              type="button"
              onClick={() => {
                setLaunchMode("create");
                setError("");
              }}
              className={`rounded-xl py-2 font-display text-[13px] font-bold transition ${
                launchMode === "create"
                  ? "bg-[#FFC800] text-[#291E00] shadow"
                  : "text-[#9EB3BF] hover:text-white"
              }`}
            >
              🚀 Launch New Token
            </button>
            <button
              type="button"
              onClick={() => {
                setLaunchMode("link");
                setError("");
              }}
              className={`rounded-xl py-2 font-display text-[13px] font-bold transition ${
                launchMode === "link"
                  ? "bg-[#1CB0F6] text-[#041824] shadow"
                  : "text-[#9EB3BF] hover:text-white"
              }`}
            >
              🔗 Link Existing Nearly Token
            </button>
          </div>

          {launchMode === "create" ? (
            <form onSubmit={handleLaunch} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    Token Name (1–32 chars) *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Sphinx AI"
                    className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] px-3 text-[13px] font-bold text-white focus:border-[#FFC800] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    Ticker Symbol (2–12 ASCII) *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={12}
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                    placeholder="e.g. SPHINX"
                    className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] px-3 font-mono-code text-[13px] font-bold text-white focus:border-[#FFC800] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                  Description (up to 500 chars)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Backed by real shipping NEAR demos on nearstarter..."
                  className="mt-1 w-full rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] p-2.5 text-[12.5px] font-semibold text-white focus:border-[#FFC800] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    Pool Fee Mode
                  </label>
                  <select
                    value={feeMode}
                    onChange={(e) => setFeeMode(e.target.value as "creator" | "burn" | "holders")}
                    className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] px-2.5 text-[12.5px] font-bold text-white focus:border-[#FFC800] focus:outline-none"
                  >
                    <option value="creator">Creator Earns Fees</option>
                    <option value="burn">Buyback &amp; Burn</option>
                    <option value="holders">Pay Token Holders</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    First Buy (Optional NEAR)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={devBuyNear}
                    onChange={(e) => setDevBuyNear(e.target.value)}
                    placeholder="0"
                    className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] px-3 font-mono-code text-[13px] font-bold text-white focus:border-[#FFC800] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    Fee Recipient (Optional)
                  </label>
                  <input
                    type="text"
                    value={feeTo}
                    onChange={(e) => setFeeTo(e.target.value)}
                    placeholder="Default: your account"
                    className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#FFC800] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    Icon URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={iconUrl}
                    onChange={(e) => setIconUrl(e.target.value)}
                    placeholder="https://..."
                    className="mt-1 h-9 w-full rounded-xl border border-[#2A3E49] bg-[#0E171D] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#FFC800] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    Website (Optional)
                  </label>
                  <input
                    type="url"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://..."
                    className="mt-1 h-9 w-full rounded-xl border border-[#2A3E49] bg-[#0E171D] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#FFC800] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    X / Twitter (Optional)
                  </label>
                  <input
                    type="url"
                    value={twitter}
                    onChange={(e) => setTwitter(e.target.value)}
                    placeholder="https://x.com/..."
                    className="mt-1 h-9 w-full rounded-xl border border-[#2A3E49] bg-[#0E171D] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#FFC800] focus:outline-none"
                  />
                </div>
              </div>

              {/* Live On-Chain Cost Quote */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#2A3E49] bg-[#0E171D] px-4 py-3">
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    Live On-Chain Launch Cost (quote_launch)
                  </p>
                  <p className="text-[11px] font-semibold text-[#6C8493]">
                    Includes NEP-141 token deploy, Rhea DCL pool, storage &amp; any first buy (excess refunded).
                  </p>
                </div>
                <p className="font-display text-[20px] font-bold tabular-nums text-[#FFC800]">
                  {quoting
                    ? "Quoting..."
                    : quoteTotalYocto
                      ? `${formatYoctoToNear(quoteTotalYocto, 4)} Ⓝ`
                      : "—"}
                </p>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-[#FF4B4B]/40 bg-[#FF4B4B]/12 px-3.5 py-2.5 text-[12px] font-extrabold text-[#FF7B7B]">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !quoteTotalYocto}
                className="btn-duo btn-duo-yellow h-12 w-full gap-2 text-[14.5px] disabled:opacity-45"
              >
                {busy ? (
                  <>
                    <Sparkles className="size-4 animate-spin" />
                    <span>{progressMsg || "Launching on NEAR..."}</span>
                  </>
                ) : (
                  <>
                    <Coins className="size-4" />
                    <span>
                      Launch ${symbol || "TOKEN"} on NEAR Mainnet
                      {quoteTotalYocto ? ` (${formatYoctoToNear(quoteTotalYocto, 3)} Ⓝ)` : ""}
                    </span>
                  </>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLinkExisting} className="mt-4 space-y-3">
              <p className="text-[12.5px] font-semibold text-[#9EB3BF]">
                Already launched your token on{" "}
                <strong className="text-white">nearly.trade</strong>? Paste its contract account below
                — we verify it on-chain and attach the live token pill &amp; trade drawer to{" "}
                <strong className="text-white">{selectedProject?.name || "your project"}</strong>.
              </p>
              <input
                type="text"
                required
                value={existingTokenInput}
                onChange={(e) => setExistingTokenInput(e.target.value)}
                placeholder="e.g. starter.nearlytrade.near"
                className="h-11 w-full rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] px-3.5 font-mono-code text-[13px] font-bold text-white focus:border-[#1CB0F6] focus:outline-none"
              />
              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-[#FF4B4B]/40 bg-[#FF4B4B]/12 px-3.5 py-2.5 text-[12px] font-extrabold text-[#FF7B7B]">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              <button
                type="submit"
                disabled={busy || !selectedProject}
                className="btn-duo btn-duo-blue h-11 w-full gap-2 text-[13.5px] disabled:opacity-45"
              >
                <Link2 className="size-4" />
                <span>{busy ? progressMsg || "Verifying..." : "Verify & Link Token to Project"}</span>
              </button>
            </form>
          )}
        </div>

        {/* Reference Native Token Banner */}
        <div className="flex flex-col items-start justify-between gap-4 rounded-3xl border-2 border-[#2A3E49] bg-[#0E171D] p-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.14em] text-[#58CC02]">
              Nearstarter Native Token
            </p>
            <p className="mt-1 text-[12.5px] font-semibold text-[#9EB3BF]">
              CA:{" "}
              <code className="rounded-md bg-[#131F24] px-2 py-0.5 text-[12px] font-bold text-[#DCE8EE]">
                starter.nearlytrade.near
              </code>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onExploreFeed}
              className="btn-duo btn-duo-slate h-10 px-4 text-[12.5px]"
            >
              <Sparkles className="size-3.5 text-[#58CC02]" />
              <span>Explore Demos</span>
            </button>
            <a
              href="https://nearly.trade/starter.nearlytrade.near"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-duo btn-duo-yellow h-10 px-4 text-[12.5px]"
            >
              <span>View on Nearly.trade</span>
              <ArrowUpRight className="size-4" strokeWidth={2.8} />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
