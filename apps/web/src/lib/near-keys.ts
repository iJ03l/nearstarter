import * as ed from "@noble/ed25519";

const NEAR_ACCOUNT_KEY = "nearstarter_near_hex_account_v1";
const NEAR_KEYPAIR_KEY = "nearstarter_near_keypair_v2";
const NEAR_EXPORTED_KEY = "nearstarter_near_key_exported_v2";
const USER_HANDLE_KEY = "nearstarter_judge_handle_v1";

const RE_HEX_64 = /^[0-9a-f]{64}$/;
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export interface StoredNearKeypair {
  version: 2;
  nearAccountId: string; // 64-char lowercase hex of 32-byte Ed25519 public key (native NEAR implicit account)
  publicKey: string; // ed25519:<base58(32-byte pubkey)>
  privateKey: string; // ed25519:<base58(64-byte seed+pubkey)> (NEAR CLI / MyNearWallet compatible)
  seedHex: string; // 64-char hex of 32-byte Ed25519 private seed
  createdAt: string;
}

export function base58Encode(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;

  const digits = [0];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) {
    out += BASE58_ALPHABET[digits[i]];
  }
  return out;
}

export function base58Decode(str: string): Uint8Array {
  if (!str) return new Uint8Array(0);
  let zeros = 0;
  while (zeros < str.length && str[zeros] === "1") zeros++;

  const bytes = [0];
  for (let i = zeros; i < str.length; i++) {
    const val = BASE58_ALPHABET.indexOf(str[i]);
    if (val < 0) throw new Error("Invalid Base58 character");
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  const out = new Uint8Array(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[zeros + i] = bytes[bytes.length - 1 - i];
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function getStoredNearKeypair(): StoredNearKeypair | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(NEAR_KEYPAIR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredNearKeypair>;
    if (
      parsed &&
      typeof parsed.nearAccountId === "string" &&
      RE_HEX_64.test(parsed.nearAccountId) &&
      typeof parsed.seedHex === "string" &&
      RE_HEX_64.test(parsed.seedHex) &&
      typeof parsed.privateKey === "string" &&
      typeof parsed.publicKey === "string"
    ) {
      return parsed as StoredNearKeypair;
    }
  } catch {
    // ignore corrupt storage
  }
  return null;
}

export async function generateAndStoreNearKeypair(): Promise<StoredNearKeypair> {
  const { secretKey, publicKey } = await ed.keygenAsync();
  const nearAccountId = bytesToHex(publicKey).toLowerCase();
  const seedHex = bytesToHex(secretKey).toLowerCase();
  const combined64 = new Uint8Array(64);
  combined64.set(secretKey, 0);
  combined64.set(publicKey, 32);

  const kp: StoredNearKeypair = {
    version: 2,
    nearAccountId,
    publicKey: `ed25519:${base58Encode(publicKey)}`,
    privateKey: `ed25519:${base58Encode(combined64)}`,
    seedHex,
    createdAt: new Date().toISOString(),
  };

  if (typeof window !== "undefined") {
    window.localStorage.setItem(NEAR_KEYPAIR_KEY, JSON.stringify(kp));
    window.localStorage.setItem(NEAR_ACCOUNT_KEY, nearAccountId);
    const short = `${nearAccountId.slice(0, 6)}...${nearAccountId.slice(-4)}`;
    const existingHandle = (window.localStorage.getItem(USER_HANDLE_KEY) || "").trim();
    if (!existingHandle || existingHandle.includes("...")) {
      window.localStorage.setItem(USER_HANDLE_KEY, short);
    }
  }
  return kp;
}

/**
 * Ensures the browser has a real Ed25519 NEAR implicit account keypair.
 * Private keys stay strictly in browser localStorage and are NEVER sent to Nearstarter servers.
 */
export async function ensureNearKeypair(): Promise<StoredNearKeypair> {
  const existing = getStoredNearKeypair();
  if (existing) {
    if (typeof window !== "undefined") {
      const activeId = (window.localStorage.getItem(NEAR_ACCOUNT_KEY) || "").trim().toLowerCase();
      if (activeId === existing.nearAccountId) {
        return existing;
      }
      // If activeId is missing, sync it to existing keypair
      if (!RE_HEX_64.test(activeId)) {
        window.localStorage.setItem(NEAR_ACCOUNT_KEY, existing.nearAccountId);
        return existing;
      }
    } else {
      return existing;
    }
  }
  return generateAndStoreNearKeypair();
}

export function hasRealNearKeypairForActiveAccount(): boolean {
  if (typeof window === "undefined") return false;
  const kp = getStoredNearKeypair();
  if (!kp) return false;
  const activeId = (window.localStorage.getItem(NEAR_ACCOUNT_KEY) || "").trim().toLowerCase();
  return !activeId || activeId === kp.nearAccountId;
}

export function isKeyBackupExported(accountId?: string): boolean {
  if (typeof window === "undefined") return false;
  const target = (accountId || window.localStorage.getItem(NEAR_ACCOUNT_KEY) || "").trim().toLowerCase();
  if (!target) return false;
  try {
    const raw = window.localStorage.getItem(NEAR_EXPORTED_KEY);
    if (!raw) return false;
    const map = JSON.parse(raw) as Record<string, string>;
    return Boolean(map && map[target]);
  } catch {
    return false;
  }
}

export function markKeyBackupExported(accountId?: string): void {
  if (typeof window === "undefined") return;
  const target = (accountId || window.localStorage.getItem(NEAR_ACCOUNT_KEY) || "").trim().toLowerCase();
  if (!target) return;
  try {
    const raw = window.localStorage.getItem(NEAR_EXPORTED_KEY);
    const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[target] = new Date().toISOString();
    window.localStorage.setItem(NEAR_EXPORTED_KEY, JSON.stringify(map));
  } catch {
    window.localStorage.setItem(NEAR_EXPORTED_KEY, JSON.stringify({ [target]: new Date().toISOString() }));
  }
}

/**
 * Builds a complete Nearstarter Key Backup JSON (includes Ed25519 private key when available).
 */
export function buildNearBackupJson(handle: string): string {
  if (typeof window === "undefined") return "{}";
  const kp = getStoredNearKeypair();
  const activeId = (window.localStorage.getItem(NEAR_ACCOUNT_KEY) || "").trim().toLowerCase();
  const matchesKp = kp && (!activeId || activeId === kp.nearAccountId);

  if (matchesKp && kp) {
    return JSON.stringify(
      {
        app: "nearstarter",
        version: 2,
        warning: "KEEP THIS FILE SAFE. Nearstarter does NOT store your private key on any server.",
        nearAccountId: kp.nearAccountId,
        publicKey: kp.publicKey,
        privateKey: kp.privateKey,
        handle,
        exportedAt: new Date().toISOString(),
      },
      null,
      2
    );
  }

  return JSON.stringify(
    {
      app: "nearstarter",
      version: 1,
      nearAccountId: activeId,
      handle,
      exportedAt: new Date().toISOString(),
    },
    null,
    2
  );
}

/**
 * Triggers a browser download of the user's NEAR key backup JSON file and marks it as exported.
 */
export function downloadNearBackupFile(handle: string): string {
  const json = buildNearBackupJson(handle);
  if (typeof window === "undefined") return json;
  const activeId = (window.localStorage.getItem(NEAR_ACCOUNT_KEY) || "account").slice(0, 10);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `nearstarter-key-${activeId}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  markKeyBackupExported();
  return json;
}

/**
 * Restores a NEAR keypair from:
 * 1) Full Nearstarter v2 backup JSON (with ed25519 privateKey)
 * 2) Raw NEAR `ed25519:<base58>` private key (32-byte seed or 64-byte NEAR keypair)
 * 3) Legacy 64-char hex account ID (view/vote-only; cannot sign claims until upgraded)
 */
export async function importNearKeyBackup(raw: string): Promise<{
  success: boolean;
  accountId?: string;
  handle?: string;
  hasPrivateKey?: boolean;
  error?: string;
}> {
  if (typeof window === "undefined") return { success: false, error: "Window unavailable" };
  const trimmed = raw.trim();
  if (!trimmed) {
    return { success: false, error: "Paste your backup JSON, ed25519:... private key, or 64-char hex account." };
  }

  let privateKeyStr = "";
  let legacyAccountId = "";
  let handle = "";

  if (trimmed.startsWith("ed25519:")) {
    privateKeyStr = trimmed;
  } else if (RE_HEX_64.test(trimmed.toLowerCase())) {
    legacyAccountId = trimmed.toLowerCase();
  } else {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof parsed.privateKey === "string" && parsed.privateKey.trim().startsWith("ed25519:")) {
        privateKeyStr = parsed.privateKey.trim();
      }
      if (typeof parsed.nearAccountId === "string" && RE_HEX_64.test(parsed.nearAccountId.trim().toLowerCase())) {
        legacyAccountId = parsed.nearAccountId.trim().toLowerCase();
      }
      if (typeof parsed.handle === "string") {
        handle = parsed.handle.trim();
      }
    } catch {
      return { success: false, error: "Invalid format: paste a Nearstarter backup JSON, ed25519:... private key, or 64-char hex account." };
    }
  }

  if (privateKeyStr) {
    try {
      const b58 = privateKeyStr.slice("ed25519:".length).trim();
      const decoded = base58Decode(b58);
      let seed: Uint8Array;
      if (decoded.length === 64) {
        seed = decoded.slice(0, 32);
      } else if (decoded.length === 32) {
        seed = decoded;
      } else {
        return { success: false, error: "Invalid Ed25519 private key length." };
      }

      const publicKey = await ed.getPublicKeyAsync(seed);
      const nearAccountId = bytesToHex(publicKey).toLowerCase();
      const combined64 = new Uint8Array(64);
      combined64.set(seed, 0);
      combined64.set(publicKey, 32);

      const kp: StoredNearKeypair = {
        version: 2,
        nearAccountId,
        publicKey: `ed25519:${base58Encode(publicKey)}`,
        privateKey: `ed25519:${base58Encode(combined64)}`,
        seedHex: bytesToHex(seed).toLowerCase(),
        createdAt: new Date().toISOString(),
      };
      window.localStorage.setItem(NEAR_KEYPAIR_KEY, JSON.stringify(kp));
      window.localStorage.setItem(NEAR_ACCOUNT_KEY, nearAccountId);
      const finalHandle = handle || `${nearAccountId.slice(0, 6)}...${nearAccountId.slice(-4)}`;
      window.localStorage.setItem(USER_HANDLE_KEY, finalHandle);
      markKeyBackupExported(nearAccountId);
      return { success: true, accountId: nearAccountId, handle: finalHandle, hasPrivateKey: true };
    } catch {
      return { success: false, error: "Could not decode Ed25519 private key." };
    }
  }

  if (legacyAccountId) {
    window.localStorage.setItem(NEAR_ACCOUNT_KEY, legacyAccountId);
    const finalHandle = handle || `${legacyAccountId.slice(0, 6)}...${legacyAccountId.slice(-4)}`;
    window.localStorage.setItem(USER_HANDLE_KEY, finalHandle);
    return { success: true, accountId: legacyAccountId, handle: finalHandle, hasPrivateKey: false };
  }

  return { success: false, error: "No valid NEAR keypair or account found in input." };
}

/**
 * Signs a claim/create action locally using the browser's Ed25519 private key.
 * The private key NEVER leaves the browser.
 */
export async function signNearAction(action: "claim" | "create"): Promise<{
  userId: string;
  timestamp: string;
  signature: string;
}> {
  const kp = await ensureNearKeypair();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const msg = `nearstarter:${action}:${kp.nearAccountId}:${timestamp}`;
  const msgBytes = new TextEncoder().encode(msg);
  const sigBytes = await ed.signAsync(msgBytes, hexToBytes(kp.seedHex));
  return {
    userId: kp.nearAccountId,
    timestamp,
    signature: bytesToHex(sigBytes),
  };
}
