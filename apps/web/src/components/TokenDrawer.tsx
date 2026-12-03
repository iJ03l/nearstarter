"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  X,
  Coins,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
  ArrowDownUp,
  Sparkles,
  Wallet,
} from "lucide-react";
import type { Project } from "@/lib/types";
import { getOrCreateJudgeIdentity } from "@/lib/api";
import {
  WRAP_NEAR,
  buyTokenOnRhea,
  formatCompactNumber,
  formatTokenUnits,
  formatYoctoToNear,
  getNearBalance,
  getTokenBalance,
  getTokenLiveStats,
  parseNearToYocto,
  quoteRheaSwap,
  sellTokenOnRhea,
  type TokenLiveStats,
} from "@/lib/nearly";
import { logAppError, type ParsedAppError } from "@/lib/error-logger";
import { ErrorBanner } from "./ErrorBanner";

interface TokenDrawerProps {
  project: Project;
  onClose: () => void;
  onBackedSuccess?: (project: Project, nearSpent: number, txHash: string) => void;
}

export function TokenDrawer({ project, onClose, onBackedSuccess }: TokenDrawerProps) {
  const tokenAccount = project.tokenAccount || "";
  const [stats, setStats] = useState<TokenLiveStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copiedCA, setCopiedCA] = useState(false);

  // User wallet & quick swap state
  const [accountId, setAccountId] = useState("");
  const [nearBal, setNearBal] = useState("0");
  const [tokenBalRaw, setTokenBalRaw] = useState("0");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amountInput, setAmountInput] = useState("0.5");
  const [quotedOut, setQuotedOut] = useState("");
  const [quoting, setQuoting] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const [swapMsg, setSwapMsg] = useState("");
  const [swapErr, setSwapErr] = useState<ParsedAppError | string | null>(null);

  const loadAll = useCallback(async () => {
    if (!tokenAccount) return;
    setLoading(true);
    setError("");
    try {
      const id = getOrCreateJudgeIdentity();
      setAccountId(id.userId);
      const [s, nb, tb] = await Promise.all([
        getTokenLiveStats(tokenAccount),
        getNearBalance(id.userId),
        getTokenBalance(tokenAccount, id.userId),
      ]);
      setStats(s);
      setNearBal(nb.nearFormatted);
      setTokenBalRaw(tb);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load on-chain token state");
    } finally {
      setLoading(false);
    }
  }, [tokenAccount]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Live Rhea DCL swap quote
  useEffect(() => {
    const poolId = stats?.poolId || project.tokenPoolId || "";
    if (!poolId || !tokenAccount || stats?.quoteAsset !== WRAP_NEAR) {
      setQuotedOut("");
      return;
    }
    const clean = amountInput.trim();
    if (!clean || Number(clean) <= 0 || Number.isNaN(Number(clean))) {
      setQuotedOut("");
      return;
    }
    const t = window.setTimeout(() => {
      setQuoting(true);
      const dec = stats?.decimals ?? 18;
      const inputAmount =
        side === "buy"
          ? parseNearToYocto(clean)
          : (() => {
              const [w, f = ""] = clean.split(".");
              const padded = (f + "0".repeat(dec)).slice(0, dec);
              return (BigInt(w || "0") * 10n ** BigInt(dec) + BigInt(padded)).toString();
            })();

      void quoteRheaSwap({
        poolId,
        inputToken: side === "buy" ? WRAP_NEAR : tokenAccount,
        outputToken: side === "buy" ? tokenAccount : WRAP_NEAR,
        inputAmount,
      })
        .then((amt) => setQuotedOut(amt))
        .catch(() => setQuotedOut(""))
        .finally(() => setQuoting(false));
    }, 300);
    return () => window.clearTimeout(t);
  }, [amountInput, side, stats, tokenAccount, project.tokenPoolId]);

  const handleCopyCA = () => {
    if (!tokenAccount || !navigator.clipboard) return;
    void navigator.clipboard.writeText(tokenAccount);
    setCopiedCA(true);
    setTimeout(() => setCopiedCA(false), 1800);
  };

  const handleSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    const poolId = stats?.poolId || project.tokenPoolId || "";
    if (!poolId || !tokenAccount || swapping) return;
    setSwapErr(null);
    setSwapMsg("");
    setSwapping(true);
    try {
      const dec = stats?.decimals ?? 18;
      // 5% slippage tolerance
      const minOut = quotedOut ? ((BigInt(quotedOut) * 95n) / 100n).toString() : "1";
      let txHash = "";
      if (side === "buy") {
        const nearYocto = parseNearToYocto(amountInput);
        if (nearYocto === "0") throw new Error("Enter a valid NEAR amount");
        txHash = await buyTokenOnRhea({
          tokenAccount,
          poolId,
          nearAmountYocto: nearYocto,
          minOutputAmount: minOut,
        });
        const nearSpent = Number(amountInput) || 0;
        if (nearSpent > 0) {
          onBackedSuccess?.(project, nearSpent, txHash);
        }
      } else {
        const [w, f = ""] = amountInput.trim().split(".");
        const padded = (f + "0".repeat(dec)).slice(0, dec);
        const rawAmt = (BigInt(w || "0") * 10n ** BigInt(dec) + BigInt(padded)).toString();
        if (rawAmt === "0") throw new Error("Enter a valid token amount");
        txHash = await sellTokenOnRhea({
          tokenAccount,
          poolId,
          tokenAmountRaw: rawAmt,
          minNearOutYocto: minOut,
        });
      }
      setSwapMsg(`Swap confirmed! Tx: ${txHash.slice(0, 10)}...`);
      await loadAll();
    } catch (err) {
      setSwapErr(
        logAppError(err, side === "buy" ? "buyTokenOnRhea" : "sellTokenOnRhea", {
          tokenAccount,
          poolId,
          side,
          amountInput,
        }),
      );
    } finally {
      setSwapping(false);
    }
  };

  const symbol = stats?.symbol || project.tokenSymbol || tokenAccount.split(".")[0].toUpperCase();
  const isNearPair = !stats || stats.quoteAsset === WRAP_NEAR;

  return (
    <aside className="fixed inset-x-0 bottom-0 z-40 flex max-h-[84dvh] flex-col rounded-t-[28px] border-t-2 border-[#2A3E49] bg-[#131F24] shadow-2xl lg:static lg:h-dvh lg:max-h-none lg:w-[400px] lg:shrink-0 lg:rounded-none lg:border-l-2 lg:border-t-0">
      {/* Header */}
      <div className="flex items-center justify-between border-b-2 border-[#20323C] px-5 py-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-2xl border border-[#FFC800]/50 bg-[#FFC800]/15 text-[#FFC800]">
            <Coins className="size-5" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate font-display text-[17px] font-bold text-white">
              ${symbol} · {project.name}
            </h2>
            <p className="truncate text-[11px] font-bold text-[#9EB3BF]">
              Live on NEAR Mainnet · Rhea DCL
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadAll()}
            aria-label="Refresh token stats"
            className="flex size-8 items-center justify-center rounded-full border border-[#2A3E49] bg-[#0E171D] text-[#9EB3BF] hover:text-white"
          >
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close token drawer"
            className="flex size-8 items-center justify-center rounded-full border border-[#2A3E49] bg-[#0E171D] text-[#9EB3BF] hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="no-scrollbar flex-1 space-y-4 overflow-y-auto p-5">
        {/* Contract Address Copy Pill */}
        <div className="rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#6C8493]">
              Token Contract (CA)
            </span>
            <a
              href={`https://nearly.trade/${encodeURIComponent(tokenAccount)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#FFC800] hover:underline"
            >
              Nearly.trade <ExternalLink className="size-3" />
            </a>
          </div>
          <button
            type="button"
            onClick={handleCopyCA}
            className="font-mono-code mt-1.5 flex w-full items-center justify-between gap-2 rounded-xl border border-[#2A3E49] bg-[#131F24] px-3 py-2 text-left text-[12px] font-bold text-white hover:border-[#FFC800]"
          >
            <span className="truncate">{tokenAccount}</span>
            {copiedCA ? (
              <Check className="size-3.5 shrink-0 text-[#58CC02]" />
            ) : (
              <Copy className="size-3.5 shrink-0 text-[#9EB3BF]" />
            )}
          </button>
        </div>

        {/* Live On-Chain Stats Grid */}
        {loading && !stats ? (
          <div className="flex items-center justify-center gap-2 py-8 text-[13px] font-bold text-[#9EB3BF]">
            <Sparkles className="size-4 animate-spin text-[#FFC800]" />
            <span>Reading NEAR mainnet pool...</span>
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-[#FF4B4B]/40 bg-[#FF4B4B]/10 p-3 text-[12px] font-bold text-[#FF7B7B]">
            {error}
          </div>
        ) : stats ? (
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3">
              <p className="text-[10.5px] font-extrabold uppercase text-[#6C8493]">Price (NEAR)</p>
              <p className="mt-1 font-display text-[17px] font-bold tabular-nums text-white">
                {formatCompactNumber(stats.priceInQuote)} Ⓝ
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3">
              <p className="text-[10.5px] font-extrabold uppercase text-[#6C8493]">Market Cap</p>
              <p className="mt-1 font-display text-[17px] font-bold tabular-nums text-[#58CC02]">
                {formatCompactNumber(stats.marketCapInQuote)} Ⓝ
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3">
              <p className="text-[10.5px] font-extrabold uppercase text-[#6C8493]">Supply</p>
              <p className="mt-1 font-display text-[15px] font-bold tabular-nums text-white">
                {formatCompactNumber(stats.totalSupplyFormatted)}
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#20323C] bg-[#0E171D] p-3">
              <p className="text-[10.5px] font-extrabold uppercase text-[#6C8493]">Fee Mode</p>
              <p className="mt-1 font-display text-[15px] font-bold capitalize text-[#FFC800]">
                {stats.feeMode}
              </p>
            </div>
          </div>
        ) : null}

        {stats?.tax && (
          <div className="rounded-2xl border border-[#1CB0F6]/30 bg-[#1CB0F6]/8 p-3 text-[11.5px] font-bold text-[#B8CBD5]">
            Tax: <span className="text-white">{stats.tax.buy_bps / 100}% Buy</span> ·{" "}
            <span className="text-white">{stats.tax.sell_bps / 100}% Sell</span> (Creator{" "}
            {stats.tax.creator_bps / 100}% / Burn {stats.tax.burn_bps / 100}% / Holders{" "}
            {stats.tax.holders_bps / 100}%)
          </div>
        )}

        {/* Quick In-App Buy / Sell on Rhea DCL */}
        {isNearPair && (stats?.poolId || project.tokenPoolId) && (
          <form
            onSubmit={handleSwap}
            className="space-y-3 rounded-2xl border-2 border-[#2A3E49] bg-[#0E171D] p-4"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-display text-[14px] font-bold text-white">
                <ArrowDownUp className="size-4 text-[#58CC02]" /> Quick Trade (Rhea DCL)
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#9EB3BF]">
                <Wallet className="size-3 text-[#FFC800]" /> {nearBal} Ⓝ
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#131F24] p-1">
              <button
                type="button"
                onClick={() => {
                  setSide("buy");
                  setAmountInput("0.5");
                  setSwapErr(null);
                  setSwapMsg("");
                }}
                className={`rounded-lg py-1.5 font-display text-[12.5px] font-bold transition ${
                  side === "buy" ? "bg-[#58CC02] text-[#0B1C04]" : "text-[#9EB3BF] hover:text-white"
                }`}
              >
                Buy ${symbol}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSide("sell");
                  setAmountInput("1000");
                  setSwapErr(null);
                  setSwapMsg("");
                }}
                className={`rounded-lg py-1.5 font-display text-[12.5px] font-bold transition ${
                  side === "sell" ? "bg-[#FF4B4B] text-white" : "text-[#9EB3BF] hover:text-white"
                }`}
              >
                Sell ${symbol}
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] font-bold text-[#9EB3BF]">
                <span>{side === "buy" ? "Amount (NEAR)" : `Amount ($${symbol})`}</span>
                <span>
                  {side === "buy"
                    ? `Bal: ${nearBal} Ⓝ`
                    : `Bal: ${formatTokenUnits(tokenBalRaw, stats?.decimals ?? 18, 2)} $${symbol}`}
                </span>
              </div>
              <input
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder={side === "buy" ? "0.5" : "1000"}
                className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] px-3 font-mono-code text-[14px] font-bold text-white focus:border-[#58CC02] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between rounded-xl bg-[#131F24] px-3 py-2 text-[11.5px] font-bold text-[#9EB3BF]">
              <span>Est. Output (5% slippage)</span>
              <span className="font-mono-code text-white">
                {quoting
                  ? "Quoting..."
                  : quotedOut
                    ? side === "buy"
                      ? `${formatTokenUnits(quotedOut, stats?.decimals ?? 18, 2)} $${symbol}`
                      : `${formatYoctoToNear(quotedOut, 4)} Ⓝ`
                    : "—"}
              </span>
            </div>

            <ErrorBanner error={swapErr} />
            {swapMsg && <p className="text-[11.5px] font-extrabold text-[#58CC02]">{swapMsg}</p>}

            <button
              type="submit"
              disabled={swapping || !amountInput.trim()}
              className={`btn-duo h-10 w-full text-[13px] disabled:opacity-45 ${
                side === "buy" ? "btn-duo-green" : "btn-duo-red"
              }`}
            >
              {swapping
                ? "Signing on NEAR..."
                : side === "buy"
                  ? `Buy $${symbol} with ${amountInput || "0"} NEAR`
                  : `Sell ${amountInput || "0"} $${symbol} for NEAR`}
            </button>

            {accountId && Number(nearBal) === 0 && (
              <p className="text-[10.5px] font-semibold text-[#6C8493]">
                Fund your Nearstarter implicit account (<code className="text-[#9EB3BF]">{accountId.slice(0, 8)}...{accountId.slice(-4)}</code> in Profile) with NEAR to trade directly in-app.
              </p>
            )}
          </form>
        )}
      </div>
    </aside>
  );
}
