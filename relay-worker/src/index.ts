/**
 * TESSIRIS by Quasar Labs — Zero-Retention Ephemeral Signaling, Directory & Blind Ciphertext Relay
 * ------------------------------------------------------------------------------------------------
 * Privacy Guarantees:
 *   - ZERO database, ZERO SQLite writes, ZERO KV/R2 storage, ZERO message retention.
 *   - One isolated Hibernatable Durable Object per room (`getByName(roomId)`).
 *   - Ephemeral RAM-only public room directory (lists only room title/topic/access-type;
 *     never sees passwords, encryption keys, or plaintext messages).
 *   - All ephemeral peer metadata evaporates immediately when a socket closes.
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
  "meeting_join",
  "meeting_leave",
  "meeting_reaction",
]);

export class RelayRoom extends DurableObject<Env> {
  // Strictly in-memory directory cache (used only by the __tessiris_directory__ instance; never persisted)
  private ephemeralDirectory = new Map<string, PublicRoomListing>();

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Ephemeral public/passworded room directory endpoints (zero disk writes)
    if (url.pathname === "/directory") {
      if (request.method === "GET") {
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        for (const [k, v] of this.ephemeralDirectory.entries()) {
          if (v.lastActiveAt < cutoff) this.ephemeralDirectory.delete(k);
        }
        return Response.json(
          { rooms: Array.from(this.ephemeralDirectory.values()) },
          { headers: CORS_HEADERS }
        );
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
            createdAt: this.ephemeralDirectory.get(id)?.createdAt || now,
            lastActiveAt: now,
          };
          // Cap RAM directory size cleanly
          if (this.ephemeralDirectory.size > 200) {
            const oldestKey = this.ephemeralDirectory.keys().next().value;
            if (oldestKey) this.ephemeralDirectory.delete(oldestKey);
          }
          this.ephemeralDirectory.set(id, entry);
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
          storage: "NONE (RAM-only hibernatable WebSockets + ephemeral directory)",
          plaintextAccess: false,
        },
        { headers: CORS_HEADERS }
      );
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
