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

// ---- Encrypted key vault -------------------------------------------------
// The secret key is never persisted in plaintext. localStorage only holds an AES-GCM
// ciphertext; the AES key is a NON-EXTRACTABLE CryptoKey kept in IndexedDB, so page
// scripts/extensions that read storage cannot obtain usable key bytes.
const NEAR_VAULT_KEY = "nearstarter_near_vault_v3";
const VAULT_DB = "nearstarter_vault";
const VAULT_STORE = "keys";
const VAULT_KEY_ID = "device-aes-v1";

let memKeypair: StoredNearKeypair | null = null;
let vaultReady: Promise<void> | null = null;

function b64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
function unb64(str: string): Uint8Array<ArrayBuffer> {
  const bin = atob(str);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(VAULT_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(VAULT_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getDeviceKey(create: boolean): Promise<CryptoKey | null> {
  const db = await openVaultDb();
  const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
    const r = db.transaction(VAULT_STORE, "readonly").objectStore(VAULT_STORE).get(VAULT_KEY_ID);
    r.onsuccess = () => resolve(r.result as CryptoKey | undefined);
    r.onerror = () => reject(r.error);
  });
  if (existing) return existing;
  if (!create) return null;
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(VAULT_STORE, "readwrite");
    tx.objectStore(VAULT_STORE).put(key, VAULT_KEY_ID);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return key;
}

async function persistKeypair(kp: StoredNearKeypair): Promise<void> {
  const key = await getDeviceKey(true);
  if (!key) throw new Error("Vault key unavailable");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify({ seedHex: kp.seedHex, createdAt: kp.createdAt }));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  plain.fill(0);
  window.localStorage.setItem(
    NEAR_VAULT_KEY,
    JSON.stringify({ v: 3, iv: b64(iv), ct: b64(ct), nearAccountId: kp.nearAccountId, publicKey: kp.publicKey })
  );
}

async function buildKeypairFromSeed(seed: Uint8Array, createdAt: string): Promise<StoredNearKeypair> {
  const publicKey = await ed.getPublicKeyAsync(seed);
  const combined64 = new Uint8Array(64);
  combined64.set(seed, 0);
  combined64.set(publicKey, 32);
  return {
    version: 2,
    nearAccountId: bytesToHex(publicKey).toLowerCase(),
    publicKey: `ed25519:${base58Encode(publicKey)}`,
    privateKey: `ed25519:${base58Encode(combined64)}`,
    seedHex: bytesToHex(seed).toLowerCase(),
    createdAt,
  };
}

function readLegacyPlaintext(): StoredNearKeypair | null {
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

/**
 * Loads the encrypted key into memory and migrates any legacy plaintext key
 * (encrypts it, verifies, then deletes the plaintext copy). Safe to call repeatedly.
 */
export function initKeyVault(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (vaultReady) return vaultReady;
  vaultReady = (async () => {
    try {
      const legacy = readLegacyPlaintext();
      if (legacy) {
        memKeypair = legacy;
        await persistKeypair(legacy);
        window.localStorage.removeItem(NEAR_KEYPAIR_KEY);
        return;
      }
      window.localStorage.removeItem(NEAR_KEYPAIR_KEY);
      const raw = window.localStorage.getItem(NEAR_VAULT_KEY);
      if (!raw || memKeypair) return;
      const blob = JSON.parse(raw) as { iv: string; ct: string; nearAccountId: string };
      const key = await getDeviceKey(false);
      if (!key) return;
      const plain = new Uint8Array(
        await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(blob.iv) }, key, unb64(blob.ct))
      );
      const data = JSON.parse(new TextDecoder().decode(plain)) as { seedHex: string; createdAt: string };
      plain.fill(0);
      if (!RE_HEX_64.test(data.seedHex)) return;
      const kp = await buildKeypairFromSeed(hexToBytes(data.seedHex), data.createdAt);
      if (kp.nearAccountId === blob.nearAccountId) memKeypair = kp;
    } catch {
      // vault unreadable (e.g. IndexedDB cleared): key must be re-imported from backup
    }
  })();
  return vaultReady;
}

if (typeof window !== "undefined") {
  // Synchronously adopt a legacy plaintext key so identity does not churn before async migration.
  const legacy = readLegacyPlaintext();
  if (legacy) memKeypair = legacy;
  void initKeyVault();
}

export function getStoredNearKeypair(): StoredNearKeypair | null {
  return memKeypair;
}

export async function generateAndStoreNearKeypair(): Promise<StoredNearKeypair> {
  const { secretKey } = await ed.keygenAsync();
  const kp = await buildKeypairFromSeed(secretKey, new Date().toISOString());
  const nearAccountId = kp.nearAccountId;
  memKeypair = kp;

  if (typeof window !== "undefined") {
    await persistKeypair(kp);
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
 * Private keys stay in the browser (AES-GCM encrypted at rest) and are NEVER sent to Nearstarter servers.
 */
export async function ensureNearKeypair(): Promise<StoredNearKeypair> {
  await initKeyVault();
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

async function deriveBackupKey(pass: string, salt: Uint8Array<ArrayBuffer>, usage: KeyUsage): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    [usage]
  );
}

/** Builds a passphrase-encrypted backup (PBKDF2-SHA256 600k + AES-GCM). */
export async function buildEncryptedBackupJson(handle: string, passphrase: string): Promise<string> {
  if (passphrase.length < 8) throw new Error("Passphrase must be at least 8 characters.");
  const inner = buildNearBackupJson(handle);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveBackupKey(passphrase, salt, "encrypt");
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(inner)));
  const kp = getStoredNearKeypair();
  return JSON.stringify(
    {
      app: "nearstarter",
      version: 3,
      encrypted: true,
      kdf: "PBKDF2-SHA256",
      iterations: 600000,
      nearAccountId: kp?.nearAccountId,
      publicKey: kp?.publicKey,
      salt: b64(salt),
      iv: b64(iv),
      ct: b64(ct),
    },
    null,
    2
  );
}

async function decryptBackupJson(parsed: Record<string, unknown>, passphrase: string): Promise<string> {
  const key = await deriveBackupKey(passphrase, unb64(String(parsed.salt)), "decrypt");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(String(parsed.iv)) }, key, unb64(String(parsed.ct)));
  return new TextDecoder().decode(plain);
}

function triggerDownload(json: string, name: string) {
  try {
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    // Some mobile in-app browsers restrict programmatic blob downloads.
  }
}

/**
 * Downloads a PASSPHRASE-ENCRYPTED key backup and marks it exported.
 */
export async function downloadNearBackupFile(handle: string, passphrase: string): Promise<void> {
  if (typeof window === "undefined") return;
  const json = await buildEncryptedBackupJson(handle, passphrase);
  const activeId = (window.localStorage.getItem(NEAR_ACCOUNT_KEY) || "account").slice(0, 10);
  markKeyBackupExported();
  triggerDownload(json, `nearstarter-key-${activeId}.enc.json`);
}

/**
 * Explicit, user-confirmed export of the RAW plaintext key (for NEAR wallets). Download only, never clipboard.
 */
export function downloadRawKeyFile(handle: string): void {
  if (typeof window === "undefined") return;
  const activeId = (window.localStorage.getItem(NEAR_ACCOUNT_KEY) || "account").slice(0, 10);
  markKeyBackupExported();
  triggerDownload(buildNearBackupJson(handle), `nearstarter-key-${activeId}.RAW-SECRET.json`);
}

/**
 * Restores a NEAR keypair from:
 * 1) Full Nearstarter v2 backup JSON (with ed25519 privateKey)
 * 2) Raw NEAR `ed25519:<base58>` private key (32-byte seed or 64-byte NEAR keypair)
 * 3) Legacy 64-char hex account ID (view/vote-only; cannot sign claims until upgraded)
 */
export async function importNearKeyBackup(raw: string, passphrase?: string): Promise<{
  success: boolean;
  accountId?: string;
  handle?: string;
  hasPrivateKey?: boolean;
  error?: string;
}> {
  if (typeof window === "undefined") return { success: false, error: "Window unavailable" };
  await initKeyVault();
  let trimmed = raw.trim();
  try {
    const maybe = JSON.parse(trimmed) as Record<string, unknown>;
    if (maybe && maybe.encrypted === true) {
      if (!passphrase) return { success: false, error: "PASSPHRASE_REQUIRED" };
      try {
        trimmed = (await decryptBackupJson(maybe, passphrase)).trim();
      } catch {
        return { success: false, error: "Wrong passphrase or corrupted backup." };
      }
    }
  } catch {
    // not JSON; handled below
  }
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

      const kp = await buildKeypairFromSeed(seed, new Date().toISOString());
      const nearAccountId = kp.nearAccountId;
      memKeypair = kp;
      await persistKeypair(kp);
      window.localStorage.removeItem(NEAR_KEYPAIR_KEY);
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
 * Signs a claim/create/token action locally using the browser's Ed25519 private key.
 * The private key NEVER leaves the browser.
 */
export async function signNearAction(action: "claim" | "create" | "token"): Promise<{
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

/**
 * Signs a 32-byte NEAR mainnet transaction SHA-256 hash using the browser's encrypted Ed25519 keypair.
 * The private key NEVER leaves the browser.
 */
export async function signNearTxHash(txHash: Uint8Array): Promise<{
  accountId: string;
  publicKeyBytes: Uint8Array;
  publicKeyStr: string;
  signature: Uint8Array;
}> {
  const kp = await ensureNearKeypair();
  const publicKeyBytes = hexToBytes(kp.nearAccountId);
  const signature = await ed.signAsync(txHash, hexToBytes(kp.seedHex));
  return {
    accountId: kp.nearAccountId,
    publicKeyBytes,
    publicKeyStr: kp.publicKey,
    signature,
  };
}

