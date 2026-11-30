/**
 * Structured frontend error parser & ring-buffer logger for Nearstarter.
 * Translates raw NEAR RPC / TxExecutionError payloads into clear, actionable messages
 * while preserving sanitized technical diagnostics for debugging and copy-to-clipboard.
 */

const ONE_NEAR = 10n ** 24n;
const STORAGE_KEY = "nearstarter_error_logs_v1";
const MAX_STORED_LOGS = 30;
const SENSITIVE_KEY_RE = /(secret|private|seed|mnemonic|passphrase|token_secret)/i;

export interface ParsedAppError {
  code: string;
  title: string;
  message: string;
  hint?: string;
  raw: string;
  context: string;
  timestamp: string;
  meta?: Record<string, unknown>;
}

function formatYocto(yoctoStr: string, decimals = 4): string {
  try {
    const val = BigInt(yoctoStr || "0");
    const whole = val / ONE_NEAR;
    const rem = val % ONE_NEAR;
    const frac = rem.toString().padStart(24, "0").slice(0, decimals).replace(/0+$/, "");
    return frac ? `${whole}.${frac}` : whole.toString();
  } catch {
    return "0";
  }
}

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      clean[k] = "[REDACTED]";
    } else if (typeof v === "string" && v.startsWith("ed25519:")) {
      clean[k] = "[REDACTED_KEY]";
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

function extractRawString(err: unknown): string {
  if (err instanceof Error) return err.message || String(err);
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

function tryExtractJson(raw: string): Record<string, unknown> | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function findNestedKey(obj: unknown, key: string): unknown {
  if (!obj || typeof obj !== "object") return undefined;
  const rec = obj as Record<string, unknown>;
  if (key in rec) return rec[key];
  for (const val of Object.values(rec)) {
    const found = findNestedKey(val, key);
    if (found !== undefined) return found;
  }
  return undefined;
}

export function parseNearError(err: unknown, context = "app"): ParsedAppError {
  const raw = extractRawString(err);
  const timestamp = new Date().toISOString();
  const parsedJson = tryExtractJson(raw);

  // 1. NotEnoughBalance (common when prepaid 300 TGas + deposit exceeds wallet balance)
  const notEnough = findNestedKey(parsedJson, "NotEnoughBalance") as
    | { balance?: string; cost?: string; signer_id?: string }
    | undefined;
  if (notEnough && typeof notEnough === "object") {
    const balStr = String(notEnough.balance || "0");
    const costStr = String(notEnough.cost || "0");
    let shortfallStr = "";
    try {
      const diff = BigInt(costStr) - BigInt(balStr);
      if (diff > 0n) {
        // Round up slightly (+0.001 NEAR) so the user doesn't miss by dust
        const padded = diff + 10n ** 21n;
        shortfallStr = formatYocto(padded.toString(), 4);
      }
    } catch {
      // ignore
    }
    const balNear = formatYocto(balStr, 4);
    const costNear = formatYocto(costStr, 4);
    return {
      code: "NOT_ENOUGH_BALANCE",
      title: "Insufficient NEAR Balance",
      message: `Your wallet has ${balNear} Ⓝ, but NEAR requires ${costNear} Ⓝ upfront (contract deposit + prepaid gas lock; unused gas is refunded automatically).${shortfallStr ? ` Add at least ${shortfallStr} Ⓝ more.` : ""}`,
      hint: "Copy your signing NEAR address above, send NEAR to it, click Refresh, and try again.",
      raw,
      context,
      timestamp,
    };
  }

  // 2. Account does not exist on mainnet yet (implicit account unfunded)
  if (
    findNestedKey(parsedJson, "SignerDoesNotExist") !== undefined ||
    /does not exist while viewing|AccountDoesNotExist|UNKNOWN_ACCOUNT/i.test(raw)
  ) {
    return {
      code: "ACCOUNT_NOT_FUNDED",
      title: "NEAR Account Not Activated Yet",
      message: "Your built-in NEAR implicit account has 0 Ⓝ and has not been activated on mainnet yet.",
      hint: "Copy your NEAR account address above and send NEAR from any wallet or exchange to activate it.",
      raw,
      context,
      timestamp,
    };
  }

  // 3. LackBalanceForState (account storage reserve)
  if (findNestedKey(parsedJson, "LackBalanceForState") !== undefined || /LackBalanceForState/i.test(raw)) {
    return {
      code: "LACK_BALANCE_FOR_STATE",
      title: "Not Enough NEAR for Account Storage",
      message: "This transaction would leave your account below NEAR's minimum storage reserve.",
      hint: "Keep a small buffer (~0.01 Ⓝ) in your wallet or top up before retrying.",
      raw,
      context,
      timestamp,
    };
  }

  // 4. Nonce / Expired transaction
  if (
    findNestedKey(parsedJson, "InvalidNonce") !== undefined ||
    findNestedKey(parsedJson, "Expired") !== undefined ||
    /InvalidNonce|Transaction has expired/i.test(raw)
  ) {
    return {
      code: "STALE_TX",
      title: "Transaction Expired or Out of Sync",
      message: "The block hash or access-key nonce expired before confirmation.",
      hint: "Wait a moment and click submit again — no funds were spent.",
      raw,
      context,
      timestamp,
    };
  }

  // 5. Smart contract panic / ExecutionError
  const execErr = findNestedKey(parsedJson, "ExecutionError");
  const panicMatch =
    (typeof execErr === "string" ? execErr : raw).match(/Smart contract panicked:\s*([^\n"]+)/i);
  if (panicMatch || typeof execErr === "string") {
    const reason = (panicMatch?.[1] || String(execErr || "")).trim();
    let hint = "Review your form inputs and try again.";
    if (/already|exists|taken/i.test(reason)) {
      hint = "That ticker symbol may already be taken on nearlytrade.near. Try a different symbol.";
    } else if (/slippage|min_output|too little/i.test(reason)) {
      hint = "Price moved while submitting. Refresh the quote and retry.";
    } else if (/deposit|attach|enough/i.test(reason)) {
      hint = "The on-chain quote changed slightly. Wait for the quote to refresh and retry.";
    }
    return {
      code: "CONTRACT_EXECUTION_ERROR",
      title: "Smart Contract Rejected Transaction",
      message: reason || "The NEAR smart contract returned an execution error.",
      hint,
      raw,
      context,
      timestamp,
    };
  }

  // 6. Network / RPC errors
  if (/Failed to fetch|NetworkError|All NEAR RPC endpoints failed|HTTP 429|HTTP 5\d\d|timeout/i.test(raw)) {
    return {
      code: "RPC_NETWORK_ERROR",
      title: "NEAR RPC Connection Issue",
      message: "Could not reach NEAR mainnet RPC nodes cleanly.",
      hint: "Check your internet connection and retry in a few seconds.",
      raw,
      context,
      timestamp,
    };
  }

  // 7. Generic fallback (keep message readable)
  const cleanMsg = raw.length > 260 ? `${raw.slice(0, 260)}…` : raw;
  return {
    code: "APP_ERROR",
    title: "Transaction Failed",
    message: cleanMsg || "An unexpected error occurred.",
    raw,
    context,
    timestamp,
  };
}

let memoryLogs: ParsedAppError[] = [];

export function getRecentErrorLogs(): ParsedAppError[] {
  if (typeof window === "undefined") return memoryLogs;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ParsedAppError[];
      if (Array.isArray(parsed)) {
        memoryLogs = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return memoryLogs;
}

export function clearErrorLogs(): void {
  memoryLogs = [];
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export function logAppError(
  err: unknown,
  context: string,
  meta?: Record<string, unknown>,
): ParsedAppError {
  const parsed = parseNearError(err, context);
  const safeMeta = sanitizeMeta(meta);
  if (safeMeta) parsed.meta = safeMeta;

  // Structured console log for developer inspection
  console.error(`[Nearstarter:${context}] ${parsed.code}: ${parsed.title}`, {
    message: parsed.message,
    hint: parsed.hint,
    meta: safeMeta,
    raw: parsed.raw,
    timestamp: parsed.timestamp,
  });

  // Append to bounded session ring buffer
  const next = [parsed, ...getRecentErrorLogs()].slice(0, MAX_STORED_LOGS);
  memoryLogs = next;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }

  return parsed;
}

export function formatErrorReport(parsed: ParsedAppError): string {
  return JSON.stringify(
    {
      app: "nearstarter",
      context: parsed.context,
      code: parsed.code,
      title: parsed.title,
      message: parsed.message,
      timestamp: parsed.timestamp,
      meta: parsed.meta,
      raw: parsed.raw,
    },
    null,
    2,
  );
}
