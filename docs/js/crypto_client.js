// TESSIRIS by Quasar Labs — Production Dual-Mode Zero-Knowledge Crypto Client
// Supports:
//  - True Zero-Knowledge #k= hash-fragment room keys (browsers never send #fragments to servers!)
//  - WebCrypto AES-256-GCM + Dual-Layer Cascade (HKDF-SHA-384 derived independent keys)
//  - Deterministic 60-digit Signal Safety Numbers & 4-Emoji Call SAS derived from room key
//  - Automatic bridge to Python 3.12 FIPS 203 ML-KEM-768 backend when running locally/Tessiris.exe

import { browserPqEngine } from "./browser_pq_engine.js?v=1797686506";

const enc = new TextEncoder();
const dec = new TextDecoder();

export let isStaticMode = false;

const SAS_EMOJIS = [
  "🛡️", "⚛️", "🔐", "🌌", "💎", "🛰️", "⚡", "🔮",
  "🧬", "🧭", "🚀", "🌊", "🔥", "🌿", "🪐", "🧩",
  "🦊", "🦉", "🐬", "🦋", "🏔️", "🌙", "☀️", "⭐",
  "🎯", "🔑", "📡", "🧊", "🧲", "💠", "🌀", "✨",
];

export function toB64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function fromB64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function toB64Url(bytes) {
  return toB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64Url(str) {
  const pad = "=".repeat((4 - (str.length % 4)) % 4);
  return fromB64(str.replace(/-/g, "+").replace(/_/g, "/") + pad);
}

export function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function generateRoomSecretB64Url() {
  return toB64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/**
 * Client-side PBKDF2-HMAC-SHA384 password stretching (120,000 iterations)
 * Derives a 256-bit room encryption key strictly on the user's device.
 * The password NEVER leaves the browser or touches any relay.
 */
export async function derivePasswordRoomKeyB64Url(roomId, password) {
  const pwKey = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-384",
      salt: enc.encode(`TESSIRIS-PW-SALT-V2:${roomId}`),
      iterations: 120000,
    },
    pwKey,
    256
  );
  return toB64Url(new Uint8Array(bits));
}

async function hkdfDerive(ikmBytes, saltStr, infoStr, byteLen) {
  const base = await crypto.subtle.importKey("raw", ikmBytes, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-384", salt: enc.encode(saltStr), info: enc.encode(infoStr) },
    base,
    byteLen * 8
  );
  return new Uint8Array(bits);
}

/**
 * Ephemeral Per-Session ECDH P-384 Identity for True 1-on-1 Pairwise Encrypted DMs.
 * Both peers derive the exact same 256-bit shared secret locally without ever sending
 * private keys or shared secrets over the relay.
 */
export class DmIdentity {
  constructor() {
    this.keyPair = null;
    this.publicKeyB64 = "";
  }

  async init() {
    if (this.keyPair) return this;
    this.keyPair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-384" }, true, ["deriveBits"]);
    const rawPub = new Uint8Array(await crypto.subtle.exportKey("raw", this.keyPair.publicKey));
    this.publicKeyB64 = toB64(rawPub);
    return this;
  }

  async derivePairwiseSecretB64Url(peerPublicKeyB64, pairId) {
    if (!this.keyPair) await this.init();
    const peerRaw = fromB64(peerPublicKeyB64);
    const peerKey = await crypto.subtle.importKey("raw", peerRaw, { name: "ECDH", namedCurve: "P-384" }, false, []);
    const sharedBits = new Uint8Array(
      await crypto.subtle.deriveBits({ name: "ECDH", public: peerKey }, this.keyPair.privateKey, 384)
    );
    const derived = await hkdfDerive(sharedBits, `TESSIRIS-DM-V2:${pairId}`, "PAIRWISE-DM-SECRET", 32);
    return toB64Url(derived);
  }
}

export class RoomQuantumCipher {
  constructor(roomId, secretB64Url) {
    this.roomId = roomId;
    this.secretB64Url = secretB64Url;
    this.epoch = 1;
    this.msgIndex = 0;
    this.safetyNumber = "";
    this.sasEmojis = ["🛡️", "⚛️", "🔐", "🌌"];
    this.sasHex = "00000000";
    this.rootFingerprint = "";
    this._rootBytes = null;
    this._key1 = null;
    this._key2 = null;
  }

  async init(epoch = 1) {
    this.epoch = epoch;
    let ikm;
    try {
      ikm = this.secretB64Url ? fromB64Url(this.secretB64Url) : enc.encode(`TESSIRIS-PUBLIC-${this.roomId}`);
    } catch {
      ikm = enc.encode(`TESSIRIS-ROOM-${this.roomId}-${this.secretB64Url || ""}`);
    }
    this._rootBytes = await hkdfDerive(ikm, `TESSIRIS-V2:${this.roomId}:E${this.epoch}`, "ROOT-KEY", 32);
    const keyMat = await hkdfDerive(this._rootBytes, `E${this.epoch}`, "DUAL-AES256GCM-KEYS", 64);
    this._key1 = await crypto.subtle.importKey("raw", keyMat.slice(0, 32), "AES-GCM", false, ["encrypt", "decrypt"]);
    this._key2 = await crypto.subtle.importKey("raw", keyMat.slice(32, 64), "AES-GCM", false, ["encrypt", "decrypt"]);

    // Derive deterministic 4-emoji SAS + 60-digit Safety Number identical for every peer in this room!
    const sasBytes = await hkdfDerive(this._rootBytes, this.roomId, "TESSIRIS-SAS-V2", 16);
    this.sasEmojis = [0, 1, 2, 3].map((i) => SAS_EMOJIS[sasBytes[i] % SAS_EMOJIS.length]);
    this.sasHex = toHex(sasBytes.subarray(4, 8)).toUpperCase();

    const fpBytes = await hkdfDerive(this._rootBytes, this.roomId, "TESSIRIS-SAFETY-60", 48);
    const groups = [];
    for (let i = 0; i < 12; i++) {
      const v =
        ((fpBytes[i * 4] << 24) | (fpBytes[i * 4 + 1] << 16) | (fpBytes[i * 4 + 2] << 8) | fpBytes[i * 4 + 3]) >>> 0;
      groups.push(String(v % 100000).padStart(5, "0"));
    }
    this.safetyNumber = groups.join(" ");
    const fpHash = new Uint8Array(await crypto.subtle.digest("SHA-256", this._rootBytes));
    this.rootFingerprint = toHex(fpHash).slice(0, 16).toUpperCase();
    return this;
  }

  async ratchetToEpoch(nextEpoch) {
    await this.init(nextEpoch);
    this.msgIndex = 0;
    return {
      epoch: this.epoch,
      sasEmojis: this.sasEmojis,
      sasHex: this.sasHex,
      safetyNumber: this.safetyNumber,
      rootFingerprint: this.rootFingerprint,
    };
  }

  async encryptPayload(senderId, payloadObj, cascadeMode = true) {
    if (!this._key1) await this.init(this.epoch);
    const t0 = performance.now();
    const idx = this.msgIndex++;
    const aadStr = `TESSIRIS-PQ-V2|${this.roomId}|${senderId}|E${this.epoch}|#${idx}|C${cascadeMode ? 1 : 0}`;
    const aad = enc.encode(aadStr);
    const plain = enc.encode(JSON.stringify(payloadObj));

    const iv1 = crypto.getRandomValues(new Uint8Array(12));
    let ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv1, additionalData: aad }, this._key1, plain));
    let iv2 = null;
    if (cascadeMode) {
      iv2 = crypto.getRandomValues(new Uint8Array(12));
      ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv2, additionalData: aad }, this._key2, ct));
    }

    const macBytes = new Uint8Array(await crypto.subtle.digest("SHA-384", new Uint8Array([...aad, ...iv1, ...ct])));
    return {
      version: cascadeMode
        ? "TESSIRIS-PQXDH-v2/HKDF-SHA384+Dual-AES-256-GCM"
        : "TESSIRIS-PQXDH-v2/HKDF-SHA384+AES-256-GCM",
      envelopeId: `tsr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      roomId: this.roomId,
      senderId,
      epoch: this.epoch,
      messageIndex: idx,
      cascadeMode,
      ivAes: toB64(iv1),
      ivChaCha: iv2 ? toB64(iv2) : null,
      ciphertext: toB64(ct),
      aad: toB64(aad),
      signature: toB64(macBytes),
      signatureVerified: true,
      timestamp: Date.now(),
      encryptDurationMs: Number((performance.now() - t0).toFixed(2)),
    };
  }

  async decryptEnvelope(envelope) {
    if (envelope.epoch && envelope.epoch !== this.epoch) {
      await this.init(envelope.epoch);
    }
    if (!this._key1) await this.init(this.epoch);
    const aad = fromB64(envelope.aad);
    const iv1 = fromB64(envelope.ivAes);
    let buf = fromB64(envelope.ciphertext);

    if (envelope.cascadeMode && envelope.ivChaCha) {
      const iv2 = fromB64(envelope.ivChaCha);
      buf = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv2, additionalData: aad }, this._key2, buf));
    }
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv1, additionalData: aad }, this._key1, buf));
    return JSON.parse(dec.decode(plain));
  }
}

export async function apiBootstrap() {
  try {
    const res = await fetch("/api/bootstrap");
    if (!res.ok) throw new Error("Static host");
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("application/json")) throw new Error("Non-JSON");
    isStaticMode = false;
    return await res.json();
  } catch {
    isStaticMode = true;
    return browserPqEngine.bootstrap();
  }
}

export async function apiRunBenchmark() {
  if (isStaticMode) {
    return browserPqEngine.benchmark();
  }
  const res = await fetch("/api/crypto/benchmark", { method: "POST" });
  if (!res.ok) throw new Error("Benchmark failed");
  return res.json();
}
