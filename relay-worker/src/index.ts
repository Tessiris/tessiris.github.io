/**
 * TESSIRIS by Quasar Labs — Zero-Retention Ephemeral Signaling & Blind Ciphertext Relay
 * -------------------------------------------------------------------------------------
 * Privacy Guarantees:
 *   - ZERO database, ZERO SQLite writes, ZERO KV/R2 storage, ZERO message retention.
 *   - One isolated Hibernatable Durable Object per room code (`getByName(roomId)`).
 *   - Routes ONLY opaque E2EE ciphertext envelopes and WebRTC SDP/ICE signaling.
 *   - All ephemeral peer attachment metadata evaporates immediately when a socket closes.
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

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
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
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426, headers: CORS_HEADERS });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    // Hibernatable WebSocket: zero persistent writes, minimal idle billing on Free Tier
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
      if (att && att.userId) {
        peers.push(att);
      }
    }
    const payload = JSON.stringify({ type: "peer_directory", peers });
    for (const sock of sockets) {
      try {
        sock.send(payload);
      } catch {
        // Ignore stale socket during cleanup
      }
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
      const next: PeerAttachment = {
        ...sender,
        status: typeof data.status === "string" ? data.status.slice(0, 16) : sender.status,
        moodMessage: typeof data.moodMessage === "string" ? data.moodMessage.slice(0, 120) : sender.moodMessage,
      };
      ws.serializeAttachment(next);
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
        } catch {
          // Ignore closed peer socket
        }
      }
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // Already closed
    }
    this.broadcastDirectory();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close(1011, "WebSocket error");
    } catch {
      // Already closed
    }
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
          storage: "NONE (RAM-only hibernatable WebSockets)",
          plaintextAccess: false,
        },
        { headers: CORS_HEADERS }
      );
    }

    if (url.pathname === "/ws") {
      const rawRoom = url.searchParams.get("room") || "tessiris-global-lobby";
      const roomId = rawRoom.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "tessiris-global-lobby";
      const stub = env.RELAY_ROOM.getByName(roomId);
      return stub.fetch(request);
    }

    return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
  },
};
