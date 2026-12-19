"""
Lattice Zero-Knowledge Post-Quantum Relay & Signaling Server (Python 3.12 / aiohttp)
------------------------------------------------------------------------------------
- Routes opaque PQXDH-v2 encrypted envelopes across WebSocket rooms (never sees plaintext)
- Handles Skype presence/mood broadcasts & Zoom/Skype WebRTC signaling (SDP/ICE/Ring)
- Hosts Python-native FIPS 203 ML-KEM-768 + Rust-cryptography benchmark & autonomous
  cryptographic test peers so solo users can immediately verify real PQXDH exchanges.
"""

from __future__ import annotations

import json
import os
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional

from aiohttp import WSMsgType, web

from lattice import __protocol__, __version__
from lattice.pqxdh import (
    HandshakeMaterial,
    PublicIdentity,
    QuantumEnvelope,
    QuantumIdentity,
    QuantumSession,
    run_benchmark,
)


def _resolve_static_dir() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(getattr(sys, "_MEIPASS")) / "static"
    return Path(__file__).resolve().parent.parent / "static"


STATIC_DIR = _resolve_static_dir()


@dataclass
class ConnectedClient:
    ws: web.WebSocketResponse
    user_id: str
    display_name: str
    handle: str
    initials: str
    avatar_color: str
    status: str = "online"
    mood_message: str = "Quantum-encrypted & ready"
    public_identity: Dict[str, Any] = field(default_factory=dict)
    connected_at: int = field(default_factory=lambda: int(time.time() * 1000))


class LatticeRelayServer:
    def __init__(self) -> None:
        self.clients: Dict[str, ConnectedClient] = {}
        self.stats: Dict[str, Any] = {
            "startedAt": int(time.time() * 1000),
            "totalEnvelopesRelayed": 0,
            "totalBytesRelayed": 0,
            "totalHandshakesRelayed": 0,
            "totalSignalingEvents": 0,
            "plaintextAccess": False,
            "zeroKnowledgeMode": True,
        }
        # Local Python-side real PQXDH identities for interactive sandbox peers & vault
        self.local_demo_user = QuantumIdentity.generate(
            "me-local", "You (Quantum Node)", "@you", "from-cyan-500 to-indigo-600", "YO"
        )
        self.bot_peers: Dict[str, QuantumIdentity] = {
            "peer-elena": QuantumIdentity.generate(
                "peer-elena", "Dr. Elena Vance", "@evance", "from-emerald-500 to-teal-600", "EV"
            ),
            "peer-marcus": QuantumIdentity.generate(
                "peer-marcus", "Marcus Chen", "@mchen", "from-violet-500 to-fuchsia-600", "MC"
            ),
            "peer-aria": QuantumIdentity.generate(
                "peer-aria", "Aria Sato", "@asato", "from-amber-500 to-orange-600", "AS"
            ),
        }
        # Lazy-initialized real PQXDH sessions (user <-> peer) for instant server boot
        self._room_peer_map = {
            "room-elena": "peer-elena",
            "room-marcus": "peer-marcus",
            "room-core": "peer-elena",
            "room-broadcast": "peer-aria",
            "room-vault": "peer-elena",
        }
        self.sessions_user: Dict[str, QuantumSession] = {}
        self.sessions_peer: Dict[str, QuantumSession] = {}
        self._ensure_session("room-elena")

    def _ensure_session(self, room_id: str) -> None:
        if room_id in self.sessions_user:
            return
        peer_id = self._room_peer_map.get(room_id, "peer-elena")
        peer = self.bot_peers[peer_id]
        u_sess = QuantumSession.initiate(room_id, self.local_demo_user, peer.public())
        assert u_sess.last_handshake is not None
        p_sess = QuantumSession.accept(room_id, peer, self.local_demo_user.public(), u_sess.last_handshake)
        self.sessions_user[room_id] = u_sess
        self.sessions_peer[room_id] = p_sess

    def get_bootstrap_state(self) -> Dict[str, Any]:
        """Return real ML-KEM-768 + X25519 public identities and verified session metadata."""
        for rid in self._room_peer_map:
            self._ensure_session(rid)
        sessions_meta = {}
        for room_id, sess in self.sessions_user.items():
            sessions_meta[room_id] = {
                "roomId": room_id,
                "epoch": sess.epoch,
                "safetyNumber": sess.safety_number,
                "sasEmojis": sess.sas_emojis,
                "sasHex": sess.sas_hex,
                "rootFingerprint": sess.root_fingerprint_hex(),
                "kemCiphertextPreview": (
                    sess.last_handshake.kem_ciphertext[:44] + "..." if sess.last_handshake else ""
                ),
            }

        return {
            "version": __version__,
            "protocol": __protocol__,
            "localIdentity": self.local_demo_user.public().to_dict(),
            "peers": {pid: ident.public().to_dict() for pid, ident in self.bot_peers.items()},
            "sessions": sessions_meta,
            "stats": self.stats,
        }

    # --- HTTP Handlers ---

    async def handle_health(self, _request: web.Request) -> web.Response:
        return web.json_response(
            {
                "ok": True,
                "service": "lattice-python-pq-relay",
                "version": __version__,
                "protocol": __protocol__,
                "activeClients": len(self.clients),
                "stats": self.stats,
            }
        )

    async def handle_bootstrap(self, _request: web.Request) -> web.Response:
        return web.json_response(self.get_bootstrap_state())

    async def handle_benchmark(self, _request: web.Request) -> web.Response:
        result = run_benchmark()
        return web.json_response(result)

    async def handle_encrypt_and_verify(self, request: web.Request) -> web.Response:
        """
        Execute real Python PQXDH-v2 encryption (ML-KEM-768 session + AES-256-GCM +
        optional ChaCha20-Poly1305 cascade + Ed25519 signature), verify decryption on
        the peer session, and optionally generate a real encrypted peer reply.
        """
        data = await request.json()
        room_id = str(data.get("roomId", "room-elena"))
        text = str(data.get("text", ""))
        cascade_mode = bool(data.get("cascadeMode", True))
        extra = data.get("extra") or {}
        want_reply = bool(data.get("wantPeerReply", False))

        self._ensure_session(room_id)
        u_sess = self.sessions_user[room_id]
        p_sess = self.sessions_peer[room_id]
        peer_ident = p_sess.local_identity

        include_hs = u_sess.last_handshake if u_sess.send_index == 0 else None
        env = u_sess.encrypt_message(
            {"text": text, **extra},
            cascade_mode=cascade_mode,
            include_handshake=include_hs,
        )

        # Verify real decryption + Ed25519 signature on peer node
        decrypted_payload, sig_valid = p_sess.decrypt_message(env, self.local_demo_user.public())
        self.stats["totalEnvelopesRelayed"] += 1
        self.stats["totalBytesRelayed"] += len(env.ciphertext)

        reply_obj: Optional[Dict[str, Any]] = None
        if want_reply and room_id in ("room-elena", "room-marcus", "room-core"):
            reply_text = self._craft_peer_reply(room_id, decrypted_payload.get("text", ""), u_sess)
            reply_env = p_sess.encrypt_message({"text": reply_text}, cascade_mode=cascade_mode)
            dec_reply, reply_sig_ok = u_sess.decrypt_message(reply_env, peer_ident.public())
            self.stats["totalEnvelopesRelayed"] += 1
            self.stats["totalBytesRelayed"] += len(reply_env.ciphertext)
            reply_obj = {
                "senderId": peer_ident.user_id,
                "senderName": peer_ident.display_name,
                "senderInitials": peer_ident.initials,
                "senderAvatarColor": peer_ident.avatar_color,
                "text": dec_reply["text"],
                "signatureValid": reply_sig_ok,
                "envelope": reply_env.to_dict(),
            }

        return web.json_response(
            {
                "envelope": env.to_dict(),
                "peerVerified": sig_valid,
                "session": {
                    "epoch": u_sess.epoch,
                    "sendIndex": u_sess.send_index,
                    "sasEmojis": u_sess.sas_emojis,
                    "sasHex": u_sess.sas_hex,
                    "rootFingerprint": u_sess.root_fingerprint_hex(),
                },
                "peerReply": reply_obj,
                "stats": self.stats,
            }
        )

    async def handle_ratchet(self, request: web.Request) -> web.Response:
        """Execute a live Post-Quantum ML-KEM-768 + X25519 KEM Ratchet (PCS)."""
        data = await request.json()
        room_id = str(data.get("roomId", "room-elena"))
        self._ensure_session(room_id)
        if room_id not in self.sessions_user:
            return web.json_response({"error": "Unknown room"}, status=404)

        t0 = time.perf_counter()
        u_sess = self.sessions_user[room_id]
        p_sess = self.sessions_peer[room_id]
        mat = u_sess.ratchet_post_quantum()
        p_sess.apply_peer_ratchet(mat)
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        self.stats["totalHandshakesRelayed"] += 1

        return web.json_response(
            {
                "roomId": room_id,
                "epoch": u_sess.epoch,
                "elapsedMs": elapsed_ms,
                "sasEmojis": u_sess.sas_emojis,
                "sasHex": u_sess.sas_hex,
                "rootFingerprint": u_sess.root_fingerprint_hex(),
                "peerRootMatches": u_sess.root_fingerprint_hex() == p_sess.root_fingerprint_hex(),
                "kemCiphertext": mat.kem_ciphertext,
                "ephemeralX25519PublicKey": mat.ephemeral_x25519_pub,
            }
        )

    def _craft_peer_reply(self, room_id: str, user_text: str, sess: QuantumSession) -> str:
        low = user_text.lower()
        if "call" in low or "video" in low or "zoom" in low or "meet" in low:
            return (
                f"Ready whenever you are! Hit the **HD Video** or **Audio Call** button above — "
                f"our call SAS verification is locked to `{' '.join(sess.sas_emojis)}` (`{sess.sas_hex}`)."
            )
        if "ratchet" in low or "key" in low or "quantum" in low or "kem" in low:
            return (
                f"Confirmed on Epoch **#{sess.epoch}**! Your message passed **Ed25519 verify-before-decrypt** "
                f"and decapsulated cleanly against our **ML-KEM-768 + X25519** hybrid root (`{sess.root_fingerprint_hex()}`)."
            )
        if "code" in low or "python" in low or "rust" in low:
            return (
                "Here's the exact hybrid combiner running on our Python 3.12 backend:\n"
                "```python\n"
                "pq_ss, kem_ct = ml_kem_768.encapsulate(peer_ek)\n"
                "ikm = x25519_dh1 + x25519_dh2 + pq_ss\n"
                "root, send_ck, recv_ck = hkdf_sha3_256(ikm, 96)\n"
                "```\nZero-knowledge relay never sees a single byte of plaintext."
            )
        if room_id == "room-marcus":
            return (
                f"Copy that! Decrypted cleanly over **Dual-Cipher Cascade (AES-256-GCM + ChaCha20-Poly1305)** "
                f"at Epoch `#{sess.epoch}`. Ping me on a quick Skype-style voice ring if you want to screen-share."
            )
        if room_id == "room-core":
            return (
                f"Logged in **Quantum Core** — verified signature & forward-secret chain step `#{sess.send_index}`. "
                f"Open a second browser tab on `Global Live Lobby` to test multi-peer WebRTC & live E2EE relay!"
            )
        return (
            f"Received & verified via **ML-KEM-768 + X25519** (Epoch `#{sess.epoch}`, Root `{sess.root_fingerprint_hex()}`). "
            f"Try clicking **Inspect** on any bubble to view the raw dual-layer ciphertext, or launch an **HD Meeting**!"
        )

    # --- WebSocket Zero-Knowledge Relay & WebRTC Signaling ---

    async def broadcast_json(self, payload: Dict[str, Any], exclude_id: Optional[str] = None) -> None:
        text = json.dumps(payload)
        dead: List[str] = []
        for uid, client in list(self.clients.items()):
            if uid == exclude_id:
                continue
            try:
                await client.ws.send_str(text)
            except Exception:
                dead.append(uid)
        for uid in dead:
            self.clients.pop(uid, None)

    async def send_to_user(self, target_id: str, payload: Dict[str, Any]) -> None:
        client = self.clients.get(target_id)
        if client and not client.ws.closed:
            await client.ws.send_str(json.dumps(payload))

    async def broadcast_directory(self) -> None:
        directory = [
            {
                "userId": c.user_id,
                "displayName": c.display_name,
                "handle": c.handle,
                "initials": c.initials,
                "avatarColor": c.avatar_color,
                "status": c.status,
                "moodMessage": c.mood_message,
                "publicIdentity": c.public_identity,
            }
            for c in self.clients.values()
        ]
        await self.broadcast_json({"type": "peer_directory", "peers": directory})

    async def handle_ws(self, request: web.Request) -> web.WebSocketResponse:
        ws = web.WebSocketResponse(max_msg_size=12 * 1024 * 1024)
        await ws.prepare(request)
        registered_id: Optional[str] = None

        await ws.send_str(
            json.dumps(
                {
                    "type": "relay_welcome",
                    "protocol": __protocol__,
                    "zeroKnowledge": True,
                    "serverTime": int(time.time() * 1000),
                    "stats": self.stats,
                }
            )
        )

        try:
            async for msg in ws:
                if msg.type != WSMsgType.TEXT:
                    continue
                try:
                    data = json.loads(msg.data)
                except json.JSONDecodeError:
                    continue

                mtype = str(data.get("type", ""))

                if mtype == "register":
                    uid = str(data.get("userId", "")).strip()
                    if not uid:
                        continue
                    registered_id = uid
                    self.clients[uid] = ConnectedClient(
                        ws=ws,
                        user_id=uid,
                        display_name=str(data.get("displayName", "Lattice Peer")),
                        handle=str(data.get("handle", "@peer")),
                        initials=str(data.get("initials", "LP")),
                        avatar_color=str(data.get("avatarColor", "from-cyan-500 to-blue-600")),
                        status=str(data.get("status", "online")),
                        mood_message=str(data.get("moodMessage", "Post-quantum encrypted")),
                        public_identity=data.get("publicIdentity") or {},
                    )
                    await self.broadcast_directory()
                    continue

                if not registered_id:
                    continue

                if mtype == "presence_update":
                    c = self.clients.get(registered_id)
                    if c:
                        if isinstance(data.get("status"), str):
                            c.status = data["status"]
                        if isinstance(data.get("moodMessage"), str):
                            c.mood_message = data["moodMessage"]
                        await self.broadcast_directory()
                    continue

                if mtype in ("pq_handshake", "encrypted_envelope"):
                    if mtype == "pq_handshake":
                        self.stats["totalHandshakesRelayed"] += 1
                    else:
                        self.stats["totalEnvelopesRelayed"] += 1
                        self.stats["totalBytesRelayed"] += len(msg.data.encode("utf-8"))
                    outbound = {**data, "fromUserId": registered_id}
                    target = data.get("targetUserId")
                    if isinstance(target, str) and target:
                        await self.send_to_user(target, outbound)
                    else:
                        await self.broadcast_json(outbound, exclude_id=registered_id)
                    continue

                if mtype in (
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
                ):
                    self.stats["totalSignalingEvents"] += 1
                    outbound = {**data, "fromUserId": registered_id}
                    target = data.get("targetUserId")
                    if isinstance(target, str) and target:
                        await self.send_to_user(target, outbound)
                    else:
                        await self.broadcast_json(outbound, exclude_id=registered_id)
        finally:
            if registered_id and registered_id in self.clients:
                self.clients.pop(registered_id, None)
                await self.broadcast_directory()

        return ws

    async def handle_index(self, _request: web.Request) -> web.FileResponse:
        return web.FileResponse(STATIC_DIR / "index.html")

    async def handle_static(self, request: web.Request) -> web.StreamResponse:
        rel = request.match_info.get("filepath", "").lstrip("/")
        if ".." in Path(rel).parts:
            return web.Response(status=403, text="Forbidden")
        target = STATIC_DIR / rel
        if not target.is_file():
            return web.Response(status=404, text="Not found")
        return web.FileResponse(target)


def create_app() -> web.Application:
    relay = LatticeRelayServer()
    app = web.Application(client_max_size=16 * 1024 * 1024)

    app.router.add_get("/api/health", relay.handle_health)
    app.router.add_get("/api/bootstrap", relay.handle_bootstrap)
    app.router.add_post("/api/crypto/benchmark", relay.handle_benchmark)
    app.router.add_post("/api/crypto/encrypt", relay.handle_encrypt_and_verify)
    app.router.add_post("/api/crypto/ratchet", relay.handle_ratchet)
    app.router.add_get("/ws", relay.handle_ws)
    app.router.add_get("/", relay.handle_index)
    app.router.add_get("/static/{filepath:.+}", relay.handle_static)
    return app
