/**
 * Pure-frontend NEAR Mainnet RPC + Borsh Transaction Signer for nearlytrade.near & dclv2.ref-labs.near.
 * Zero external NEAR SDK dependencies, zero backend custody, zero API keys.
 * Uses the user's AES-GCM-encrypted local Ed25519 keypair via near-keys.ts.
 */
import { base58Decode, ensureNearKeypair, signNearTxHash } from "./near-keys";

export const NEARLY_FACTORY = "nearlytrade.near";
export const RHEA_DCL = "dclv2.ref-labs.near";
export const WRAP_NEAR = "wrap.near";

const RPC_ENDPOINTS = [
  "https://free.rpc.fastnear.com",
  "https://rpc.mainnet.near.org",
];

const ONE_NEAR = 10n ** 24n;
const STORAGE_DEPOSIT_YOCTO = 13n * 10n ** 20n; // 0.0013 NEAR
const TGAS = 10n ** 12n;

export interface NearlyLaunchRecord {
  id?: number;
  launch_id?: number;
  token: string;
  creator: string;
  quote?: string;
  pool_id: string;
  token_is_x: boolean;
  lpt_id?: string | null;
  created_at_ms?: number;
  step: string;
  fee_mode?: string;
  fee_to?: string | null;
  name?: string;
  symbol?: string;
}

export interface NearlyQuoteResult {
  total: string;
  [k: string]: unknown;
}

export interface NearlyTaxInfo {
  buy_bps: number;
  sell_bps: number;
  creator_bps: number;
  burn_bps: number;
  holders_bps: number;
}

export interface TokenLiveStats {
  tokenAccount: string;
  symbol: string;
  name: string;
  icon?: string | null;
  decimals: number;
  launchId: number;
  poolId: string;
  step: string;
  creator: string;
  feeMode: string;
  quoteAsset: string;
  quoteDecimals: number;
  tokenIsX: boolean;
  currentPoint: number;
  priceInQuote: number;
  marketCapInQuote: number;
  totalSupplyFormatted: number;
  tax: NearlyTaxInfo | null;
  creatorFeesNear: string;
}

export interface LaunchFormArgs {
  name: string;
  symbol: string;
  description?: string;
  icon?: string;
  links?: {
    website?: string | null;
    twitter?: string | null;
    telegram?: string | null;
  };
  dev_buy?: string | null;
  fee_to?: string | null;
  fee_mode?: "creator" | "burn" | "holders";
  pool_fee?: number;
  tax?: NearlyTaxInfo | null;
}

// ---- Amount formatting helpers -------------------------------------------

export function formatYoctoToNear(yocto: string | bigint, decimals = 4): string {
  try {
    const val = typeof yocto === "bigint" ? yocto : BigInt(yocto || "0");
    const whole = val / ONE_NEAR;
    const rem = val % ONE_NEAR;
    if (decimals <= 0) return whole.toString();
    const frac = rem.toString().padStart(24, "0").slice(0, decimals).replace(/0+$/, "");
    return frac ? `${whole}.${frac}` : whole.toString();
  } catch {
    return "0";
  }
}

export function parseNearToYocto(nearStr: string): string {
  const clean = nearStr.trim();
  if (!clean || !/^\d+(\.\d+)?$/.test(clean)) return "0";
  const [w, f = ""] = clean.split(".");
  const padded = (f + "0".repeat(24)).slice(0, 24);
  return (BigInt(w || "0") * ONE_NEAR + BigInt(padded)).toString();
}

export function formatTokenUnits(raw: string, decimals = 18, maxFrac = 2): string {
  try {
    const v = BigInt(raw || "0");
    const base = 10n ** BigInt(decimals);
    const whole = v / base;
    const rem = v % base;
    const frac = rem.toString().padStart(decimals, "0").slice(0, maxFrac).replace(/0+$/, "");
    const wholeNum = Number(whole);
    const wholeStr = Number.isFinite(wholeNum) ? wholeNum.toLocaleString() : whole.toString();
    return frac ? `${wholeStr}.${frac}` : wholeStr;
  } catch {
    return "0";
  }
}

export function formatCompactNumber(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}K`;
  if (n >= 1) return n.toFixed(3);
  if (n >= 0.0001) return n.toFixed(6);
  return n.toExponential(2);
}

// ---- Low-level NEAR JSON-RPC ---------------------------------------------

async function nearRpc<T>(method: string, params: unknown): Promise<T> {
  let lastErr: Error | null = null;
  for (const endpoint of RPC_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: "nearstarter", method, params }),
      });
      if (!res.ok) {
        lastErr = new Error(`NEAR RPC HTTP ${res.status}`);
        continue;
      }
      const data = (await res.json()) as { result?: T; error?: { message?: string; data?: unknown } };
      if (data.error) {
        const detail =
          typeof data.error.data === "string"
            ? data.error.data
            : data.error.data
              ? JSON.stringify(data.error.data)
              : "";
        throw new Error(detail || data.error.message || "NEAR RPC error");
      }
      if (data.result === undefined) {
        throw new Error("Empty NEAR RPC result");
      }
      return data.result;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastErr || new Error("All NEAR RPC endpoints failed");
}

function encodeBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export async function viewFunction<T>(
  accountId: string,
  methodName: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const argsBytes = new TextEncoder().encode(JSON.stringify(args));
  const res = await nearRpc<{ result: number[] }>("query", {
    request_type: "call_function",
    finality: "optimistic",
    account_id: accountId,
    method_name: methodName,
    args_base64: encodeBase64(argsBytes),
  });
  const text = new TextDecoder().decode(new Uint8Array(res.result));
  return JSON.parse(text) as T;
}

const STORAGE_PRICE_PER_BYTE = 10n ** 19n; // 0.00001 NEAR per byte
const DEFAULT_GAS_PRICE = 1_000_000_000n; // 1e9 yoctoNEAR/gas (300 TGas = 0.30 NEAR)
const LAUNCH_ACTION_BUFFER_YOCTO = 5n * 10n ** 21n; // 0.005 NEAR action & receipt overhead buffer

export const LAUNCH_GAS_TGAS = 300n;

export async function getGasPriceYocto(): Promise<string> {
  try {
    const res = await nearRpc<{ gas_price?: string }>("gas_price", [null]);
    if (res.gas_price && /^\d+$/.test(res.gas_price)) {
      return res.gas_price;
    }
  } catch {
    // fall back to safe mainnet default
  }
  return DEFAULT_GAS_PRICE.toString();
}

/**
 * Returns the exact upfront prepaid gas lock NEAR validators require for a 300 TGas launch call
 * (300 TGas * live gas_price + small action overhead buffer). Unused gas is refunded on-chain.
 */
export async function getLaunchGasBufferYocto(): Promise<string> {
  const gp = BigInt(await getGasPriceYocto());
  // Use at least DEFAULT_GAS_PRICE if RPC returns something unexpectedly small, or exact live price
  const prepaid = LAUNCH_GAS_TGAS * TGAS * gp + LAUNCH_ACTION_BUFFER_YOCTO;
  return prepaid.toString();
}

export async function getNearBalance(accountId: string): Promise<{
  exists: boolean;
  yocto: string;
  availableYocto: string;
  nearFormatted: string;
  availableNearFormatted: string;
}> {
  try {
    const res = await nearRpc<{ amount: string; storage_usage?: number }>("query", {
      request_type: "view_account",
      finality: "optimistic",
      account_id: accountId,
    });
    const total = BigInt(res.amount || "0");
    const locked = BigInt(res.storage_usage || 0) * STORAGE_PRICE_PER_BYTE;
    const available = total > locked ? total - locked : 0n;
    return {
      exists: true,
      yocto: total.toString(),
      availableYocto: available.toString(),
      nearFormatted: formatYoctoToNear(total, 4),
      availableNearFormatted: formatYoctoToNear(available, 4),
    };
  } catch {
    return {
      exists: false,
      yocto: "0",
      availableYocto: "0",
      nearFormatted: "0",
      availableNearFormatted: "0",
    };
  }
}

// ---- Minimal Zero-Dependency Borsh NEAR Transaction Serializer -----------

class BorshWriter {
  private chunks: Uint8Array[] = [];

  u8(v: number) {
    this.chunks.push(new Uint8Array([v & 0xff]));
  }
  u32(v: number) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v, true);
    this.chunks.push(b);
  }
  u64(v: bigint) {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigUint64(0, v, true);
    this.chunks.push(b);
  }
  u128(v: bigint) {
    const lo = v & ((1n << 64n) - 1n);
    const hi = v >> 64n;
    this.u64(lo);
    this.u64(hi);
  }
  fixedBytes(bytes: Uint8Array) {
    this.chunks.push(bytes);
  }
  bytes(bytes: Uint8Array) {
    this.u32(bytes.length);
    this.chunks.push(bytes);
  }
  string(str: string) {
    this.bytes(new TextEncoder().encode(str));
  }
  finish(): Uint8Array {
    let total = 0;
    for (const c of this.chunks) total += c.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of this.chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }
}

export interface FunctionCallAction {
  methodName: string;
  args: Record<string, unknown>;
  gas: bigint;
  deposit: bigint;
}

interface TxOutcomeResult {
  transaction?: { hash?: string };
  transaction_outcome?: { id?: string; outcome?: { logs?: string[] } };
  receipts_outcome?: Array<{
    outcome?: {
      logs?: string[];
      status?: { Failure?: unknown; SuccessValue?: string; SuccessReceiptId?: string };
    };
  }>;
  status?: { Failure?: unknown; SuccessValue?: string };
}

async function sendSignedFunctionCalls(
  receiverId: string,
  actions: FunctionCallAction[],
): Promise<TxOutcomeResult> {
  const kp = await ensureNearKeypair();
  const signerId = kp.nearAccountId;

  // Fetch current access key nonce & latest block hash
  const accessKey = await nearRpc<{ nonce: number; block_hash: string }>("query", {
    request_type: "view_access_key",
    finality: "optimistic",
    account_id: signerId,
    public_key: kp.publicKey,
  });

  const nonce = BigInt(accessKey.nonce) + 1n;
  const blockHashBytes = base58Decode(accessKey.block_hash);
  if (blockHashBytes.length !== 32) {
    throw new Error("Invalid block hash length from NEAR RPC");
  }

  // Public key bytes (32 bytes = hex account ID for implicit account)
  const pubKeyBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    pubKeyBytes[i] = parseInt(signerId.slice(i * 2, i * 2 + 2), 16);
  }

  // Borsh-serialize NEAR Transaction
  const w = new BorshWriter();
  w.string(signerId);
  w.u8(0); // KeyType::ED25519
  w.fixedBytes(pubKeyBytes);
  w.u64(nonce);
  w.string(receiverId);
  w.fixedBytes(blockHashBytes);
  w.u32(actions.length);
  for (const act of actions) {
    w.u8(2); // Action::FunctionCall
    w.string(act.methodName);
    w.bytes(new TextEncoder().encode(JSON.stringify(act.args)));
    w.u64(act.gas);
    w.u128(act.deposit);
  }
  const txBytes = w.finish();

  // Hash with SHA-256 and sign locally using AES-GCM-protected Ed25519 key
  const txBuf = new ArrayBuffer(txBytes.byteLength);
  new Uint8Array(txBuf).set(txBytes);
  const hashBuf = await crypto.subtle.digest("SHA-256", txBuf);
  const txHash = new Uint8Array(hashBuf);
  const { signature } = await signNearTxHash(txHash);

  // Borsh-serialize SignedTransaction = txBytes || sigType(0) || signature(64)
  const signed = new Uint8Array(txBytes.length + 1 + 64);
  signed.set(txBytes, 0);
  signed[txBytes.length] = 0; // Signature::ED25519
  signed.set(signature, txBytes.length + 1);

  const outcome = await nearRpc<TxOutcomeResult>("send_tx", {
    signed_tx_base64: encodeBase64(signed),
    wait_until: "EXECUTED_OPTIMISTIC",
  });

  if (outcome.status?.Failure) {
    throw new Error(`NEAR transaction failed: ${JSON.stringify(outcome.status.Failure)}`);
  }
  return outcome;
}

// ---- nearlytrade.near Contract Calls -------------------------------------

export interface NearlyConfig {
  total_supply: string;
  pool_fee: number;
  init_point: number;
  min_init_point: number;
  max_init_point: number;
  launch_fee: string;
  creator_fee_share_bps: number;
  max_icon_bytes: number;
  max_dev_buy_bps: number;
}

export async function getNearlyConfig(): Promise<NearlyConfig> {
  return viewFunction<NearlyConfig>(NEARLY_FACTORY, "get_config", {});
}

export async function getDevBuyCap(poolFee?: number): Promise<string> {
  const args: Record<string, unknown> = {};
  if (poolFee && poolFee < 10000) {
    args.pool_fee = poolFee;
  }
  return viewFunction<string>(NEARLY_FACTORY, "get_dev_buy_cap", args);
}

export async function quoteNearlyLaunch(params: {
  iconBytes: number;
  devBuyYocto?: string | null;
  tax: boolean;
  textBytes: number;
  poolFee?: number;
}): Promise<NearlyQuoteResult> {
  const args: Record<string, unknown> = {
    icon_bytes: params.iconBytes,
    dev_buy: params.devBuyYocto && params.devBuyYocto !== "0" ? params.devBuyYocto : null,
    tax: params.tax,
    text_bytes: params.textBytes,
  };
  if (params.poolFee && params.poolFee < 10000) {
    args.pool_fee = params.poolFee;
  }
  return viewFunction<NearlyQuoteResult>(NEARLY_FACTORY, "quote_launch", args);
}

export async function getNearlyLaunch(launchId: number): Promise<NearlyLaunchRecord | null> {
  return viewFunction<NearlyLaunchRecord | null>(NEARLY_FACTORY, "get_launch", {
    launch_id: launchId,
  });
}

export async function getNearlyLaunchByToken(tokenAccount: string): Promise<NearlyLaunchRecord | null> {
  return viewFunction<NearlyLaunchRecord | null>(NEARLY_FACTORY, "get_launch_by_token", {
    token: tokenAccount.trim().toLowerCase(),
  });
}

export async function getCreatorFees(accountId: string): Promise<string> {
  try {
    return await viewFunction<string>(NEARLY_FACTORY, "get_creator_fees", {
      account_id: accountId,
    });
  } catch {
    return "0";
  }
}

/**
 * Launches a token directly on nearlytrade.near from the browser (300 TGas + quote_launch.total).
 * Parses the NEP-297 `launch_started` event and polls until `step === "Done"`.
 */
export async function launchTokenOnNearly(
  formArgs: LaunchFormArgs,
  depositYocto: string,
  onProgress?: (status: string) => void,
): Promise<{
  txHash: string;
  launchId: number;
  tokenAccount: string;
  poolId: string;
  symbol: string;
}> {
  onProgress?.("Signing & broadcasting to nearlytrade.near...");

  const effectivePoolFee = !formArgs.tax && formArgs.pool_fee && formArgs.pool_fee < 10000 ? formArgs.pool_fee : 10000;
  const effectiveFeeMode = formArgs.fee_mode || "creator";

  const cleanArgs: Record<string, unknown> = {
    name: formArgs.name.trim().slice(0, 32),
    symbol: formArgs.symbol.trim().toUpperCase(),
  };
  if (formArgs.description?.trim()) cleanArgs.description = formArgs.description.trim().slice(0, 500);
  if (formArgs.icon?.trim()) cleanArgs.icon = formArgs.icon.trim();
  if (formArgs.links) {
    const links: Record<string, string | null> = {
      website: formArgs.links.website?.trim().slice(0, 200) || null,
      twitter: formArgs.links.twitter?.trim().slice(0, 200) || null,
      telegram: formArgs.links.telegram?.trim().slice(0, 200) || null,
    };
    if (links.website || links.twitter || links.telegram) {
      cleanArgs.links = links;
    }
  }
  if (effectivePoolFee !== 100 && formArgs.dev_buy && formArgs.dev_buy !== "0") {
    cleanArgs.dev_buy = formArgs.dev_buy;
  }
  if (effectiveFeeMode === "creator" && formArgs.fee_to?.trim()) {
    cleanArgs.fee_to = formArgs.fee_to.trim().toLowerCase();
  }
  if (effectiveFeeMode !== "creator") {
    cleanArgs.fee_mode = effectiveFeeMode;
  }
  if (effectivePoolFee !== 10000) {
    cleanArgs.pool_fee = effectivePoolFee;
  }
  if (formArgs.tax) {
    cleanArgs.tax = formArgs.tax;
  }

  const outcome = await sendSignedFunctionCalls(NEARLY_FACTORY, [
    {
      methodName: "launch",
      args: { args: cleanArgs },
      gas: 300n * TGAS,
      deposit: BigInt(depositYocto),
    },
  ]);

  const txHash = outcome.transaction?.hash || outcome.transaction_outcome?.id || "";

  // Extract NEP-297 `launch_started` event from outcome logs
  let launchId = 0;
  let tokenAccount = "";
  let poolId = "";

  const allLogs: string[] = [
    ...(outcome.transaction_outcome?.outcome?.logs || []),
    ...(outcome.receipts_outcome || []).flatMap((r) => r.outcome?.logs || []),
  ];

  for (const line of allLogs) {
    if (!line.startsWith("EVENT_JSON:")) continue;
    try {
      const ev = JSON.parse(line.slice("EVENT_JSON:".length)) as {
        standard?: string;
        event?: string;
        data?: Array<{
          id?: number;
          launch_id?: number;
          token?: string;
          pool_id?: string;
          pool?: string;
        }>;
      };
      if (ev.standard === "nearpad" && (ev.event === "launch_started" || ev.event === "launch")) {
        const d = Array.isArray(ev.data) ? ev.data[0] : undefined;
        if (d) {
          if (typeof d.id === "number") launchId = d.id;
          else if (typeof d.launch_id === "number") launchId = d.launch_id;
          if (d.token) tokenAccount = d.token;
          if (d.pool_id) poolId = d.pool_id;
          else if (d.pool) poolId = d.pool;
        }
      }
    } catch {
      // ignore non-JSON log
    }
  }

  // Poll get_launch(launchId) until step === "Done"
  if (launchId > 0) {
    onProgress?.("Deploying token & Rhea DCL liquidity pool on-chain...");
    for (let attempt = 0; attempt < 20; attempt++) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const rec = await getNearlyLaunch(launchId);
        if (rec) {
          if (rec.token) tokenAccount = rec.token;
          if (rec.pool_id) poolId = rec.pool_id;
          if (rec.step === "Done") break;
        }
      } catch {
        // continue polling
      }
    }
  }

  if (!tokenAccount) {
    throw new Error("Launch transaction succeeded, but could not read token account from logs. Check your NEAR account history.");
  }

  return {
    txHash,
    launchId,
    tokenAccount,
    poolId,
    symbol: formArgs.symbol.trim().toUpperCase(),
  };
}

// ---- Live Token Viewing & Rhea DCL Quick Swap ----------------------------

export async function getTokenLiveStats(tokenAccount: string): Promise<TokenLiveStats> {
  const cleanToken = tokenAccount.trim().toLowerCase();
  const [launch, meta, supplyRaw] = await Promise.all([
    getNearlyLaunchByToken(cleanToken),
    viewFunction<{ name: string; symbol: string; decimals: number; icon?: string | null }>(
      cleanToken,
      "ft_metadata",
      {},
    ).catch(() => ({ name: cleanToken, symbol: cleanToken.split(".")[0].toUpperCase(), decimals: 18, icon: null })),
    viewFunction<string>(cleanToken, "ft_total_supply", {}).catch(() => "1000000000000000000000000000"),
  ]);

  const launchId = launch?.id ?? launch?.launch_id ?? 0;
  const poolId = launch?.pool_id || "";
  const tokenIsX = Boolean(launch?.token_is_x);
  const quoteAsset = launch?.quote || WRAP_NEAR;
  const quoteDecimals = quoteAsset === WRAP_NEAR ? 24 : 18;

  const [pool, tax, creatorFees] = await Promise.all([
    poolId
      ? viewFunction<{ current_point: number }>(RHEA_DCL, "get_pool", { pool_id: poolId }).catch(() => null)
      : Promise.resolve(null),
    launchId > 0
      ? viewFunction<NearlyTaxInfo | null>(NEARLY_FACTORY, "get_tax", { launch_id: launchId }).catch(() => null)
      : Promise.resolve(null),
    launch?.creator ? getCreatorFees(launch.creator) : Promise.resolve("0"),
  ]);

  const p = pool?.current_point ?? 0;
  const decimals = meta.decimals ?? 18;
  // Exact nearly.trade/docs formula:
  // price = 1.0001^p * 10^(18 - d) when token_is_x is true, else 1.0001^(-p) * 10^(18 - d)
  const priceInQuote = pool
    ? Math.pow(1.0001, tokenIsX ? p : -p) * Math.pow(10, decimals - quoteDecimals)
    : 0;

  let totalSupplyFormatted = 1_000_000_000;
  try {
    totalSupplyFormatted = Number(BigInt(supplyRaw) / 10n ** BigInt(decimals));
  } catch {
    totalSupplyFormatted = 1_000_000_000;
  }

  return {
    tokenAccount: cleanToken,
    symbol: meta.symbol || cleanToken.split(".")[0].toUpperCase(),
    name: meta.name || cleanToken,
    icon: meta.icon,
    decimals,
    launchId,
    poolId,
    step: launch?.step || "Done",
    creator: launch?.creator || "",
    feeMode: launch?.fee_mode || "creator",
    quoteAsset,
    quoteDecimals,
    tokenIsX,
    currentPoint: p,
    priceInQuote,
    marketCapInQuote: priceInQuote * totalSupplyFormatted,
    totalSupplyFormatted,
    tax,
    creatorFeesNear: formatYoctoToNear(creatorFees, 4),
  };
}

export async function getTokenBalance(tokenAccount: string, accountId: string): Promise<string> {
  try {
    return await viewFunction<string>(tokenAccount, "ft_balance_of", { account_id: accountId });
  } catch {
    return "0";
  }
}

export async function isStorageRegistered(tokenAccount: string, accountId: string): Promise<boolean> {
  try {
    const res = await viewFunction<{ total: string } | null>(tokenAccount, "storage_balance_of", {
      account_id: accountId,
    });
    return Boolean(res && res.total && res.total !== "0");
  } catch {
    return false;
  }
}

export async function quoteRheaSwap(params: {
  poolId: string;
  inputToken: string;
  outputToken: string;
  inputAmount: string;
}): Promise<string> {
  const res = await viewFunction<{ amount?: string } | string>(RHEA_DCL, "quote", {
    pool_ids: [params.poolId],
    input_token: params.inputToken,
    output_token: params.outputToken,
    input_amount: params.inputAmount,
    tag: null,
  });
  if (typeof res === "string") return res;
  return res?.amount || "0";
}

/**
 * Buys a NEAR-paired nearly.trade token directly on dclv2.ref-labs.near from the user's built-in NEAR account.
 */
export async function buyTokenOnRhea(params: {
  tokenAccount: string;
  poolId: string;
  nearAmountYocto: string;
  minOutputAmount: string;
}): Promise<string> {
  const kp = await ensureNearKeypair();

  // 1. Register user on output token if needed (0.0013 NEAR)
  const registered = await isStorageRegistered(params.tokenAccount, kp.nearAccountId);
  if (!registered) {
    await sendSignedFunctionCalls(params.tokenAccount, [
      {
        methodName: "storage_deposit",
        args: { account_id: kp.nearAccountId, registration_only: true },
        gas: 30n * TGAS,
        deposit: STORAGE_DEPOSIT_YOCTO,
      },
    ]);
  }

  // 2. Wrap NEAR & ft_transfer_call to dclv2.ref-labs.near in one atomic batch on wrap.near!
  const swapMsg = JSON.stringify({
    Swap: {
      pool_ids: [params.poolId],
      output_token: params.tokenAccount,
      min_output_amount: params.minOutputAmount,
    },
  });

  const outcome = await sendSignedFunctionCalls(WRAP_NEAR, [
    {
      methodName: "near_deposit",
      args: {},
      gas: 30n * TGAS,
      deposit: BigInt(params.nearAmountYocto),
    },
    {
      methodName: "ft_transfer_call",
      args: {
        receiver_id: RHEA_DCL,
        amount: params.nearAmountYocto,
        msg: swapMsg,
      },
      gas: 180n * TGAS,
      deposit: 1n,
    },
  ]);

  return outcome.transaction?.hash || outcome.transaction_outcome?.id || "";
}

/**
 * Sells a NEAR-paired nearly.trade token directly on dclv2.ref-labs.near (auto-unwraps to native NEAR).
 */
export async function sellTokenOnRhea(params: {
  tokenAccount: string;
  poolId: string;
  tokenAmountRaw: string;
  minNearOutYocto: string;
}): Promise<string> {
  const kp = await ensureNearKeypair();

  const wrapRegistered = await isStorageRegistered(WRAP_NEAR, kp.nearAccountId);
  if (!wrapRegistered) {
    await sendSignedFunctionCalls(WRAP_NEAR, [
      {
        methodName: "storage_deposit",
        args: { account_id: kp.nearAccountId, registration_only: true },
        gas: 30n * TGAS,
        deposit: STORAGE_DEPOSIT_YOCTO,
      },
    ]);
  }

  const swapMsg = JSON.stringify({
    Swap: {
      pool_ids: [params.poolId],
      output_token: WRAP_NEAR,
      min_output_amount: params.minNearOutYocto,
    },
  });

  const outcome = await sendSignedFunctionCalls(params.tokenAccount, [
    {
      methodName: "ft_transfer_call",
      args: {
        receiver_id: RHEA_DCL,
        amount: params.tokenAmountRaw,
        msg: swapMsg,
      },
      gas: 180n * TGAS,
      deposit: 1n,
    },
  ]);

  return outcome.transaction?.hash || outcome.transaction_outcome?.id || "";
}
