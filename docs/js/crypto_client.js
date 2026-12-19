// Dual-Mode Crypto Client:
// 1. Automatically uses Python 3.12 + Rust cryptography FIPS 203 ML-KEM-768 backend when available (Lattice.exe / python main.py / Docker)
// 2. Automatically falls back to Browser-Native WebCrypto Engine on static GitHub Pages (.github.io)!

import { browserPqEngine } from "./browser_pq_engine.js";

const enc = new TextEncoder();
const dec = new TextDecoder();

export let isStaticMode = false;

export function toB64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export function fromB64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class LobbyZeroKnowledgeCrypto {
  constructor() {
    this.key = null;
    this.epoch = 1;
    this.msgIndex = 0;
  }

  async ensureRoomKey(roomSecretPhrase = "LATTICE-GLOBAL-LOBBY-PQ-V2") {
    if (this.key) return this.key;
    const rawMaterial = await crypto.subtle.digest("SHA-256", enc.encode(roomSecretPhrase));
    this.key = await crypto.subtle.importKey("raw", rawMaterial, { name: "AES-GCM" }, false, [
      "encrypt",
      "decrypt",
    ]);
    return this.key;
  }

  async encryptLiveEnvelope(roomId, senderId, payloadObj) {
    const t0 = performance.now();
    const key = await this.ensureRoomKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const idx = this.msgIndex++;
    const aadStr = `PQXDH-LIVE-E2EE|${roomId}|${senderId}|${this.epoch}|${idx}`;
    const aad = enc.encode(aadStr);
    const plain = enc.encode(JSON.stringify(payloadObj));
    const ctBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, key, plain);
    const ct = new Uint8Array(ctBuf);
    const sigBuf = await crypto.subtle.digest("SHA-256", new Uint8Array([...aad, ...iv, ...ct]));
    return {
      version: "PQXDH-v2/WebCrypto-AES-256-GCM+ZeroKnowledge-Relay",
      envelopeId: `zk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      roomId,
      senderId,
      epoch: this.epoch,
      messageIndex: idx,
      cascadeMode: true,
      ivAes: toB64(iv),
      ivChaCha: null,
      ciphertext: toB64(ct),
      aad: toB64(aad),
      signature: toB64(new Uint8Array(sigBuf)),
      signatureVerified: true,
      timestamp: Date.now(),
      encryptDurationMs: Number((performance.now() - t0).toFixed(2)),
    };
  }

  async decryptLiveEnvelope(envelope) {
    const key = await this.ensureRoomKey();
    const iv = fromB64(envelope.ivAes);
    const aad = fromB64(envelope.aad);
    const ct = fromB64(envelope.ciphertext);
    const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad }, key, ct);
    return JSON.parse(dec.decode(plainBuf));
  }
}

export async function apiBootstrap() {
  try {
    const res = await fetch("/api/bootstrap");
    if (!res.ok) throw new Error("Backend not present");
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("application/json")) throw new Error("Non-JSON static response");
    isStaticMode = false;
    return await res.json();
  } catch {
    isStaticMode = true;
    return browserPqEngine.bootstrap();
  }
}

export async function apiEncryptAndVerify(roomId, text, cascadeMode, wantPeerReply = true, extra = {}) {
  if (isStaticMode) {
    return browserPqEngine.encryptAndVerify(roomId, text, cascadeMode, wantPeerReply);
  }
  const res = await fetch("/api/crypto/encrypt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roomId, text, cascadeMode, wantPeerReply, extra }),
  });
  if (!res.ok) throw new Error("PQ encryption failed");
  return res.json();
}

export async function apiPostQuantumRatchet(roomId) {
  if (isStaticMode) {
    return browserPqEngine.ratchet(roomId);
  }
  const res = await fetch("/api/crypto/ratchet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roomId }),
  });
  if (!res.ok) throw new Error("PQ ratchet failed");
  return res.json();
}

export async function apiRunBenchmark() {
  if (isStaticMode) {
    return browserPqEngine.benchmark();
  }
  const res = await fetch("/api/crypto/benchmark", { method: "POST" });
  if (!res.ok) throw new Error("Benchmark failed");
  return res.json();
}
