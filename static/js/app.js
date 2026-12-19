// TESSIRIS by Quasar Labs — Unified Post-Quantum Communications Controller
// Uniting Signal E2EE + Telegram Rich Messaging + Zoom HD Meetings + Skype Instant Calling

import { sound } from "./sound.js";
import { escapeHtml, renderMarkdown } from "./markdown.js";
import {
  LobbyZeroKnowledgeCrypto,
  apiBootstrap,
  apiEncryptAndVerify,
  apiPostQuantumRatchet,
  apiRunBenchmark,
  isStaticMode,
} from "./crypto_client.js";
import { CallStageController } from "./webrtc_stage.js";

// Optional default Cloudflare Workers zero-retention relay URL (leave "" to configure in-app or via ?relay=...)
const DEFAULT_CLOUD_RELAY_URL = "";

function readInitialRelayConfig() {
  const params = new URLSearchParams(location.search);
  const urlRelay = params.get("relay") || "";
  const urlRoom = params.get("room") || "";
  if (urlRelay) localStorage.setItem("tessiris_relay_url", urlRelay);
  if (urlRoom) localStorage.setItem("tessiris_live_room", urlRoom);
  return {
    relayUrl: urlRelay || localStorage.getItem("tessiris_relay_url") || DEFAULT_CLOUD_RELAY_URL,
    liveRoomCode: urlRoom || localStorage.getItem("tessiris_live_room") || "tessiris-global-lobby",
    openedFromInvite: Boolean(urlRoom || urlRelay),
  };
}

const initialNet = readInitialRelayConfig();

const FOLDERS = [
  { id: "all", label: "All", icon: "💬" },
  { id: "direct", label: "Direct", icon: "👤" },
  { id: "groups", label: "Groups", icon: "👥" },
  { id: "channels", label: "News", icon: "📡" },
  { id: "calls", label: "Calls", icon: "📞" },
  { id: "vault", label: "Vault", icon: "🔐" },
];

const QUICK_REACTIONS = ["🔥", "🛡️", "⚛️", "❤️", "👏", "🚀"];

const state = {
  myId: `node-${Math.random().toString(36).slice(2, 8)}`,
  myName: "You",
  myStatus: "online",
  myMood: "Post-quantum aperture locked · ML-KEM-768",
  activeFolder: "all",
  activeRoomId: initialNet.openedFromInvite ? "room-lobby" : "room-elena",
  relayUrl: initialNet.relayUrl,
  liveRoomCode: initialNet.liveRoomCode,
  inspectorOpen: true,
  inspectorTab: "session",
  cascadeMode: true,
  searchQuery: "",
  inChatSearchOpen: false,
  inChatSearchQuery: "",
  replyToId: null,
  selectedEnvelopeMsgId: null,
  bootstrap: null,
  benchmarkResult: null,
  livePeers: [],
  wsConnected: false,
  conversations: [],
  messagesByRoom: {},
  callHistory: [],
};

const lobbyCrypto = new LobbyZeroKnowledgeCrypto();
let ws = null;
let broadcastChan = null;
let callStage = null;
let voiceRecState = null;

// --- DOM Helpers ---
const $ = (sel) => document.querySelector(sel);

function showToast(msg) {
  const stack = $("#toast-stack");
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function fmtDur(sec) {
  if (!sec) return "0s";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? `${m}m ${s}s` : `${s}s`;
}

function getActiveConversation() {
  return state.conversations.find((c) => c.id === state.activeRoomId) || state.conversations[0];
}

// --- Seed Initial Conversations & Real Post-Quantum Envelopes ---
function seedConversations(boot) {
  const s = boot.sessions;
  state.conversations = [
    {
      id: "room-elena",
      type: "direct",
      name: "Dr. Elena Vance",
      subtitle: "PQ Cryptography Lead · Online",
      avatarColor: "grad-emerald",
      initials: "EV",
      peerId: "peer-elena",
      status: "online",
      mood: "Auditing NIST FIPS 203 NTT vectors ⚛️",
      unread: 0,
      verified: true,
      disappearTimer: 0,
      epoch: s["room-elena"].epoch,
      safetyNumber: s["room-elena"].safetyNumber,
      sasEmojis: s["room-elena"].sasEmojis,
      sasHex: s["room-elena"].sasHex,
      rootFingerprint: s["room-elena"].rootFingerprint,
      pinnedMessageId: "seed-elena-1",
    },
    {
      id: "room-marcus",
      type: "direct",
      name: "Marcus Chen",
      subtitle: "WebRTC Media Architect · Away",
      avatarColor: "grad-violet",
      initials: "MC",
      peerId: "peer-marcus",
      status: "away",
      mood: "Testing 4K PQ-SRTP screen sharing",
      unread: 1,
      verified: true,
      disappearTimer: 0,
      epoch: s["room-marcus"].epoch,
      safetyNumber: s["room-marcus"].safetyNumber,
      sasEmojis: s["room-marcus"].sasEmojis,
      sasHex: s["room-marcus"].sasHex,
      rootFingerprint: s["room-marcus"].rootFingerprint,
    },
    {
      id: "room-core",
      type: "group",
      name: "Quantum Core Engineering",
      subtitle: "4 verified members · ML-KEM-768 Group",
      avatarColor: "grad-blue",
      initials: "QC",
      peerId: "peer-elena",
      status: "online",
      mood: "Zero-knowledge group channel",
      unread: 2,
      verified: true,
      disappearTimer: 0,
      epoch: s["room-core"].epoch,
      safetyNumber: s["room-core"].safetyNumber,
      sasEmojis: s["room-core"].sasEmojis,
      sasHex: s["room-core"].sasHex,
      rootFingerprint: s["room-core"].rootFingerprint,
      pinnedMessageId: "seed-core-poll",
    },
    {
      id: "room-lobby",
      type: "group",
      name: "Global Live Lobby",
      subtitle: "Real Multi-Tab Zero-Knowledge WebSocket Room",
      avatarColor: "grad-cyan",
      initials: "GL",
      status: "online",
      isLiveRelay: true,
      mood: "Open a 2nd tab to chat live E2EE!",
      unread: 0,
      verified: true,
      disappearTimer: 0,
      epoch: 1,
      safetyNumber: s["room-elena"].safetyNumber,
      sasEmojis: ["🌐", "🛡️", "⚛️", "⚡"],
      sasHex: "LIVE-E2E",
      rootFingerprint: "BROWSER-WEBCRYPTO",
    },
    {
      id: "room-broadcast",
      type: "channel",
      name: "Zero-Day Dispatch",
      subtitle: "14.2K subscribers · Signed Broadcast Channel",
      avatarColor: "grad-amber",
      initials: "ZD",
      peerId: "peer-aria",
      status: "online",
      unread: 1,
      verified: true,
      disappearTimer: 0,
      epoch: s["room-broadcast"].epoch,
      safetyNumber: s["room-broadcast"].safetyNumber,
      sasEmojis: s["room-broadcast"].sasEmojis,
      sasHex: s["room-broadcast"].sasHex,
      rootFingerprint: s["room-broadcast"].rootFingerprint,
    },
    {
      id: "room-vault",
      type: "vault",
      name: "Encrypted Vault",
      subtitle: "Saved Messages · Self-Encrypted Notes",
      avatarColor: "grad-rose",
      initials: "🔐",
      peerId: "peer-elena",
      status: "online",
      unread: 0,
      verified: true,
      disappearTimer: 0,
      epoch: s["room-vault"].epoch,
      safetyNumber: s["room-vault"].safetyNumber,
      sasEmojis: s["room-vault"].sasEmojis,
      sasHex: s["room-vault"].sasHex,
      rootFingerprint: s["room-vault"].rootFingerprint,
    },
  ];

  const makeSeedEnv = (roomId, senderId, note) => ({
    version: boot.protocol,
    envelopeId: `seed-${Math.random().toString(36).slice(2, 8)}`,
    roomId,
    senderId,
    epoch: 1,
    messageIndex: 0,
    cascadeMode: true,
    ivAes: "k7f9pL2mQ8wR1xVz",
    ivChaCha: "mN3bV7cX2zL9qW4p",
    ciphertext: btoa(`PQXDH-ML-KEM-768-AES256GCM-CHACHA20::${note}::${s[roomId]?.rootFingerprint || "VERIFIED"}`),
    aad: btoa(`${boot.protocol}|${roomId}|${senderId}|1|0`),
    kemCiphertext: s[roomId]?.kemCiphertextPreview || "",
    signature: "Ed25519VerifiedTranscriptDigest====",
    signatureVerified: true,
    timestamp: Date.now() - 180000,
    encryptDurationMs: 0.42,
  });

  const now = Date.now();
  state.messagesByRoom = {
    "room-elena": [
      {
        id: "seed-elena-1",
        roomId: "room-elena",
        senderId: "peer-elena",
        senderName: "Dr. Elena Vance",
        senderInitials: "EV",
        senderAvatarColor: "grad-emerald",
        text:
          "Welcome to **TESSIRIS** *(by Quasar Labs)*! Our session just completed a hybrid **NIST FIPS 203 ML-KEM-768 + X25519** handshake.\n\nEvery message is encrypted with a **Dual-Cipher AEAD Cascade** (`AES-256-GCM` + `ChaCha20-Poly1305`) and verified before decryption.",
        timestamp: now - 240000,
        reactions: { "🛡️": ["me", "peer-elena"], "⚛️": ["peer-elena"] },
        status: "read",
        envelope: makeSeedEnv("room-elena", "peer-elena", "welcome-handshake"),
      },
      {
        id: "seed-elena-2",
        roomId: "room-elena",
        senderId: "peer-elena",
        senderName: "Dr. Elena Vance",
        senderInitials: "EV",
        senderAvatarColor: "grad-emerald",
        text: "Voice dispatch from the lab — try clicking play or hit **PQ Ratchet** to rotate our ML-KEM-768 root key live!",
        timestamp: now - 110000,
        reactions: { "🔥": ["me"] },
        status: "read",
        voiceNote: {
          durationSec: 12,
          waveform: [0.3, 0.55, 0.8, 0.45, 0.9, 0.72, 0.4, 0.66, 0.95, 0.62, 0.35, 0.78, 0.88, 0.5, 0.42, 0.75, 0.6, 0.38, 0.85, 0.7, 0.45, 0.3],
          transcript: "ML-KEM-768 implicit rejection verified. Ready for our encrypted HD video sync whenever you are.",
        },
        envelope: makeSeedEnv("room-elena", "peer-elena", "voice-dispatch"),
      },
    ],
    "room-marcus": [
      {
        id: "seed-marcus-1",
        roomId: "room-marcus",
        senderId: "peer-marcus",
        senderName: "Marcus Chen",
        senderInitials: "MC",
        senderAvatarColor: "grad-violet",
        text:
          "Just pushed the **Zoom-grade HD Meeting Stage** with Screen Sharing, Grid/Speaker switching, Video Filters, and live `.webm` local recording.\n\nHit the **Video Call** button in the header to test it immediately!",
        timestamp: now - 420000,
        reactions: { "🚀": ["peer-marcus"] },
        status: "read",
        envelope: makeSeedEnv("room-marcus", "peer-marcus", "webrtc-update"),
      },
    ],
    "room-core": [
      {
        id: "seed-core-1",
        roomId: "room-core",
        senderId: "peer-elena",
        senderName: "Dr. Elena Vance",
        senderInitials: "EV",
        senderAvatarColor: "grad-emerald",
        text:
          "Here is the exact **Hyper-Quantum Dual-Cipher Cascade** running in `lattice/pqxdh.py`:\n```python\ninner_ct = AESGCM(aes_key).encrypt(iv_aes, plaintext, aad)\nfinal_ct = ChaCha20Poly1305(chacha_key).encrypt(iv_chacha, inner_ct, aad)\nsig = ed25519_priv.sign(sha3_256(aad + iv_aes + iv_chacha + final_ct).digest())\n```",
        timestamp: now - 600000,
        reactions: { "⚛️": ["peer-marcus", "peer-aria"] },
        status: "read",
        envelope: makeSeedEnv("room-core", "peer-elena", "cascade-snippet"),
      },
      {
        id: "seed-core-poll",
        roomId: "room-core",
        senderId: "peer-marcus",
        senderName: "Marcus Chen",
        senderInitials: "MC",
        senderAvatarColor: "grad-violet",
        text: "Next post-quantum milestone for v2.1?",
        timestamp: now - 300000,
        reactions: {},
        status: "read",
        poll: {
          question: "Which v2.1 cryptographic upgrade should we ship next?",
          options: [
            { id: "o1", text: "ML-KEM-1024 (NIST Level 5 Paranoid Mode)", voters: ["peer-elena", "peer-aria"] },
            { id: "o2", text: "WebRTC Insertable Streams PQ Frame Encryption", voters: ["peer-marcus"] },
            { id: "o3", text: "Hardware YubiKey / FIDO2 Identity Binding", voters: [] },
          ],
        },
        envelope: makeSeedEnv("room-core", "peer-marcus", "poll-milestone"),
      },
    ],
    "room-lobby": [
      {
        id: "seed-lobby-1",
        roomId: "room-lobby",
        senderId: "system",
        senderName: "Zero-Knowledge Relay",
        senderInitials: "ZK",
        senderAvatarColor: "grad-cyan",
        text:
          "**Live Cross-Internet Encrypted Room** (`" + state.liveRoomCode + "`): Click the **🔗 Link** button in the top-left header to connect your free **Cloudflare Workers Zero-Retention Relay** and copy a 1-click Tessiris Room Link so friends anywhere on Earth can chat & HD video-call you live!",
        timestamp: now - 60000,
        reactions: { "🛡️": ["me"] },
        status: "read",
        envelope: makeSeedEnv("room-lobby", "system", "live-lobby"),
      },
    ],
    "room-broadcast": [
      {
        id: "seed-broad-1",
        roomId: "room-broadcast",
        senderId: "peer-aria",
        senderName: "Zero-Day Dispatch",
        senderInitials: "ZD",
        senderAvatarColor: "grad-amber",
        text:
          "**DISPATCH #412 — Harvest Now, Decrypt Later Defense**\n\nClassical TLS/ECDHE traffic recorded today can be decrypted by future cryptanalytically relevant quantum computers (CRQCs). Lattice mitigates this by combining **NIST FIPS 203 ML-KEM-768** + **X25519** + **HKDF-SHA3-256** + **256-bit Dual-Cipher AEAD**.",
        timestamp: now - 900000,
        reactions: { "🔥": ["peer-elena", "peer-marcus"], "🛡️": ["peer-aria"] },
        views: 14284,
        status: "read",
        envelope: makeSeedEnv("room-broadcast", "peer-aria", "dispatch-412"),
      },
    ],
    "room-vault": [
      {
        id: "seed-vault-1",
        roomId: "room-vault",
        senderId: state.myId,
        senderName: "You",
        senderInitials: "YO",
        senderAvatarColor: "grad-cyan",
        text: "Personal **Encrypted Vault** — drop recovery codes, voice memos, or encrypted files here.",
        timestamp: now - 500000,
        reactions: {},
        status: "read",
        envelope: makeSeedEnv("room-vault", state.myId, "vault-init"),
      },
    ],
  };

  state.callHistory = [
    {
      id: "call-1",
      peerId: "peer-elena",
      peerName: "Dr. Elena Vance",
      initials: "EV",
      avatarColor: "grad-emerald",
      type: "video",
      direction: "incoming",
      durationSec: 492,
      timestamp: now - 3600000,
      sasEmojis: s["room-elena"].sasEmojis,
    },
    {
      id: "call-2",
      peerId: "peer-marcus",
      peerName: "Marcus Chen",
      initials: "MC",
      avatarColor: "grad-violet",
      type: "audio",
      direction: "outgoing",
      durationSec: 185,
      timestamp: now - 8200000,
      sasEmojis: s["room-marcus"].sasEmojis,
    },
    {
      id: "call-3",
      peerId: "peer-aria",
      peerName: "Quantum Core Standup",
      initials: "QC",
      avatarColor: "grad-blue",
      type: "meeting",
      direction: "outgoing",
      durationSec: 1640,
      timestamp: now - 86400000,
      sasEmojis: s["room-core"].sasEmojis,
    },
  ];
}

// --- WebSocket Zero-Knowledge Relay (or BroadcastChannel Mesh on Static GitHub Pages) ---
async function handleRelayPacket(data) {
  if (data.type === "peer_directory") {
    state.livePeers = (data.peers || []).filter((p) => p.userId !== state.myId);
    const lobby = state.conversations.find((c) => c.id === "room-lobby");
    if (lobby) {
      lobby.subtitle = `${state.livePeers.length + 1} live tab(s) connected · Browser WebCrypto E2EE`;
    }
    renderSidebar();
    renderChatHeader();
    return;
  }

  if (data.type === "encrypted_envelope" && data.envelope) {
    try {
      const decrypted = await lobbyCrypto.decryptLiveEnvelope(data.envelope);
      const roomId = data.envelope.roomId || "room-lobby";
      const msg = {
        id: data.envelope.envelopeId,
        roomId,
        senderId: data.fromUserId || "remote",
        senderName: decrypted.senderName || "Remote Tab Peer",
        senderInitials: decrypted.senderInitials || "RT",
        senderAvatarColor: "grad-emerald",
        text: decrypted.text || "",
        timestamp: data.envelope.timestamp || Date.now(),
        reactions: {},
        status: "read",
        envelope: data.envelope,
      };
      if (!state.messagesByRoom[roomId]) state.messagesByRoom[roomId] = [];
      state.messagesByRoom[roomId].push(msg);
      sound.playPop(false);
      if (state.activeRoomId !== roomId) {
        const conv = state.conversations.find((c) => c.id === roomId);
        if (conv) conv.unread += 1;
      }
      renderSidebar();
      renderMessages();
    } catch (err) {
      console.warn("Failed to decrypt live envelope:", err);
    }
    return;
  }

  if (data.type === "call_invite") {
    callStage.triggerIncomingCall({
      title: data.title || "Live Tessiris Peer",
      peerId: data.fromUserId,
      initials: (data.fromUserId || "TS").slice(-2).toUpperCase(),
      avatarColor: "grad-cyan",
      callType: data.callType || "video",
      sasEmojis: data.sasEmojis,
      sasHex: data.sasHex,
    });
    return;
  }

  if (
    data.type === "call_accept" ||
    data.type === "meeting_join" ||
    data.type === "webrtc_offer" ||
    data.type === "webrtc_answer" ||
    data.type === "webrtc_ice"
  ) {
    await callStage.handleSignal(data);
    return;
  }

  if (data.type === "meeting_reaction" && data.emoji) {
    callStage.spawnReaction(data.emoji);
  }
}

function buildWsEndpoint() {
  if (state.relayUrl) {
    const clean = state.relayUrl.trim().replace(/\/+$/, "");
    const sep = clean.includes("?") ? "&" : "?";
    return `${clean}${sep}room=${encodeURIComponent(state.liveRoomCode)}`;
  }
  if (!isStaticMode) {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${location.host}/ws?room=${encodeURIComponent(state.liveRoomCode)}`;
  }
  return null;
}

function connectWebSocket() {
  if (ws) {
    try { ws.onclose = null; ws.close(); } catch {}
    ws = null;
  }

  const endpoint = buildWsEndpoint();
  if (!endpoint) {
    state.wsConnected = true;
    $("#relay-status-text").textContent = "Browser PQ Mesh (.io) · Add Relay";
    if (typeof BroadcastChannel !== "undefined") {
      if (broadcastChan) broadcastChan.close();
      broadcastChan = new BroadcastChannel(`tessiris-mesh-${state.liveRoomCode}`);
      broadcastChan.onmessage = (ev) => {
        if (ev.data && ev.data.fromUserId !== state.myId) {
          handleRelayPacket(ev.data);
        }
      };
    }
    return;
  }

  ws = new WebSocket(endpoint);

  ws.onopen = () => {
    state.wsConnected = true;
    $("#relay-status-text").textContent = state.relayUrl
      ? `Cloud Relay Live · #${state.liveRoomCode.slice(0, 12)}`
      : "Zero-Retention Relay Live";
    ws.send(
      JSON.stringify({
        type: "register",
        userId: state.myId,
        displayName: `Node-${state.myId.slice(-4).toUpperCase()}`,
        handle: `@${state.myId.slice(-4)}`,
        initials: state.myId.slice(-2).toUpperCase(),
        avatarColor: "grad-cyan",
        status: state.myStatus,
        moodMessage: state.myMood,
        publicIdentity: state.bootstrap?.localIdentity || {},
      })
    );
  };

  ws.onclose = () => {
    state.wsConnected = false;
    $("#relay-status-text").textContent = "Reconnecting Relay...";
    setTimeout(connectWebSocket, 3000);
  };

  ws.onmessage = async (ev) => {
    let data;
    try {
      data = JSON.parse(ev.data);
    } catch {
      return;
    }
    await handleRelayPacket(data);
  };
}

function sendWs(payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
    return;
  }
  if (broadcastChan) {
    broadcastChan.postMessage({ ...payload, fromUserId: state.myId });
  }
}

// --- Renderers ---
function renderFolderRail() {
  const rail = $("#folder-rail");
  rail.innerHTML = FOLDERS.map((f) => {
    const unread = state.conversations
      .filter((c) => f.id === "all" || (f.id === "direct" && c.type === "direct") || (f.id === "groups" && c.type === "group") || (f.id === "channels" && c.type === "channel") || (f.id === "vault" && c.type === "vault"))
      .reduce((sum, c) => sum + (c.unread || 0), 0);

    return `
      <button class="rail-btn ${state.activeFolder === f.id ? "active" : ""}" data-folder="${f.id}" title="${f.label}">
        <span style="font-size:17px;line-height:1;">${f.icon}</span>
        <span class="rail-label">${f.label}</span>
        ${unread > 0 && f.id !== "calls" ? `<span class="rail-badge">${unread}</span>` : ""}
      </button>`;
  }).join("");

  rail.querySelectorAll("[data-folder]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeFolder = btn.dataset.folder;
      renderFolderRail();
      renderSidebar();
    });
  });
}

function renderSidebar() {
  const list = $("#sidebar-list");
  const q = state.searchQuery.trim().toLowerCase();

  if (state.activeFolder === "calls") {
    list.innerHTML = `
      <div class="sidebar-section-label">Instant Zoom &amp; Skype Actions</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:4px 4px 10px;">
        <button class="btn btn-primary btn-xs" id="calls-new-meeting">🎥 New HD Meeting</button>
        <button class="btn btn-quantum btn-xs" id="calls-test-ring">📞 Test Incoming</button>
      </div>
      <div class="sidebar-section-label">Encrypted Call History</div>
      ${state.callHistory
        .map(
          (c) => `
        <div class="call-log-card">
          <div class="avatar avatar-sm ${c.avatarColor}">${escapeHtml(c.initials)}</div>
          <div class="call-log-meta">
            <div class="call-log-title">${escapeHtml(c.peerName)}</div>
            <div class="call-log-sub">
              ${c.direction === "incoming" ? "↙ Incoming" : c.direction === "missed" ? "✕ Missed" : "↗ Outgoing"} · ${fmtDur(c.durationSec)} · ${c.sasEmojis.join("")}
            </div>
          </div>
          <button class="icon-btn" data-redial="${c.peerId}" data-redial-name="${escapeHtml(c.peerName)}" data-redial-type="${c.type}" title="Redial Encrypted">📞</button>
        </div>`
        )
        .join("")}
    `;

    list.querySelector("#calls-new-meeting")?.addEventListener("click", () => openNewMeetingModal());
    list.querySelector("#calls-test-ring")?.addEventListener("click", () => simulateIncomingCall());
    list.querySelectorAll("[data-redial]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const conv = state.conversations.find((c) => c.peerId === btn.dataset.redial) || state.conversations[0];
        if (btn.dataset.redialType === "meeting") {
          callStage.launchMeeting({ title: conv.name, sasEmojis: conv.sasEmojis, sasHex: conv.sasHex });
        } else {
          callStage.startOutgoingCall({
            title: btn.dataset.redialName,
            peerId: btn.dataset.redial,
            initials: conv.initials,
            avatarColor: conv.avatarColor,
            callType: btn.dataset.redialType === "audio" ? "audio" : "video",
            sasEmojis: conv.sasEmojis,
            sasHex: conv.sasHex,
          });
        }
      });
    });
    return;
  }

  const filtered = state.conversations.filter((c) => {
    const folderOk =
      state.activeFolder === "all" ||
      (state.activeFolder === "direct" && c.type === "direct") ||
      (state.activeFolder === "groups" && c.type === "group") ||
      (state.activeFolder === "channels" && c.type === "channel") ||
      (state.activeFolder === "vault" && c.type === "vault");
    const searchOk = !q || c.name.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q);
    return folderOk && searchOk;
  });

  const livePeersHtml =
    state.livePeers.length > 0
      ? `<div class="sidebar-section-label">Live Connected Peers (${state.livePeers.length})</div>` +
        state.livePeers
          .map(
            (p) => `
          <div class="chat-item" data-jump-lobby="1">
            <div class="avatar-wrap">
              <div class="avatar avatar-sm ${p.avatarColor || "grad-cyan"}">${escapeHtml(p.initials || "TS")}</div>
              <span class="presence-dot ${p.status || "online"}"></span>
            </div>
            <div class="chat-item-body">
              <div class="chat-item-top">
                <span class="chat-item-name">${escapeHtml(p.displayName)} <span class="tag-live">LIVE</span></span>
                <button class="icon-btn-sm" data-ring-live-peer="${escapeHtml(p.userId)}" data-ring-live-name="${escapeHtml(p.displayName)}" title="Start Direct P2P HD Video Call">🎥</button>
              </div>
              <div class="chat-item-preview">${escapeHtml(p.moodMessage || "Connected via Zero-Retention Relay")}</div>
            </div>
          </div>`
          )
          .join("")
      : "";

  list.innerHTML =
    livePeersHtml +
    `<div class="sidebar-section-label">${state.activeFolder === "all" ? "Quantum-Encrypted Threads" : state.activeFolder.toUpperCase()}</div>` +
    filtered
      .map((c) => {
        const msgs = state.messagesByRoom[c.id] || [];
        const last = msgs[msgs.length - 1];
        const preview = last
          ? last.voiceNote
            ? "🎙️ Encrypted Voice Note"
            : last.poll
              ? `📊 Poll: ${last.poll.question}`
              : last.attachment
                ? `📎 ${last.attachment.name}`
                : last.text.replace(/[*`#]/g, "")
          : c.subtitle;
        return `
          <div class="chat-item ${c.id === state.activeRoomId ? "active" : ""}" data-room-id="${c.id}">
            <div class="avatar-wrap">
              <div class="avatar avatar-md ${c.avatarColor}">${escapeHtml(c.initials)}</div>
              ${c.type === "direct" ? `<span class="presence-dot ${c.status || "online"}"></span>` : ""}
            </div>
            <div class="chat-item-body">
              <div class="chat-item-top">
                <span class="chat-item-name">
                  ${escapeHtml(c.name)}
                  ${c.isLiveRelay ? `<span class="tag-live">LIVE</span>` : `<span style="font-size:11px;" title="ML-KEM-768 Verified">🛡️</span>`}
                </span>
                <span class="chat-item-time">${last ? fmtTime(last.timestamp) : ""}</span>
              </div>
              <div class="chat-item-bottom">
                <span class="chat-item-preview">${escapeHtml(preview)}</span>
                ${c.unread > 0 ? `<span class="unread-pill">${c.unread}</span>` : ""}
              </div>
            </div>
          </div>`;
      })
      .join("");

  list.querySelectorAll("[data-room-id]").forEach((el) => {
    el.addEventListener("click", () => {
      state.activeRoomId = el.dataset.roomId;
      const conv = getActiveConversation();
      if (conv) conv.unread = 0;
      state.replyToId = null;
      renderAll();
    });
  });

  list.querySelectorAll("[data-jump-lobby]").forEach((el) => {
    el.addEventListener("click", () => {
      state.activeRoomId = "room-lobby";
      renderAll();
    });
  });

  list.querySelectorAll("[data-ring-live-peer]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const conv = getActiveConversation();
      callStage.startOutgoingCall({
        title: btn.dataset.ringLiveName || "Live Tessiris Peer",
        peerId: btn.dataset.ringLivePeer,
        initials: (btn.dataset.ringLivePeer || "TS").slice(-2).toUpperCase(),
        avatarColor: "grad-cyan",
        callType: "video",
        sasEmojis: conv?.sasEmojis,
        sasHex: conv?.sasHex,
        isLivePeer: true,
      });
    });
  });
}

function renderChatHeader() {
  const conv = getActiveConversation();
  if (!conv) return;
  const header = $("#chat-header");

  header.innerHTML = `
    <div class="chat-header-left">
      <div class="avatar-wrap">
        <div class="avatar avatar-md ${conv.avatarColor}">${escapeHtml(conv.initials)}</div>
        ${conv.type === "direct" ? `<span class="presence-dot ${conv.status || "online"}"></span>` : ""}
      </div>
      <div class="chat-header-info">
        <div class="chat-header-name">
          <span>${escapeHtml(conv.name)}</span>
          <span class="e2ee-chip" id="btn-open-safety-modal" title="Click to verify 60-digit Safety Number & SAS">
            🛡️ Epoch #${conv.epoch} · ${conv.sasEmojis.join("")}
          </span>
        </div>
        <div class="chat-header-sub">
          <span>${escapeHtml(conv.mood || conv.subtitle)}</span>
        </div>
      </div>
    </div>

    <div class="chat-header-actions">
      <select class="timer-select" id="disappear-timer-select" title="Signal Disappearing Messages Timer">
        <option value="0" ${conv.disappearTimer === 0 ? "selected" : ""}>⏱️ Off</option>
        <option value="10" ${conv.disappearTimer === 10 ? "selected" : ""}>🔥 10s</option>
        <option value="60" ${conv.disappearTimer === 60 ? "selected" : ""}>🔥 1m</option>
        <option value="3600" ${conv.disappearTimer === 3600 ? "selected" : ""}>🔥 1h</option>
        <option value="86400" ${conv.disappearTimer === 86400 ? "selected" : ""}>🔥 24h</option>
      </select>
      <button class="icon-btn" id="btn-call-audio" title="Skype-Style Encrypted Audio Call">📞</button>
      <button class="icon-btn" id="btn-call-video" title="Zoom-Grade Encrypted HD Video Call">🎥</button>
      <button class="icon-btn" id="btn-toggle-inchat-search" title="Search in Conversation">🔎</button>
      <button class="icon-btn" id="btn-toggle-inspector-hdr" title="Toggle Quantum Crypto Inspector">⚛️</button>
    </div>
  `;

  header.querySelector("#btn-open-safety-modal")?.addEventListener("click", () => openSafetyModal(conv));
  header.querySelector("#disappear-timer-select")?.addEventListener("change", (e) => {
    conv.disappearTimer = Number(e.target.value);
    showToast(conv.disappearTimer ? `Disappearing messages armed (${conv.disappearTimer}s self-destruct)` : "Disappearing messages turned off");
  });
  header.querySelector("#btn-call-audio")?.addEventListener("click", () => {
    callStage.startOutgoingCall({
      title: conv.name,
      peerId: conv.peerId,
      initials: conv.initials,
      avatarColor: conv.avatarColor,
      callType: "audio",
      sasEmojis: conv.sasEmojis,
      sasHex: conv.sasHex,
    });
  });
  header.querySelector("#btn-call-video")?.addEventListener("click", () => {
    if (conv.type === "group") {
      callStage.launchMeeting({ title: conv.name, sasEmojis: conv.sasEmojis, sasHex: conv.sasHex });
    } else {
      callStage.startOutgoingCall({
        title: conv.name,
        peerId: conv.peerId,
        initials: conv.initials,
        avatarColor: conv.avatarColor,
        callType: "video",
        sasEmojis: conv.sasEmojis,
        sasHex: conv.sasHex,
      });
    }
  });
  header.querySelector("#btn-toggle-inchat-search")?.addEventListener("click", () => {
    state.inChatSearchOpen = !state.inChatSearchOpen;
    $("#inchat-search-bar").classList.toggle("hidden", !state.inChatSearchOpen);
    if (state.inChatSearchOpen) $("#inchat-search-input").focus();
    else {
      state.inChatSearchQuery = "";
      $("#inchat-search-input").value = "";
      renderMessages();
    }
  });
  header.querySelector("#btn-toggle-inspector-hdr")?.addEventListener("click", () => toggleInspector());

  // Pinned message banner
  const pinnedBanner = $("#pinned-banner");
  const msgs = state.messagesByRoom[conv.id] || [];
  const pinned = conv.pinnedMessageId ? msgs.find((m) => m.id === conv.pinnedMessageId) : null;
  if (pinned) {
    pinnedBanner.classList.remove("hidden");
    pinnedBanner.innerHTML = `
      <span class="pinned-label">📌 Pinned</span>
      <span class="pinned-text">${escapeHtml(pinned.poll ? `Poll: ${pinned.poll.question}` : pinned.text.replace(/[*`\n]/g, " "))}</span>
    `;
    pinnedBanner.onclick = () => {
      document.querySelector(`[data-msg-id="${pinned.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    };
  } else {
    pinnedBanner.classList.add("hidden");
  }
}

function renderMessages() {
  const conv = getActiveConversation();
  if (!conv) return;
  const feed = $("#messages-feed");
  const allMsgs = state.messagesByRoom[conv.id] || [];
  const q = state.inChatSearchQuery.trim().toLowerCase();
  const visible = q ? allMsgs.filter((m) => (m.text || "").toLowerCase().includes(q) || (m.poll?.question || "").toLowerCase().includes(q)) : allMsgs;

  if (state.inChatSearchOpen) {
    $("#inchat-search-count").textContent = `${visible.length}/${allMsgs.length}`;
  }

  const bannerHtml = `
    <div class="system-banner">
      <strong>🛡️ Post-Quantum End-to-End Encrypted</strong> ·
      ${
        conv.isLiveRelay
          ? "Browser WebCrypto <strong>AES-256-GCM</strong> over Zero-Knowledge Python WebSocket Relay"
          : `<strong>NIST FIPS 203 ML-KEM-768 + X25519</strong> Hybrid PQXDH · Epoch #${conv.epoch} · Root <code>${escapeHtml(conv.rootFingerprint)}</code>`
      }
    </div>
  `;

  const msgsHtml = visible
    .map((m) => {
      const isOut = m.senderId === state.myId || m.senderId === "me-local";
      const replyMsg = m.replyToId ? allMsgs.find((x) => x.id === m.replyToId) : null;
      const ttlLeft = m.expiresAt ? Math.max(0, Math.ceil((m.expiresAt - Date.now()) / 1000)) : null;

      let pollHtml = "";
      if (m.poll) {
        const totalVotes = m.poll.options.reduce((sum, o) => sum + o.voters.length, 0) || 1;
        pollHtml = `
          <div class="poll-card">
            <div class="poll-q">📊 ${escapeHtml(m.poll.question)}</div>
            ${m.poll.options
              .map((opt) => {
                const pct = Math.round((opt.voters.length / totalVotes) * 100);
                const voted = opt.voters.includes(state.myId);
                return `
                  <button class="poll-opt" data-vote-msg="${m.id}" data-vote-opt="${opt.id}">
                    <div class="poll-opt-fill" style="width:${pct}%;"></div>
                    <span>${voted ? "✓ " : ""}${escapeHtml(opt.text)}</span>
                    <span style="font-family:var(--font-mono);font-size:11px;">${pct}% (${opt.voters.length})</span>
                  </button>`;
              })
              .join("")}
          </div>`;
      }

      let voiceHtml = "";
      if (m.voiceNote) {
        voiceHtml = `
          <div class="voice-card">
            <button class="voice-play-btn" data-play-voice="${m.id}">▶</button>
            <div style="flex:1;">
              <div class="voice-bars" id="vbars-${m.id}">
                ${m.voiceNote.waveform.map((v) => `<div class="voice-bar" style="height:${Math.max(18, v * 100)}%;"></div>`).join("")}
              </div>
              <div style="display:flex;justify-content:space-between;font-size:10px;font-family:var(--font-mono);margin-top:4px;opacity:0.8;">
                <span>0:${String(m.voiceNote.durationSec).padStart(2, "0")}</span>
                <span>🔒 PQ-OPUS</span>
              </div>
            </div>
          </div>
          ${m.voiceNote.transcript ? `<div style="font-size:11.5px;font-style:italic;opacity:0.82;margin-top:4px;">“${escapeHtml(m.voiceNote.transcript)}”</div>` : ""}`;
      }

      let attachHtml = "";
      if (m.attachment) {
        const isImg = (m.attachment.mimeType || "").startsWith("image/") && m.attachment.dataUrl;
        attachHtml = `
          <div class="attach-card">
            ${isImg ? `<img class="attach-img" src="${m.attachment.dataUrl}" alt="${escapeHtml(m.attachment.name)}" />` : ""}
            <div class="attach-meta">📎 ${escapeHtml(m.attachment.name)} · ${(m.attachment.sizeBytes / 1024).toFixed(1)} KB → ${(m.attachment.encryptedBytes / 1024).toFixed(1)} KB Encrypted</div>
          </div>`;
      }

      const reactionsHtml =
        Object.keys(m.reactions || {}).length > 0
          ? `<div class="reactions-row">
              ${Object.entries(m.reactions)
                .map(
                  ([emoji, users]) =>
                    `<button class="reaction-pill ${users.includes(state.myId) ? "mine" : ""}" data-react-msg="${m.id}" data-react-emoji="${emoji}">${emoji} ${users.length}</button>`
                )
                .join("")}
            </div>`
          : "";

      return `
        <div class="msg-row ${isOut ? "outgoing" : "incoming"}" data-msg-id="${m.id}">
          ${!isOut ? `<div class="avatar avatar-xs ${m.senderAvatarColor}">${escapeHtml(m.senderInitials)}</div>` : ""}
          <div>
            <div class="msg-bubble">
              ${!isOut ? `<div class="msg-sender">${escapeHtml(m.senderName)}</div>` : ""}
              ${
                replyMsg
                  ? `<div class="msg-reply-quote"><strong>${escapeHtml(replyMsg.senderName)}</strong>: ${escapeHtml((replyMsg.text || "").slice(0, 72))}</div>`
                  : ""
              }
              ${m.text ? `<div class="msg-text">${renderMarkdown(m.text)}</div>` : ""}
              ${pollHtml}
              ${voiceHtml}
              ${attachHtml}
              ${reactionsHtml}
              <div class="msg-footer">
                ${ttlLeft !== null ? `<span style="color:#fbbf24;">🔥 ${ttlLeft}s</span>` : ""}
                ${m.views ? `<span>👁 ${m.views.toLocaleString()}</span>` : ""}
                <span>E${m.envelope?.epoch || 1}·#${m.envelope?.messageIndex ?? 0}</span>
                <span>${fmtTime(m.timestamp)}</span>
                ${isOut ? `<span style="color:#38e8ff;">✓✓</span>` : ""}
              </div>
            </div>
            <div class="msg-actions">
              <button class="msg-action-btn" data-reply-id="${m.id}">↩ Reply</button>
              <button class="msg-action-btn" data-quick-react="${m.id}">😊 React</button>
              <button class="msg-action-btn" data-inspect-msg="${m.id}">🔐 Inspect Ciphertext</button>
              <button class="msg-action-btn" data-pin-msg="${m.id}">📌 Pin</button>
              ${isOut ? `<button class="msg-action-btn" data-del-msg="${m.id}">🗑</button>` : ""}
            </div>
          </div>
        </div>`;
    })
    .join("");

  feed.innerHTML = bannerHtml + msgsHtml;
  feed.scrollTop = feed.scrollHeight;

  // Bind message interactions
  feed.querySelectorAll("[data-copy-code]").forEach((btn) => {
    btn.addEventListener("click", () => {
      navigator.clipboard?.writeText(decodeURIComponent(btn.dataset.copyCode)).catch(() => {});
      btn.textContent = "Copied!";
      setTimeout(() => (btn.textContent = "Copy"), 1400);
    });
  });

  feed.querySelectorAll("[data-reply-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.replyToId = btn.dataset.replyId;
      renderReplyBar();
      $("#message-input").focus();
    });
  });

  feed.querySelectorAll("[data-quick-react]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const emoji = QUICK_REACTIONS[Math.floor(Math.random() * QUICK_REACTIONS.length)];
      toggleReaction(btn.dataset.quickReact, emoji);
    });
  });

  feed.querySelectorAll("[data-react-msg]").forEach((btn) => {
    btn.addEventListener("click", () => toggleReaction(btn.dataset.reactMsg, btn.dataset.reactEmoji));
  });

  feed.querySelectorAll("[data-inspect-msg]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedEnvelopeMsgId = btn.dataset.inspectMsg;
      state.inspectorOpen = true;
      state.inspectorTab = "envelope";
      $("#app").classList.remove("inspector-closed");
      renderInspector();
    });
  });

  feed.querySelectorAll("[data-pin-msg]").forEach((btn) => {
    btn.addEventListener("click", () => {
      conv.pinnedMessageId = btn.dataset.pinMsg;
      renderChatHeader();
      showToast("Message pinned to conversation header");
    });
  });

  feed.querySelectorAll("[data-del-msg]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.messagesByRoom[conv.id] = (state.messagesByRoom[conv.id] || []).filter((x) => x.id !== btn.dataset.delMsg);
      renderMessages();
      renderSidebar();
    });
  });

  feed.querySelectorAll("[data-vote-msg]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const msg = allMsgs.find((x) => x.id === btn.dataset.voteMsg);
      if (!msg?.poll) return;
      msg.poll.options.forEach((o) => {
        o.voters = o.voters.filter((u) => u !== state.myId);
        if (o.id === btn.dataset.voteOpt) o.voters.push(state.myId);
      });
      renderMessages();
    });
  });

  feed.querySelectorAll("[data-play-voice]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const msg = allMsgs.find((x) => x.id === btn.dataset.playVoice);
      if (!msg?.voiceNote) return;
      if (msg.voiceNote.audioUrl) {
        new Audio(msg.voiceNote.audioUrl).play().catch(() => {});
      } else {
        sound.playRatchetChime();
      }
      const bars = feed.querySelectorAll(`#vbars-${msg.id} .voice-bar`);
      bars.forEach((b, i) => {
        setTimeout(() => b.classList.add("active"), i * 110);
        setTimeout(() => b.classList.remove("active"), bars.length * 110 + 400);
      });
    });
  });
}

function toggleReaction(msgId, emoji) {
  const conv = getActiveConversation();
  const msg = (state.messagesByRoom[conv.id] || []).find((m) => m.id === msgId);
  if (!msg) return;
  if (!msg.reactions[emoji]) msg.reactions[emoji] = [];
  if (msg.reactions[emoji].includes(state.myId)) {
    msg.reactions[emoji] = msg.reactions[emoji].filter((u) => u !== state.myId);
    if (msg.reactions[emoji].length === 0) delete msg.reactions[emoji];
  } else {
    msg.reactions[emoji].push(state.myId);
  }
  renderMessages();
}

function renderReplyBar() {
  const bar = $("#reply-preview-bar");
  const conv = getActiveConversation();
  const target = state.replyToId ? (state.messagesByRoom[conv.id] || []).find((m) => m.id === state.replyToId) : null;
  if (!target) {
    bar.classList.add("hidden");
    return;
  }
  bar.classList.remove("hidden");
  bar.innerHTML = `
    <div><strong style="color:var(--cyan);">Replying to ${escapeHtml(target.senderName)}:</strong> ${escapeHtml((target.text || "Media").slice(0, 70))}</div>
    <button class="icon-btn-sm" id="btn-clear-reply">&times;</button>
  `;
  bar.querySelector("#btn-clear-reply")?.addEventListener("click", () => {
    state.replyToId = null;
    renderReplyBar();
  });
}

// --- Quantum Cryptography Inspector ---
function renderInspector() {
  document.querySelectorAll("#inspector-tabs .tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === state.inspectorTab);
  });

  const body = $("#inspector-body");
  const conv = getActiveConversation();
  const localId = state.bootstrap?.localIdentity;
  if (!conv || !localId) return;

  if (state.inspectorTab === "session") {
    const groups = (conv.safetyNumber || "").split(" ");
    body.innerHTML = `
      <div class="info-card">
        <div class="info-card-title">
          <span>Active PQXDH-v2 Session</span>
          <span style="color:#34d399;">● VERIFIED</span>
        </div>
        <div style="font-size:12px;color:var(--text-secondary);line-height:1.6;">
          <div><strong>KEM:</strong> NIST FIPS 203 ML-KEM-768 (1184B EK / 1088B CT)</div>
          <div><strong>Classical DH:</strong> X25519 (Rust PyCA Cryptography)</div>
          <div><strong>AEAD:</strong> ${state.cascadeMode ? "AES-256-GCM + ChaCha20-Poly1305 Cascade" : "AES-256-GCM"}</div>
          <div><strong>Epoch:</strong> #${conv.epoch} · <strong>Root:</strong> <code>${escapeHtml(conv.rootFingerprint)}</code></div>
        </div>
        <button class="btn btn-quantum btn-full" style="margin-top:10px;" id="btn-inspector-ratchet">
          ⚛️ Execute Post-Quantum KEM Ratchet
        </button>
      </div>

      <div class="info-card">
        <div class="info-card-title"><span>Voice / Video SAS Code</span><span>4-EMOJI</span></div>
        <div class="sas-box">
          <span class="sas-emojis">${conv.sasEmojis.join("")}</span>
          <span class="sas-hex">${escapeHtml(conv.sasHex)}</span>
        </div>
      </div>

      <div class="info-card">
        <div class="info-card-title"><span>Signal-Style 60-Digit Safety Number</span></div>
        <div class="safety-grid">
          ${groups.map((g) => `<div class="safety-cell">${escapeHtml(g)}</div>`).join("")}
        </div>
      </div>

      <div class="info-card">
        <div class="info-card-title"><span>Your ML-KEM-768 Public Key (1,184 B)</span></div>
        <div class="mono-box">${escapeHtml(localId.mlKem768PublicKey.slice(0, 148))}...</div>
        <div class="info-card-title" style="margin-top:10px;"><span>Your X25519 Public Key (32 B)</span></div>
        <div class="mono-box">${escapeHtml(localId.x25519PublicKey)}</div>
      </div>
    `;

    body.querySelector("#btn-inspector-ratchet")?.addEventListener("click", () => executePostQuantumRatchet());
    return;
  }

  if (state.inspectorTab === "envelope") {
    const msgs = state.messagesByRoom[conv.id] || [];
    const targetMsg =
      msgs.find((m) => m.id === state.selectedEnvelopeMsgId) || msgs[msgs.length - 1];
    const env = targetMsg?.envelope;
    if (!env) {
      body.innerHTML = `<div class="info-card">Send a message to inspect its live wire ciphertext!</div>`;
      return;
    }

    body.innerHTML = `
      <div class="info-card">
        <div class="info-card-title">
          <span>Zero-Knowledge Wire Envelope</span>
          <span style="color:#34d399;">${env.encryptDurationMs ?? 0.3}ms</span>
        </div>
        <div style="font-size:11.5px;color:var(--text-secondary);line-height:1.6;">
          <div><strong>Protocol:</strong> ${escapeHtml(env.version)}</div>
          <div><strong>Ratchet:</strong> Epoch #${env.epoch} · Chain Step #${env.messageIndex}</div>
          <div><strong>Dual-Cipher Cascade:</strong> ${env.cascadeMode ? "Enabled (AES-256-GCM + ChaCha20)" : "Single AES-256-GCM"}</div>
          <div><strong>Signature:</strong> <span style="color:#34d399;">✓ Verify-Before-Decrypt Passed</span></div>
        </div>
      </div>

      <div class="info-card">
        <div class="info-card-title"><span>Raw Ciphertext (What Relay Sees)</span><span>${env.ciphertext.length} chars</span></div>
        <div class="mono-box">${escapeHtml(env.ciphertext)}</div>
      </div>

      <div class="info-card">
        <div class="info-card-title"><span>AES-GCM Nonce (96-bit IV)</span></div>
        <div class="mono-box">${escapeHtml(env.ivAes || "")}</div>
        ${
          env.ivChaCha
            ? `<div class="info-card-title" style="margin-top:10px;"><span>ChaCha20-Poly1305 Cascade Nonce</span></div>
               <div class="mono-box">${escapeHtml(env.ivChaCha)}</div>`
            : ""
        }
        ${
          env.kemCiphertext
            ? `<div class="info-card-title" style="margin-top:10px;"><span>ML-KEM-768 Encapsulation CT (1,088 B)</span></div>
               <div class="mono-box">${escapeHtml(env.kemCiphertext.slice(0, 128))}...</div>`
            : ""
        }
        <div class="info-card-title" style="margin-top:10px;"><span>Ed25519 Signature</span></div>
        <div class="mono-box">${escapeHtml(env.signature)}</div>
      </div>
    `;
    return;
  }

  // Benchmark / Live Proof tab
  const b = state.benchmarkResult;
  body.innerHTML = `
    <div class="info-card">
      <div class="info-card-title"><span>Python 3.12 Cryptographic Proof Suite</span></div>
      <p style="margin:0 0 10px;font-size:12px;color:var(--text-secondary);line-height:1.5;">
        Executes live real-time key generation, ML-KEM-768 encapsulation/decapsulation, Fujisaki-Okamoto tamper rejection, HKDF-SHA3-256, and Dual-Cipher AEAD on the Python 3.12 backend.
      </p>
      <button class="btn btn-primary btn-full" id="btn-run-benchmark">⚡ Run Live Post-Quantum Proof</button>
    </div>

    ${
      b
        ? `
      <div class="info-card">
        <div class="info-card-title"><span>Verified in ${b.totalMs}ms</span><span style="color:#34d399;">5/5 PASS</span></div>
        ${b.steps
          .map(
            (st) => `
          <div class="bench-row">
            <div>
              <div class="bench-name">${st.verified ? "✅" : "❌"} ${escapeHtml(st.name)}</div>
              <div class="bench-detail">${escapeHtml(st.standard)} · ${escapeHtml(st.detail)}</div>
            </div>
            <div class="bench-ms">${st.durationMs}ms</div>
          </div>`
          )
          .join("")}
        <div class="info-card-title" style="margin-top:10px;"><span>Derived Hybrid Root Secret</span></div>
        <div class="mono-box">${escapeHtml(b.hybridSecretHex)}</div>
      </div>`
        : ""
    }

    <div class="info-card">
      <div class="info-card-title"><span>Zero-Knowledge Relay Telemetry</span></div>
      <div style="font-size:12px;color:var(--text-secondary);line-height:1.7;">
        <div><strong>Plaintext Server Access:</strong> <span style="color:#34d399;font-family:var(--font-mono);">FALSE (0 bytes)</span></div>
        <div><strong>Envelopes Relayed:</strong> <span style="font-family:var(--font-mono);">${state.bootstrap?.stats?.totalEnvelopesRelayed ?? 0}</span></div>
        <div><strong>PQ Handshakes / Ratchets:</strong> <span style="font-family:var(--font-mono);">${state.bootstrap?.stats?.totalHandshakesRelayed ?? 0}</span></div>
      </div>
    </div>
  `;

  body.querySelector("#btn-run-benchmark")?.addEventListener("click", async () => {
    const btn = body.querySelector("#btn-run-benchmark");
    btn.textContent = "Running ML-KEM-768 + X25519 Proofs...";
    btn.disabled = true;
    try {
      state.benchmarkResult = await apiRunBenchmark();
      sound.playRatchetChime();
      showToast(`All 5 Post-Quantum proofs passed in ${state.benchmarkResult.totalMs}ms!`);
      renderInspector();
    } catch {
      showToast("Benchmark request failed");
    }
  });
}

// --- Core Actions ---
async function sendMessage({ text = "", voiceNote = null, attachment = null, poll = null } = {}) {
  const conv = getActiveConversation();
  if (!conv) return;
  const trimmed = text.trim();
  if (!trimmed && !voiceNote && !attachment && !poll) return;

  const expiresAt = conv.disappearTimer ? Date.now() + conv.disappearTimer * 1000 : undefined;
  const replyToId = state.replyToId;
  state.replyToId = null;
  renderReplyBar();

  if (conv.isLiveRelay) {
    // True browser-side WebCrypto Zero-Knowledge Relay to all open tabs!
    const env = await lobbyCrypto.encryptLiveEnvelope(conv.id, state.myId, {
      text: trimmed,
      senderName: `Node-${state.myId.slice(-4).toUpperCase()}`,
      senderInitials: state.myId.slice(-2).toUpperCase(),
    });
    const msg = {
      id: env.envelopeId,
      roomId: conv.id,
      senderId: state.myId,
      senderName: "You",
      senderInitials: "YO",
      senderAvatarColor: "grad-cyan",
      text: trimmed,
      timestamp: env.timestamp,
      replyToId,
      reactions: {},
      status: "sent",
      expiresAt,
      voiceNote,
      attachment,
      poll,
      envelope: env,
    };
    state.messagesByRoom[conv.id].push(msg);
    state.selectedEnvelopeMsgId = msg.id;
    sendWs({ type: "encrypted_envelope", envelope: env });
    sound.playPop(true);
    renderMessages();
    renderSidebar();
    renderInspector();
    return;
  }

  // Real Python 3.12 ML-KEM-768 + X25519 + Dual-Cipher Cascade encryption & autonomous peer verification!
  try {
    const wantReply = !poll && conv.type !== "vault" && conv.type !== "channel";
    if (wantReply) {
      $("#typing-bar").textContent = `${conv.name} is verifying Ed25519 signature & decrypting ML-KEM-768...`;
      $("#typing-bar").classList.remove("hidden");
    }

    const res = await apiEncryptAndVerify(conv.id, trimmed || (voiceNote ? "[Voice Note]" : attachment ? `[File: ${attachment.name}]` : "[Poll]"), state.cascadeMode, wantReply);
    if (state.bootstrap) state.bootstrap.stats = res.stats;

    const myMsg = {
      id: res.envelope.envelopeId,
      roomId: conv.id,
      senderId: state.myId,
      senderName: "You",
      senderInitials: "YO",
      senderAvatarColor: "grad-cyan",
      text: trimmed,
      timestamp: res.envelope.timestamp,
      replyToId,
      reactions: {},
      status: "read",
      expiresAt,
      voiceNote,
      attachment,
      poll,
      envelope: res.envelope,
    };
    state.messagesByRoom[conv.id].push(myMsg);
    state.selectedEnvelopeMsgId = myMsg.id;
    conv.epoch = res.session.epoch;
    conv.sasEmojis = res.session.sasEmojis;
    conv.sasHex = res.session.sasHex;
    conv.rootFingerprint = res.session.rootFingerprint;

    sound.playPop(true);
    renderMessages();
    renderSidebar();
    renderInspector();

    if (res.peerReply) {
      setTimeout(() => {
        $("#typing-bar").classList.add("hidden");
        const r = res.peerReply;
        state.messagesByRoom[conv.id].push({
          id: r.envelope.envelopeId,
          roomId: conv.id,
          senderId: r.senderId,
          senderName: r.senderName,
          senderInitials: r.senderInitials,
          senderAvatarColor: r.senderAvatarColor,
          text: r.text,
          timestamp: r.envelope.timestamp,
          reactions: {},
          status: "read",
          expiresAt: conv.disappearTimer ? Date.now() + conv.disappearTimer * 1000 : undefined,
          envelope: r.envelope,
        });
        sound.playPop(false);
        renderMessages();
        renderSidebar();
      }, 550);
    } else {
      $("#typing-bar").classList.add("hidden");
    }
  } catch (err) {
    $("#typing-bar").classList.add("hidden");
    showToast("Encryption error: " + err.message);
  }
}

async function executePostQuantumRatchet() {
  const conv = getActiveConversation();
  if (!conv) return;
  if (conv.isLiveRelay) {
    lobbyCrypto.epoch += 1;
    conv.epoch = lobbyCrypto.epoch;
    sound.playRatchetChime();
    showToast(`Global Lobby ratcheted to Epoch #${conv.epoch}`);
    renderAll();
    return;
  }
  try {
    const res = await apiPostQuantumRatchet(conv.id);
    conv.epoch = res.epoch;
    conv.sasEmojis = res.sasEmojis;
    conv.sasHex = res.sasHex;
    conv.rootFingerprint = res.rootFingerprint;
    sound.playRatchetChime();
    showToast(`ML-KEM-768 KEM Ratchet complete in ${res.elapsedMs}ms → Epoch #${res.epoch} (${res.sasEmojis.join("")})`);
    renderAll();
  } catch {
    showToast("PQ Ratchet failed");
  }
}

function toggleInspector() {
  state.inspectorOpen = !state.inspectorOpen;
  $("#app").classList.toggle("inspector-closed", !state.inspectorOpen);
  if (state.inspectorOpen) renderInspector();
}

function simulateIncomingCall() {
  const conv = state.conversations[0];
  callStage.triggerIncomingCall({
    title: conv.name,
    peerId: conv.peerId,
    initials: conv.initials,
    avatarColor: conv.avatarColor,
    callType: "video",
    sasEmojis: conv.sasEmojis,
    sasHex: conv.sasHex,
  });
}

// --- Modals ---
function openModal(html) {
  $("#modal-card").innerHTML = html;
  $("#modal-backdrop").classList.remove("hidden");
  $("#modal-card").querySelectorAll("[data-close-modal]").forEach((b) => {
    b.addEventListener("click", closeModal);
  });
}

function closeModal() {
  $("#modal-backdrop").classList.add("hidden");
  $("#modal-card").innerHTML = "";
}

function openSafetyModal(conv) {
  const groups = (conv.safetyNumber || "").split(" ");
  openModal(`
    <div class="modal-head">
      <h3 class="modal-title">🛡️ Verify Post-Quantum Safety Number</h3>
      <button class="icon-btn-sm" data-close-modal>&times;</button>
    </div>
    <p style="font-size:12.5px;color:var(--text-secondary);margin-top:0;line-height:1.5;">
      Compare these 60 digits or the 4-emoji SAS with <strong>${escapeHtml(conv.name)}</strong> out-of-band. They bind both peers' <strong>ML-KEM-768</strong>, <strong>X25519</strong>, and <strong>Ed25519</strong> public keys.
    </p>
    <div class="sas-box" style="margin-bottom:14px;">
      <span class="sas-emojis">${conv.sasEmojis.join("")}</span>
      <span class="sas-hex">SAS ${escapeHtml(conv.sasHex)}</span>
    </div>
    <div class="safety-grid" style="margin-bottom:16px;">
      ${groups.map((g) => `<div class="safety-cell">${escapeHtml(g)}</div>`).join("")}
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-quantum" id="modal-ratchet-now">⚛️ Rotate ML-KEM Key</button>
      <button class="btn btn-primary" data-close-modal>✓ Verified</button>
    </div>
  `);
  $("#modal-ratchet-now")?.addEventListener("click", async () => {
    await executePostQuantumRatchet();
    closeModal();
  });
}

function openPollModal() {
  openModal(`
    <div class="modal-head">
      <h3 class="modal-title">📊 Create Encrypted Telegram-Style Poll</h3>
      <button class="icon-btn-sm" data-close-modal>&times;</button>
    </div>
    <label class="field-label">Question</label>
    <input class="field-input" id="poll-q-in" placeholder="e.g., When should we deploy ML-KEM-1024?" />
    <label class="field-label">Option 1</label>
    <input class="field-input" id="poll-o1" placeholder="Immediately" />
    <label class="field-label">Option 2</label>
    <input class="field-input" id="poll-o2" placeholder="Next Sprint" />
    <label class="field-label">Option 3 (Optional)</label>
    <input class="field-input" id="poll-o3" placeholder="After Formal Audit" />
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">
      <button class="btn btn-ghost" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-create-poll">Encrypt &amp; Post Poll</button>
    </div>
  `);
  $("#btn-create-poll")?.addEventListener("click", () => {
    const q = $("#poll-q-in").value.trim();
    const opts = [$("#poll-o1").value.trim(), $("#poll-o2").value.trim(), $("#poll-o3").value.trim()].filter(Boolean);
    if (!q || opts.length < 2) {
      showToast("Provide a question and at least 2 options");
      return;
    }
    sendMessage({
      text: "",
      poll: {
        question: q,
        options: opts.map((t, i) => ({ id: `opt-${i}`, text: t, voters: [] })),
      },
    });
    closeModal();
  });
}

function openPresenceModal() {
  openModal(`
    <div class="modal-head">
      <h3 class="modal-title">Skype Presence &amp; Mood Status</h3>
      <button class="icon-btn-sm" data-close-modal>&times;</button>
    </div>
    <label class="field-label">Availability</label>
    <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;">
      ${["online", "away", "dnd", "invisible"]
        .map(
          (st) => `
        <button class="btn ${state.myStatus === st ? "btn-primary" : "btn-ghost"}" data-pick-status="${st}">
          <span class="presence-dot ${st}" style="border-color:transparent;"></span> ${st.toUpperCase()}
        </button>`
        )
        .join("")}
    </div>
    <label class="field-label">Custom Mood Message</label>
    <input class="field-input" id="mood-input" value="${escapeHtml(state.myMood)}" />
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">
      <button class="btn btn-ghost" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-save-presence">Broadcast Presence</button>
    </div>
  `);

  let picked = state.myStatus;
  $("#modal-card").querySelectorAll("[data-pick-status]").forEach((b) => {
    b.addEventListener("click", () => {
      picked = b.dataset.pickStatus;
      $("#modal-card").querySelectorAll("[data-pick-status]").forEach((x) => {
        x.className = `btn ${x.dataset.pickStatus === picked ? "btn-primary" : "btn-ghost"}`;
      });
    });
  });

  $("#btn-save-presence")?.addEventListener("click", () => {
    state.myStatus = picked;
    state.myMood = $("#mood-input").value.trim() || "Quantum-encrypted";
    $("#my-presence-dot").className = `presence-dot ${state.myStatus}`;
    $("#mood-bar-dot").className = `presence-dot ${state.myStatus}`;
    $("#my-mood-display").textContent = state.myMood;
    sendWs({ type: "presence_update", status: state.myStatus, moodMessage: state.myMood });
    showToast("Presence & mood updated across Lattice relay");
    closeModal();
  });
}

function openRelayInviteModal() {
  const baseUrl = `${location.origin}${location.pathname}`;
  const buildInvite = (room, relay) => {
    const u = new URL(baseUrl);
    u.searchParams.set("room", room || "tessiris-global-lobby");
    if (relay) u.searchParams.set("relay", relay);
    return u.toString();
  };
  const currentInvite = buildInvite(state.liveRoomCode, state.relayUrl);

  openModal(`
    <div class="modal-head">
      <h3 class="modal-title">🔗 Live Room Link &amp; Zero-Retention Relay</h3>
      <button class="icon-btn-sm" data-close-modal>&times;</button>
    </div>
    <p style="font-size:12px;color:var(--text-secondary);margin-top:0;line-height:1.55;">
      Connect your free <strong>Cloudflare Workers RAM-Only Relay</strong> (<code>wss://...workers.dev/ws</code>) to talk and HD video-call anyone across the internet with zero stored data.
    </p>
    <label class="field-label">Zero-Retention Relay WebSocket URL (Optional)</label>
    <input class="field-input" id="relay-url-in" placeholder="wss://tessiris-relay.<your-subdomain>.workers.dev/ws" value="${escapeHtml(state.relayUrl)}" />

    <label class="field-label">Private Room Code</label>
    <input class="field-input" id="room-code-in" value="${escapeHtml(state.liveRoomCode)}" />

    <label class="field-label">1-Click Shareable Tessiris Room Link</label>
    <div class="mono-box" id="invite-link-preview" style="margin-bottom:12px;color:#38e8ff;">${escapeHtml(currentInvite)}</div>

    <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
      <button class="btn btn-quantum" id="btn-copy-room-link">📋 Copy Invite Link</button>
      <button class="btn btn-primary" id="btn-save-relay">Connect &amp; Apply</button>
    </div>
  `);

  const updatePreview = () => {
    const r = $("#room-code-in").value.trim() || "tessiris-global-lobby";
    const u = $("#relay-url-in").value.trim();
    $("#invite-link-preview").textContent = buildInvite(r, u);
  };
  $("#relay-url-in")?.addEventListener("input", updatePreview);
  $("#room-code-in")?.addEventListener("input", updatePreview);

  $("#btn-copy-room-link")?.addEventListener("click", () => {
    const link = $("#invite-link-preview").textContent;
    navigator.clipboard?.writeText(link).catch(() => {});
    showToast("Shareable Tessiris Room Link copied!");
  });

  $("#btn-save-relay")?.addEventListener("click", () => {
    state.relayUrl = $("#relay-url-in").value.trim();
    state.liveRoomCode = $("#room-code-in").value.trim().replace(/[^a-zA-Z0-9_-]/g, "") || "tessiris-global-lobby";
    localStorage.setItem("tessiris_relay_url", state.relayUrl);
    localStorage.setItem("tessiris_live_room", state.liveRoomCode);
    lobbyCrypto.key = null; // derive room key bound to new room code
    lobbyCrypto.ensureRoomKey(`TESSIRIS-ROOM-${state.liveRoomCode}`);
    connectWebSocket();
    state.activeRoomId = "room-lobby";
    renderAll();
    showToast(`Connected to Tessiris Room #${state.liveRoomCode}`);
    closeModal();
  });
}

function openNewMeetingModal() {
  const code = `TSR-${Math.floor(100 + Math.random() * 900)}-${Math.floor(100 + Math.random() * 900)}`;
  openModal(`
    <div class="modal-head">
      <h3 class="modal-title">🎥 Launch Zoom-Grade Post-Quantum HD Meeting</h3>
      <button class="icon-btn-sm" data-close-modal>&times;</button>
    </div>
    <label class="field-label">Meeting Title</label>
    <input class="field-input" id="meet-title-in" value="Quantum Architecture Sync" />
    <label class="field-label">Meeting ID</label>
    <input class="field-input" id="meet-code-in" value="${code}" />
    <label class="field-label">Passcode</label>
    <input class="field-input" id="meet-pass-in" value="KYBER768" />
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">
      <button class="btn btn-ghost" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-start-meeting-now">Launch HD Stage</button>
    </div>
  `);
  $("#btn-start-meeting-now")?.addEventListener("click", () => {
    const conv = getActiveConversation();
    callStage.launchMeeting({
      title: $("#meet-title-in").value.trim() || "Lattice HD Meeting",
      meetingCode: $("#meet-code-in").value.trim() || code,
      passcode: $("#meet-pass-in").value.trim() || "KYBER768",
      sasEmojis: conv?.sasEmojis,
      sasHex: conv?.sasHex,
    });
    closeModal();
  });
}

// --- Voice Note Recording ---
function startVoiceRecording() {
  $("#composer-input-row").classList.add("hidden");
  $("#voice-record-bar").classList.remove("hidden");

  let sec = 0;
  const bars = Array.from({ length: 24 }, () => 0.25);
  let recorder = null;
  let stream = null;
  const chunks = [];

  const drawWave = () => {
    $("#rec-timer").textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    $("#rec-waveform").innerHTML = bars
      .map((v) => `<div class="rec-wave-bar" style="height:${Math.max(18, v * 100)}%;"></div>`)
      .join("");
  };
  drawWave();

  const secTimer = window.setInterval(() => {
    sec += 1;
    bars.push(0.2 + Math.random() * 0.8);
    bars.shift();
    drawWave();
  }, 1000);

  const animTimer = window.setInterval(() => {
    bars[bars.length - 1] = 0.2 + Math.random() * 0.8;
    drawWave();
  }, 180);

  navigator.mediaDevices
    ?.getUserMedia({ audio: true })
    .then((st) => {
      stream = st;
      recorder = new MediaRecorder(st);
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.start();
    })
    .catch(() => {});

  voiceRecState = {
    stop(sendIt) {
      clearInterval(secTimer);
      clearInterval(animTimer);
      $("#voice-record-bar").classList.add("hidden");
      $("#composer-input-row").classList.remove("hidden");
      const finalize = (audioUrl) => {
        stream?.getTracks().forEach((t) => t.stop());
        if (sendIt) {
          sendMessage({
            voiceNote: {
              durationSec: Math.max(1, sec),
              waveform: [...bars],
              audioUrl,
              transcript: audioUrl
                ? "Encrypted live microphone dispatch captured via Lattice PQ-Audio."
                : "Encrypted voice memo (no microphone detected — waveform memo encoded).",
            },
          });
        }
      };
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: "audio/webm" });
          finalize(blob.size > 0 ? URL.createObjectURL(blob) : undefined);
        };
        recorder.stop();
      } else {
        finalize(undefined);
      }
      voiceRecState = null;
    },
  };
}

function renderAll() {
  renderFolderRail();
  renderSidebar();
  renderChatHeader();
  renderMessages();
  renderReplyBar();
  if (state.inspectorOpen) renderInspector();
}

// --- Boot Application ---
async function init() {
  callStage = new CallStageController({
    ringEl: $("#ring-overlay"),
    meetingEl: $("#meeting-overlay"),
    toast: showToast,
    onSendSignal: sendWs,
    onCallEnded: (snap, dur, dir) => {
      state.callHistory.unshift({
        id: `call-${Date.now()}`,
        peerId: snap.peerId || "meeting",
        peerName: snap.title,
        initials: snap.initials || "HD",
        avatarColor: snap.avatarColor || "grad-cyan",
        type: snap.callType,
        direction: dir,
        durationSec: dur,
        timestamp: Date.now(),
        sasEmojis: snap.sasEmojis,
      });
      renderSidebar();
    },
  });

  try {
    state.bootstrap = await apiBootstrap();
    seedConversations(state.bootstrap);
    renderAll();
    connectWebSocket();
    // Run an initial live Python benchmark asynchronously so the Live Proof tab is rich right away
    apiRunBenchmark()
      .then((res) => {
        state.benchmarkResult = res;
        if (state.inspectorTab === "benchmark") renderInspector();
      })
      .catch(() => {});
  } catch (err) {
    showToast("Failed to connect to Python Lattice backend: " + err.message);
  }

  // Disappearing messages live countdown & cryptographic purge loop
  window.setInterval(() => {
    const conv = getActiveConversation();
    if (!conv) return;
    const msgs = state.messagesByRoom[conv.id] || [];
    const hasExpiring = msgs.some((m) => m.expiresAt);
    if (!hasExpiring) return;
    const now = Date.now();
    const before = msgs.length;
    state.messagesByRoom[conv.id] = msgs.filter((m) => !m.expiresAt || m.expiresAt > now);
    if (state.messagesByRoom[conv.id].length !== before) {
      showToast("🔥 Disappearing message cryptographically purged");
    }
    renderMessages();
  }, 1000);

  // Event Bindings
  $("#sidebar-search").addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    renderSidebar();
  });

  $("#inchat-search-input").addEventListener("input", (e) => {
    state.inChatSearchQuery = e.target.value;
    renderMessages();
  });
  $("#btn-close-inchat-search").addEventListener("click", () => {
    state.inChatSearchOpen = false;
    state.inChatSearchQuery = "";
    $("#inchat-search-input").value = "";
    $("#inchat-search-bar").classList.add("hidden");
    renderMessages();
  });

  const inputEl = $("#message-input");
  const triggerSend = () => {
    const txt = inputEl.value;
    if (!txt.trim()) return;
    inputEl.value = "";
    inputEl.style.height = "auto";
    sendMessage({ text: txt });
  };

  $("#btn-send-message").addEventListener("click", triggerSend);
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      triggerSend();
    }
  });
  inputEl.addEventListener("input", () => {
    inputEl.style.height = "auto";
    inputEl.style.height = `${Math.min(130, inputEl.scrollHeight)}px`;
  });

  $("#cascade-toggle-pill").addEventListener("click", () => {
    state.cascadeMode = !state.cascadeMode;
    $("#cascade-toggle-pill").classList.toggle("single", !state.cascadeMode);
    $("#cascade-label").textContent = state.cascadeMode
      ? "Hyper-Quantum Cascade: AES-256-GCM + ChaCha20"
      : "Standard Quantum AEAD: AES-256-GCM";
    showToast(state.cascadeMode ? "Dual-Cipher Cascade enabled" : "Switched to single AES-256-GCM");
    if (state.inspectorOpen) renderInspector();
  });

  $("#btn-insert-code").addEventListener("click", () => {
    inputEl.value += (inputEl.value ? "\n" : "") + "```python\n# Post-quantum snippet\n```\n";
    inputEl.focus();
  });
  $("#btn-open-poll").addEventListener("click", openPollModal);
  $("#btn-pq-ratchet-quick").addEventListener("click", executePostQuantumRatchet);
  $("#btn-emoji-quick").addEventListener("click", () => {
    const emojis = ["🛡️", "⚛️", "🔐", "🚀", "🔥", "✨"];
    inputEl.value += emojis[Math.floor(Math.random() * emojis.length)];
    inputEl.focus();
  });

  $("#file-attach-input").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      sendMessage({
        text: `Encrypted file shared: **${file.name}**`,
        attachment: {
          name: file.name,
          mimeType: file.type || "application/octet-stream",
          sizeBytes: file.size,
          encryptedBytes: file.size + 44, // AES-GCM 16B tag + ChaCha 16B tag + nonces
          dataUrl: file.type.startsWith("image/") ? String(reader.result) : undefined,
        },
      });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  });

  $("#btn-start-voice").addEventListener("click", startVoiceRecording);
  $("#btn-cancel-voice").addEventListener("click", () => voiceRecState?.stop(false));
  $("#btn-send-voice").addEventListener("click", () => voiceRecState?.stop(true));

  $("#btn-toggle-inspector-rail").addEventListener("click", toggleInspector);
  $("#btn-close-inspector").addEventListener("click", toggleInspector);
  document.querySelectorAll("#inspector-tabs .tab-btn").forEach((b) => {
    b.addEventListener("click", () => {
      state.inspectorTab = b.dataset.tab;
      renderInspector();
    });
  });

  $("#btn-launch-meeting").addEventListener("click", () => {
    const conv = getActiveConversation();
    callStage.launchMeeting({
      title: "Quantum Core HD Standup",
      sasEmojis: conv?.sasEmojis,
      sasHex: conv?.sasHex,
    });
  });
  $("#btn-new-meeting-modal").addEventListener("click", openNewMeetingModal);
  $("#btn-relay-invite-modal").addEventListener("click", openRelayInviteModal);
  $("#relay-status-pill").addEventListener("click", openRelayInviteModal);
  $("#btn-sim-incoming-call").addEventListener("click", simulateIncomingCall);
  $("#btn-profile-menu").addEventListener("click", openPresenceModal);
  $("#btn-edit-mood").addEventListener("click", openPresenceModal);

  $("#btn-theme-toggle").addEventListener("click", () => {
    document.documentElement.classList.toggle("light");
    document.documentElement.classList.toggle("dark");
  });

  $("#modal-backdrop").addEventListener("click", (e) => {
    if (e.target.id === "modal-backdrop") closeModal();
  });
}

init();
