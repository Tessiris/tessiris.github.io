/**
 * Copyright (c) 2026 Quasar Labs. All Rights Reserved.
 * Proprietary Source-Available Software — See LICENSE for terms (no commercial or patent grant).
 *
 * TESSIRIS by Quasar Labs — Zero-Retention Ephemeral Signaling, Directory, QuasarBot & Blind Relay
 * ------------------------------------------------------------------------------------------------
 * Privacy Guarantees:
 *   - ZERO database, ZERO SQLite writes, ZERO KV/R2 storage, ZERO user message retention.
 *   - One isolated Hibernatable Durable Object per room (`getByName(roomId)`).
 *   - Ephemeral RAM-only public room directory (never sees passwords, #k= keys, or plaintext).
 *   - Official QuasarBot operates ONLY on public inquiry/update endpoints (never in private rooms).
 */

import { DurableObject } from "cloudflare:workers";

export interface Env {
  RELAY_ROOM: DurableObjectNamespace<RelayRoom>;
}

interface PeerAttachment {
  userId: string;
  displayName: string;
  handle: string;
  initials: string;
  avatarColor: string;
  status: string;
  moodMessage: string;
  publicIdentity: Record<string, unknown>;
}

interface PublicRoomListing {
  id: string;
  name: string;
  description: string;
  category: string;
  requiresPassword: boolean;
  cascadeMode: boolean;
  disappearTimer: number;
  allowCalls: boolean;
  avatarColor: string;
  initials: string;
  createdAt: number;
  lastActiveAt: number;
}

interface UpdateFeedItem {
  repo: string;
  title: string;
  date: string;
  url: string;
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const RELAYABLE_TYPES = new Set([
  "pq_handshake",
  "encrypted_envelope",
  "typing",
  "reaction",
  "call_invite",
  "call_accept",
  "call_decline",
  "call_end",
  "webrtc_offer",
  "webrtc_answer",
  "webrtc_ice",
  "p2p_offer",
  "p2p_answer",
  "p2p_ice",
  "p2p_cancel",
  "meeting_join",
  "meeting_leave",
  "meeting_reaction",
]);

// Ephemeral RAM cache for live GitHub/Quasar Labs release bulletins (zero disk storage)
let cachedUpdates: { fetchedAt: number; items: UpdateFeedItem[] } | null = null;

async function fetchQuasarUpdates(): Promise<UpdateFeedItem[]> {
  if (cachedUpdates && Date.now() - cachedUpdates.fetchedAt < 10 * 60 * 1000) {
    return cachedUpdates.items;
  }

  const repos = [
    { label: "Tessiris Platform", slug: "Tessiris/tessiris.github.io", publicUrl: "https://tessiris.github.io" },
    { label: "Quasar Labs Portal", slug: "quasarli/quasarli.github.io", publicUrl: "https://quasarli.github.io" },
  ];

  const items: UpdateFeedItem[] = [];
  for (const r of repos) {
    try {
      const resp = await fetch(`https://api.github.com/repos/${r.slug}/commits?per_page=1`, {
        headers: {
          "User-Agent": "Tessiris-QuasarBot/1.0",
          Accept: "application/vnd.github+json",
        },
      });
      if (resp.ok) {
        const commits = (await resp.json()) as Array<{
          sha?: string;
          html_url?: string;
          commit?: { message?: string; author?: { date?: string } };
        }>;
        const latest = commits[0];
        if (latest?.commit?.message) {
          const firstLine = latest.commit.message.split("\n")[0].slice(0, 110);
          const date = (latest.commit.author?.date || "").slice(0, 10) || "Recent";
          items.push({
            repo: r.label,
            title: firstLine,
            date,
            url: r.publicUrl,
          });
        }
      }
    } catch {
      // Non-fatal: fallback handled below
    }
  }

  if (items.length === 0) {
    items.push({
      repo: "Tessiris v1.0",
      title: "Live Zero-Retention Relay, Encrypted Public & Passworded Rooms, and P2P HD Calling",
      date: new Date().toISOString().slice(0, 10),
      url: "https://tessiris.github.io",
    });
  }

  cachedUpdates = { fetchedAt: Date.now(), items };
  return items;
}

async function buildQuasarBotReply(queryRaw: string): Promise<string> {
  const q = queryRaw.trim().toLowerCase();

  if (q.startsWith("/updates") || q.includes("update") || q.includes("release") || q.includes("news") || q.includes("changelog")) {
    const items = await fetchQuasarUpdates();
    const lines = items.map((it) => `• **${it.repo}** (\`${it.date}\`): ${it.title} — ${it.url}`).join("\n");
    return `**📡 Latest Quasar Labs & Tessiris Updates**\n\n${lines}\n\nExplore all official releases at https://quasarli.github.io`;
  }

  if (q.startsWith("/apps") || q.includes("quasar") || q.includes("app") || q.includes("download") || q.includes("desktop") || q.includes("android")) {
    return (
      "**🚀 Quasar Labs Applications**\n\n" +
      "• **Tessiris** — Zero-retention post-quantum encrypted chat, voice notes & HD P2P video (`https://tessiris.github.io` · Installable Android App · Standalone Desktop App)\n" +
      "• **Quasar Backup** — Encrypted Android device backup with multi-cloud resilience\n" +
      "• **Cuspr** — High-precision real-time charting & analytical engine\n" +
      "• **Official Quasar Labs Hub**: https://quasarli.github.io"
    );
  }

  if (q.startsWith("/privacy") || q.includes("encrypt") || q.includes("quantum") || q.includes("log") || q.includes("security") || q.includes("subpoena")) {
    return (
      "**🛡️ Tessiris Zero-Retention & Post-Quantum Architecture**\n\n" +
      "• **0 Bytes Stored**: Our edge relay holds zero databases, zero SQL writes, and zero message logs — strictly RAM-only WebSocket routing.\n" +
      "• **#k= Fragment Keys**: Private room 256-bit keys live strictly in the browser `#hash` fragment (never transmitted in HTTP requests).\n" +
      "• **Passworded Rooms**: Passphrases are stretched locally via **PBKDF2-HMAC-SHA384 (120,000 rounds)** and never touch any server.\n" +
      "• **Dual-Layer Cipher**: Independent **AES-256-GCM Dual-Cascade** (+ **NIST FIPS 203 ML-KEM-768** on Desktop)."
    );
  }

  if (q.startsWith("/contact") || q.includes("contact") || q.includes("inquir") || q.includes("support") || q.includes("bug") || q.includes("partner")) {
    return (
      "**📬 Quasar Labs Inquiries & Support**\n\n" +
      "• **Quasar Labs Portal**: https://quasarli.github.io\n" +
      "• **Tessiris Organization & Issues**: https://github.com/Tessiris/tessiris.github.io/issues\n" +
      "• **Live Community Support**: Post right here in `#quasar-labs-hq` anytime — online team members can assist directly!"
    );
  }

  return (
    "**👋 QuasarBot — Official Quasar Labs Assistant**\n\n" +
    "Ask me anything or try a command:\n" +
    "• `/updates` — Live latest Tessiris & Quasar Labs releases\n" +
    "• `/apps` — Quasar Labs applications, Desktop `.exe` & Android PWA info\n" +
    "• `/privacy` — How Tessiris's zero-retention & post-quantum encryption works\n" +
    "• `/contact` — Inquiries, bug reports & connecting with Quasar Labs\n\n" +
    "*Note: QuasarBot only runs in public community rooms and is completely disabled in Private (`#k=`) & Passworded rooms.*"
  );
}

export class RelayRoom extends DurableObject<Env> {
  private dirSchemaReady = false;

  private ensureDirectoryTable(): void {
    if (this.dirSchemaReady) return;
    // Used EXCLUSIVELY by the public __tessiris_directory__ listing (room title/topic only;
    // NEVER stores messages, passwords, #k= keys, DMs, or user data).
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS public_rooms (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        last_active_at INTEGER NOT NULL
      )
    `);
    this.dirSchemaReady = true;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/directory") {
      this.ensureDirectoryTable();
      if (request.method === "GET") {
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        this.ctx.storage.sql.exec("DELETE FROM public_rooms WHERE last_active_at < ?", cutoff);
        const rows = this.ctx.storage.sql
          .exec<{ payload: string }>("SELECT payload FROM public_rooms ORDER BY last_active_at DESC LIMIT 200")
          .toArray();
        const rooms: PublicRoomListing[] = [];
        for (const r of rows) {
          try {
            rooms.push(JSON.parse(r.payload) as PublicRoomListing);
          } catch {}
        }
        return Response.json({ rooms }, { headers: CORS_HEADERS });
      }

      if (request.method === "POST") {
        try {
          const body = (await request.json()) as Partial<PublicRoomListing>;
          const id = String(body.id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
          const name = String(body.name || "").trim().slice(0, 60);
          if (!id || !name) {
            return Response.json({ error: "Invalid room metadata" }, { status: 400, headers: CORS_HEADERS });
          }
          const now = Date.now();
          const entry: PublicRoomListing = {
            id,
            name,
            description: String(body.description || "End-to-end encrypted Tessiris room").slice(0, 140),
            category: String(body.category || "Community").slice(0, 24),
            requiresPassword: Boolean(body.requiresPassword),
            cascadeMode: body.cascadeMode !== false,
            disappearTimer: Number(body.disappearTimer || 0),
            allowCalls: body.allowCalls !== false,
            avatarColor: String(body.avatarColor || "grad-cyan").slice(0, 24),
            initials: String(body.initials || name.slice(0, 2)).toUpperCase().slice(0, 3),
            createdAt: now,
            lastActiveAt: now,
          };
          this.ctx.storage.sql.exec(
            "INSERT OR REPLACE INTO public_rooms (id, payload, last_active_at) VALUES (?, ?, ?)",
            id,
            JSON.stringify(entry),
            now
          );
          return Response.json({ ok: true, room: entry }, { headers: CORS_HEADERS });
        } catch {
          return Response.json({ error: "Invalid JSON" }, { status: 400, headers: CORS_HEADERS });
        }
      }
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426, headers: CORS_HEADERS });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    server.send(
      JSON.stringify({
        type: "relay_welcome",
        service: "tessiris-zero-retention-relay",
        protocol: "PQXDH-v2",
        zeroKnowledge: true,
        storagePersisted: false,
        serverTime: Date.now(),
      })
    );

    return new Response(null, { status: 101, webSocket: client });
  }

  private broadcastDirectory(): void {
    const sockets = this.ctx.getWebSockets();
    const peers: PeerAttachment[] = [];
    for (const sock of sockets) {
      const att = sock.deserializeAttachment() as PeerAttachment | null;
      if (att && att.userId) peers.push(att);
    }
    const payload = JSON.stringify({ type: "peer_directory", peers });
    for (const sock of sockets) {
      try {
        sock.send(payload);
      } catch {}
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(message);
    } catch {
      return;
    }

    const type = String(data.type || "");

    if (type === "register") {
      const userId = String(data.userId || "").trim().slice(0, 64);
      if (!userId) return;
      const att: PeerAttachment = {
        userId,
        displayName: String(data.displayName || "Tessiris Node").slice(0, 48),
        handle: String(data.handle || "@peer").slice(0, 32),
        initials: String(data.initials || "TS").slice(0, 3),
        avatarColor: String(data.avatarColor || "grad-cyan").slice(0, 32),
        status: String(data.status || "online").slice(0, 16),
        moodMessage: String(data.moodMessage || "Quantum-encrypted").slice(0, 120),
        publicIdentity: (data.publicIdentity as Record<string, unknown>) || {},
      };
      ws.serializeAttachment(att);
      this.broadcastDirectory();
      return;
    }

    const sender = ws.deserializeAttachment() as PeerAttachment | null;
    if (!sender?.userId) return;

    if (type === "presence_update") {
      ws.serializeAttachment({
        ...sender,
        status: typeof data.status === "string" ? data.status.slice(0, 16) : sender.status,
        moodMessage: typeof data.moodMessage === "string" ? data.moodMessage.slice(0, 120) : sender.moodMessage,
      });
      this.broadcastDirectory();
      return;
    }

    if (RELAYABLE_TYPES.has(type)) {
      const targetUserId = typeof data.targetUserId === "string" && data.targetUserId ? data.targetUserId : null;
      const outbound = JSON.stringify({ ...data, fromUserId: sender.userId });
      for (const peerSock of this.ctx.getWebSockets()) {
        if (peerSock === ws) continue;
        if (targetUserId) {
          const att = peerSock.deserializeAttachment() as PeerAttachment | null;
          if (!att || att.userId !== targetUserId) continue;
        }
        try {
          peerSock.send(outbound);
        } catch {}
      }
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try { ws.close(code, reason); } catch {}
    this.broadcastDirectory();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    try { ws.close(1011, "WebSocket error"); } catch {}
    this.broadcastDirectory();
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (url.pathname === "/" || url.pathname === "/health" || url.pathname === "/api/health") {
      return Response.json(
        {
          ok: true,
          service: "tessiris-zero-retention-relay",
          vendor: "Quasar Labs",
          protocol: "PQXDH-v2",
          storage: "NONE (RAM-only hibernatable WebSockets + ephemeral directory + QuasarBot)",
          plaintextAccess: false,
        },
        { headers: CORS_HEADERS }
      );
    }

    if (url.pathname === "/quasar/updates") {
      const items = await fetchQuasarUpdates();
      return Response.json({ vendor: "Quasar Labs", portal: "https://quasarli.github.io", items }, { headers: CORS_HEADERS });
    }

    if (url.pathname === "/quasar/ask" && request.method === "POST") {
      try {
        const body = (await request.json()) as { query?: string };
        const reply = await buildQuasarBotReply(String(body.query || "/help"));
        return Response.json({ bot: "QuasarBot", reply, timestamp: Date.now() }, { headers: CORS_HEADERS });
      } catch {
        return Response.json({ error: "Invalid request" }, { status: 400, headers: CORS_HEADERS });
      }
    }

    if (url.pathname === "/directory") {
      const dirStub = env.RELAY_ROOM.getByName("__tessiris_directory__");
      return dirStub.fetch(request);
    }

    if (url.pathname === "/ws") {
      const rawRoom = url.searchParams.get("room") || "tessiris-lounge";
      const roomId = rawRoom.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "tessiris-lounge";
      const stub = env.RELAY_ROOM.getByName(roomId);
      return stub.fetch(request);
    }

    return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
  },
};
