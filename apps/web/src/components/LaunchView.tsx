"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Upload,
  Trash2,
  Image as ImageIcon,
} from "lucide-react";
import type { Project, UserProfile } from "@/lib/types";
import {
  attachProjectToken,
  fetchProfile,
  formatShortHexAccount,
  getOrCreateJudgeIdentity,
} from "@/lib/api";
import {
  NEARLY_FACTORY,
  WRAP_NEAR,
  formatYoctoToNear,
  getDevBuyCap,
  getLaunchGasBufferYocto,
  getNearBalance,
  getNearlyConfig,
  getNearlyLaunchByToken,
  launchTokenOnNearly,
  parseNearToYocto,
  quoteNearlyLaunch,
  type NearlyConfig,
  type NearlyTaxInfo,
} from "@/lib/nearly";
import { logAppError, type ParsedAppError } from "@/lib/error-logger";
import { ErrorBanner } from "./ErrorBanner";
import { NearstarterMascot } from "./BrandLogo";

interface LaunchViewProps {
  initialProject?: Project | null;
  onExploreFeed: () => void;
  onPrepareProject: () => void;
  onTokenAttached?: (project: Project, profile: UserProfile) => void;
}

const POOL_FEE_OPTIONS: Array<{ value: 10000 | 2000 | 400 | 100; label: string; note: string }> = [
  { value: 10000, label: "1%", note: "Default" },
  { value: 2000, label: "0.2%", note: "Low fee" },
  { value: 400, label: "0.04%", note: "+floor order" },
  { value: 100, label: "0.01%", note: "No first buy" },
];

const FEE_MODE_OPTIONS: Array<{
  value: "creator" | "burn" | "holders";
  label: string;
  desc: string;
}> = [
  { value: "creator", label: "Creator", desc: "60% pool fees paid to creator (or fee_to)" },
  { value: "burn", label: "Burn", desc: "60% share buys back & burns the token" },
  { value: "holders", label: "Holders", desc: "60% share paid pro-rata to holders" },
];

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

function isValidHttpUrl(v: string): boolean {
  if (!v.trim()) return true;
  return /^https?:\/\/.+/i.test(v.trim()) && v.trim().length <= 200;
}

function isValidIconUri(v: string): boolean {
  const s = v.trim();
  if (!s) return true;
  return /^(https:\/\/|ipfs:\/\/|data:image\/)/i.test(s);
}

/**
 * Compresses an uploaded image file client-side into a square WebP (or PNG fallback) data URI
 * that fits strictly within nearlytrade.near's max_icon_bytes (default 16 KB, targeting <= 4 KB
 * to keep on-chain storage deposit minimal).
 */
async function compressTokenImage(file: File, maxBytes: number): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image file"));
      el.src = objectUrl;
    });

    const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const sx = Math.max(0, Math.floor(((img.naturalWidth || img.width) - side) / 2));
    const sy = Math.max(0, Math.floor(((img.naturalHeight || img.height) - side) / 2));

    const enc = new TextEncoder();
    const targetBytes = Math.min(4096, maxBytes);
    const sizes = [128, 112, 96, 80, 64];
    const qualities = [0.85, 0.72, 0.58, 0.45, 0.35];

    let bestCandidate = "";
    let bestLen = Infinity;

    for (const dim of sizes) {
      const canvas = document.createElement("canvas");
      canvas.width = dim;
      canvas.height = dim;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable in browser");
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, sx, sy, side, side, 0, 0, dim, dim);

      for (const q of qualities) {
        const dataUrl = canvas.toDataURL("image/webp", q);
        if (!dataUrl.startsWith("data:image/webp")) break; // browser lacks WebP encode
        const len = enc.encode(dataUrl).length;
        if (len < bestLen) {
          bestLen = len;
          bestCandidate = dataUrl;
        }
        if (len <= targetBytes) return dataUrl;
      }

      // PNG / JPEG fallback if WebP wasn't small enough or unsupported
      for (const mime of ["image/jpeg", "image/png"] as const) {
        const dataUrl = canvas.toDataURL(mime, 0.72);
        const len = enc.encode(dataUrl).length;
        if (len < bestLen) {
          bestLen = len;
          bestCandidate = dataUrl;
        }
        if (len <= targetBytes) return dataUrl;
      }
    }

    if (bestCandidate && bestLen <= maxBytes) {
      return bestCandidate;
    }
    throw new Error(`Image is still too large after compression (max ${Math.round(maxBytes / 1024)} KB). Try a simpler image.`);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function LaunchView({
  initialProject = null,
  onExploreFeed,
  onPrepareProject,
  onTokenAttached,
}: LaunchViewProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [launchMode, setLaunchMode] = useState<"create" | "link">("create");
  const [accountId, setAccountId] = useState("");
  const [balanceYocto, setBalanceYocto] = useState("0");
  const [availableBalanceYocto, setAvailableBalanceYocto] = useState("0");
  const [balanceNear, setBalanceNear] = useState("0");
  const [loadingBal, setLoadingBal] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);

  const [config, setConfig] = useState<NearlyConfig | null>(null);
  const [devBuyCapYocto, setDevBuyCapYocto] = useState<string>("");
  const [gasBufferYocto, setGasBufferYocto] = useState<string>("305000000000000000000000");

  const [ownedProjects, setOwnedProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState<Project | null>(initialProject);

  // Core metadata fields
  const [name, setName] = useState(initialProject?.name?.slice(0, 32) || "");
  const [symbol, setSymbol] = useState(initialProject ? suggestSymbol(initialProject.name) : "");
  const [description, setDescription] = useState(
    (initialProject?.tagline || initialProject?.description || "").slice(0, 500),
  );
  const [iconUrl, setIconUrl] = useState((initialProject?.logoUrl || "").slice(0, 16384));
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [iconUploadErr, setIconUploadErr] = useState("");
  const [showIconUrlInput, setShowIconUrlInput] = useState(false);
  const [website, setWebsite] = useState(
    (
      initialProject?.demoUrl ||
      (initialProject ? `https://nearstarter.online/p/${initialProject.slug}` : "")
    ).slice(0, 200),
  );
  const [twitter, setTwitter] = useState(
    (initialProject?.ownerXHandle ? `https://x.com/${initialProject.ownerXHandle}` : "").slice(0, 200),
  );
  const [telegram, setTelegram] = useState("");

  // Pool fee tier (10000 | 2000 | 400 | 100) AND Fee mode (creator | burn | holders)
  const [poolFee, setPoolFee] = useState<10000 | 2000 | 400 | 100>(10000);
  const [feeMode, setFeeMode] = useState<"creator" | "burn" | "holders">("creator");
  const [feeTo, setFeeTo] = useState("");
  const [devBuyNear, setDevBuyNear] = useState("");

  // Optional Buy/Sell Tax (up to 4% each, defaults to 100% Creator)
  const [taxEnabled, setTaxEnabled] = useState(false);
  const [buyTaxPct, setBuyTaxPct] = useState("1");
  const [sellTaxPct, setSellTaxPct] = useState("1");
  const [taxCreatorPct, setTaxCreatorPct] = useState("100");
  const [taxBurnPct, setTaxBurnPct] = useState("0");
  const [taxHoldersPct, setTaxHoldersPct] = useState("0");

  // Live on-chain quote
  const [quoteTotalYocto, setQuoteTotalYocto] = useState("");
  const [quoting, setQuoting] = useState(false);

  // Existing token link input
  const [existingTokenInput, setExistingTokenInput] = useState("");

  // Execution state
  const [busy, setBusy] = useState(false);
  const [progressMsg, setProgressMsg] = useState("");
  const [error, setError] = useState<ParsedAppError | string | null>(null);
  const [launchedResult, setLaunchedResult] = useState<{
    tokenAccount: string;
    symbol: string;
    txHash?: string;
    projectName?: string;
  } | null>(null);
  const [launchedTokens, setLaunchedTokens] = useState<
    Array<{
      tokenAccount: string;
      symbol: string;
      name?: string;
      txHash?: string;
      projectName?: string;
      launchedAt: string;
    }>
  >([]);
  const [copiedTokenCA, setCopiedTokenCA] = useState("");

  const LAUNCHED_TOKENS_KEY = "nearstarter_launched_tokens_v1";

  const recordLaunchedToken = useCallback(
    (entry: {
      tokenAccount: string;
      symbol: string;
      name?: string;
      txHash?: string;
      projectName?: string;
    }) => {
      setLaunchedTokens((prev) => {
        const key = entry.tokenAccount.toLowerCase();
        const next = [
          { ...entry, launchedAt: new Date().toISOString() },
          ...prev.filter((t) => t.tokenAccount.toLowerCase() !== key),
        ].slice(0, 20);
        try {
          window.localStorage.setItem(LAUNCHED_TOKENS_KEY, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return next;
      });
    },
    [],
  );

  const refreshBalance = useCallback(async (acc: string) => {
    if (!acc) return;
    setLoadingBal(true);
    try {
      const b = await getNearBalance(acc);
      setBalanceYocto(b.yocto);
      setAvailableBalanceYocto(b.availableYocto);
      setBalanceNear(b.nearFormatted);
    } finally {
      setLoadingBal(false);
    }
  }, []);

  useEffect(() => {
    const id = getOrCreateJudgeIdentity();
    setAccountId(id.userId);
    void refreshBalance(id.userId);
    void getNearlyConfig()
      .then((c) => setConfig(c))
      .catch(() => {});
    void getLaunchGasBufferYocto()
      .then((g) => setGasBufferYocto(g))
      .catch(() => {});

    let stored: Array<{
      tokenAccount: string;
      symbol: string;
      name?: string;
      txHash?: string;
      projectName?: string;
      launchedAt: string;
    }> = [];
    try {
      const raw = window.localStorage.getItem(LAUNCHED_TOKENS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) stored = parsed;
      }
    } catch {
      // ignore
    }
    if (stored.length > 0) setLaunchedTokens(stored);

    void fetchProfile()
      .then((res) => {
        const deduped = dedupeProjects(res.ownedProjects || []);
        setOwnedProjects(deduped);
        const fromProjects = deduped
          .filter((p) => p.tokenAccount)
          .map((p) => ({
            tokenAccount: p.tokenAccount!,
            symbol: (p.tokenSymbol || p.tokenAccount!.split(".")[0]).toUpperCase(),
            name: p.name,
            projectName: p.name,
            launchedAt: new Date().toISOString(),
          }));
        if (fromProjects.length > 0) {
          setLaunchedTokens((prev) => {
            const seen = new Set(prev.map((x) => x.tokenAccount.toLowerCase()));
            const merged = [...prev];
            for (const item of fromProjects) {
              if (!seen.has(item.tokenAccount.toLowerCase())) {
                seen.add(item.tokenAccount.toLowerCase());
                merged.push(item);
              }
            }
            return merged.slice(0, 20);
          });
        }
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
    setError(null);
    setLaunchedResult(null);
    setIconUploadErr("");
    if (!p) {
      setName("");
      setSymbol("");
      setDescription("");
      setIconUrl("");
      setShowIconUrlInput(false);
      setWebsite("");
      setTwitter("");
      setTelegram("");
      setDevBuyNear("");
      setFeeTo("");
      setExistingTokenInput("");
      return;
    }
    setName((p.name || "").slice(0, 32));
    setSymbol(suggestSymbol(p.name || ""));
    setDescription((p.tagline || p.description || "").slice(0, 500));
    setIconUrl((p.logoUrl || "").slice(0, 16384));
    setWebsite((p.demoUrl || `https://nearstarter.online/p/${p.slug}`).slice(0, 200));
    setTwitter((p.ownerXHandle ? `https://x.com/${p.ownerXHandle}` : "").slice(0, 200));
    setTelegram("");
  };

  // Contract rule: pool_fee < 10000 requires ticker account to sort before "wrap.near" AND no tax
  const tickerSortsBeforeWrap = useMemo(() => {
    const clean = symbol.trim().toLowerCase();
    if (!clean) return true;
    return `${clean}.${NEARLY_FACTORY}` < WRAP_NEAR;
  }, [symbol]);

  const lowerFeeDisabledReason = useMemo(() => {
    if (taxEnabled) return "Lower pool fees (<1%) cannot be combined with a buy/sell tax.";
    if (!tickerSortsBeforeWrap) {
      return `Lower pool fees (<1%) require a ticker that sorts before "${WRAP_NEAR}" (starts before W).`;
    }
    return "";
  }, [taxEnabled, tickerSortsBeforeWrap]);

  const effectivePoolFee: 10000 | 2000 | 400 | 100 = lowerFeeDisabledReason ? 10000 : poolFee;

  // Auto-reset poolFee to 10000 if it becomes disallowed
  useEffect(() => {
    if (lowerFeeDisabledReason && poolFee !== 10000) {
      setPoolFee(10000);
    }
  }, [lowerFeeDisabledReason, poolFee]);

  // Fetch live dev_buy cap for the active pool fee
  useEffect(() => {
    void getDevBuyCap(effectivePoolFee)
      .then((cap) => setDevBuyCapYocto(cap || ""))
      .catch(() => setDevBuyCapYocto(""));
  }, [effectivePoolFee]);

  // Compute exact UTF-8 byte lengths & tax payload
  const maxIconBytes = config?.max_icon_bytes ?? 16384;
  const creatorSharePct = config ? Math.round(config.creator_fee_share_bps / 100) : 60;

  const { textBytes, iconBytes } = useMemo(() => {
    const enc = new TextEncoder();
    const tb =
      enc.encode(name.trim()).length +
      enc.encode(symbol.trim().toUpperCase()).length +
      enc.encode(description.trim()).length +
      enc.encode(website.trim()).length +
      enc.encode(twitter.trim()).length +
      enc.encode(telegram.trim()).length;
    const ib = enc.encode(iconUrl.trim()).length;
    return { textBytes: Math.max(4, tb), iconBytes: ib };
  }, [name, symbol, description, website, twitter, telegram, iconUrl]);

  const parsedTax = useMemo<{ tax: NearlyTaxInfo | null; error: string }>(() => {
    if (!taxEnabled) return { tax: null, error: "" };
    const buyBps = Math.round(Number(buyTaxPct || "0") * 100);
    const sellBps = Math.round(Number(sellTaxPct || "0") * 100);
    const cBps = Math.round(Number(taxCreatorPct || "0") * 100);
    const bBps = Math.round(Number(taxBurnPct || "0") * 100);
    const hBps = Math.round(Number(taxHoldersPct || "0") * 100);

    if (Number.isNaN(buyBps) || Number.isNaN(sellBps) || buyBps < 0 || sellBps < 0) {
      return { tax: null, error: "Tax percentages must be 0% to 4%." };
    }
    if (buyBps > 400 || sellBps > 400) {
      return { tax: null, error: "Max 4% buy tax and 4% sell tax (5% total with 1% pool fee)." };
    }
    if (buyBps === 0 && sellBps === 0) {
      return { tax: null, error: "Set buy or sell tax above 0%, or disable tax." };
    }
    if (cBps < 0 || bBps < 0 || hBps < 0 || cBps + bBps + hBps !== 10000) {
      return {
        tax: null,
        error: `Tax split must total 100% (currently ${((cBps + bBps + hBps) / 100).toFixed(0)}%).`,
      };
    }
    return {
      tax: {
        buy_bps: buyBps,
        sell_bps: sellBps,
        creator_bps: cBps,
        burn_bps: bBps,
        holders_bps: hBps,
      },
      error: "",
    };
  }, [taxEnabled, buyTaxPct, sellTaxPct, taxCreatorPct, taxBurnPct, taxHoldersPct]);

  const devBuyYocto = useMemo(() => {
    if (effectivePoolFee === 100 || !devBuyNear.trim()) return "0";
    return parseNearToYocto(devBuyNear);
  }, [effectivePoolFee, devBuyNear]);

  const devBuyOverCap = useMemo(() => {
    if (!devBuyCapYocto || devBuyYocto === "0") return false;
    try {
      return BigInt(devBuyYocto) > BigInt(devBuyCapYocto);
    } catch {
      return false;
    }
  }, [devBuyCapYocto, devBuyYocto]);

  // Live quote_launch RPC call (includes poolFee + tax + devBuy + iconBytes + textBytes)
  useEffect(() => {
    if (launchMode !== "create") return;
    const t = window.setTimeout(() => {
      setQuoting(true);
      void quoteNearlyLaunch({
        iconBytes,
        devBuyYocto: devBuyYocto !== "0" ? devBuyYocto : null,
        tax: Boolean(taxEnabled && parsedTax.tax),
        textBytes,
        poolFee: effectivePoolFee,
      })
        .then((q) => setQuoteTotalYocto(q.total || ""))
        .catch(() => setQuoteTotalYocto(""))
        .finally(() => setQuoting(false));
    }, 350);
    return () => window.clearTimeout(t);
  }, [launchMode, iconBytes, textBytes, devBuyYocto, taxEnabled, parsedTax.tax, effectivePoolFee]);

  const totalRequiredYocto = useMemo(() => {
    if (!quoteTotalYocto) return "";
    try {
      return (BigInt(quoteTotalYocto) + BigInt(gasBufferYocto || "0")).toString();
    } catch {
      return quoteTotalYocto;
    }
  }, [quoteTotalYocto, gasBufferYocto]);

  const { hasEnoughBalance, shortfallYocto } = useMemo(() => {
    if (!totalRequiredYocto) return { hasEnoughBalance: true, shortfallYocto: "0" };
    try {
      const avail = BigInt(availableBalanceYocto || balanceYocto || "0");
      const req = BigInt(totalRequiredYocto);
      if (avail >= req) return { hasEnoughBalance: true, shortfallYocto: "0" };
      // Add 0.001 NEAR padding so the user's top-up cleanly clears dust
      return { hasEnoughBalance: false, shortfallYocto: (req - avail + 10n ** 21n).toString() };
    } catch {
      return { hasEnoughBalance: false, shortfallYocto: "0" };
    }
  }, [availableBalanceYocto, balanceYocto, totalRequiredYocto]);

  const validationError = useMemo(() => {
    if (name.trim().length > 32) return "Name must be at most 32 characters.";
    if (description.length > 500) return "Description must be at most 500 characters.";
    if (iconUrl.trim() && !isValidIconUri(iconUrl)) {
      return "Icon must be an https://, ipfs://, or data:image/ URI.";
    }
    if (iconBytes > maxIconBytes) {
      return `Icon exceeds max size (${Math.round(maxIconBytes / 1024)} KB).`;
    }
    if (!isValidHttpUrl(website)) return "Website must start with https:// or http:// (max 200 chars).";
    if (!isValidHttpUrl(twitter)) return "Twitter/X link must start with https:// or http:// (max 200 chars).";
    if (!isValidHttpUrl(telegram)) return "Telegram link must start with https:// or http:// (max 200 chars).";
    if (devBuyOverCap) {
      return `First buy exceeds contract cap (${formatYoctoToNear(devBuyCapYocto, 4)} NEAR max).`;
    }
    if (parsedTax.error) return parsedTax.error;
    return "";
  }, [
    name,
    description,
    iconUrl,
    iconBytes,
    maxIconBytes,
    website,
    twitter,
    telegram,
    devBuyOverCap,
    devBuyCapYocto,
    parsedTax.error,
  ]);

  const handleCopyAddr = () => {
    if (!accountId || !navigator.clipboard) return;
    void navigator.clipboard.writeText(accountId);
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1800);
  };

  const applyTaxSplit = (c: number, b: number, h: number) => {
    setTaxCreatorPct(String(c));
    setTaxBurnPct(String(b));
    setTaxHoldersPct(String(h));
  };

  const setTaxRatePreset = (pct: number) => {
    if (pct <= 0) {
      setTaxEnabled(false);
      return;
    }
    setTaxEnabled(true);
    setBuyTaxPct(String(pct));
    setSellTaxPct(String(pct));
  };

  const toggleTaxRecipient = (bucket: "creator" | "burn" | "holders") => {
    const active: Array<"creator" | "burn" | "holders"> = [];
    if ((Number(taxCreatorPct) || 0) > 0) active.push("creator");
    if ((Number(taxBurnPct) || 0) > 0) active.push("burn");
    if ((Number(taxHoldersPct) || 0) > 0) active.push("holders");

    const exists = active.includes(bucket);
    let next: Array<"creator" | "burn" | "holders">;
    if (exists) {
      if (active.length <= 1) return; // keep at least 1 recipient at 100%
      next = active.filter((x) => x !== bucket);
    } else {
      next = [...active, bucket];
    }

    if (next.length === 1) {
      applyTaxSplit(
        next[0] === "creator" ? 100 : 0,
        next[0] === "burn" ? 100 : 0,
        next[0] === "holders" ? 100 : 0,
      );
    } else if (next.length === 2) {
      applyTaxSplit(
        next.includes("creator") ? 50 : 0,
        next.includes("burn") ? 50 : 0,
        next.includes("holders") ? 50 : 0,
      );
    } else {
      applyTaxSplit(34, 33, 33);
    }
  };

  const updateTaxBucketAutoBalance = (bucket: "creator" | "burn" | "holders", rawVal: string) => {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(rawVal) || 0)));
    const cur = {
      creator: Math.max(0, Math.round(Number(taxCreatorPct) || 0)),
      burn: Math.max(0, Math.round(Number(taxBurnPct) || 0)),
      holders: Math.max(0, Math.round(Number(taxHoldersPct) || 0)),
    };
    const others = (["creator", "burn", "holders"] as const).filter((k) => k !== bucket);
    const remaining = 100 - clamped;
    const otherSum = cur[others[0]] + cur[others[1]];
    let firstOther = 0;
    let secondOther = 0;
    if (otherSum > 0) {
      firstOther = Math.round((cur[others[0]] / otherSum) * remaining);
      secondOther = remaining - firstOther;
    } else {
      firstOther = Math.ceil(remaining / 2);
      secondOther = remaining - firstOther;
    }
    const next = { ...cur, [bucket]: clamped, [others[0]]: firstOther, [others[1]]: secondOther };
    applyTaxSplit(next.creator, next.burn, next.holders);
  };

  const handleIconFile = async (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setIconUploadErr("Please select an image file (PNG, JPG, WebP, GIF, SVG).");
      return;
    }
    setIconUploadErr("");
    setUploadingIcon(true);
    try {
      const dataUri = await compressTokenImage(file, maxIconBytes);
      setIconUrl(dataUri);
      setShowIconUrlInput(false);
    } catch (err) {
      const parsed = logAppError(err, "compressTokenImage", { fileSize: file.size, fileType: file.type });
      setIconUploadErr(parsed.message);
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLaunchedResult(null);

    const cleanName = name.trim();
    const cleanSymbol = symbol.trim().toUpperCase();
    if (cleanName.length < 1 || cleanName.length > 32) {
      setError("Token name must be 1–32 characters.");
      return;
    }
    if (!/^[A-Z0-9]{2,12}$/.test(cleanSymbol)) {
      setError("Symbol must be 2–12 uppercase ASCII letters or digits.");
      return;
    }
    if (validationError) {
      setError(validationError);
      return;
    }
    if (!quoteTotalYocto) {
      setError("Waiting for live NEAR mainnet quote — try again in a second.");
      return;
    }
    if (!hasEnoughBalance) {
      setError({
        code: "NOT_ENOUGH_BALANCE",
        title: "Insufficient NEAR Balance",
        message: `Your wallet has ${balanceNear} Ⓝ, but NEAR requires ~${formatYoctoToNear(totalRequiredYocto, 4)} Ⓝ upfront (${formatYoctoToNear(quoteTotalYocto, 4)} Ⓝ contract cost + ~${formatYoctoToNear(gasBufferYocto, 3)} Ⓝ prepaid 300 TGas lock; unused gas is refunded). Add at least ${formatYoctoToNear(shortfallYocto, 4)} Ⓝ more.`,
        hint: "Copy your signing NEAR address above, send NEAR to it, click Refresh, and try again.",
        raw: `balance=${balanceYocto} available=${availableBalanceYocto} quote=${quoteTotalYocto} gasBuffer=${gasBufferYocto} required=${totalRequiredYocto}`,
        context: "launchToken.preflight",
        timestamp: new Date().toISOString(),
      });
      return;
    }

    setBusy(true);
    setProgressMsg("Preparing NEAR mainnet launch transaction...");
    try {
      const res = await launchTokenOnNearly(
        {
          name: cleanName,
          symbol: cleanSymbol,
          description: description.trim() || undefined,
          icon: iconUrl.trim() || undefined,
          links: {
            website: website.trim() || null,
            twitter: twitter.trim() || null,
            telegram: telegram.trim() || null,
          },
          dev_buy: effectivePoolFee !== 100 && devBuyYocto !== "0" ? devBuyYocto : null,
          fee_mode: feeMode,
          fee_to: feeMode === "creator" && feeTo.trim() ? feeTo.trim() : null,
          pool_fee: effectivePoolFee,
          tax: taxEnabled ? parsedTax.tax : null,
        },
        quoteTotalYocto,
        setProgressMsg,
      );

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
      recordLaunchedToken({
        tokenAccount: res.tokenAccount,
        symbol: res.symbol,
        name: cleanName,
        txHash: res.txHash,
        projectName: selectedProject?.name,
      });
      // Wipe all launch inputs cleanly after launch completes
      setName("");
      setSymbol("");
      setDescription("");
      setIconUrl("");
      setIconUploadErr("");
      setShowIconUrlInput(false);
      setWebsite("");
      setTwitter("");
      setTelegram("");
      setDevBuyNear("");
      setFeeTo("");
      setPoolFee(10000);
      setTaxEnabled(false);
      setBuyTaxPct("1");
      setSellTaxPct("1");
      setTaxCreatorPct("100");
      setTaxBurnPct("0");
      setTaxHoldersPct("0");
      setQuoteTotalYocto("");
      scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
      void refreshBalance(accountId);
    } catch (err) {
      const parsed = logAppError(err, "launchToken", {
        symbol: cleanSymbol,
        poolFee: effectivePoolFee,
        feeMode,
        quoteTotalYocto,
        gasBufferYocto,
        balanceYocto,
      });
      setError(parsed);
    } finally {
      setBusy(false);
      setProgressMsg("");
    }
  };

  const handleLinkExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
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
      recordLaunchedToken({
        tokenAccount: rec.token || cleanToken,
        symbol: sym,
        name: rec.name || selectedProject.name,
        projectName: selectedProject.name,
      });
      setExistingTokenInput("");
      scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      const parsed = logAppError(err, "linkExistingToken", {
        tokenAccount: cleanToken,
        projectSlug: selectedProject.slug,
      });
      setError(parsed);
    } finally {
      setBusy(false);
      setProgressMsg("");
    }
  };

  const handleCopyTokenCA = (ca: string) => {
    if (!navigator.clipboard) return;
    void navigator.clipboard.writeText(ca);
    setCopiedTokenCA(ca);
    setTimeout(() => setCopiedTokenCA((cur) => (cur === ca ? "" : cur)), 1800);
  };

  return (
    <div
      ref={scrollRef}
      aria-busy={busy}
      className="no-scrollbar relative h-full w-full overflow-y-auto px-4 pb-24 pt-[92px] md:px-8 md:pb-12 md:pt-20"
    >
      {/* Full-State Loading Overlay while launching or verifying */}
      {busy && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1419]/80 px-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-[400px] rounded-3xl border-2 border-[#FFC800]/60 bg-[#131F24] p-6 text-center shadow-2xl">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl border-2 border-[#FFC800]/50 bg-[#FFC800]/15 text-[#FFC800]">
              <Sparkles className="size-7 animate-spin" />
            </div>
            <h2 className="mt-4 font-display text-[19px] font-bold text-white">
              Launching on NEAR Mainnet...
            </h2>
            <p className="mt-1.5 text-[13px] font-bold text-[#FFC800]">
              {progressMsg || "Signing & confirming transaction on-chain..."}
            </p>
            <p className="mt-2 text-[11.5px] font-semibold text-[#8FA5B2]">
              Please keep this tab open while the NEP-141 token &amp; Rhea DCL pool finalize.
            </p>
          </div>
        </div>
      )}

      <div
        className={`mx-auto max-w-[820px] space-y-5 transition-opacity ${
          busy ? "pointer-events-none select-none opacity-45" : ""
        }`}
      >
        {/* Tokens Launched Through Nearstarter (Displayed at Top) */}
        {launchedTokens.length > 0 && (
          <div className="rounded-3xl border-2 border-[#58CC02]/50 bg-[#131F24] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Coins className="size-4 text-[#FFC800]" />
                <h2 className="font-display text-[15px] font-bold text-white">
                  Launched Tokens ({launchedTokens.length})
                </h2>
              </div>
              <span className="text-[11px] font-bold text-[#89E219]">
                Live on NEAR Mainnet
              </span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {launchedTokens.map((tok) => (
                <div
                  key={tok.tokenAccount}
                  className="flex items-center justify-between gap-2.5 rounded-2xl border border-[#2A3E49] bg-[#0E171D] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-display text-[14px] font-bold text-[#FFC800]">
                        ${tok.symbol}
                      </span>
                      {tok.projectName && (
                        <span className="truncate rounded-full bg-[#58CC02]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#89E219]">
                          {tok.projectName}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyTokenCA(tok.tokenAccount)}
                      title="Copy token contract address"
                      className="mt-0.5 inline-flex max-w-full items-center gap-1 font-mono-code text-[11px] font-bold text-[#9EB3BF] hover:text-white"
                    >
                      <span className="truncate">{tok.tokenAccount}</span>
                      {copiedTokenCA === tok.tokenAccount ? (
                        <Check className="size-3 shrink-0 text-[#58CC02]" />
                      ) : (
                        <Copy className="size-3 shrink-0 text-[#6C8493]" />
                      )}
                    </button>
                  </div>
                  <a
                    href={`https://nearly.trade/${encodeURIComponent(tok.tokenAccount)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-[#FFC800]/45 bg-[#FFC800]/15 px-2.5 text-[11px] font-extrabold text-[#FFC800] hover:bg-[#FFC800]/25"
                  >
                    <span>Trade</span>
                    <ArrowUpRight className="size-3.5" />
                  </a>
                </div>
              ))}
            </div>
          </div>
        )}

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
                with instant Rhea DCL liquidity. Zero API keys, zero custody — you keep {creatorSharePct}% creator pool fees.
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
                onClick={() => applyProjectPrefill(null)}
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
                setError(null);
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
                setError(null);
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
            <form onSubmit={handleLaunch} className="mt-4 space-y-4">
              {/* Name & Symbol */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    <label>Token Name *</label>
                    <span className={name.length >= 32 ? "text-[#FFC800]" : "text-[#6C8493]"}>
                      {name.length}/32
                    </span>
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={name}
                    onChange={(e) => setName(e.target.value.slice(0, 32))}
                    placeholder="e.g. Sphinx AI"
                    className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] px-3 text-[13px] font-bold text-white focus:border-[#FFC800] focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    <label>Ticker Symbol (ASCII) *</label>
                    <span className="text-[#6C8493]">{symbol.length}/12</span>
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={12}
                    value={symbol}
                    onChange={(e) =>
                      setSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12))
                    }
                    placeholder="e.g. SPHINX"
                    className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] px-3 font-mono-code text-[13px] font-bold text-white focus:border-[#FFC800] focus:outline-none"
                  />
                </div>
              </div>

              {/* Description with live 500-char limit */}
              <div>
                <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                  <label>Description (Optional)</label>
                  <span
                    className={
                      description.length > 500
                        ? "text-[#FF4B4B]"
                        : description.length >= 450
                          ? "text-[#FFC800]"
                          : "text-[#6C8493]"
                    }
                  >
                    {description.length}/500
                  </span>
                </div>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={description}
                  onChange={(e) => setDescription(e.target.value.slice(0, 500))}
                  placeholder="Backed by real shipping NEAR demos on nearstarter..."
                  className="mt-1 w-full rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] p-2.5 text-[12.5px] font-semibold text-white focus:border-[#FFC800] focus:outline-none"
                />
              </div>

              {/* Pool Fee Tier (Rhea DCL pool_fee: 10000 | 2000 | 400 | 100) */}
              <div className="rounded-2xl border border-[#20323C] bg-[#0E171D] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    Rhea DCL Pool Fee Tier (`pool_fee`)
                  </label>
                  <span className="text-[11px] font-bold text-[#6C8493]">
                    NEAR pair · fixed at launch
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {POOL_FEE_OPTIONS.map((opt) => {
                    const disabled = opt.value < 10000 && Boolean(lowerFeeDisabledReason);
                    const active = effectivePoolFee === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={disabled}
                        onClick={() => setPoolFee(opt.value)}
                        className={`rounded-xl border-2 px-2.5 py-2 text-left transition ${
                          active
                            ? "border-[#FFC800] bg-[#FFC800]/15 text-white"
                            : disabled
                              ? "cursor-not-allowed border-[#20323C] bg-[#131F24]/50 text-[#4D6472] opacity-55"
                              : "border-[#2A3E49] bg-[#131F24] text-[#9EB3BF] hover:border-[#58CC02] hover:text-white"
                        }`}
                      >
                        <p className="font-display text-[14px] font-bold">{opt.label}</p>
                        <p className="text-[10px] font-bold opacity-80">{opt.note}</p>
                      </button>
                    );
                  })}
                </div>
                {lowerFeeDisabledReason && (
                  <p className="mt-2 text-[11px] font-semibold text-[#FFC800]">
                    {lowerFeeDisabledReason}
                  </p>
                )}
              </div>

              {/* Buy / Sell Fee Tax & Fee Wallet (100% to your wallet by default) */}
              <div className="space-y-3.5 rounded-2xl border border-[#20323C] bg-[#0E171D] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                      Buy &amp; Sell Fee Tax (0%–4% per side)
                    </p>
                    <p className="text-[11px] font-semibold text-[#6C8493]">
                      Pick your trade tax and the NEAR wallet that receives fees — you keep 100% by default.
                    </p>
                  </div>
                  <span className="rounded-full border border-[#2A3E49] bg-[#131F24] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#FFC800]">
                    {taxEnabled ? `${buyTaxPct || "0"}% buy · ${sellTaxPct || "0"}% sell` : "0% (Pool fee only)"}
                  </span>
                </div>

                {/* 1-Click Rate Picker: 0% / 1% / 2% / 3% / 4% */}
                <div className="grid grid-cols-5 gap-1.5">
                  {[0, 1, 2, 3, 4].map((pct) => {
                    const active =
                      pct === 0
                        ? !taxEnabled
                        : taxEnabled && Number(buyTaxPct) === pct && Number(sellTaxPct) === pct;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setTaxRatePreset(pct)}
                        className={`rounded-xl border-2 py-2 text-center font-display text-[13px] font-bold transition ${
                          active
                            ? "border-[#FFC800] bg-[#FFC800]/15 text-white"
                            : "border-[#2A3E49] bg-[#131F24] text-[#9EB3BF] hover:border-[#58CC02] hover:text-white"
                        }`}
                      >
                        {pct === 0 ? "0%" : `${pct}%`}
                      </button>
                    );
                  })}
                </div>

                {/* Custom Buy % & Sell % inputs */}
                {taxEnabled && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[10.5px] font-extrabold uppercase text-[#9EB3BF]">
                        Buy Tax % (0–4)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={4}
                        step={0.1}
                        value={buyTaxPct}
                        onChange={(e) => setBuyTaxPct(e.target.value)}
                        className="mt-1 h-9 w-full rounded-xl border border-[#2A3E49] bg-[#131F24] px-3 font-mono-code text-[12.5px] font-bold text-white focus:border-[#FFC800] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10.5px] font-extrabold uppercase text-[#9EB3BF]">
                        Sell Tax % (0–4)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={4}
                        step={0.1}
                        value={sellTaxPct}
                        onChange={(e) => setSellTaxPct(e.target.value)}
                        className="mt-1 h-9 w-full rounded-xl border border-[#2A3E49] bg-[#131F24] px-3 font-mono-code text-[12.5px] font-bold text-white focus:border-[#FFC800] focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {/* Wallet to Send Fees To */}
                <div>
                  <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    <label>Wallet to Receive Fees (`fee_to`)</label>
                    <span className="text-[10.5px] font-semibold normal-case text-[#6C8493]">
                      Leave blank to receive in your signing wallet
                    </span>
                  </div>
                  <input
                    type="text"
                    value={feeTo}
                    onChange={(e) => setFeeTo(e.target.value)}
                    placeholder={
                      accountId
                        ? `Default: ${formatShortHexAccount(accountId)} (or enter .near wallet)`
                        : "e.g. yourname.near or team.sputnik-dao.near"
                    }
                    className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#131F24] px-3 font-mono-code text-[12.5px] font-bold text-white placeholder:text-[#526976] focus:border-[#FFC800] focus:outline-none"
                  />
                </div>

                {/* Optional Split (only when tax > 0; 100% Creator by default) */}
                {taxEnabled && (
                  <div className="space-y-2.5 border-t border-[#20323C] pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                        Tax Split (Keep 100% or share with Burn / Holders)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => applyTaxSplit(100, 0, 0)}
                          className="rounded-md border border-[#2A3E49] bg-[#131F24] px-2 py-0.5 text-[10px] font-extrabold text-[#FFC800] hover:border-[#FFC800]"
                        >
                          Keep 100%
                        </button>
                        <button
                          type="button"
                          onClick={() => applyTaxSplit(34, 33, 33)}
                          className="rounded-md border border-[#2A3E49] bg-[#131F24] px-2 py-0.5 text-[10px] font-extrabold text-[#58CC02] hover:border-[#58CC02]"
                        >
                          Split All 3
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { key: "creator", label: "Your Wallet", pct: Number(taxCreatorPct) || 0, color: "border-[#FFC800] bg-[#FFC800]/15 text-[#FFC800]" },
                          { key: "burn", label: "Burn", pct: Number(taxBurnPct) || 0, color: "border-[#FF4B4B] bg-[#FF4B4B]/15 text-[#FF7B7B]" },
                          { key: "holders", label: "Holders", pct: Number(taxHoldersPct) || 0, color: "border-[#58CC02] bg-[#58CC02]/15 text-[#89E219]" },
                        ] as const
                      ).map((item) => {
                        const isOn = item.pct > 0;
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => toggleTaxRecipient(item.key)}
                            className={`flex items-center justify-between rounded-xl border-2 px-3 py-2 text-left transition ${
                              isOn
                                ? item.color
                                : "border-[#2A3E49] bg-[#131F24] text-[#6C8493] hover:text-white"
                            }`}
                          >
                            <span className="font-display text-[12px] font-bold">{item.label}</span>
                            <span className="font-mono-code text-[12px] font-black">{item.pct}%</span>
                          </button>
                        );
                      })}
                    </div>

                    {(Number(taxBurnPct) > 0 || Number(taxHoldersPct) > 0) && (
                      <>
                        <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#131F24]">
                          <div
                            className="h-full bg-[#FFC800] transition-all"
                            style={{ width: `${Math.max(0, Math.min(100, Number(taxCreatorPct) || 0))}%` }}
                          />
                          <div
                            className="h-full bg-[#FF4B4B] transition-all"
                            style={{ width: `${Math.max(0, Math.min(100, Number(taxBurnPct) || 0))}%` }}
                          />
                          <div
                            className="h-full bg-[#58CC02] transition-all"
                            style={{ width: `${Math.max(0, Math.min(100, Number(taxHoldersPct) || 0))}%` }}
                          />
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="text-[10px] font-extrabold uppercase text-[#FFC800]">
                              Wallet %
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={taxCreatorPct}
                              onChange={(e) => updateTaxBucketAutoBalance("creator", e.target.value)}
                              className="mt-1 h-8 w-full rounded-lg border border-[#2A3E49] bg-[#131F24] px-2 font-mono-code text-[12px] font-bold text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-extrabold uppercase text-[#FF7B7B]">
                              Burn %
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={taxBurnPct}
                              onChange={(e) => updateTaxBucketAutoBalance("burn", e.target.value)}
                              className="mt-1 h-8 w-full rounded-lg border border-[#2A3E49] bg-[#131F24] px-2 font-mono-code text-[12px] font-bold text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-extrabold uppercase text-[#89E219]">
                              Holders %
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={taxHoldersPct}
                              onChange={(e) => updateTaxBucketAutoBalance("holders", e.target.value)}
                              className="mt-1 h-8 w-full rounded-lg border border-[#2A3E49] bg-[#131F24] px-2 font-mono-code text-[12px] font-bold text-white"
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* First Buy (dev_buy) */}
              <div>
                <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                  <label>First Buy (Optional NEAR)</label>
                  <span className="text-[#6C8493]">
                    {effectivePoolFee === 100
                      ? "Disabled at 0.01%"
                      : devBuyCapYocto
                        ? `Max ${formatYoctoToNear(devBuyCapYocto, 2)} Ⓝ`
                        : `Max ${(config?.max_dev_buy_bps ?? 400) / 100}% supply`}
                  </span>
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={effectivePoolFee === 100}
                  value={effectivePoolFee === 100 ? "" : devBuyNear}
                  onChange={(e) => setDevBuyNear(e.target.value)}
                  placeholder={effectivePoolFee === 100 ? "Unavailable at 0.01% fee" : "0"}
                  className="mt-1 h-10 w-full rounded-xl border-2 border-[#2A3E49] bg-[#0E171D] px-3 font-mono-code text-[13px] font-bold text-white focus:border-[#FFC800] focus:outline-none disabled:opacity-45"
                />
              </div>

              {/* Token Image Upload (client-side WebP compression to <= max_icon_bytes) */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleIconFile(e.dataTransfer.files?.[0]);
                }}
                className="rounded-2xl border-2 border-dashed border-[#2A3E49] bg-[#0E171D] p-3.5 transition hover:border-[#FFC800]/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-[#2A3E49] bg-[#131F24]">
                      {iconUrl ? (
                        <img
                          src={iconUrl}
                          alt="Token icon preview"
                          className="size-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="size-6 text-[#526976]" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-[12px] font-extrabold text-white">
                          Token Image (Optional)
                        </p>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                            iconBytes > maxIconBytes
                              ? "bg-[#FF4B4B]/20 text-[#FF7B7B]"
                              : "bg-[#131F24] text-[#9EB3BF]"
                          }`}
                        >
                          {(iconBytes / 1024).toFixed(1)}/{Math.round(maxIconBytes / 1024)} KB
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] font-semibold text-[#6C8493]">
                        Upload PNG, JPG, WebP, or GIF — auto-cropped &amp; compressed on-device for NEAR storage.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="btn-duo btn-duo-yellow inline-flex h-9 cursor-pointer items-center gap-1.5 px-3 text-[12px]">
                      <Upload className="size-3.5" />
                      <span>{uploadingIcon ? "Compressing..." : iconUrl ? "Change Image" : "Upload Image"}</span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={uploadingIcon}
                        onChange={(e) => {
                          void handleIconFile(e.target.files?.[0]);
                          e.target.value = "";
                        }}
                        className="sr-only"
                      />
                    </label>
                    {iconUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setIconUrl("");
                          setIconUploadErr("");
                        }}
                        aria-label="Remove token image"
                        className="inline-flex h-9 items-center gap-1 rounded-xl border border-[#2A3E49] bg-[#131F24] px-2.5 text-[11.5px] font-bold text-[#9EB3BF] hover:border-[#FF4B4B] hover:text-[#FF7B7B]"
                      >
                        <Trash2 className="size-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowIconUrlInput((v) => !v)}
                      className="text-[11px] font-bold text-[#1CB0F6] hover:underline"
                    >
                      {showIconUrlInput ? "Hide URL" : "Or paste URL"}
                    </button>
                  </div>
                </div>

                {iconUploadErr && (
                  <p className="mt-2 text-[11.5px] font-extrabold text-[#FF7B7B]">{iconUploadErr}</p>
                )}

                {showIconUrlInput && (
                  <input
                    type="text"
                    value={iconUrl}
                    onChange={(e) => setIconUrl(e.target.value)}
                    placeholder="https://..., ipfs://..., or data:image/..."
                    className="mt-2.5 h-9 w-full rounded-xl border border-[#2A3E49] bg-[#131F24] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#FFC800] focus:outline-none"
                  />
                )}
              </div>

              {/* Project Links (max 200 chars each) */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    <label>Website (Optional)</label>
                    <span className="text-[#6C8493]">{website.length}/200</span>
                  </div>
                  <input
                    type="url"
                    maxLength={200}
                    value={website}
                    onChange={(e) => setWebsite(e.target.value.slice(0, 200))}
                    placeholder="https://..."
                    className="mt-1 h-9 w-full rounded-xl border border-[#2A3E49] bg-[#0E171D] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#FFC800] focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    <label>X / Twitter (Optional)</label>
                    <span className="text-[#6C8493]">{twitter.length}/200</span>
                  </div>
                  <input
                    type="url"
                    maxLength={200}
                    value={twitter}
                    onChange={(e) => setTwitter(e.target.value.slice(0, 200))}
                    placeholder="https://x.com/..."
                    className="mt-1 h-9 w-full rounded-xl border border-[#2A3E49] bg-[#0E171D] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#FFC800] focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                    <label>Telegram (Optional)</label>
                    <span className="text-[#6C8493]">{telegram.length}/200</span>
                  </div>
                  <input
                    type="url"
                    maxLength={200}
                    value={telegram}
                    onChange={(e) => setTelegram(e.target.value.slice(0, 200))}
                    placeholder="https://t.me/..."
                    className="mt-1 h-9 w-full rounded-xl border border-[#2A3E49] bg-[#0E171D] px-3 text-[12px] font-semibold text-white placeholder:text-[#526976] focus:border-[#FFC800] focus:outline-none"
                  />
                </div>
              </div>

              {/* Live On-Chain Cost Quote + Prepaid Gas Breakdown */}
              <div className="space-y-2.5 rounded-2xl border border-[#2A3E49] bg-[#0E171D] px-4 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#9EB3BF]">
                      Live On-Chain Launch Cost (quote_launch)
                    </p>
                    <p className="text-[11px] font-semibold text-[#6C8493]">
                      Includes NEP-141 token deploy, Rhea DCL pool ({effectivePoolFee / 10000}%), storage &amp; any first buy (excess refunded).
                    </p>
                  </div>
                  <p className="font-display text-[19px] font-bold tabular-nums text-[#FFC800]">
                    {quoting
                      ? "Quoting..."
                      : quoteTotalYocto
                        ? `${formatYoctoToNear(quoteTotalYocto, 4)} Ⓝ`
                        : "—"}
                  </p>
                </div>

                {quoteTotalYocto && (
                  <div className="space-y-1 border-t border-[#1E313B] pt-2 text-[11.5px] font-semibold">
                    <div className="flex items-center justify-between text-[#8FA5B2]">
                      <span>Prepaid gas lock (300 TGas — unused refunded on-chain)</span>
                      <span className="font-mono-code tabular-nums text-[#DCE8EE]">
                        ~{formatYoctoToNear(gasBufferYocto, 3)} Ⓝ
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[#DCE8EE]">
                      <span className="font-extrabold">Wallet balance required upfront</span>
                      <span className="font-mono-code font-black tabular-nums text-[#58CC02]">
                        ~{formatYoctoToNear(totalRequiredYocto, 4)} Ⓝ
                      </span>
                    </div>
                    {!hasEnoughBalance && (
                      <p className="pt-1 text-[11.5px] font-extrabold text-[#FFC800]">
                        Your wallet has {balanceNear} Ⓝ — add at least{" "}
                        {formatYoctoToNear(shortfallYocto, 4)} Ⓝ more to cover upfront gas lock.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <ErrorBanner error={error || (validationError ? validationError : null)} />

              <button
                type="submit"
                disabled={busy || !quoteTotalYocto || Boolean(validationError)}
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
              <ErrorBanner error={error} />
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
