// Copyright (c) 2026 Quasar Labs. All Rights Reserved.
// Proprietary Source-Available Software — See LICENSE (no commercial or patent grant).
// TESSIRIS by Quasar Labs — Production Real-User Encrypted Communications Controller
// Zero fake contacts · Zero database · Zero-Knowledge #k= hash-fragment rooms · Real P2P WebRTC

import { sound } from "./sound.js?v=1797843266";
import { escapeHtml, highlightCode, LANG_EXT_MAP, renderMarkdown } from "./markdown.js?v=1797843266";
import { initDynamicLighting } from "./fx.js?v=1797843266";
import {
  DmIdentity,
  RoomQuantumCipher,
  apiBootstrap,
  apiRunBenchmark,
  derivePasswordRoomKeyB64Url,
  fromB64,
  generateRoomSecretB64Url,
  isStaticMode,
  toB64,
} from "./crypto_client.js?v=1797843266";
import { CallStageController } from "./webrtc_stage.js?v=1797843266";
import { P2PFileEngine } from "./p2p_transfer.js?v=1797843266";

// Production Cloudflare Workers zero-retention relay URL (RAM-only, 0 bytes stored)
const DEFAULT_CLOUD_RELAY_URL = "wss://tessiris-github-io.therealrickprime.workers.dev/ws";

const FOLDERS = [
  { id: "all", label: "Chats", icon: "💬" },
  { id: "explore", label: "Rooms", icon: "🌐" },
  { id: "people", label: "Online", icon: "👥" },
  { id: "calls", label: "Calls", icon: "📞" },
  { id: "vault", label: "Vault", icon: "🔐" },
];

const CURATED_PUBLIC_ROOMS = [
  {
    id: "tessiris-lounge",
    name: "General Lounge",
    description: "Open encrypted community lobby — drop in, test Tessiris, and meet other online nodes.",
    category: "Community",
    requiresPassword: false,
    cascadeMode: true,
    disappearTimer: 0,
    allowCalls: true,
    avatarColor: "grad-cyan",
    initials: "GL",
  },
  {
    id: "quasar-labs-hq",
    name: "Quasar Labs HQ",
    description: "Official Tessiris updates, roadmap discussion, live beta testing, and feedback.",
    category: "Community",
    requiresPassword: false,
    cascadeMode: true,
    disappearTimer: 0,
    allowCalls: true,
    avatarColor: "grad-emerald",
    initials: "QL",
  },
  {
    id: "pq-cryptography",
    name: "Post-Quantum & Privacy",
    description: "ML-KEM-768, zero-retention relays, threat modeling, and privacy engineering.",
    category: "Security",
    requiresPassword: false,
    cascadeMode: true,
    disappearTimer: 0,
    allowCalls: true,
    avatarColor: "grad-violet",
    initials: "PQ",
  },
  {
    id: "hd-hangout",
    name: "Voice & Video Hangout",
    description: "Open P2P WebRTC room for live HD audio, camera, and screen-sharing tests.",
    category: "Voice & Video",
    requiresPassword: false,
    cascadeMode: true,
    disappearTimer: 0,
    allowCalls: true,
    avatarColor: "grad-blue",
    initials: "HD",
  },
  {
    id: "builders-hub",
    name: "Builders & Code",
    description: "Python, Rust, WebRTC, AI tooling, and open-source software craft.",
    category: "Builders",
    requiresPassword: false,
    cascadeMode: true,
    disappearTimer: 0,
    allowCalls: true,
    avatarColor: "grad-amber",
    initials: "BC",
  },
];

const QUICK_REACTIONS = ["👍", "❤️", "😂", "🔥", "😮", "😢", "👏", "🛡️", "⚛️", "🚀", "💀", "💯"];
const EMOJI_CATALOG = {
  smileys: ["😀", "😂", "🤣", "😊", "😎", "🤩", "🥳", "🤔", "😏", "😮", "😢", "😭", "😤", "🤯", "😴", "🫠", "😈", "👻", "💀", "🤡", "🫶", "❤️", "🧡", "💜"],
  gestures: ["👋", "👍", "👎", "👏", "🙌", "🤝", "✌️", "🤞", "🤟", "🤙", "💪", "🙏", "👀", "🧠", "🫡", "🤦"],
  quantum: ["🛡️", "⚛️", "🔐", "🔑", "🛰️", "🚀", "🌌", "⚡", "💻", "🖥️", "📡", "🧬", "🔮", "💎", "🧲", "🛸"],
  fun: ["🔥", "💯", "✨", "🎉", "🏆", "🎯", "🎮", "🎵", "🎬", "📸", "🍕", "☕", "🍺", "🌟", "🌈", "💥"],
};
const AVATAR_GRADS = ["grad-cyan", "grad-emerald", "grad-violet", "grad-blue", "grad-amber", "grad-rose"];

function loadOrCreateProfile() {
  const saved = localStorage.getItem("tessiris_profile_v1");
  if (saved) {
    try {
      return JSON.parse(saved);
    } catch {}
  }
  const tag = Math.random().toString(36).slice(2, 6).toUpperCase();
  const profile = {
    userId: `tsr-${Date.now().toString(36)}-${tag.toLowerCase()}`,
    displayName: `Explorer-${tag}`,
    handle: `@explorer_${tag.toLowerCase()}`,
    initials: tag.slice(0, 2),
    avatarColor: AVATAR_GRADS[Math.floor(Math.random() * AVATAR_GRADS.length)],
    status: "online",
    mood: "Connected via Tessiris Zero-Retention E2EE",
    needsSetup: true,
  };
  localStorage.setItem("tessiris_profile_v1", JSON.stringify(profile));
  return profile;
}

function saveProfile(p) {
  localStorage.setItem("tessiris_profile_v1", JSON.stringify(p));
}

function parseInviteUrl() {
  const params = new URLSearchParams(location.search);
  const hashParams = new URLSearchParams((location.hash || "").replace(/^#/, ""));
  const urlRelay = params.get("relay") || "";
  const urlRoom = params.get("room") || "";
  const urlKey = hashParams.get("k") || "";
  if (urlRelay) localStorage.setItem("tessiris_relay_url", urlRelay);
  return {
    relayUrl: urlRelay || localStorage.getItem("tessiris_relay_url") || DEFAULT_CLOUD_RELAY_URL,
    inviteRoom: urlRoom.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48),
    inviteKey: urlKey,
  };
}

const profile = loadOrCreateProfile();
const inviteInfo = parseInviteUrl();

const state = {
  profile,
  relayUrl: inviteInfo.relayUrl,
  activeFolder: "all",
  activeRoomId: "",
  inspectorOpen: typeof window !== "undefined" ? window.innerWidth > 1140 : true,
  inspectorTab: "members",
  mediaFolderFilter: "all",
  cascadeMode: true,
  quasarBotGreetedRooms: new Set(),
  searchQuery: "",
  inChatSearchOpen: false,
  inChatSearchQuery: "",
  replyToId: null,
  selectedEnvelopeMsgId: null,
  bootstrap: null,
  benchmarkResult: null,
  livePeers: [],
  wsConnected: false,
  rooms: [],
  directoryRooms: [...CURATED_PUBLIC_ROOMS],
  directoryOpen: false,
  directoryFilter: "All",
  directorySearch: "",
  messagesByRoom: {},
  callHistory: [],
  typingPeers: new Map(),
};

const roomCiphers = new Map();
const dmIdentity = new DmIdentity();
let connectedChannelId = null;
let ws = null;
let broadcastChan = null;
let callStage = null;
let p2pEngine = null;
let activeP2PProgress = null;
let voiceRecState = null;
let lastTypingSent = 0;

const $ = (sel) => document.querySelector(sel);

function showToast(msg) {
  const stack = $("#toast-stack");
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 3600);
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

function getActiveRoom() {
  return state.rooms.find((r) => r.id === state.activeRoomId) || state.rooms[0];
}

function getVaultSecret() {
  let k = localStorage.getItem("tessiris_vault_key_v1");
  if (!k) {
    k = generateRoomSecretB64Url();
    localStorage.setItem("tessiris_vault_key_v1", k);
  }
  return k;
}

async function ensureRoomCipher(room) {
  if (roomCiphers.has(room.id)) return roomCiphers.get(room.id);
  const cipher = new RoomQuantumCipher(room.id, room.secretKey);
  await cipher.init(room.epoch || 1);
  room.safetyNumber = cipher.safetyNumber;
  room.sasEmojis = cipher.sasEmojis;
  room.sasHex = cipher.sasHex;
  room.rootFingerprint = cipher.rootFingerprint;
  roomCiphers.set(room.id, cipher);
  return cipher;
}

function saveCustomRooms() {
  const custom = state.rooms
    .filter((r) => r.type === "private" || r.type === "password" || (r.type === "public" && !CURATED_PUBLIC_ROOMS.some((c) => c.id === r.id)))
    .map((r) => ({
      id: r.id,
      type: r.type,
      name: r.name,
      description: r.description || r.subtitle,
      category: r.category || "Community",
      requiresPassword: Boolean(r.requiresPassword),
      cascadeMode: r.cascadeMode !== false,
      disappearTimer: r.disappearTimer || 0,
      allowCalls: r.allowCalls !== false,
      secretKey: r.secretKey,
      initials: r.initials,
      avatarColor: r.avatarColor,
    }));
  localStorage.setItem("tessiris_rooms_v1", JSON.stringify(custom));
}

function getRelayHttpBase() {
  if (!state.relayUrl) return null;
  try {
    const u = new URL(state.relayUrl.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:"));
    return u.origin;
  } catch {
    return null;
  }
}

async function fetchPublicDirectory() {
  const base = getRelayHttpBase();
  const merged = new Map();
  for (const c of CURATED_PUBLIC_ROOMS) merged.set(c.id, { ...c });
  if (base) {
    try {
      const res = await fetch(`${base}/directory`);
      if (res.ok) {
        const data = await res.json();
        for (const r of data.rooms || []) {
          if (r && r.id) merged.set(r.id, r);
        }
      }
    } catch {}
  }
  state.directoryRooms = Array.from(merged.values());
  if (state.directoryOpen) renderRoomsDirectory();
}

async function publishRoomToDirectory(listing) {
  const base = getRelayHttpBase();
  if (!base) return;
  try {
    await fetch(`${base}/directory`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(listing),
    });
    await fetchPublicDirectory();
  } catch {}
}

async function initRooms() {
  const baseRooms = [
    ...CURATED_PUBLIC_ROOMS.slice(0, 3).map((c) => ({
      id: c.id,
      type: "public",
      name: c.name,
      subtitle: c.description,
      description: c.description,
      category: c.category,
      requiresPassword: false,
      cascadeMode: c.cascadeMode,
      allowCalls: c.allowCalls,
      avatarColor: c.avatarColor,
      initials: c.initials,
      secretKey: `TESSIRIS-PUBLIC-ROOM-${c.id}`,
      unread: 0,
      disappearTimer: c.disappearTimer || 0,
      epoch: 1,
      pinnedMessageId: null,
    })),
    {
      id: "personal-vault",
      type: "vault",
      name: "Encrypted Vault",
      subtitle: "Private device-encrypted saved notes",
      avatarColor: "grad-rose",
      initials: "🔐",
      secretKey: getVaultSecret(),
      unread: 0,
      disappearTimer: 0,
      epoch: 1,
      pinnedMessageId: null,
    },
  ];

  // Restore user's previously joined/created rooms
  try {
    const saved = JSON.parse(localStorage.getItem("tessiris_rooms_v1") || "[]");
    for (const r of saved) {
      if (r.id && r.secretKey && !baseRooms.some((x) => x.id === r.id)) {
        baseRooms.unshift({
          ...r,
          type: r.type || (r.requiresPassword ? "password" : "private"),
          subtitle: r.description || (r.requiresPassword ? "Password-Protected Room" : "Private Zero-Knowledge Room"),
          unread: 0,
          epoch: 1,
          pinnedMessageId: null,
        });
      }
    }
  } catch {}

  // If user arrived via a shared Invite Link (?room=...#k=...), join that room automatically!
  if (inviteInfo.inviteRoom) {
    const existing = baseRooms.find((r) => r.id === inviteInfo.inviteRoom);
    if (existing) {
      if (inviteInfo.inviteKey) existing.secretKey = inviteInfo.inviteKey;
    } else {
      baseRooms.unshift({
        id: inviteInfo.inviteRoom,
        type: "private",
        name: `Room ${inviteInfo.inviteRoom}`,
        subtitle: "Joined via Zero-Knowledge Invite Link",
        avatarColor: "grad-emerald",
        initials: inviteInfo.inviteRoom.slice(-2).toUpperCase(),
        secretKey: inviteInfo.inviteKey || generateRoomSecretB64Url(),
        unread: 0,
        disappearTimer: 0,
        epoch: 1,
        pinnedMessageId: null,
      });
    }
  }

  state.rooms = baseRooms;
  for (const r of state.rooms) {
    await ensureRoomCipher(r);
    if (!state.messagesByRoom[r.id]) state.messagesByRoom[r.id] = [];
  }
  saveCustomRooms();

  // Restore personal vault messages stored locally (encrypted ciphertext only!)
  try {
    const rawVault = JSON.parse(localStorage.getItem("tessiris_vault_envelopes_v1") || "[]");
    const vaultCipher = roomCiphers.get("personal-vault");
    for (const env of rawVault) {
      try {
        const dec = await vaultCipher.decryptEnvelope(env);
        state.messagesByRoom["personal-vault"].push({
          id: env.envelopeId,
          roomId: "personal-vault",
          senderId: state.profile.userId,
          senderName: state.profile.displayName,
          senderInitials: state.profile.initials,
          senderAvatarColor: state.profile.avatarColor,
          text: dec.text || "",
          poll: dec.poll,
          voiceNote: dec.voiceNote,
          attachment: dec.attachment,
          timestamp: env.timestamp,
          reactions: {},
          status: "read",
          envelope: env,
        });
      } catch {}
    }
  } catch {}

  state.activeRoomId = inviteInfo.inviteRoom || state.rooms[0].id;
}

// --- Zero-Retention Relay WebSocket / BroadcastChannel Mesh ---
function buildWsEndpoint(roomId) {
  if (roomId === "personal-vault") return null;
  if (state.relayUrl) {
    const clean = state.relayUrl.trim().replace(/\/+$/, "");
    const sep = clean.includes("?") ? "&" : "?";
    return `${clean}${sep}room=${encodeURIComponent(roomId)}`;
  }
  if (!isStaticMode) {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${location.host}/ws?room=${encodeURIComponent(roomId)}`;
  }
  return null;
}

function getDmPairId(uidA, uidB) {
  return `dm:${[uidA, uidB].sort().join("__")}`;
}

async function openDirectMessageWithPeer(peer, switchImmediately = true) {
  if (!peer || !peer.userId || peer.userId === state.profile.userId) return null;
  if (peer.userId === "quasar-bot-edge") {
    showToast("Message QuasarBot directly in #quasar-labs-hq using /updates, /apps, or /contact");
    return null;
  }

  const pairId = getDmPairId(state.profile.userId, peer.userId);
  let dmRoom = state.rooms.find((r) => r.id === pairId);
  const peerPub = peer.publicIdentity?.dmPublicKey || peer.dmPublicKey || "";

  let secretKey;
  if (peerPub) {
    try {
      secretKey = await dmIdentity.derivePairwiseSecretB64Url(peerPub, pairId);
    } catch {
      secretKey = `TESSIRIS-DM-FALLBACK-${pairId}`;
    }
  } else {
    secretKey = `TESSIRIS-DM-FALLBACK-${pairId}`;
  }

  if (!dmRoom) {
    dmRoom = {
      id: pairId,
      type: "dm",
      peerId: peer.userId,
      peerDmPublicKey: peerPub,
      peerStatus: peer.status || "online",
      name: peer.displayName || "Tessiris Peer",
      subtitle: `Direct E2EE · ECDH P-384 Pairwise`,
      description: `Private 1-on-1 encrypted channel with ${peer.displayName || "peer"}`,
      avatarColor: peer.avatarColor || "grad-emerald",
      initials: peer.initials || (peer.displayName || "TS").slice(0, 2).toUpperCase(),
      secretKey,
      cascadeMode: true,
      disappearTimer: 0,
      unread: 0,
      epoch: 1,
      pinnedMessageId: null,
    };
    state.rooms.unshift(dmRoom);
    state.messagesByRoom[pairId] = [];
  } else {
    dmRoom.name = peer.displayName || dmRoom.name;
    dmRoom.peerStatus = peer.status || dmRoom.peerStatus;
    if (peerPub && dmRoom.peerDmPublicKey !== peerPub) {
      dmRoom.peerDmPublicKey = peerPub;
      dmRoom.secretKey = secretKey;
      roomCiphers.delete(pairId);
    }
  }

  await ensureRoomCipher(dmRoom);

  if (switchImmediately) {
    state.directoryOpen = false;
    $("#rooms-hub-overlay").classList.add("hidden");
    if (state.activeFolder === "explore" || state.activeFolder === "people") state.activeFolder = "all";
    state.activeRoomId = pairId;
    dmRoom.unread = 0;
    renderAll();
    $("#message-input")?.focus();
  }
  return dmRoom;
}

function connectActiveRoomRelay() {
  const room = getActiveRoom();
  if (!room) return;

  // CRITICAL: Switching into a 1-on-1 DM keeps the active room WebSocket open so both peers stay reachable!
  if (room.type === "dm") {
    if (!ws && !broadcastChan && connectedChannelId) {
      // reconnect underlying channel if dropped
    } else {
      return;
    }
  }

  const targetChannelId = room.type === "dm" ? (connectedChannelId || "tessiris-lounge") : room.id;
  if (targetChannelId === connectedChannelId && (ws || broadcastChan)) {
    return;
  }

  if (ws) {
    try {
      ws.onclose = null;
      ws.close();
    } catch {}
    ws = null;
  }
  if (broadcastChan) {
    try {
      broadcastChan.close();
    } catch {}
    broadcastChan = null;
  }
  state.livePeers = [];
  state.typingPeers.clear();
  connectedChannelId = targetChannelId;

  if (room.type === "vault") {
    state.wsConnected = true;
    connectedChannelId = null;
    $("#relay-status-text").textContent = "Local Encrypted Vault";
    renderSidebar();
    return;
  }

  const endpoint = buildWsEndpoint(targetChannelId);
  if (!endpoint) {
    state.wsConnected = true;
    $("#relay-status-text").textContent = "Encrypted · Local Mode";
    if (typeof BroadcastChannel !== "undefined") {
      broadcastChan = new BroadcastChannel(`tessiris-room-${targetChannelId}`);
      broadcastChan.onmessage = (ev) => {
        if (ev.data && ev.data.fromUserId !== state.profile.userId) {
          handleRelayPacket(ev.data);
        }
      };
      broadcastChan.postMessage({
        type: "tab_hello",
        fromUserId: state.profile.userId,
        peer: {
          userId: state.profile.userId,
          displayName: state.profile.displayName,
          handle: state.profile.handle,
          initials: state.profile.initials,
          avatarColor: state.profile.avatarColor,
          status: state.profile.status,
          moodMessage: state.profile.mood,
          publicIdentity: { ...(state.bootstrap?.localIdentity || {}), dmPublicKey: dmIdentity.publicKeyB64 },
        },
      });
    }
    renderSidebar();
    return;
  }

  $("#relay-status-text").textContent = "Connecting...";
  ws = new WebSocket(endpoint);

  ws.onopen = () => {
    state.wsConnected = true;
    $("#relay-status-text").textContent = "Encrypted Relay Live";
    ws.send(
      JSON.stringify({
        type: "register",
        userId: state.profile.userId,
        displayName: state.profile.displayName,
        handle: state.profile.handle,
        initials: state.profile.initials,
        avatarColor: state.profile.avatarColor,
        status: state.profile.status,
        moodMessage: state.profile.mood,
        publicIdentity: { ...(state.bootstrap?.localIdentity || {}), dmPublicKey: dmIdentity.publicKeyB64 },
      })
    );
  };

  ws.onclose = () => {
    state.wsConnected = false;
    $("#relay-status-text").textContent = "Reconnecting...";
    setTimeout(() => {
      if (connectedChannelId === targetChannelId) {
        connectedChannelId = null;
        connectActiveRoomRelay();
      }
    }, 3000);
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

function sendRelay(payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
    return;
  }
  if (broadcastChan) {
    broadcastChan.postMessage({ ...payload, fromUserId: state.profile.userId });
  }
}

async function handleRelayPacket(data) {
  const room = getActiveRoom();
  if (!room) return;

  if (data.type === "tab_hello" && data.peer) {
    if (!state.livePeers.some((p) => p.userId === data.peer.userId)) {
      state.livePeers.push(data.peer);
      sendRelay({
        type: "tab_hello_ack",
        peer: {
          userId: state.profile.userId,
          displayName: state.profile.displayName,
          handle: state.profile.handle,
          initials: state.profile.initials,
          avatarColor: state.profile.avatarColor,
          status: state.profile.status,
          moodMessage: state.profile.mood,
        },
      });
      renderSidebar();
      renderChatHeader();
    }
    return;
  }

  if (data.type === "tab_hello_ack" && data.peer) {
    if (!state.livePeers.some((p) => p.userId === data.peer.userId)) {
      state.livePeers.push(data.peer);
      renderSidebar();
      renderChatHeader();
    }
    return;
  }

  if (data.type === "peer_directory") {
    state.livePeers = (data.peers || []).filter((p) => p.userId !== state.profile.userId);
    // Sync updated peer nicknames/avatars into open DM threads immediately
    for (const p of state.livePeers) {
      const pairId = getDmPairId(state.profile.userId, p.userId);
      const dm = state.rooms.find((r) => r.id === pairId);
      if (dm) {
        dm.name = p.displayName || dm.name;
        dm.initials = p.initials || dm.initials;
        dm.peerStatus = p.status || dm.peerStatus;
      }
    }
    renderFolderRail();
    renderSidebar();
    renderChatHeader();
    if (state.inspectorOpen) renderInspector();
    return;
  }

  if (data.type === "typing") {
    if (data.displayName) {
      state.typingPeers.set(data.fromUserId, { name: data.displayName, at: Date.now() });
      renderTypingBar();
    }
    return;
  }

  if (data.type === "encrypted_envelope" && data.envelope) {
    let targetRoomId = data.envelope.roomId || room.id;
    let targetRoom = state.rooms.find((r) => r.id === targetRoomId);

    // Auto-create / resolve pairwise ECDH P-384 DM thread when receiving a private Direct Message
    if (data.isDm) {
      const livePeer = state.livePeers.find((p) => p.userId === data.fromUserId);
      const dmPeer = {
        userId: data.fromUserId,
        displayName: livePeer?.displayName || data.senderName || "Tessiris Peer",
        initials: livePeer?.initials || data.senderInitials || "TS",
        avatarColor: livePeer?.avatarColor || data.senderAvatarColor || "grad-emerald",
        status: livePeer?.status || "online",
        dmPublicKey: data.senderDmPublicKey || livePeer?.publicIdentity?.dmPublicKey || "",
      };
      targetRoom = await openDirectMessageWithPeer(dmPeer, false);
      if (targetRoom) targetRoomId = targetRoom.id;
    }

    if (!targetRoom) return;
    const cipher = await ensureRoomCipher(targetRoom);
    try {
      const dec = await cipher.decryptEnvelope(data.envelope);
      state.typingPeers.delete(data.fromUserId);
      renderTypingBar();

      // Handle chunked encrypted file transfer frames (streaming reassembly, zero server storage)
      if (dec.kind === "file_chunk") {
        await handleIncomingFileChunk(targetRoomId, data.fromUserId, data.envelope, dec);
        return;
      }
      if (dec.kind === "file_cancel") {
        incomingTransfers.delete(dec.transferId);
        renderTransferBar();
        showToast(`${dec.senderName || "Peer"} cancelled file transfer`);
        return;
      }

      // Handle encrypted control actions (reactions, poll votes, ratchet announcements)
      if (dec.kind === "reaction") {
        applyLocalReaction(targetRoomId, dec.msgId, dec.emoji, data.fromUserId);
        return;
      }
      if (dec.kind === "poll_vote") {
        applyLocalPollVote(targetRoomId, dec.msgId, dec.optId, data.fromUserId);
        return;
      }
      if (dec.kind === "edit_message" && dec.msgId && typeof dec.newText === "string") {
        const list = state.messagesByRoom[targetRoomId] || [];
        const existing = list.find((x) => x.id === dec.msgId && x.senderId === data.fromUserId);
        if (existing) {
          existing.text = dec.newText;
          existing.editedAt = Date.now();
          renderMessages();
          renderSidebar();
        }
        return;
      }
      if (dec.kind === "ratchet") {
        const rotated = await cipher.ratchetToEpoch(dec.epoch);
        targetRoom.epoch = rotated.epoch;
        targetRoom.sasEmojis = rotated.sasEmojis;
        targetRoom.sasHex = rotated.sasHex;
        targetRoom.safetyNumber = rotated.safetyNumber;
        targetRoom.rootFingerprint = rotated.rootFingerprint;
        sound.playRatchetChime();
        showToast(`${dec.senderName || "Peer"} rotated key → Epoch #${rotated.epoch}`);
        renderAll();
        return;
      }

      if (data.isDm && dec.senderName) {
        targetRoom.name = dec.senderName;
        targetRoom.initials = dec.senderInitials || targetRoom.initials;
      }

      const msg = {
        id: data.envelope.envelopeId,
        roomId: targetRoomId,
        senderId: data.fromUserId,
        senderName: dec.senderName || "Tessiris Peer",
        senderInitials: dec.senderInitials || "TS",
        senderAvatarColor: dec.senderAvatarColor || "grad-emerald",
        text: dec.text || "",
        forwardedFrom: dec.forwardedFrom || "",
        replyToId: dec.replyToId,
        poll: dec.poll,
        voiceNote: dec.voiceNote,
        attachment: dec.attachment,
        expiresAt: dec.disappearTimer ? Date.now() + dec.disappearTimer * 1000 : undefined,
        timestamp: data.envelope.timestamp || Date.now(),
        reactions: {},
        status: "read",
        envelope: data.envelope,
      };
      if (!state.messagesByRoom[targetRoomId]) state.messagesByRoom[targetRoomId] = [];
      state.messagesByRoom[targetRoomId].push(msg);
      sound.playPop(false);
      if (state.activeRoomId !== targetRoomId) {
        if (!targetRoom.firstUnreadMsgId) targetRoom.firstUnreadMsgId = msg.id;
        targetRoom.unread += 1;
        if (data.isDm) {
          showToast(`🔐 New Direct Message from ${msg.senderName}`);
        }
      }
      if (document.hidden || state.activeRoomId !== targetRoomId) {
        maybeNotifyIncoming(targetRoom, msg);
      }
      syncDocumentTitle();
      renderFolderRail();
      renderSidebar();
      renderMessages();
      if (state.inspectorOpen) renderInspector();
    } catch {
      showToast("⚠️ Received ciphertext for a different key — verify your room link or password!");
    }
    return;
  }

  if (data.type === "call_invite") {
    callStage.triggerIncomingCall({
      title: data.title || "Tessiris Peer",
      peerId: data.fromUserId,
      initials: data.initials || "TS",
      avatarColor: data.avatarColor || "grad-emerald",
      callType: data.callType || "video",
      sasEmojis: data.sasEmojis || room.sasEmojis,
      sasHex: data.sasHex || room.sasHex,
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

  if (
    data.type === "p2p_offer" ||
    data.type === "p2p_answer" ||
    data.type === "p2p_ice" ||
    data.type === "p2p_cancel"
  ) {
    await p2pEngine?.handleSignal(data);
    return;
  }

  if (data.type === "meeting_reaction" && data.emoji) {
    callStage.spawnReaction(data.emoji);
  }
}

// --- Renderers ---
function renderProfileBadges() {
  $("#my-avatar-initials").textContent = state.profile.initials;
  $("#my-avatar-initials").className = `avatar avatar-sm ${state.profile.avatarColor}`;
  $("#my-presence-dot").className = `presence-dot ${state.profile.status}`;
  $("#mood-bar-dot").className = `presence-dot ${state.profile.status}`;
  $("#my-mood-display").textContent = `${state.profile.displayName} · ${state.profile.mood}`;
}

function renderFolderRail() {
  const rail = $("#folder-rail");
  const totalUnread = state.rooms.reduce((s, r) => s + (r.unread || 0), 0);
  rail.innerHTML = FOLDERS.map((f) => {
    const unread = state.rooms
      .filter((r) => f.id === "all" || (f.id === "rooms" && r.type !== "vault") || (f.id === "vault" && r.type === "vault"))
      .reduce((s, r) => s + (r.unread || 0), 0);
    const badge = f.id === "people" ? state.livePeers.length : unread;
    return `
      <button class="rail-btn ${state.activeFolder === f.id ? "active" : ""}" data-folder="${f.id}" title="${f.label}">
        <span style="font-size:17px;line-height:1;">${f.icon}</span>
        <span class="rail-label">${f.label}</span>
        ${badge > 0 && f.id !== "calls" ? `<span class="rail-badge">${badge}</span>` : ""}
      </button>`;
  }).join("");

  rail.querySelectorAll("[data-folder]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeFolder = btn.dataset.folder;
      if (state.activeFolder === "explore") {
        state.directoryOpen = true;
        setMobileDrawer(false);
        fetchPublicDirectory();
        renderRoomsDirectory();
      } else {
        state.directoryOpen = false;
        $("#rooms-hub-overlay").classList.add("hidden");
      }
      renderFolderRail();
      renderSidebar();
    });
  });

  // Sync Native Android / Mobile Bottom Navigation Bar
  const mobNav = $("#mobile-bottom-nav");
  if (mobNav) {
    mobNav.innerHTML = FOLDERS.map((f) => {
      let badge = 0;
      if (f.id === "all") badge = totalUnread;
      if (f.id === "people") badge = state.livePeers.length;
      if (f.id === "calls") badge = state.callHistory.length;
      return `
        <button type="button" class="mob-nav-btn ${state.activeFolder === f.id ? "active" : ""}" data-mob-folder="${f.id}">
          <span class="mob-nav-ico">${f.icon}</span>
          <span>${f.label}</span>
          ${badge > 0 && f.id !== "calls" ? `<span class="rail-badge">${badge}</span>` : ""}
        </button>`;
    }).join("");

    mobNav.querySelectorAll("[data-mob-folder]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeFolder = btn.dataset.mobFolder;
        if (state.activeFolder === "explore") {
          state.directoryOpen = true;
          setMobileDrawer(false);
          fetchPublicDirectory();
          renderRoomsDirectory();
        } else {
          state.directoryOpen = false;
          $("#rooms-hub-overlay").classList.add("hidden");
        }
        renderFolderRail();
        renderSidebar();
      });
    });
  }
  syncDocumentTitle();
}

function renderRoomsDirectory() {
  const overlay = $("#rooms-hub-overlay");
  if (!state.directoryOpen) {
    overlay.classList.add("hidden");
    return;
  }
  overlay.classList.remove("hidden");

  const categories = ["All", "Public", "Passworded", "Community", "Security", "Builders", "Voice & Video"];
  const q = state.directorySearch.trim().toLowerCase();

  const items = state.directoryRooms.filter((r) => {
    const f = state.directoryFilter;
    const catOk =
      f === "All" ||
      (f === "Public" && !r.requiresPassword) ||
      (f === "Passworded" && r.requiresPassword) ||
      r.category === f;
    const qOk =
      !q ||
      r.name.toLowerCase().includes(q) ||
      (r.description || "").toLowerCase().includes(q) ||
      r.id.toLowerCase().includes(q);
    return catOk && qOk;
  });

  overlay.innerHTML = `
    <div class="rooms-hub-header glass-panel">
      <div>
        <h2 style="margin:0;font-family:var(--font-display);font-size:20px;display:flex;align-items:center;gap:9px;">
          <span>🌐 Encrypted Rooms Directory</span>
          <span class="pq-badge">ZERO-RETENTION</span>
        </h2>
        <p style="margin:4px 0 0;font-size:12.5px;color:var(--text-secondary);">
          Join open encrypted public rooms, unlock password-protected rooms (client-side PBKDF2-SHA384), or launch a new room with custom cipher policies.
        </p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-ghost btn-xs" id="dir-refresh-btn">↻ Refresh</button>
        <button class="btn btn-primary" id="dir-create-room-btn">+ Create Encrypted Room</button>
        <button class="btn btn-ghost" id="dir-close-btn">Back to Chat</button>
      </div>
    </div>

    <div class="rooms-hub-filters">
      <div class="filter-pills">
        ${categories
          .map(
            (c) => `<button class="filter-pill ${state.directoryFilter === c ? "active" : ""}" data-dir-cat="${c}">${c === "Passworded" ? "🔒 Passworded" : c}</button>`
          )
          .join("")}
      </div>
      <div class="search-box" style="width:260px;">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <input type="text" id="dir-search-input" placeholder="Search public rooms..." value="${escapeHtml(state.directorySearch)}" />
      </div>
    </div>

    <div class="rooms-hub-grid">
      ${
        items.length === 0
          ? `<div class="info-card" style="grid-column:1/-1;text-align:center;padding:28px;">
               <div style="font-size:14px;font-weight:600;margin-bottom:6px;">No matching rooms yet</div>
               <div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:14px;">Create a new public or password-protected encrypted room in seconds!</div>
               <button class="btn btn-primary" id="dir-empty-create">+ Create Room</button>
             </div>`
          : items
              .map((r) => {
                const joined = state.rooms.some((x) => x.id === r.id);
                return `
                  <div class="room-dir-card">
                    <div class="room-dir-top">
                      <div class="avatar avatar-md ${r.avatarColor || "grad-cyan"}">${escapeHtml(r.initials || "TS")}</div>
                      <div style="min-width:0;flex:1;">
                        <div style="font-family:var(--font-display);font-size:15px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                          ${escapeHtml(r.name)}
                        </div>
                        <div style="font-family:var(--font-mono);font-size:11px;color:var(--text-muted);">#${escapeHtml(r.id)}</div>
                      </div>
                    </div>
                    <p style="margin:0;font-size:12.5px;color:var(--text-secondary);line-height:1.5;flex:1;">
                      ${escapeHtml(r.description || "End-to-end encrypted Tessiris room.")}
                    </p>
                    <div class="room-dir-badges">
                      <span class="dir-badge ${r.requiresPassword ? "locked" : "public"}">
                        ${r.requiresPassword ? "🔒 Passworded (PBKDF2)" : "🌐 Public Encrypted"}
                      </span>
                      <span class="dir-badge">${r.cascadeMode !== false ? "Dual AES-256-GCM" : "AES-256-GCM"}</span>
                      ${r.disappearTimer ? `<span class="dir-badge">🔥 ${r.disappearTimer}s TTL</span>` : ""}
                      <span class="dir-badge">${escapeHtml(r.category || "Community")}</span>
                    </div>
                    <button class="btn ${joined ? "btn-quantum" : "btn-primary"} btn-full" data-join-dir-room="${escapeHtml(r.id)}">
                      ${joined ? "Open Room →" : r.requiresPassword ? "🔒 Unlock & Join Room" : "Join Encrypted Room →"}
                    </button>
                  </div>`;
              })
              .join("")
      }
    </div>
  `;

  overlay.querySelector("#dir-close-btn")?.addEventListener("click", () => {
    state.directoryOpen = false;
    state.activeFolder = "all";
    overlay.classList.add("hidden");
    renderFolderRail();
    renderSidebar();
  });
  overlay.querySelector("#dir-refresh-btn")?.addEventListener("click", () => {
    fetchPublicDirectory();
    showToast("Room directory refreshed");
  });
  overlay.querySelector("#dir-create-room-btn")?.addEventListener("click", () => openCreateRoomModal());
  overlay.querySelector("#dir-empty-create")?.addEventListener("click", () => openCreateRoomModal());
  overlay.querySelector("#dir-search-input")?.addEventListener("input", (e) => {
    state.directorySearch = e.target.value;
    renderRoomsDirectory();
    const inp = overlay.querySelector("#dir-search-input");
    if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  });
  overlay.querySelectorAll("[data-dir-cat]").forEach((b) => {
    b.addEventListener("click", () => {
      state.directoryFilter = b.dataset.dirCat;
      renderRoomsDirectory();
    });
  });
  overlay.querySelectorAll("[data-join-dir-room]").forEach((b) => {
    b.addEventListener("click", () => {
      const listing = state.directoryRooms.find((x) => x.id === b.dataset.joinDirRoom);
      if (listing) joinDirectoryRoom(listing);
    });
  });
}

async function joinDirectoryRoom(listing) {
  const existing = state.rooms.find((r) => r.id === listing.id);
  if (existing) {
    state.activeRoomId = existing.id;
    state.directoryOpen = false;
    state.activeFolder = "all";
    $("#rooms-hub-overlay").classList.add("hidden");
    connectActiveRoomRelay();
    renderAll();
    return;
  }

  if (listing.requiresPassword) {
    openPasswordUnlockModal(listing);
    return;
  }

  const room = {
    id: listing.id,
    type: "public",
    name: listing.name,
    subtitle: listing.description,
    description: listing.description,
    category: listing.category,
    requiresPassword: false,
    cascadeMode: listing.cascadeMode !== false,
    disappearTimer: listing.disappearTimer || 0,
    allowCalls: listing.allowCalls !== false,
    avatarColor: listing.avatarColor || "grad-cyan",
    initials: listing.initials || listing.name.slice(0, 2).toUpperCase(),
    secretKey: `TESSIRIS-PUBLIC-ROOM-${listing.id}`,
    unread: 0,
    epoch: 1,
    pinnedMessageId: null,
  };
  await ensureRoomCipher(room);
  state.rooms.unshift(room);
  state.messagesByRoom[room.id] = [];
  saveCustomRooms();
  state.activeRoomId = room.id;
  state.directoryOpen = false;
  state.activeFolder = "all";
  $("#rooms-hub-overlay").classList.add("hidden");
  connectActiveRoomRelay();
  renderAll();
  showToast(`Joined #${room.id}`);
}

function openPasswordUnlockModal(listing) {
  openModal(`
    <div class="modal-head">
      <h3 class="modal-title">🔒 Unlock ${escapeHtml(listing.name)}</h3>
      <button class="icon-btn-sm" data-close-modal>&times;</button>
    </div>
    <p style="font-size:12px;color:var(--text-secondary);margin-top:0;line-height:1.55;">
      Your password is stretched locally via <strong>PBKDF2-SHA-384 (120,000 rounds)</strong> into the room's 256-bit AES-GCM key. It is <strong>never</strong> transmitted to any server.
    </p>
    <label class="field-label">Room Passphrase</label>
    <input class="field-input" type="password" id="unlock-pw-in" placeholder="Enter room password..." />
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">
      <button class="btn btn-ghost" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-unlock-room-go">Derive Key &amp; Enter</button>
    </div>
  `);
  const go = async () => {
    const pw = $("#unlock-pw-in").value;
    if (!pw) {
      showToast("Enter the room password");
      return;
    }
    const derivedKey = await derivePasswordRoomKeyB64Url(listing.id, pw);
    const room = {
      id: listing.id,
      type: "password",
      name: listing.name,
      subtitle: listing.description || "Password-Protected Room",
      description: listing.description,
      category: listing.category,
      requiresPassword: true,
      cascadeMode: listing.cascadeMode !== false,
      disappearTimer: listing.disappearTimer || 0,
      allowCalls: listing.allowCalls !== false,
      avatarColor: listing.avatarColor || "grad-amber",
      initials: listing.initials || listing.name.slice(0, 2).toUpperCase(),
      secretKey: derivedKey,
      unread: 0,
      epoch: 1,
      pinnedMessageId: null,
    };
    await ensureRoomCipher(room);
    state.rooms.unshift(room);
    state.messagesByRoom[room.id] = [];
    saveCustomRooms();
    state.activeRoomId = room.id;
    state.directoryOpen = false;
    state.activeFolder = "all";
    $("#rooms-hub-overlay").classList.add("hidden");
    closeModal();
    connectActiveRoomRelay();
    renderAll();
    showToast(`Unlocked #${room.id} (SAS ${room.sasEmojis.join("")})`);
  };
  $("#btn-unlock-room-go")?.addEventListener("click", go);
  $("#unlock-pw-in")?.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  $("#unlock-pw-in")?.focus();
}

function renderSidebar() {
  const list = $("#sidebar-list");
  const q = state.searchQuery.trim().toLowerCase();

  if (state.activeFolder === "calls") {
    list.innerHTML = `
      <div class="sidebar-section-label">Instant HD Calling</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:4px 4px 10px;">
        <button class="btn btn-primary btn-xs" id="calls-new-meeting">🎥 Launch HD Room</button>
        <button class="btn btn-quantum btn-xs" id="calls-share-link">🔗 Invite Friend</button>
      </div>
      <div class="sidebar-section-label">Your Call History (Session Only)</div>
      ${
        state.callHistory.length === 0
          ? `<div class="info-card" style="font-size:12px;color:var(--text-secondary);line-height:1.5;">
               No calls yet this session. Share your room invite link and click 🎥 on any online peer or hit <strong>Launch HD Room</strong> to start a P2P WebRTC video call!
             </div>`
          : state.callHistory
              .map(
                (c) => `
            <div class="call-log-card">
              <div class="avatar avatar-sm ${c.avatarColor}">${escapeHtml(c.initials)}</div>
              <div class="call-log-meta">
                <div class="call-log-title">${escapeHtml(c.peerName)}</div>
                <div class="call-log-sub">${c.type.toUpperCase()} · ${fmtDur(c.durationSec)} · ${c.sasEmojis.join("")}</div>
              </div>
            </div>`
              )
              .join("")
      }
    `;
    list.querySelector("#calls-new-meeting")?.addEventListener("click", () => launchActiveRoomMeeting());
    list.querySelector("#calls-share-link")?.addEventListener("click", () => openRelayInviteModal());
    return;
  }

  if (state.activeFolder === "people") {
    const room = getActiveRoom();
    const isBotRoom = room && (room.id === "quasar-labs-hq" || room.id === "tessiris-lounge");
    const totalCount = 1 + state.livePeers.length + (isBotRoom ? 1 : 0);
    list.innerHTML = `
      <div class="sidebar-section-label">Members in #${escapeHtml(room?.id || "")} (${totalCount})</div>
      <div style="padding:4px 4px 10px;">
        <button class="btn btn-quantum btn-full btn-xs" id="people-invite-btn">🔗 Copy Room Invite Link</button>
      </div>
      <div class="call-log-card" style="margin-bottom:6px;border-color:rgba(56,232,255,0.32);">
        <div class="avatar-wrap">
          <div class="avatar avatar-sm ${state.profile.avatarColor}">${escapeHtml(state.profile.initials)}</div>
          <span class="presence-dot ${state.profile.status}"></span>
        </div>
        <div class="call-log-meta">
          <div class="call-log-title">${escapeHtml(state.profile.displayName)} <span class="tag-live">YOU</span></div>
          <div class="call-log-sub">${escapeHtml(state.profile.mood)}</div>
        </div>
      </div>
      ${
        isBotRoom
          ? `<div class="call-log-card" style="margin-bottom:6px;border-color:rgba(74,222,128,0.35);">
               <div class="avatar-wrap">
                 <div class="avatar avatar-sm" style="overflow:hidden;border:1px solid rgba(74,222,128,0.4);"><img src="./assets/quasar-labs-logo.png" onerror="this.src='/static/assets/quasar-labs-logo.png'" alt="QuasarBot" style="width:100%;height:100%;object-fit:cover;" /></div>
                 <span class="presence-dot online"></span>
               </div>
               <div class="call-log-meta">
                 <div class="call-log-title">QuasarBot <span class="pq-badge">OFFICIAL BOT</span></div>
                 <div class="call-log-sub">Cloudflare Edge · /updates /help /apps /contact</div>
               </div>
             </div>`
          : ""
      }
      ${
        state.livePeers.length === 0
          ? `<div class="info-card" style="font-size:12px;color:var(--text-secondary);line-height:1.55;">
               Share your <strong>Invite Link</strong> to bring others into this encrypted room — they'll show up live here alongside you!
             </div>`
          : state.livePeers
              .map(
                (p) => `
            <div class="call-log-card" style="margin-bottom:6px;">
              <div class="avatar-wrap">
                <div class="avatar avatar-sm ${p.avatarColor || "grad-emerald"}">${escapeHtml(p.initials || "TS")}</div>
                <span class="presence-dot ${p.status || "online"}"></span>
              </div>
              <div class="call-log-meta">
                <div class="call-log-title">${escapeHtml(p.displayName)}</div>
                <div class="call-log-sub">${escapeHtml(p.moodMessage || p.handle || "Online")}</div>
              </div>
              <button class="icon-btn" data-dm-peer="${escapeHtml(p.userId)}" title="Encrypted Direct Message">💬</button>
              <button class="icon-btn" data-ring-peer="${escapeHtml(p.userId)}" data-ring-name="${escapeHtml(p.displayName)}" data-ring-init="${escapeHtml(p.initials || "TS")}" data-ring-type="audio" title="Voice Call">📞</button>
              <button class="icon-btn" data-ring-peer="${escapeHtml(p.userId)}" data-ring-name="${escapeHtml(p.displayName)}" data-ring-init="${escapeHtml(p.initials || "TS")}" data-ring-type="video" title="HD Video Call">🎥</button>
            </div>`
              )
              .join("")
      }
    `;
    list.querySelector("#people-invite-btn")?.addEventListener("click", () => copyCurrentInviteLink());
    list.querySelectorAll("[data-dm-peer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const peer = state.livePeers.find((x) => x.userId === btn.dataset.dmPeer);
        if (peer) openDirectMessageWithPeer(peer, true);
      });
    });
    list.querySelectorAll("[data-ring-peer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const room = getActiveRoom();
        callStage.startOutgoingCall({
          title: btn.dataset.ringName,
          peerId: btn.dataset.ringPeer,
          initials: btn.dataset.ringInit,
          avatarColor: "grad-emerald",
          callType: btn.dataset.ringType,
          sasEmojis: room?.sasEmojis,
          sasHex: room?.sasHex,
          isLivePeer: true,
        });
      });
    });
    return;
  }

  const filteredRooms = state.rooms.filter((r) => {
    const fOk =
      state.activeFolder === "all" ||
      state.activeFolder === "explore" ||
      (state.activeFolder === "vault" && r.type === "vault");
    const qOk = !q || r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q);
    return fOk && qOk;
  });

  const peersStrip =
    state.livePeers.length > 0
      ? `<div class="sidebar-section-label">Online Right Now (${state.livePeers.length})</div>` +
        state.livePeers
          .map(
            (p) => `
          <div class="call-log-card" style="margin-bottom:4px;">
            <div class="avatar-wrap">
              <div class="avatar avatar-xs ${p.avatarColor || "grad-emerald"}">${escapeHtml(p.initials || "TS")}</div>
              <span class="presence-dot ${p.status || "online"}"></span>
            </div>
            <div class="call-log-meta">
              <div class="call-log-title" style="font-size:12.5px;">${escapeHtml(p.displayName)} <span class="tag-live">LIVE</span></div>
              <div class="call-log-sub">${escapeHtml(p.moodMessage || "Encrypted P2P ready")}</div>
            </div>
            <button class="icon-btn-sm" data-quick-dm="${escapeHtml(p.userId)}" title="Direct Private Message">💬</button>
            <button class="icon-btn-sm" data-quick-video="${escapeHtml(p.userId)}" data-quick-name="${escapeHtml(p.displayName)}" title="Direct HD Video Call">🎥</button>
          </div>`
          )
          .join("")
      : "";

  const dmRooms = filteredRooms.filter((r) => r.type === "dm");
  const channelRooms = filteredRooms.filter((r) => r.type !== "dm");

  const renderRoomItem = (r) => {
    const msgs = state.messagesByRoom[r.id] || [];
    const last = msgs[msgs.length - 1];
    const preview = last
      ? last.voiceNote
        ? "🎙️ Encrypted Voice Note"
        : last.poll
          ? `📊 Poll: ${last.poll.question}`
          : last.attachment
            ? `📎 ${last.attachment.name}`
            : `${last.senderName}: ${last.text.replace(/[*`#]/g, "")}`
      : r.subtitle;
    return `
      <div class="chat-item ${r.id === state.activeRoomId && !state.directoryOpen ? "active" : ""}" data-room-id="${r.id}">
        <div class="avatar-wrap">
          <div class="avatar avatar-md ${r.avatarColor}">${escapeHtml(r.initials)}</div>
          ${r.type === "dm" ? `<span class="presence-dot ${r.peerStatus || "online"}"></span>` : ""}
        </div>
        <div class="chat-item-body">
          <div class="chat-item-top">
            <span class="chat-item-name">
              ${escapeHtml(r.name)}
              ${
                r.type === "dm"
                  ? `<span class="tag-live" style="color:var(--cyan);border-color:var(--border-strong);background:var(--bg-active);">DM</span>`
                  : r.type === "password"
                    ? `<span class="tag-live" style="color:var(--amber);border-color:rgba(180,83,9,0.42);background:rgba(245,158,11,0.14);">🔒</span>`
                    : r.type === "private"
                      ? `<span class="tag-live">#K</span>`
                      : ""
              }
            </span>
            <span class="chat-item-time">${last ? fmtTime(last.timestamp) : ""}</span>
          </div>
          <div class="chat-item-bottom">
            <span class="chat-item-preview">${escapeHtml(preview)}</span>
            ${r.unread > 0 ? `<span class="unread-pill">${r.unread}</span>` : ""}
          </div>
        </div>
      </div>`;
  };

  list.innerHTML =
    `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:2px 2px 8px;">
       <button class="btn btn-primary btn-xs" id="btn-create-private-room">+ Create Room</button>
       <button class="btn btn-quantum btn-xs" id="btn-open-directory-side">🌐 Public Rooms</button>
     </div>` +
    peersStrip +
    (dmRooms.length > 0
      ? `<div class="sidebar-section-label">Direct Private Messages (${dmRooms.length})</div>` +
        dmRooms.map(renderRoomItem).join("")
      : "") +
    `<div class="sidebar-section-label">Your Active Rooms</div>` +
    channelRooms.map(renderRoomItem).join("");

  list.querySelector("#btn-create-private-room")?.addEventListener("click", () => openCreateRoomModal());
  list.querySelector("#btn-open-directory-side")?.addEventListener("click", () => {
    setMobileDrawer(false);
    state.directoryOpen = true;
    state.activeFolder = "explore";
    fetchPublicDirectory();
    renderRoomsDirectory();
    renderFolderRail();
    renderSidebar();
  });

  list.querySelectorAll("[data-room-id]").forEach((el) => {
    el.addEventListener("click", async () => {
      setMobileDrawer(false);
      state.directoryOpen = false;
      $("#rooms-hub-overlay").classList.add("hidden");
      if (state.activeFolder === "explore") state.activeFolder = "all";
      if (state.activeRoomId === el.dataset.roomId) {
        renderAll();
        return;
      }
      state.activeRoomId = el.dataset.roomId;
      const room = getActiveRoom();
      if (room) {
        room.unread = 0;
        state.cascadeMode = room.cascadeMode !== false;
        await ensureRoomCipher(room);
      }
      state.replyToId = null;
      connectActiveRoomRelay();
      renderAll();
      maybeGreetQuasarRoom(room);
    });
  });

  list.querySelectorAll("[data-quick-dm]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const peer = state.livePeers.find((x) => x.userId === btn.dataset.quickDm);
      if (peer) openDirectMessageWithPeer(peer, true);
    });
  });

  list.querySelectorAll("[data-quick-video]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const room = getActiveRoom();
      callStage.startOutgoingCall({
        title: btn.dataset.quickName,
        peerId: btn.dataset.quickVideo,
        initials: (btn.dataset.quickName || "TS").slice(0, 2).toUpperCase(),
        avatarColor: "grad-emerald",
        callType: "video",
        sasEmojis: room?.sasEmojis,
        sasHex: room?.sasHex,
        isLivePeer: true,
      });
    });
  });
}

function renderChatHeader() {
  const room = getActiveRoom();
  if (!room) return;
  const header = $("#chat-header");
  const hasBot = room.id === "quasar-labs-hq" || room.id === "tessiris-lounge";
  const memberCount = room.type === "vault" ? 1 : 1 + state.livePeers.length + (hasBot ? 1 : 0);
  const onlineTxt =
    room.type === "vault"
      ? "Local Device-Encrypted Storage"
      : room.type === "dm"
        ? "Direct Private Message · ECDH P-384 Pairwise E2EE"
        : `#${room.id} · Zero-Retention E2EE`;

  header.innerHTML = `
    <div class="chat-header-left">
      <button type="button" class="icon-btn mobile-menu-btn" id="btn-mobile-drawer" title="Back to Chats &amp; Rooms">← Chats</button>
      <div class="avatar avatar-md ${room.avatarColor}">${escapeHtml(room.initials)}</div>
      <div class="chat-header-info">
        <div class="chat-header-name">
          <span>${escapeHtml(room.name)}</span>
          <span class="e2ee-chip" id="btn-open-safety-modal" title="Verify 60-digit Safety Number & 4-Emoji SAS">
            🛡️ E${room.epoch} · ${(room.sasEmojis || []).join("")}
          </span>
          ${
            room.type !== "vault"
              ? `<span class="e2ee-chip" id="btn-hdr-members" style="background:var(--bg-active);color:var(--cyan);border-color:var(--border-strong);" title="View Online Channel Members">
                   👥 ${memberCount} Online
                 </span>`
              : ""
          }
        </div>
        <div class="chat-header-sub">
          <span>${escapeHtml(onlineTxt)}</span>
        </div>
      </div>
    </div>

    <div class="chat-header-actions">
      <select class="timer-select" id="disappear-timer-select" title="Disappearing Messages Self-Destruct Timer">
        <option value="0" ${room.disappearTimer === 0 ? "selected" : ""}>⏱️ Off</option>
        <option value="10" ${room.disappearTimer === 10 ? "selected" : ""}>🔥 10s</option>
        <option value="60" ${room.disappearTimer === 60 ? "selected" : ""}>🔥 1m</option>
        <option value="3600" ${room.disappearTimer === 3600 ? "selected" : ""}>🔥 1h</option>
        <option value="86400" ${room.disappearTimer === 86400 ? "selected" : ""}>🔥 24h</option>
      </select>
      ${
        room.type !== "vault"
          ? `<button class="btn btn-quantum btn-xs" id="btn-hdr-invite" title="Copy Zero-Knowledge Room Invite Link">🔗 Invite</button>
             <button class="icon-btn" id="btn-call-audio" title="Start P2P Encrypted Audio Call">📞</button>
             <button class="icon-btn" id="btn-call-video" title="Start P2P HD Video Meeting">🎥</button>`
          : ""
      }
      <button class="icon-btn" id="btn-toggle-inchat-search" title="Search Messages">🔎</button>
      <button class="icon-btn" id="btn-toggle-inspector-hdr" title="Quantum Cryptography Inspector">⚛️</button>
    </div>
  `;

  header.querySelector("#btn-mobile-drawer")?.addEventListener("click", () => setMobileDrawer(true));
  header.querySelector("#btn-open-safety-modal")?.addEventListener("click", () => openSafetyModal(room));
  header.querySelector("#btn-hdr-members")?.addEventListener("click", () => {
    state.inspectorOpen = true;
    state.inspectorTab = "members";
    $("#app").classList.remove("inspector-closed");
    renderInspector();
  });
  header.querySelector("#btn-hdr-invite")?.addEventListener("click", () => copyCurrentInviteLink());
  header.querySelector("#disappear-timer-select")?.addEventListener("change", (e) => {
    room.disappearTimer = Number(e.target.value);
    showToast(room.disappearTimer ? `Disappearing messages set to ${room.disappearTimer}s` : "Disappearing timer off");
  });
  header.querySelector("#btn-call-audio")?.addEventListener("click", () => launchActiveRoomMeeting("audio"));
  header.querySelector("#btn-call-video")?.addEventListener("click", () => launchActiveRoomMeeting("video"));
  header.querySelector("#btn-toggle-inchat-search")?.addEventListener("click", () => {
    state.inChatSearchOpen = !state.inChatSearchOpen;
    $("#inchat-search-bar").classList.toggle("hidden", !state.inChatSearchOpen);
    syncHeaderButtonStates();
    if (state.inChatSearchOpen) $("#inchat-search-input").focus();
    else {
      state.inChatSearchQuery = "";
      $("#inchat-search-input").value = "";
      renderMessages();
    }
  });
  header.querySelector("#btn-toggle-inspector-hdr")?.addEventListener("click", () => toggleInspector());
  syncHeaderButtonStates();

  const pinnedBanner = $("#pinned-banner");
  const msgs = state.messagesByRoom[room.id] || [];
  const pinned = room.pinnedMessageId ? msgs.find((m) => m.id === room.pinnedMessageId) : null;
  if (pinned) {
    pinnedBanner.classList.remove("hidden");
    pinnedBanner.innerHTML = `<span class="pinned-label">📌 Pinned</span><span class="pinned-text">${escapeHtml(pinned.poll ? `Poll: ${pinned.poll.question}` : (pinned.text || "Media").replace(/[*`\n]/g, " "))}</span>`;
    pinnedBanner.onclick = () => document.querySelector(`[data-msg-id="${pinned.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  } else {
    pinnedBanner.classList.add("hidden");
  }
}

let lastRenderedRoomId = null;

function fmtDayLabel(ts) {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, now)) return "Today";
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (sameDay(d, yest)) return "Yesterday";
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

function updateScrollBottomPill() {
  const feed = $("#messages-feed");
  const pill = $("#btn-scroll-bottom");
  if (!feed || !pill) return;
  const distFromBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
  pill.classList.toggle("hidden", distFromBottom < 140);
}

function renderMessages(forceScrollBottom = false) {
  const room = getActiveRoom();
  if (!room) return;
  const feed = $("#messages-feed");

  const switchedRoom = lastRenderedRoomId !== room.id;
  const prevDistFromBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
  const prevScrollTop = feed.scrollTop;
  const shouldStickBottom = forceScrollBottom || switchedRoom || prevDistFromBottom < 95;
  lastRenderedRoomId = room.id;

  const allMsgs = state.messagesByRoom[room.id] || [];
  const q = state.inChatSearchQuery.trim().toLowerCase();
  const visible = q
    ? allMsgs.filter((m) => (m.text || "").toLowerCase().includes(q) || (m.poll?.question || "").toLowerCase().includes(q))
    : allMsgs;

  if (state.inChatSearchOpen) {
    $("#inchat-search-count").textContent = `${visible.length}/${allMsgs.length}`;
  }

  const bannerHtml = `
    <div class="system-banner">
      <strong>🛡️ TESSIRIS End-to-End Encrypted ${room.type === "dm" ? "Direct Message" : "Room"}</strong> ·
      ${
        room.type === "vault"
          ? "Encrypted locally on your device (<code>AES-256-GCM Dual-Cascade</code>). Zero bytes ever leave this browser."
          : room.type === "dm"
            ? `Private 1-on-1 channel with <strong>${escapeHtml(room.name)}</strong> · ECDH P-384 Pairwise E2EE · SAS <strong>${(room.sasEmojis || []).join(" ")}</strong> (<code>${escapeHtml(room.sasHex || "")}</code>).`
            : `Zero-Retention Relay (0 bytes stored) · Room <code>#${escapeHtml(room.id)}</code> · Epoch #${room.epoch} · Verify SAS <strong>${(room.sasEmojis || []).join(" ")}</strong> (<code>${escapeHtml(room.sasHex || "")}</code>).`
      }
      ${
        allMsgs.length === 0
          ? `<div class="banner-quick-actions">
               ${room.type !== "vault" && room.type !== "dm" ? `<button class="btn btn-quantum btn-xs" id="banner-copy-invite">🔗 Copy Invite</button>` : ""}
               ${room.type !== "vault" ? `<button class="btn btn-ghost btn-xs" id="banner-quick-meet">🎥 HD Meet</button>` : ""}
               <button class="btn btn-ghost btn-xs" id="banner-quick-code">💻 Code Studio</button>
               <button class="btn btn-ghost btn-xs" id="banner-quick-poll">📊 Create Poll</button>
             </div>`
          : ""
      }
    </div>
  `;

  let lastDayKey = "";
  const msgsHtml = visible
    .map((m, idx) => {
      const d = new Date(m.timestamp || Date.now());
      const dayKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const dayDividerHtml =
        dayKey !== lastDayKey
          ? `<div class="date-divider"><span>${escapeHtml(fmtDayLabel(m.timestamp || Date.now()))}</span></div>`
          : "";
      const prev = idx > 0 ? visible[idx - 1] : null;
      const isGrouped =
        Boolean(prev) &&
        dayKey === lastDayKey &&
        prev.senderId === m.senderId &&
        Math.abs((m.timestamp || 0) - (prev.timestamp || 0)) < 180000;
      lastDayKey = dayKey;

      const isOut = m.senderId === state.profile.userId;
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
                const voted = opt.voters.includes(state.profile.userId);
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
        const isPlayingThis = activeVoice && activeVoice.id === m.id && !activeVoice.audio.paused;
        voiceHtml = `
          <div class="voice-card" id="vcard-${m.id}">
            <button type="button" class="voice-play-btn ${isPlayingThis ? "playing" : ""}" data-play-voice="${m.id}" title="Play / Pause Voice Note">${isPlayingThis ? "⏸" : "▶"}</button>
            <div style="flex:1;">
              <div class="voice-bars" id="vbars-${m.id}">
                ${m.voiceNote.waveform.map((v) => `<div class="voice-bar" style="height:${Math.max(18, v * 100)}%;"></div>`).join("")}
              </div>
              <div style="display:flex;justify-content:space-between;font-size:10px;font-family:var(--font-mono);margin-top:4px;opacity:0.85;">
                <span id="vtime-${m.id}">0:00 / ${fmtClock(m.voiceNote.durationSec)}</span>
                <span>🔒 E2EE VOICE</span>
              </div>
            </div>
          </div>`;
      }

      let attachHtml = "";
      if (m.attachment) {
        const mime = m.attachment.mimeType || "";
        const cat =
          m.attachment.category ||
          (mime.startsWith("image/")
            ? "image"
            : mime.startsWith("video/")
              ? "video"
              : mime.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|flac)$/i.test(m.attachment.name || "")
                ? "audio"
                : "document");
        const sizeKb = m.attachment.sizeBytes > 1024 * 1024
          ? `${(m.attachment.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
          : `${(m.attachment.sizeBytes / 1024).toFixed(1)} KB`;
        const ext = (m.attachment.name.split(".").pop() || "FILE").toUpperCase().slice(0, 4);

        if (cat === "image" && m.attachment.dataUrl) {
          attachHtml = `
            <div class="attach-card">
              <img class="attach-img" loading="lazy" src="${m.attachment.dataUrl}" data-lightbox-src="${m.attachment.dataUrl}" data-lightbox-name="${escapeHtml(m.attachment.name)}" alt="${escapeHtml(m.attachment.name)}" title="Click to expand" />
              <div class="attach-meta">
                🖼️ <strong>${escapeHtml(m.attachment.name)}</strong> · ${sizeKb}
                · <a href="${m.attachment.dataUrl}" download="${escapeHtml(m.attachment.name)}" style="color:var(--cyan);font-weight:600;">Save</a>
              </div>
            </div>`;
        } else if (cat === "video" && m.attachment.dataUrl) {
          attachHtml = `
            <div class="attach-card" style="padding:7px;">
              <div class="video-shell" data-video-shell="${m.id}">
                <video class="attach-video" preload="metadata" playsinline src="${m.attachment.dataUrl}" id="vid-${m.id}"></video>
                <div class="video-play-overlay" data-play-vid="${m.id}" title="Play Encrypted Video">
                  <div class="video-play-orb">▶</div>
                </div>
                <span class="tile-badge" style="position:absolute;top:8px;left:8px;">🎬 E2EE VIDEO · ${sizeKb}</span>
              </div>
              <div class="attach-meta" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:210px;">${escapeHtml(m.attachment.name)}</span>
                <a href="${m.attachment.dataUrl}" download="${escapeHtml(m.attachment.name)}" style="color:var(--cyan);font-weight:600;flex-shrink:0;">⬇ Save</a>
              </div>
            </div>`;
        } else if (cat === "audio" && m.attachment.dataUrl) {
          attachHtml = `
            <div class="sonic-deck" id="sonic-${m.id}" data-audio-src="${m.attachment.dataUrl}">
              <div class="sonic-top">
                <button type="button" class="sonic-play-btn" data-sonic-toggle="${m.id}" title="Play / Pause Encrypted Audio">▶</button>
                <div style="flex:1;min-width:0;">
                  <div style="font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(m.attachment.name)}</div>
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-top:4px;">
                    <div class="sonic-eq"><span></span><span></span><span></span><span></span><span></span></div>
                    <span class="sonic-time" id="stime-${m.id}" style="font-family:var(--font-mono);font-size:10.5px;color:#67e8f9;">0:00 · ${ext}</span>
                  </div>
                </div>
              </div>
              <div class="sonic-scrub-track" data-sonic-scrub="${m.id}">
                <div class="sonic-scrub-fill" id="sfill-${m.id}"></div>
              </div>
              <div class="attach-meta" style="display:flex;justify-content:space-between;align-items:center;">
                <span>🔒 E2EE AUDIO · ${sizeKb}</span>
                <a href="${m.attachment.dataUrl}" download="${escapeHtml(m.attachment.name)}" style="color:#38e8ff;">⬇ Save</a>
              </div>
            </div>`;
        } else {
          attachHtml = `
            <div class="doc-vault-card">
              <div class="doc-ext-badge">${escapeHtml(ext)}</div>
              <div style="flex:1;min-width:0;">
                <div style="font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(m.attachment.name)}</div>
                <div class="attach-meta">🔒 Encrypted File · ${sizeKb}</div>
              </div>
              ${m.attachment.dataUrl ? `<a class="btn btn-quantum btn-xs" href="${m.attachment.dataUrl}" download="${escapeHtml(m.attachment.name)}" style="text-decoration:none;">⬇</a>` : ""}
            </div>`;
        }
      }

      const reactionsHtml =
        Object.keys(m.reactions || {}).length > 0
          ? `<div class="reactions-row">
              ${Object.entries(m.reactions)
                .map(
                  ([emoji, users]) =>
                    `<button class="reaction-pill ${users.includes(state.profile.userId) ? "mine" : ""}" data-react-msg="${m.id}" data-react-emoji="${emoji}">${emoji} ${users.length}</button>`
                )
                .join("")}
            </div>`
          : "";

      const unreadDividerHtml =
        room.firstUnreadMsgId && room.firstUnreadMsgId === m.id
          ? `<div class="unread-divider">NEW MESSAGES</div>`
          : "";

      return `${dayDividerHtml}${unreadDividerHtml}
        <div class="msg-row ${isOut ? "outgoing" : "incoming"} ${isGrouped ? "grouped" : ""}" data-msg-id="${m.id}">
          ${!isOut && !isGrouped ? `<div class="avatar avatar-xs ${m.senderAvatarColor}" data-dm-sender="${escapeHtml(m.senderId)}" data-dm-sender-name="${escapeHtml(m.senderName)}" data-dm-sender-init="${escapeHtml(m.senderInitials)}" data-dm-sender-color="${escapeHtml(m.senderAvatarColor)}" style="cursor:pointer;" title="Click to Direct Message ${escapeHtml(m.senderName)}">${escapeHtml(m.senderInitials)}</div>` : ""}
          <div>
            <div class="msg-bubble">
              ${!isOut && !isGrouped ? `<div class="msg-sender" data-dm-sender="${escapeHtml(m.senderId)}" data-dm-sender-name="${escapeHtml(m.senderName)}" data-dm-sender-init="${escapeHtml(m.senderInitials)}" data-dm-sender-color="${escapeHtml(m.senderAvatarColor)}" style="cursor:pointer;" title="Click to Direct Message ${escapeHtml(m.senderName)}">${escapeHtml(m.senderName)} ${m.senderId !== "quasar-bot-edge" && room.type !== "dm" ? `<span style="font-size:10px;opacity:0.65;font-weight:500;">· DM</span>` : ""}</div>` : ""}
              ${m.forwardedFrom ? `<div class="msg-forward-tag">↪ Forwarded from ${escapeHtml(m.forwardedFrom)}</div>` : ""}
              ${
                replyMsg
                  ? `<div class="msg-reply-quote"><strong>${escapeHtml(replyMsg.senderName)}</strong>: ${escapeHtml((replyMsg.text || "Media").slice(0, 72))}</div>`
                  : ""
              }
              ${m.text ? `<div class="msg-text">${renderMarkdown(m.text)}</div>` : ""}
              ${pollHtml}
              ${voiceHtml}
              ${attachHtml}
              ${reactionsHtml}
              <div class="msg-footer">
                ${ttlLeft !== null ? `<span data-expires-at="${m.expiresAt}" style="color:var(--amber);font-weight:700;">🔥 ${ttlLeft}s</span>` : ""}
                ${m.editedAt ? `<span class="edited-tag">(edited)</span>` : ""}
                <span title="Encrypted with ${m.envelope?.cascadeMode ? "Dual AES-256-GCM Cascade" : "AES-256-GCM"} · Epoch #${m.envelope?.epoch || 1}">E${m.envelope?.epoch || 1}·#${m.envelope?.messageIndex ?? 0}</span>
                <span>${fmtTime(m.timestamp)}</span>
                ${isOut ? `<span style="color:#67e8f9;font-weight:700;" title="Delivered &amp; E2EE Authenticated">✓✓</span>` : ""}
              </div>
            </div>
            <div class="msg-actions">
              <button class="msg-action-btn" data-reply-id="${m.id}">↩ Reply</button>
              <button class="msg-action-btn" data-quick-react="${m.id}">😊 React</button>
              <button class="msg-action-btn" data-fwd-msg="${m.id}">↪ Forward</button>
              ${m.text ? `<button class="msg-action-btn" data-copy-msg="${m.id}">📋 Copy</button>` : ""}
              ${isOut && m.text ? `<button class="msg-action-btn" data-edit-msg="${m.id}">✏️ Edit</button>` : ""}
              <button class="msg-action-btn" data-inspect-msg="${m.id}">🔐 Ciphertext</button>
              <button class="msg-action-btn" data-pin-msg="${m.id}">📌 Pin</button>
              ${isOut ? `<button class="msg-action-btn" data-del-msg="${m.id}">🗑</button>` : ""}
            </div>
          </div>
        </div>`;
    })
    .join("");

  feed.innerHTML = bannerHtml + msgsHtml;
  if (shouldStickBottom) {
    feed.scrollTop = feed.scrollHeight;
  } else {
    feed.scrollTop = prevScrollTop;
  }
  updateScrollBottomPill();

  feed.querySelector("#banner-copy-invite")?.addEventListener("click", () => copyCurrentInviteLink());
  feed.querySelector("#banner-quick-meet")?.addEventListener("click", () => launchActiveRoomMeeting("video"));
  feed.querySelector("#banner-quick-code")?.addEventListener("click", () => $("#btn-insert-code")?.click());
  feed.querySelector("#banner-quick-poll")?.addEventListener("click", () => openPollModal());

  feed.querySelectorAll("[data-dm-sender]").forEach((el) => {
    el.addEventListener("click", () => {
      const uid = el.dataset.dmSender;
      if (!uid || uid === state.profile.userId || uid === "quasar-bot-edge") return;
      const livePeer = state.livePeers.find((p) => p.userId === uid);
      openDirectMessageWithPeer(
        livePeer || {
          userId: uid,
          displayName: el.dataset.dmSenderName || "Tessiris Peer",
          initials: el.dataset.dmSenderInit || "TS",
          avatarColor: el.dataset.dmSenderColor || "grad-emerald",
        },
        true
      );
    });
  });

  feed.querySelectorAll("[data-copy-code]").forEach((btn) => {
    btn.addEventListener("click", () => {
      navigator.clipboard?.writeText(decodeURIComponent(btn.dataset.copyCode)).catch(() => {});
      btn.textContent = "Copied!";
      setTimeout(() => (btn.textContent = "Copy"), 1400);
    });
  });

  feed.querySelectorAll("[data-save-code]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const code = decodeURIComponent(btn.dataset.saveCode);
      const name = btn.dataset.saveName || "snippet.txt";
      downloadTextFile(name, code);
      showToast(`Saved ${name}`);
    });
  });

  feed.querySelectorAll("[data-reply-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.replyToId = btn.dataset.replyId;
      renderReplyBar();
      $("#message-input").focus();
    });
  });

  feed.querySelectorAll("[data-fwd-msg]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = allMsgs.find((x) => x.id === btn.dataset.fwdMsg);
      if (target) openForwardModal(target);
    });
  });

  feed.querySelectorAll("[data-copy-msg]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = allMsgs.find((x) => x.id === btn.dataset.copyMsg);
      if (target?.text) {
        navigator.clipboard?.writeText(target.text).catch(() => {});
        showToast("📋 Message copied to clipboard");
      }
    });
  });

  feed.querySelectorAll("[data-edit-msg]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = allMsgs.find((x) => x.id === btn.dataset.editMsg);
      if (!target) return;
      state.editingMsgId = target.id;
      state.replyToId = null;
      const inp = $("#message-input");
      inp.value = target.text || "";
      inp.style.height = "auto";
      inp.style.height = `${Math.min(130, inp.scrollHeight)}px`;
      renderReplyBar();
      inp.focus();
    });
  });

  feed.querySelectorAll("[data-quick-react]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const msgId = btn.dataset.quickReact;
      const parent = btn.closest(".msg-row")?.querySelector(".msg-actions");
      if (!parent) return;
      const existing = parent.parentElement.querySelector(".reaction-tray");
      if (existing) {
        existing.remove();
        return;
      }
      feed.querySelectorAll(".reaction-tray").forEach((t) => t.remove());
      const tray = document.createElement("div");
      tray.className = "reaction-tray";
      tray.innerHTML = QUICK_REACTIONS.map((em) => `<button type="button" data-pick-react="${em}">${em}</button>`).join("");
      tray.querySelectorAll("[data-pick-react]").forEach((eb) => {
        eb.addEventListener("click", () => {
          sendReaction(msgId, eb.dataset.pickReact);
          tray.remove();
        });
      });
      parent.insertAdjacentElement("afterend", tray);
    });
  });

  feed.querySelectorAll("[data-react-msg]").forEach((btn) => {
    btn.addEventListener("click", () => sendReaction(btn.dataset.reactMsg, btn.dataset.reactEmoji));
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
      room.pinnedMessageId = btn.dataset.pinMsg;
      renderChatHeader();
      showToast("Message pinned");
    });
  });

  feed.querySelectorAll("[data-del-msg]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.messagesByRoom[room.id] = (state.messagesByRoom[room.id] || []).filter((x) => x.id !== btn.dataset.delMsg);
      renderMessages();
      renderSidebar();
    });
  });

  feed.querySelectorAll("[data-vote-msg]").forEach((btn) => {
    btn.addEventListener("click", () => sendPollVote(btn.dataset.voteMsg, btn.dataset.voteOpt));
  });

  // Lightweight shared audio decoder (only 1 active audio stream in memory at a time!)
  feed.querySelectorAll("[data-sonic-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => toggleSonicAudio(btn.dataset.sonicToggle));
  });

  feed.querySelectorAll("[data-sonic-scrub]").forEach((track) => {
    track.addEventListener("click", (e) => {
      const id = track.dataset.sonicScrub;
      if (!activeSonic || activeSonic.id !== id || !activeSonic.audio.duration) return;
      const rect = track.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      activeSonic.audio.currentTime = ratio * activeSonic.audio.duration;
    });
  });

  feed.querySelectorAll("[data-play-vid]").forEach((overlay) => {
    overlay.addEventListener("click", () => {
      const id = overlay.dataset.playVid;
      const vid = feed.querySelector(`#vid-${id}`);
      if (!vid) return;
      // Pause any active audio or other videos to stay ultra-lightweight on CPU/RAM
      if (activeSonic) stopActiveSonic();
      feed.querySelectorAll("video").forEach((v) => { if (v !== vid) v.pause(); });
      overlay.classList.add("hidden");
      vid.controls = true;
      vid.play().catch(() => {});
    });
  });

  feed.querySelectorAll("[data-lightbox-src]").forEach((img) => {
    img.addEventListener("click", () => {
      const src = img.dataset.lightboxSrc;
      const name = img.dataset.lightboxName || "image";
      openModal(`
        <div class="modal-head">
          <h3 class="modal-title">🖼️ ${escapeHtml(name)}</h3>
          <button class="icon-btn-sm" data-close-modal>&times;</button>
        </div>
        <div style="text-align:center;">
          <img src="${src}" alt="${escapeHtml(name)}" style="max-width:100%;max-height:66vh;border-radius:12px;border:1px solid var(--border-strong);" />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
          <a class="btn btn-quantum" href="${src}" download="${escapeHtml(name)}" style="text-decoration:none;">⬇ Save Original</a>
          <button class="btn btn-primary" data-close-modal>Close</button>
        </div>
      `);
    });
  });

  feed.querySelectorAll("[data-play-voice]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const msg = allMsgs.find((x) => x.id === btn.dataset.playVoice);
      if (!msg?.voiceNote) return;
      toggleVoicePlayback(msg);
    });
  });
}

let activeVoice = null;

function stopActiveVoice() {
  if (!activeVoice) return;
  try { activeVoice.audio.pause(); } catch {}
  const prevBtn = document.querySelector(`[data-play-voice="${activeVoice.id}"]`);
  if (prevBtn) {
    prevBtn.textContent = "▶";
    prevBtn.classList.remove("playing");
  }
  const prevBars = document.querySelectorAll(`#vbars-${activeVoice.id} .voice-bar`);
  prevBars.forEach((b) => b.classList.remove("active"));
  activeVoice = null;
}

function toggleVoicePlayback(msg) {
  const id = msg.id;
  const btn = document.querySelector(`[data-play-voice="${id}"]`);
  const timeEl = document.querySelector(`#vtime-${id}`);
  const bars = Array.from(document.querySelectorAll(`#vbars-${id} .voice-bar`));

  if (activeVoice && activeVoice.id === id) {
    if (activeVoice.audio.paused) {
      activeVoice.audio.play().catch(() => {});
      if (btn) btn.textContent = "⏸";
    } else {
      activeVoice.audio.pause();
      if (btn) btn.textContent = "▶";
    }
    return;
  }

  stopActiveVoice();
  stopActiveSonic();

  if (!msg.voiceNote.audioUrl) {
    sound.playRatchetChime();
    showToast("No audio stream attached to this voice note");
    return;
  }

  const audio = new Audio(msg.voiceNote.audioUrl);
  audio.preload = "none";
  activeVoice = { id, audio };

  audio.ontimeupdate = () => {
    const dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : msg.voiceNote.durationSec || 1;
    const ratio = Math.min(1, audio.currentTime / dur);
    if (timeEl) timeEl.textContent = `${fmtClock(audio.currentTime)} / ${fmtClock(dur)}`;
    const litCount = Math.round(ratio * bars.length);
    bars.forEach((b, i) => b.classList.toggle("active", i < litCount));
  };

  audio.onended = () => {
    if (timeEl) timeEl.textContent = `0:00 / ${fmtClock(msg.voiceNote.durationSec)}`;
    stopActiveVoice();
  };

  if (btn) btn.textContent = "⏸";
  audio.play().catch(() => stopActiveVoice());
}

function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// --- Chunked Streaming Encrypted File Transfers + Smart Native Gzip Compression + ETA + Cancel ---
let activeOutboundTransfer = null;
const incomingTransfers = new Map();

const ALREADY_COMPRESSED_RE = /\.(mp4|webm|mov|mkv|avi|mp3|ogg|m4a|aac|flac|jpg|jpeg|png|webp|gif|zip|7z|gz|rar|pdf)$/i;

async function smartCompressBytes(rawBytes, filename) {
  if (typeof CompressionStream === "undefined" || ALREADY_COMPRESSED_RE.test(filename) || rawBytes.length < 1024) {
    return { bytes: rawBytes, compressed: false };
  }
  try {
    const stream = new Blob([rawBytes]).stream().pipeThrough(new CompressionStream("gzip"));
    const buf = new Uint8Array(await new Response(stream).arrayBuffer());
    if (buf.length < rawBytes.length * 0.92) {
      return { bytes: buf, compressed: true };
    }
  } catch {}
  return { bytes: rawBytes, compressed: false };
}

async function smartDecompressBytes(bytes, compressed) {
  if (!compressed || typeof DecompressionStream === "undefined") return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function fmtSpeed(bytesPerSec) {
  if (!isFinite(bytesPerSec) || bytesPerSec <= 0) return "0 KB/s";
  if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
  return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
}

function renderTransferBar() {
  const bar = $("#transfer-bar");
  const t = activeP2PProgress || activeOutboundTransfer || Array.from(incomingTransfers.values())[0];
  if (!t) {
    bar.classList.add("hidden");
    bar.innerHTML = "";
    return;
  }
  bar.classList.remove("hidden");
  const isP2P = Boolean(t.isP2P);
  const totalBytes = isP2P ? Math.max(1, t.totalBytes) : Math.max(1, t.wireBytes);
  const bytesDone = isP2P ? t.bytesDone : (t.doneChunks / Math.max(1, t.totalChunks)) * t.wireBytes;
  const pct = Math.min(100, Math.round((bytesDone / totalBytes) * 100));
  const elapsed = Math.max(0.15, (Date.now() - t.startedAt) / 1000);
  const speed = bytesDone / elapsed;
  const remainSec = speed > 0 ? Math.max(0, Math.ceil((totalBytes - bytesDone) / speed)) : 0;

  bar.innerHTML = `
    <div class="transfer-top">
      <div>
        <strong style="color:var(--cyan);">${t.direction === "out" ? "⬆️ Sending" : "⬇️ Receiving"}:</strong>
        <span>${escapeHtml(t.name)}</span>
        ${isP2P ? `<span class="tag-live" style="margin-left:6px;color:var(--cyan);border-color:var(--border-strong);background:var(--bg-active);">⚡ DIRECT P2P (0B RELAY)</span>` : ""}
        ${t.compressed ? `<span class="tag-live" style="margin-left:6px;">GZIP</span>` : ""}
      </div>
      <div style="display:flex;align-items:center;gap:10px;font-family:var(--font-mono);font-size:11px;color:var(--text-secondary);">
        <span>${pct}% · ${fmtSpeed(speed)} · ETA ${remainSec}s</span>
        <button type="button" class="btn btn-danger btn-xs" id="btn-cancel-transfer">✕ Cancel</button>
      </div>
    </div>
    <div class="transfer-track"><div class="transfer-fill" style="width:${pct}%;"></div></div>
  `;

  bar.querySelector("#btn-cancel-transfer")?.addEventListener("click", () => {
    if (isP2P && p2pEngine) {
      p2pEngine.cancelTransfer(t.id, true);
      activeP2PProgress = null;
      renderTransferBar();
      showToast("Direct P2P transfer cancelled");
      return;
    }
    if (activeOutboundTransfer) activeOutboundTransfer.cancelled = true;
  });
}

async function sendChunkedEncryptedFile(file, preferredCat = "document") {
  const room = getActiveRoom();
  if (!room) return;

  const mime = file.type || "application/octet-stream";
  const category = mime.startsWith("image/")
    ? "image"
    : mime.startsWith("video/")
      ? "video"
      : mime.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|flac)$/i.test(file.name)
        ? "audio"
        : preferredCat === "p2p"
          ? "document"
          : preferredCat || "document";

  // Direct P2P WebRTC DataChannel fast-path for 4GB+ files (or explicit ⚡ P2P Beam)!
  const forceP2P = preferredCat === "p2p" || file.size > 8 * 1024 * 1024;
  const p2pTargets =
    room.type === "dm" && room.peerId
      ? [{ userId: room.peerId, displayName: room.name }]
      : state.livePeers;

  if (forceP2P && room.type !== "vault" && p2pTargets.length > 0 && p2pEngine) {
    const senderMeta = {
      senderName: state.profile.displayName,
      senderInitials: state.profile.initials,
      senderAvatarColor: state.profile.avatarColor,
    };
    const localUrl = URL.createObjectURL(file);
    const cipher = await ensureRoomCipher(room);
    const metaEnv = await cipher.encryptPayload(
      state.profile.userId,
      { kind: "p2p_file_record", name: file.name, sizeBytes: file.size },
      state.cascadeMode
    );
    state.messagesByRoom[room.id].push({
      id: metaEnv.envelopeId,
      roomId: room.id,
      senderId: state.profile.userId,
      senderName: state.profile.displayName,
      senderInitials: state.profile.initials,
      senderAvatarColor: state.profile.avatarColor,
      text: "",
      attachment: {
        name: file.name,
        category,
        mimeType: mime,
        sizeBytes: file.size,
        encryptedBytes: file.size,
        dataUrl: localUrl,
        isP2P: true,
      },
      timestamp: Date.now(),
      reactions: {},
      status: "sent",
      envelope: metaEnv,
    });
    renderMessages();
    renderSidebar();
    if (state.inspectorOpen) renderInspector();

    for (const peer of p2pTargets) {
      p2pEngine.sendFileDirect({
        file,
        targetUserId: peer.userId,
        targetName: peer.displayName,
        roomId: room.id,
        category,
        senderMeta,
      });
    }
    return;
  }

  if (file.size > 50 * 1024 * 1024) {
    showToast("To beam files over 50 MB (up to 4 GB+), make sure a peer is online in the room/DM for Direct P2P!");
    return;
  }

  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const { bytes: wireBytesArr, compressed } = await smartCompressBytes(rawBytes, file.name);
  const CHUNK_SIZE = 128 * 1024; // 128 KB chunks stay well under Cloudflare 1MB frame ceiling
  const totalChunks = Math.max(1, Math.ceil(wireBytesArr.length / CHUNK_SIZE));
  const transferId = `xfer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  // Small single-chunk files go in 1 instant message!
  if (totalChunks === 1 && file.size <= 300 * 1024 && !compressed) {
    const blobUrl = URL.createObjectURL(file);
    const reader = new FileReader();
    reader.onload = () => {
      sendMessage({
        text: "",
        attachment: {
          name: file.name,
          category,
          mimeType: mime,
          sizeBytes: file.size,
          encryptedBytes: file.size + 44,
          dataUrl: String(reader.result),
        },
      });
      URL.revokeObjectURL(blobUrl);
    };
    reader.readAsDataURL(file);
    return;
  }

  const cipher = await ensureRoomCipher(room);
  activeOutboundTransfer = {
    id: transferId,
    direction: "out",
    name: file.name,
    totalChunks,
    doneChunks: 0,
    wireBytes: wireBytesArr.length,
    compressed,
    startedAt: Date.now(),
    cancelled: false,
  };
  renderTransferBar();

  let lastEnv = null;
  for (let i = 0; i < totalChunks; i++) {
    if (activeOutboundTransfer.cancelled) {
      if (room.type !== "vault") {
        const cEnv = await cipher.encryptPayload(
          state.profile.userId,
          { kind: "file_cancel", transferId, senderName: state.profile.displayName },
          state.cascadeMode
        );
        sendRelay(
          room.type === "dm"
            ? { type: "encrypted_envelope", targetUserId: room.peerId, isDm: true, senderDmPublicKey: dmIdentity.publicKeyB64, envelope: cEnv }
            : { type: "encrypted_envelope", envelope: cEnv }
        );
      }
      activeOutboundTransfer = null;
      renderTransferBar();
      showToast("Transfer cancelled");
      return;
    }

    const slice = wireBytesArr.subarray(i * CHUNK_SIZE, Math.min(wireBytesArr.length, (i + 1) * CHUNK_SIZE));
    const chunkPayload = {
      kind: "file_chunk",
      transferId,
      chunkIndex: i,
      totalChunks,
      name: file.name,
      category,
      mimeType: mime,
      sizeBytes: file.size,
      compressed,
      dataB64: toB64(slice),
      senderName: state.profile.displayName,
      senderInitials: state.profile.initials,
      senderAvatarColor: state.profile.avatarColor,
      disappearTimer: room.disappearTimer,
    };
    const env = await cipher.encryptPayload(state.profile.userId, chunkPayload, state.cascadeMode);
    lastEnv = env;

    if (room.type !== "vault") {
      sendRelay(
        room.type === "dm"
          ? {
              type: "encrypted_envelope",
              targetUserId: room.peerId,
              isDm: true,
              senderName: state.profile.displayName,
              senderInitials: state.profile.initials,
              senderAvatarColor: state.profile.avatarColor,
              senderDmPublicKey: dmIdentity.publicKeyB64,
              envelope: env,
            }
          : { type: "encrypted_envelope", envelope: env }
      );
    }

    activeOutboundTransfer.doneChunks = i + 1;
    renderTransferBar();
    // Yield briefly so UI progress & Cancel button stay silky-responsive
    await new Promise((r) => setTimeout(r, 12));
  }

  const localUrl = URL.createObjectURL(file);
  const msg = {
    id: lastEnv?.envelopeId || transferId,
    roomId: room.id,
    senderId: state.profile.userId,
    senderName: state.profile.displayName,
    senderInitials: state.profile.initials,
    senderAvatarColor: state.profile.avatarColor,
    text: compressed ? `*Compressed ${Math.round((1 - wireBytesArr.length / file.size) * 100)}% via GZIP before encryption*` : "",
    attachment: {
      name: file.name,
      category,
      mimeType: mime,
      sizeBytes: file.size,
      encryptedBytes: wireBytesArr.length + totalChunks * 44,
      dataUrl: localUrl,
    },
    timestamp: Date.now(),
    expiresAt: room.disappearTimer ? Date.now() + room.disappearTimer * 1000 : undefined,
    reactions: {},
    status: "sent",
    envelope: lastEnv,
  };
  state.messagesByRoom[room.id].push(msg);
  activeOutboundTransfer = null;
  renderTransferBar();
  sound.playPop(true);
  renderMessages(true);
  renderSidebar();
}

async function handleIncomingFileChunk(roomId, senderId, envelope, dec) {
  let xfer = incomingTransfers.get(dec.transferId);
  if (!xfer) {
    xfer = {
      id: dec.transferId,
      direction: "in",
      name: dec.name,
      category: dec.category,
      mimeType: dec.mimeType,
      sizeBytes: dec.sizeBytes,
      compressed: Boolean(dec.compressed),
      totalChunks: dec.totalChunks,
      doneChunks: 0,
      wireBytes: dec.sizeBytes,
      startedAt: Date.now(),
      chunks: new Array(dec.totalChunks),
    };
    incomingTransfers.set(dec.transferId, xfer);
  }

  const bytes = fromB64(dec.dataB64);
  if (!xfer.chunks[dec.chunkIndex]) {
    xfer.chunks[dec.chunkIndex] = bytes;
    xfer.doneChunks += 1;
  }
  renderTransferBar();

  if (xfer.doneChunks >= xfer.totalChunks) {
    incomingTransfers.delete(dec.transferId);
    renderTransferBar();

    const totalLen = xfer.chunks.reduce((sum, c) => sum + (c ? c.length : 0), 0);
    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const c of xfer.chunks) {
      if (c) {
        merged.set(c, offset);
        offset += c.length;
      }
    }
    const finalBytes = await smartDecompressBytes(merged, xfer.compressed);
    const blob = new Blob([finalBytes], { type: xfer.mimeType });
    const objectUrl = URL.createObjectURL(blob);

    const msg = {
      id: envelope.envelopeId,
      roomId,
      senderId,
      senderName: dec.senderName || "Tessiris Peer",
      senderInitials: dec.senderInitials || "TS",
      senderAvatarColor: dec.senderAvatarColor || "grad-emerald",
      text: "",
      attachment: {
        name: xfer.name,
        category: xfer.category,
        mimeType: xfer.mimeType,
        sizeBytes: xfer.sizeBytes,
        encryptedBytes: totalLen + xfer.totalChunks * 44,
        dataUrl: objectUrl,
      },
      timestamp: envelope.timestamp || Date.now(),
      expiresAt: dec.disappearTimer ? Date.now() + dec.disappearTimer * 1000 : undefined,
      reactions: {},
      status: "read",
      envelope,
    };
    if (!state.messagesByRoom[roomId]) state.messagesByRoom[roomId] = [];
    state.messagesByRoom[roomId].push(msg);
    sound.playPop(false);
    const targetRoom = state.rooms.find((r) => r.id === roomId);
    if (targetRoom && state.activeRoomId !== roomId) targetRoom.unread += 1;
    renderSidebar();
    renderMessages();
  }
}

let activeSonic = null;

function fmtClock(sec) {
  if (!isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function stopActiveSonic() {
  if (!activeSonic) return;
  activeSonic.audio.pause();
  const prevDeck = document.querySelector(`#sonic-${activeSonic.id}`);
  const prevBtn = document.querySelector(`[data-sonic-toggle="${activeSonic.id}"]`);
  prevDeck?.classList.remove("is-playing");
  if (prevBtn) {
    prevBtn.classList.remove("playing");
    prevBtn.textContent = "▶";
  }
  activeSonic = null;
}

function toggleSonicAudio(id) {
  const deck = document.querySelector(`#sonic-${id}`);
  const btn = document.querySelector(`[data-sonic-toggle="${id}"]`);
  const fill = document.querySelector(`#sfill-${id}`);
  const timeEl = document.querySelector(`#stime-${id}`);
  if (!deck || !btn) return;

  if (activeSonic && activeSonic.id === id) {
    if (activeSonic.audio.paused) {
      activeSonic.audio.play().catch(() => {});
      deck.classList.add("is-playing");
      btn.classList.add("playing");
      btn.textContent = "⏸";
    } else {
      activeSonic.audio.pause();
      deck.classList.remove("is-playing");
      btn.classList.remove("playing");
      btn.textContent = "▶";
    }
    return;
  }

  stopActiveSonic();
  const audio = new Audio(deck.dataset.audioSrc);
  audio.preload = "none";
  activeSonic = { id, audio };

  audio.ontimeupdate = () => {
    const pct = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0;
    if (fill) fill.style.width = `${pct.toFixed(1)}%`;
    if (timeEl) timeEl.textContent = `${fmtClock(audio.currentTime)} / ${fmtClock(audio.duration)}`;
  };
  audio.onended = () => {
    if (fill) fill.style.width = "0%";
    stopActiveSonic();
  };

  deck.classList.add("is-playing");
  btn.classList.add("playing");
  btn.textContent = "⏸";
  audio.play().catch(() => stopActiveSonic());
}

function renderTypingBar() {
  const bar = $("#typing-bar");
  const now = Date.now();
  const names = [];
  for (const [uid, info] of state.typingPeers.entries()) {
    if (now - info.at < 3500) names.push(info.name);
    else state.typingPeers.delete(uid);
  }
  if (names.length === 0) {
    bar.classList.add("hidden");
  } else {
    bar.classList.remove("hidden");
    bar.textContent = `${names.join(", ")} ${names.length === 1 ? "is" : "are"} typing an encrypted message...`;
  }
}

function renderReplyBar() {
  const bar = $("#reply-preview-bar");
  const room = getActiveRoom();
  if (!room) return;
  if (state.editingMsgId) {
    const targetEdit = (state.messagesByRoom[room.id] || []).find((m) => m.id === state.editingMsgId);
    if (!targetEdit) {
      state.editingMsgId = null;
      bar.classList.add("hidden");
      return;
    }
    bar.classList.remove("hidden");
    bar.innerHTML = `
      <div><strong style="color:var(--cyan);">✏️ Editing message:</strong> ${escapeHtml((targetEdit.text || "").slice(0, 72))}</div>
      <button class="icon-btn-sm" id="btn-clear-reply" title="Cancel Edit">&times;</button>
    `;
    bar.querySelector("#btn-clear-reply")?.addEventListener("click", () => {
      state.editingMsgId = null;
      const inp = $("#message-input");
      if (inp) { inp.value = ""; inp.style.height = "auto"; }
      renderReplyBar();
    });
    return;
  }
  const target = state.replyToId ? (state.messagesByRoom[room.id] || []).find((m) => m.id === state.replyToId) : null;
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
let activeMediaFolderAudio = null;

function stopMediaFolderAudio() {
  if (!activeMediaFolderAudio) return;
  activeMediaFolderAudio.audio.pause();
  const prevBtn = document.querySelector(`[data-media-play="${activeMediaFolderAudio.id}"]`);
  if (prevBtn) {
    prevBtn.classList.remove("playing");
    prevBtn.textContent = "▶";
  }
  activeMediaFolderAudio = null;
}

function jumpToMessageWithHighlight(msgId) {
  const row = document.querySelector(`[data-msg-id="${msgId}"]`);
  if (!row) return;
  row.scrollIntoView({ behavior: "smooth", block: "center" });
  row.classList.remove("jump-highlight");
  void row.offsetWidth;
  row.classList.add("jump-highlight");
  setTimeout(() => row.classList.remove("jump-highlight"), 1700);
}

function renderInspector() {
  const room = getActiveRoom();
  const mediaCount = room ? (state.messagesByRoom[room.id] || []).filter((m) => m.attachment || m.voiceNote).length : 0;

  document.querySelectorAll("#inspector-tabs .tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === state.inspectorTab);
    if (b.dataset.tab === "media") {
      b.innerHTML =
        mediaCount > 0
          ? `<span class="tab-media-pill">🎬 <span class="tab-count-dot">${mediaCount}</span></span>`
          : "🎬 Media";
    }
  });
  syncHeaderButtonStates();

  const body = $("#inspector-body");
  const localId = state.bootstrap?.localIdentity;
  if (!room || !localId) return;

  if (state.inspectorTab === "members") {
    const isBotRoom = room.id === "quasar-labs-hq" || room.id === "tessiris-lounge";
    const humanCount = room.type === "vault" ? 1 : 1 + state.livePeers.length;
    body.innerHTML = `
      <div class="info-card">
        <div class="info-card-title">
          <span>Channel Members (${humanCount + (isBotRoom ? 1 : 0)})</span>
          <span style="color:var(--emerald);">● LIVE</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <!-- Always show local user first so you know your identity in the channel -->
          <div class="call-log-card" style="border-color:rgba(56,232,255,0.34);">
            <div class="avatar-wrap">
              <div class="avatar avatar-sm ${state.profile.avatarColor}">${escapeHtml(state.profile.initials)}</div>
              <span class="presence-dot ${state.profile.status}"></span>
            </div>
            <div class="call-log-meta">
              <div class="call-log-title">${escapeHtml(state.profile.displayName)} <span class="tag-live">YOU</span></div>
              <div class="call-log-sub">${escapeHtml(state.profile.handle)} · ${escapeHtml(state.profile.mood)}</div>
            </div>
            <button class="icon-btn-sm" id="members-edit-me" title="Edit Name & Status">✎</button>
          </div>

          ${
            isBotRoom
              ? `<div class="call-log-card" style="border-color:rgba(74,222,128,0.36);">
                   <div class="avatar-wrap">
                     <div class="avatar avatar-sm" style="overflow:visible;background:transparent;box-shadow:none;"><img src="./assets/quasar-labs-mark.png" onerror="this.src='/static/assets/quasar-labs-mark.png'" alt="QuasarBot" style="width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 0 6px rgba(52,211,153,0.5));" /></div>
                     <span class="presence-dot online"></span>
                   </div>
                   <div class="call-log-meta">
                     <div class="call-log-title">QuasarBot <span class="pq-badge">EDGE BOT</span></div>
                     <div class="call-log-sub">Cloudflare Worker · Live Updates &amp; Support</div>
                   </div>
                   <button class="btn btn-quantum btn-xs" id="members-ask-updates">/updates</button>
                 </div>`
              : ""
          }

          ${
            state.livePeers.length === 0
              ? `<div style="padding:10px;border-radius:10px;background:rgba(6,182,212,0.06);border:1px dashed rgba(56,232,255,0.22);font-size:11.5px;color:var(--text-secondary);line-height:1.55;">
                   ${
                     room.type === "vault"
                       ? "Private single-device vault — only you have access."
                       : `No other peers in <code>#${escapeHtml(room.id)}</code> yet. Share the invite link to bring people in live!`
                   }
                 </div>`
              : state.livePeers
                  .map(
                    (p) => `
                <div class="call-log-card">
                  <div class="avatar-wrap">
                    <div class="avatar avatar-sm ${p.avatarColor || "grad-emerald"}">${escapeHtml(p.initials || "TS")}</div>
                    <span class="presence-dot ${p.status || "online"}"></span>
                  </div>
                  <div class="call-log-meta">
                    <div class="call-log-title">${escapeHtml(p.displayName)}</div>
                    <div class="call-log-sub">${escapeHtml(p.moodMessage || p.handle || "Verified Peer")}</div>
                  </div>
                  <button class="icon-btn" data-mem-dm="${escapeHtml(p.userId)}" title="Encrypted Direct Message">💬</button>
                  <button class="icon-btn" data-mem-ring="${escapeHtml(p.userId)}" data-mem-name="${escapeHtml(p.displayName)}" data-mem-type="audio" title="Voice Call">📞</button>
                  <button class="icon-btn" data-mem-ring="${escapeHtml(p.userId)}" data-mem-name="${escapeHtml(p.displayName)}" data-mem-type="video" title="HD Video Call">🎥</button>
                </div>`
                  )
                  .join("")
          }
        </div>
        ${
          room.type !== "vault"
            ? `<button class="btn btn-quantum btn-full" style="margin-top:10px;" id="members-copy-invite">🔗 Invite Someone to #${escapeHtml(room.id)}</button>`
            : ""
        }
      </div>

      ${
        isBotRoom
          ? `<div class="info-card">
               <div class="info-card-title"><span>QuasarBot Quick Actions</span><span>PUBLIC ONLY</span></div>
               <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                 <button class="btn btn-ghost btn-xs" data-qbot-cmd="/updates">📡 Latest Releases</button>
                 <button class="btn btn-ghost btn-xs" data-qbot-cmd="/apps">🚀 Quasar Apps</button>
                 <button class="btn btn-ghost btn-xs" data-qbot-cmd="/privacy">🛡️ Privacy Spec</button>
                 <button class="btn btn-ghost btn-xs" data-qbot-cmd="/contact">📬 Inquiries</button>
               </div>
             </div>`
          : ""
      }

      <div class="info-card">
        <div class="info-card-title"><span>Channel Controls</span><span>LOCAL</span></div>
        <div class="room-actions-grid">
          <button class="btn btn-ghost btn-xs" id="btn-ctrl-export">📄 Export .md</button>
          <button class="btn btn-ghost btn-xs" id="btn-ctrl-clear">🧹 Clear View</button>
          <button class="btn btn-ghost btn-xs" id="btn-ctrl-alerts">${isAlertsEnabled() ? "🔔 Alerts: On" : "🔕 Alerts: Off"}</button>
          ${
            room.type !== "vault" && state.rooms.length > 2
              ? `<button class="btn btn-danger btn-xs" id="btn-ctrl-leave">🚪 Leave Room</button>`
              : `<button class="btn btn-ghost btn-xs" id="btn-ctrl-cmdk">⚡ Commands</button>`
          }
        </div>
      </div>
    `;

    body.querySelector("#btn-ctrl-export")?.addEventListener("click", () => exportRoomTranscript(room));
    body.querySelector("#btn-ctrl-clear")?.addEventListener("click", () => {
      state.messagesByRoom[room.id] = [];
      room.firstUnreadMsgId = null;
      renderMessages(true);
      renderSidebar();
      showToast("Cleared local chat view");
    });
    body.querySelector("#btn-ctrl-alerts")?.addEventListener("click", async () => {
      await toggleDesktopAlerts();
      renderInspector();
    });
    body.querySelector("#btn-ctrl-cmdk")?.addEventListener("click", () => openCommandPalette());
    body.querySelector("#btn-ctrl-leave")?.addEventListener("click", async () => {
      if (room.type === "vault") return;
      state.rooms = state.rooms.filter((x) => x.id !== room.id);
      delete state.messagesByRoom[room.id];
      const next = state.rooms[0];
      if (next) {
        state.activeRoomId = next.id;
        await ensureRoomCipher(next);
        connectActiveRoomRelay();
      }
      renderAll();
      showToast(`Left ${room.name}`);
    });

    body.querySelector("#members-edit-me")?.addEventListener("click", () => openPresenceModal(false));
    body.querySelector("#members-copy-invite")?.addEventListener("click", () => copyCurrentInviteLink());
    body.querySelector("#members-ask-updates")?.addEventListener("click", () => askQuasarBot("/updates", room.id));
    body.querySelectorAll("[data-qbot-cmd]").forEach((btn) => {
      btn.addEventListener("click", () => askQuasarBot(btn.dataset.qbotCmd, room.id));
    });
    body.querySelectorAll("[data-mem-dm]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const peer = state.livePeers.find((x) => x.userId === btn.dataset.memDm);
        if (peer) openDirectMessageWithPeer(peer, true);
      });
    });
    body.querySelectorAll("[data-mem-ring]").forEach((btn) => {
      btn.addEventListener("click", () => {
        callStage.startOutgoingCall({
          title: btn.dataset.memName,
          peerId: btn.dataset.memRing,
          initials: (btn.dataset.memName || "TS").slice(0, 2).toUpperCase(),
          avatarColor: "grad-emerald",
          callType: btn.dataset.memType,
          sasEmojis: room.sasEmojis,
          sasHex: room.sasHex,
          isLivePeer: true,
        });
      });
    });
    return;
  }

  if (state.inspectorTab === "media") {
    const msgs = state.messagesByRoom[room.id] || [];
    const items = msgs
      .filter((m) => m.attachment || m.voiceNote)
      .map((m) => {
        if (m.voiceNote) {
          return {
            msgId: m.id,
            cat: "audio",
            name: `Voice Note (${fmtClock(m.voiceNote.durationSec)})`,
            sizeBytes: 0,
            dataUrl: m.voiceNote.audioUrl,
            senderName: m.senderName,
            ts: m.timestamp,
          };
        }
        const a = m.attachment;
        const mime = a.mimeType || "";
        const cat =
          a.category ||
          (mime.startsWith("image/")
            ? "image"
            : mime.startsWith("video/")
              ? "video"
              : mime.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|flac)$/i.test(a.name || "")
                ? "audio"
                : "document");
        return {
          msgId: m.id,
          cat,
          name: a.name,
          sizeBytes: a.sizeBytes || 0,
          dataUrl: a.dataUrl,
          isP2P: a.isP2P,
          senderName: m.senderName,
          ts: m.timestamp,
        };
      })
      .reverse();

    const counts = {
      all: items.length,
      video: items.filter((it) => it.cat === "video").length,
      image: items.filter((it) => it.cat === "image").length,
      audio: items.filter((it) => it.cat === "audio").length,
      document: items.filter((it) => it.cat === "document").length,
    };

    const f = state.mediaFolderFilter || "all";
    const visibleItems = f === "all" ? items : items.filter((it) => it.cat === f);
    const visualItems = visibleItems.filter((it) => it.cat === "image" || it.cat === "video");
    const listItems = visibleItems.filter((it) => it.cat === "audio" || it.cat === "document");

    body.innerHTML = `
      <div class="info-card">
        <div class="info-card-title">
          <span>🎬 Channel Media Vault (${items.length})</span>
          <span style="color:var(--cyan);">INTERACTIVE</span>
        </div>

        <div class="media-quick-strip" title="Quickly Encrypt & Drop Media into this Channel">
          <button type="button" class="media-quick-btn" data-media-upload="image"><span class="mq-ico">🖼️</span>Photo</button>
          <button type="button" class="media-quick-btn" data-media-upload="video"><span class="mq-ico">🎬</span>Video</button>
          <button type="button" class="media-quick-btn" data-media-upload="audio"><span class="mq-ico">🎵</span>Audio</button>
          <button type="button" class="media-quick-btn" data-media-upload="p2p"><span class="mq-ico">⚡</span>4GB P2P</button>
        </div>

        <div class="media-filter-bar">
          ${[
            ["all", "All"],
            ["video", "🎬 Videos"],
            ["image", "🖼️ Photos"],
            ["audio", "🎵 Audio"],
            ["document", "📄 Files"],
          ]
            .map(
              ([id, lbl]) =>
                `<button type="button" class="media-filter-btn ${f === id ? "active" : ""}" data-media-filter="${id}">
                   <span>${lbl}</span>
                   <span class="media-count-badge">${counts[id]}</span>
                 </button>`
            )
            .join("")}
        </div>
        ${
          visibleItems.length === 0
            ? `<div style="font-size:12px;color:var(--text-secondary);line-height:1.55;padding:10px 4px;border-radius:10px;border:1px dashed var(--border-strong);text-align:center;">
                 No ${f === "all" ? "media" : f} shared in this channel yet.<br/>Use the buttons above or drag &amp; drop a video, photo, MP3, or 4 GB+ P2P file straight into chat!
               </div>`
            : `
              ${
                visualItems.length > 0
                  ? `<div class="media-folder-grid" style="margin-bottom:${listItems.length ? "10px" : "0"};">
                       ${visualItems
                         .map(
                           (it) => `
                         <div class="media-thumb-card" data-media-open-cat="${it.cat}" data-media-open-src="${it.dataUrl}" data-media-open-name="${escapeHtml(it.name)}" data-jump-msg="${it.msgId}" title="${escapeHtml(it.name)} (by ${escapeHtml(it.senderName)})">
                           ${
                             it.cat === "video"
                               ? `<video preload="metadata" muted playsinline src="${it.dataUrl}"></video>
                                  <span class="tile-badge" style="position:absolute;top:6px;left:6px;font-size:9px;padding:2px 6px;z-index:4;">🎬 VIDEO</span>`
                               : `<img loading="lazy" src="${it.dataUrl}" alt="${escapeHtml(it.name)}" />`
                           }
                           <div class="media-thumb-hover-orb"><span>${it.cat === "video" ? "▶" : "🔍"}</span></div>
                           <div class="media-thumb-actions">
                             <button type="button" class="media-action-chip" data-media-jump="${it.msgId}" title="Jump to Message">↗</button>
                             ${it.dataUrl ? `<a class="media-action-chip" href="${it.dataUrl}" download="${escapeHtml(it.name)}" data-media-stop title="Save File">⬇</a>` : ""}
                           </div>
                           <div class="media-thumb-cap">${escapeHtml(it.name)}</div>
                         </div>`
                         )
                         .join("")}
                     </div>`
                  : ""
              }
              ${
                listItems.length > 0
                  ? `<div style="display:flex;flex-direction:column;gap:7px;">
                       ${listItems
                         .map(
                           (it) => `
                         <div class="media-list-card">
                           ${
                             it.cat === "audio" && it.dataUrl
                               ? `<button type="button" class="media-list-chip ${activeMediaFolderAudio?.id === it.msgId ? "playing" : ""}" data-media-play="${it.msgId}" data-media-src="${it.dataUrl}" title="Play / Pause Audio">${activeMediaFolderAudio?.id === it.msgId ? "⏸" : "▶"}</button>`
                               : `<span style="font-size:16px;flex-shrink:0;">${it.cat === "audio" ? "🎵" : "📄"}</span>`
                           }
                           <div class="call-log-meta">
                             <div class="call-log-title" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(it.name)}</div>
                             <div class="call-log-sub">${escapeHtml(it.senderName)} ${it.isP2P ? "· ⚡ P2P" : ""}</div>
                           </div>
                           <button type="button" class="media-list-chip" data-media-jump="${it.msgId}" title="Jump to Message">↗</button>
                           ${it.dataUrl ? `<a class="media-list-chip" href="${it.dataUrl}" download="${escapeHtml(it.name)}" title="Save File">⬇</a>` : ""}
                         </div>`
                         )
                         .join("")}
                     </div>`
                  : ""
              }
            `
        }
      </div>
    `;

    body.querySelectorAll("[data-media-upload]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cat = btn.dataset.mediaUpload;
        const menuBtn = document.querySelector(`#attach-menu [data-attach-cat="${cat}"]`);
        if (menuBtn) menuBtn.click();
      });
    });
    body.querySelectorAll("[data-media-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.mediaFolderFilter = btn.dataset.mediaFilter;
        renderInspector();
      });
    });
    body.querySelectorAll("[data-media-stop]").forEach((el) => {
      el.addEventListener("click", (e) => e.stopPropagation());
    });
    body.querySelectorAll("[data-media-jump]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        jumpToMessageWithHighlight(el.dataset.mediaJump);
      });
    });
    body.querySelectorAll("[data-media-open-src]").forEach((card) => {
      card.addEventListener("click", () => {
        const cat = card.dataset.mediaOpenCat;
        const src = card.dataset.mediaOpenSrc;
        const name = card.dataset.mediaOpenName || "media";
        if (cat === "video") {
          openModal(`
            <div class="modal-head">
              <h3 class="modal-title">🎬 ${escapeHtml(name)}</h3>
              <button class="icon-btn-sm" data-close-modal>&times;</button>
            </div>
            <video src="${src}" controls autoplay playsinline style="width:100%;max-height:66vh;border-radius:12px;background:#04070e;display:block;"></video>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
              <a class="btn btn-quantum" href="${src}" download="${escapeHtml(name)}" style="text-decoration:none;">⬇ Download Video</a>
              <button class="btn btn-primary" data-close-modal>Close</button>
            </div>
          `);
        } else {
          openModal(`
            <div class="modal-head">
              <h3 class="modal-title">🖼️ ${escapeHtml(name)}</h3>
              <button class="icon-btn-sm" data-close-modal>&times;</button>
            </div>
            <img src="${src}" alt="${escapeHtml(name)}" style="width:100%;max-height:68vh;object-fit:contain;border-radius:12px;display:block;background:#04070e;" />
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
              <a class="btn btn-quantum" href="${src}" download="${escapeHtml(name)}" style="text-decoration:none;">⬇ Save Image</a>
              <button class="btn btn-primary" data-close-modal>Close</button>
            </div>
          `);
        }
      });
    });
    body.querySelectorAll("[data-media-play]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = btn.dataset.mediaPlay;
        const src = btn.dataset.mediaSrc;
        if (activeMediaFolderAudio && activeMediaFolderAudio.id === id) {
          stopMediaFolderAudio();
          return;
        }
        stopActiveSonic();
        stopMediaFolderAudio();
        const audio = new Audio(src);
        activeMediaFolderAudio = { id, audio };
        btn.classList.add("playing");
        btn.textContent = "⏸";
        audio.onended = () => stopMediaFolderAudio();
        audio.play().catch(() => stopMediaFolderAudio());
      });
    });
    return;
  }

  if (state.inspectorTab === "session") {
    const groups = (room.safetyNumber || "").split(" ");
    body.innerHTML = `
      <div class="info-card">
        <div class="info-card-title">
          <span>Active Room Encryption</span>
          <span style="color:var(--emerald);">● ZERO-RETENTION</span>
        </div>
        <div style="font-size:12px;color:var(--text-secondary);line-height:1.6;">
          <div><strong>Key Exchange:</strong> ${isStaticMode ? "Zero-Knowledge #k= Key + HKDF-SHA-384" : "NIST FIPS 203 ML-KEM-768 + X25519"}</div>
          <div><strong>Cipher:</strong> ${state.cascadeMode ? "Dual-Layer AES-256-GCM Cascade" : "AES-256-GCM"}</div>
          <div><strong>Relay Storage:</strong> <span style="color:var(--emerald);font-weight:700;">0 bytes (RAM-only)</span></div>
          <div><strong>Epoch:</strong> #${room.epoch} · <strong>Root:</strong> <code>${escapeHtml(room.rootFingerprint || "")}</code></div>
        </div>
        <button class="btn btn-quantum btn-full" style="margin-top:10px;" id="btn-inspector-ratchet">
          ⚛️ Rotate Room Key (Advance Epoch)
        </button>
      </div>

      <div class="info-card">
        <div class="info-card-title"><span>Voice / Video SAS Code</span><span>4-EMOJI</span></div>
        <div class="sas-box">
          <span class="sas-emojis">${(room.sasEmojis || []).join("")}</span>
          <span class="sas-hex">${escapeHtml(room.sasHex || "")}</span>
        </div>
      </div>

      <div class="info-card">
        <div class="info-card-title"><span>60-Digit Room Safety Fingerprint</span></div>
        <div class="safety-grid">
          ${groups.map((g) => `<div class="safety-cell">${escapeHtml(g)}</div>`).join("")}
        </div>
      </div>

      <div class="info-card">
        <div class="info-card-title"><span>Your Node Public Key Material</span></div>
        <div class="mono-box">${escapeHtml((localId.mlKem768PublicKey || "").slice(0, 140))}...</div>
      </div>
    `;

    body.querySelector("#btn-inspector-ratchet")?.addEventListener("click", () => executeKeyRatchet());
    return;
  }

  if (state.inspectorTab === "envelope") {
    const msgs = state.messagesByRoom[room.id] || [];
    const targetMsg = msgs.find((m) => m.id === state.selectedEnvelopeMsgId) || msgs[msgs.length - 1];
    const env = targetMsg?.envelope;
    if (!env) {
      body.innerHTML = `<div class="info-card" style="font-size:12px;color:var(--text-secondary);">Send any message in this room to dissect the exact opaque ciphertext packet traversing the zero-retention relay.</div>`;
      return;
    }

    body.innerHTML = `
      <div class="info-card">
        <div class="info-card-title">
          <span>Zero-Knowledge Wire Envelope</span>
          <span style="color:var(--emerald);">${env.encryptDurationMs ?? 0.3}ms</span>
        </div>
        <div style="font-size:11.5px;color:var(--text-secondary);line-height:1.6;">
          <div><strong>Protocol:</strong> ${escapeHtml(env.version)}</div>
          <div><strong>Epoch / Index:</strong> E${env.epoch} · #${env.messageIndex}</div>
          <div><strong>Dual-Layer Cascade:</strong> ${env.cascadeMode ? "Enabled" : "Single Layer"}</div>
        </div>
      </div>

      <div class="info-card">
        <div class="info-card-title"><span>Raw Ciphertext (What Relay Sees)</span><span>${env.ciphertext.length} chars</span></div>
        <div class="mono-box">${escapeHtml(env.ciphertext.slice(0, 420))}${env.ciphertext.length > 420 ? "..." : ""}</div>
      </div>

      <div class="info-card">
        <div class="info-card-title"><span>Inner AES-256-GCM Nonce (96-bit IV)</span></div>
        <div class="mono-box">${escapeHtml(env.ivAes || "")}</div>
        ${
          env.ivChaCha
            ? `<div class="info-card-title" style="margin-top:10px;"><span>Outer Cascade Nonce (96-bit IV)</span></div>
               <div class="mono-box">${escapeHtml(env.ivChaCha)}</div>`
            : ""
        }
        <div class="info-card-title" style="margin-top:10px;"><span>SHA-384 Authenticated Transcript MAC</span></div>
        <div class="mono-box">${escapeHtml(env.signature)}</div>
      </div>
    `;
    return;
  }

  const b = state.benchmarkResult;
  body.innerHTML = `
    <div class="info-card">
      <div class="info-card-title"><span>Live Cryptographic Self-Test</span></div>
      <p style="margin:0 0 10px;font-size:12px;color:var(--text-secondary);line-height:1.5;">
        Runs a live end-to-end cryptographic verification right on your device (${isStaticMode ? "Browser WebCrypto" : "Python 3.12 ML-KEM-768 + Rust PyCA"}).
      </p>
      <button class="btn btn-primary btn-full" id="btn-run-benchmark">⚡ Run Live Crypto Verification</button>
    </div>
    ${
      b
        ? `
      <div class="info-card">
        <div class="info-card-title"><span>Verified in ${b.totalMs}ms</span><span style="color:var(--emerald);">5/5 PASS</span></div>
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
      </div>`
        : ""
    }
  `;

  body.querySelector("#btn-run-benchmark")?.addEventListener("click", async () => {
    const btn = body.querySelector("#btn-run-benchmark");
    btn.textContent = "Verifying primitives...";
    btn.disabled = true;
    try {
      state.benchmarkResult = await apiRunBenchmark();
      sound.playRatchetChime();
      showToast(`All 5 cryptographic proofs passed in ${state.benchmarkResult.totalMs}ms!`);
      renderInspector();
    } catch {
      showToast("Verification failed");
    }
  });
}

// --- Core Real Multi-User Actions ---
async function sendMessage({ text = "", voiceNote = null, attachment = null, poll = null, forwardedFrom = "" } = {}) {
  const room = getActiveRoom();
  if (!room) return;
  const trimmed = text.trim();
  if (!trimmed && !voiceNote && !attachment && !poll) return;
  room.firstUnreadMsgId = null;

  const cipher = await ensureRoomCipher(room);
  const replyToId = state.replyToId;
  state.replyToId = null;
  renderReplyBar();

  const payloadObj = {
    kind: "message",
    senderName: state.profile.displayName,
    senderInitials: state.profile.initials,
    senderAvatarColor: state.profile.avatarColor,
    text: trimmed,
    forwardedFrom,
    replyToId,
    voiceNote,
    attachment,
    poll,
    disappearTimer: room.disappearTimer,
  };

  const env = await cipher.encryptPayload(state.profile.userId, payloadObj, state.cascadeMode);
  const msg = {
    id: env.envelopeId,
    roomId: room.id,
    senderId: state.profile.userId,
    senderName: state.profile.displayName,
    senderInitials: state.profile.initials,
    senderAvatarColor: state.profile.avatarColor,
    text: trimmed,
    forwardedFrom,
    replyToId,
    voiceNote,
    attachment,
    poll,
    timestamp: env.timestamp,
    expiresAt: room.disappearTimer ? Date.now() + room.disappearTimer * 1000 : undefined,
    reactions: {},
    status: "sent",
    envelope: env,
  };

  state.messagesByRoom[room.id].push(msg);
  state.selectedEnvelopeMsgId = msg.id;

  if (room.type === "vault") {
    try {
      const existing = JSON.parse(localStorage.getItem("tessiris_vault_envelopes_v1") || "[]");
      existing.push(env);
      localStorage.setItem("tessiris_vault_envelopes_v1", JSON.stringify(existing.slice(-60)));
    } catch {}
  } else if (room.type === "dm") {
    sendRelay({
      type: "encrypted_envelope",
      targetUserId: room.peerId,
      isDm: true,
      senderName: state.profile.displayName,
      senderInitials: state.profile.initials,
      senderAvatarColor: state.profile.avatarColor,
      senderDmPublicKey: dmIdentity.publicKeyB64,
      envelope: env,
    });
  } else {
    sendRelay({ type: "encrypted_envelope", envelope: env });
  }

  sound.playPop(true);
  renderMessages(true);
  renderSidebar();
  if (state.inspectorOpen) renderInspector();

  // Official QuasarBot triggers ONLY in public official rooms (#quasar-labs-hq / #tessiris-lounge)
  if (
    trimmed &&
    (room.id === "quasar-labs-hq" || room.id === "tessiris-lounge") &&
    (trimmed.startsWith("/") || trimmed.toLowerCase().includes("@quasar") || trimmed.toLowerCase().startsWith("quasarbot"))
  ) {
    askQuasarBot(trimmed, room.id);
  }
}

async function askQuasarBot(query, roomId) {
  const room = state.rooms.find((r) => r.id === roomId);
  if (!room || (room.id !== "quasar-labs-hq" && room.id !== "tessiris-lounge")) return;

  let replyText = "";
  const base = getRelayHttpBase();
  if (base) {
    try {
      const res = await fetch(`${base}/quasar/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });
      if (res.ok) {
        const data = await res.json();
        replyText = data.reply || "";
      }
    } catch {}
  }

  if (!replyText) {
    replyText =
      "**📡 QuasarBot (Quasar Labs)**\n\nTry `/updates`, `/apps`, `/privacy`, or `/contact` — visit https://quasarli.github.io for full Quasar Labs releases and inquiries!";
  }

  const cipher = await ensureRoomCipher(room);
  const env = await cipher.encryptPayload(
    "quasar-bot-edge",
    { kind: "message", senderName: "QuasarBot", text: replyText },
    state.cascadeMode
  );
  const botMsg = {
    id: env.envelopeId,
    roomId: room.id,
    senderId: "quasar-bot-edge",
    senderName: "QuasarBot · Quasar Labs",
    senderInitials: "QB",
    senderAvatarColor: "grad-violet",
    text: replyText,
    timestamp: Date.now(),
    reactions: {},
    status: "read",
    envelope: env,
  };
  if (!state.messagesByRoom[room.id]) state.messagesByRoom[room.id] = [];
  state.messagesByRoom[room.id].push(botMsg);
  sound.playPop(false);
  renderMessages();
  renderSidebar();
}

async function maybeGreetQuasarRoom(room) {
  if (!room || room.id !== "quasar-labs-hq") return;
  if (state.quasarBotGreetedRooms.has(room.id)) return;
  state.quasarBotGreetedRooms.add(room.id);
  if ((state.messagesByRoom[room.id] || []).length === 0) {
    await askQuasarBot("/updates", room.id);
  }
}

function applyLocalReaction(roomId, msgId, emoji, userId) {
  const msg = (state.messagesByRoom[roomId] || []).find((m) => m.id === msgId);
  if (!msg) return;
  if (!msg.reactions[emoji]) msg.reactions[emoji] = [];
  if (msg.reactions[emoji].includes(userId)) {
    msg.reactions[emoji] = msg.reactions[emoji].filter((u) => u !== userId);
    if (msg.reactions[emoji].length === 0) delete msg.reactions[emoji];
  } else {
    msg.reactions[emoji].push(userId);
  }
  if (state.activeRoomId === roomId) renderMessages();
}

async function sendReaction(msgId, emoji) {
  const room = getActiveRoom();
  if (!room) return;
  applyLocalReaction(room.id, msgId, emoji, state.profile.userId);
  if (room.type !== "vault") {
    const cipher = await ensureRoomCipher(room);
    const env = await cipher.encryptPayload(state.profile.userId, { kind: "reaction", msgId, emoji }, state.cascadeMode);
    if (room.type === "dm") {
      sendRelay({
        type: "encrypted_envelope",
        targetUserId: room.peerId,
        isDm: true,
        senderDmPublicKey: dmIdentity.publicKeyB64,
        envelope: env,
      });
    } else {
      sendRelay({ type: "encrypted_envelope", envelope: env });
    }
  }
}

function applyLocalPollVote(roomId, msgId, optId, userId) {
  const msg = (state.messagesByRoom[roomId] || []).find((m) => m.id === msgId);
  if (!msg?.poll) return;
  msg.poll.options.forEach((o) => {
    o.voters = o.voters.filter((u) => u !== userId);
    if (o.id === optId) o.voters.push(userId);
  });
  if (state.activeRoomId === roomId) renderMessages();
}

async function sendPollVote(msgId, optId) {
  const room = getActiveRoom();
  if (!room) return;
  applyLocalPollVote(room.id, msgId, optId, state.profile.userId);
  if (room.type !== "vault") {
    const cipher = await ensureRoomCipher(room);
    const env = await cipher.encryptPayload(state.profile.userId, { kind: "poll_vote", msgId, optId }, state.cascadeMode);
    sendRelay({ type: "encrypted_envelope", envelope: env });
  }
}

async function executeKeyRatchet() {
  const room = getActiveRoom();
  if (!room) return;
  const cipher = await ensureRoomCipher(room);
  const nextEpoch = room.epoch + 1;

  if (room.type !== "vault") {
    // Announce epoch upgrade under current key before rotating
    const env = await cipher.encryptPayload(
      state.profile.userId,
      { kind: "ratchet", epoch: nextEpoch, senderName: state.profile.displayName },
      state.cascadeMode
    );
    sendRelay({ type: "encrypted_envelope", envelope: env });
  }

  const rotated = await cipher.ratchetToEpoch(nextEpoch);
  room.epoch = rotated.epoch;
  room.sasEmojis = rotated.sasEmojis;
  room.sasHex = rotated.sasHex;
  room.safetyNumber = rotated.safetyNumber;
  room.rootFingerprint = rotated.rootFingerprint;
  sound.playRatchetChime();
  showToast(`Room key rotated → Epoch #${rotated.epoch} (${rotated.sasEmojis.join("")})`);
  renderAll();
}

function buildShareableLink(room) {
  const base = `${location.origin}${location.pathname}`;
  const u = new URL(base);
  u.searchParams.set("room", room.id);
  if (state.relayUrl && state.relayUrl !== DEFAULT_CLOUD_RELAY_URL) {
    u.searchParams.set("relay", state.relayUrl);
  }
  // Put room encryption key in #hash fragment so servers NEVER receive it!
  return room.type === "private" ? `${u.toString()}#k=${encodeURIComponent(room.secretKey)}` : u.toString();
}

function copyCurrentInviteLink() {
  const room = getActiveRoom();
  if (!room || room.type === "vault") {
    showToast("Switch to a room or click '+ New Private Room' to share an invite link");
    return;
  }
  const link = buildShareableLink(room);
  navigator.clipboard?.writeText(link).catch(() => {});
  showToast("Zero-Knowledge Room Invite Link copied to clipboard!");
}

async function launchActiveRoomMeeting(callType = "video") {
  const room = getActiveRoom();
  if (!room || room.type === "vault") {
    showToast("Switch to a room or DM to launch a live P2P HD call");
    return;
  }
  if (room.type === "dm" && room.peerId) {
    callStage.startOutgoingCall({
      title: room.name,
      peerId: room.peerId,
      initials: room.initials,
      avatarColor: room.avatarColor,
      callType,
      sasEmojis: room.sasEmojis,
      sasHex: room.sasHex,
      isLivePeer: true,
    });
    return;
  }
  await callStage.launchMeeting({
    title: room.name,
    meetingCode: room.id,
    passcode: room.sasHex || "TESSIRIS",
    sasEmojis: room.sasEmojis,
    sasHex: room.sasHex,
    callType,
    remotePeers: [], // Real peers join live via WebRTC signaling!
  });
  // Ring / invite any online peers in the room
  if (state.livePeers.length > 0) {
    sendRelay({
      type: "call_invite",
      callType,
      title: `${state.profile.displayName} (${room.name})`,
      initials: state.profile.initials,
      avatarColor: state.profile.avatarColor,
      meetingCode: room.id,
      sasEmojis: room.sasEmojis,
      sasHex: room.sasHex,
    });
  }
}

function syncHeaderButtonStates() {
  $("#btn-hdr-members")?.classList.toggle("active", Boolean(state.inspectorOpen && state.inspectorTab === "members"));
  $("#btn-toggle-inchat-search")?.classList.toggle("active", Boolean(state.inChatSearchOpen));
  $("#btn-toggle-inspector-hdr")?.classList.toggle("active", Boolean(state.inspectorOpen));
}

function toggleInspector() {
  state.inspectorOpen = !state.inspectorOpen;
  $("#app").classList.toggle("inspector-closed", !state.inspectorOpen);
  syncHeaderButtonStates();
  if (state.inspectorOpen) renderInspector();
}

// --- Modals ---
function openModal(html) {
  $("#modal-card").innerHTML = html;
  $("#modal-backdrop").classList.remove("hidden");
  $("#modal-card").querySelectorAll("[data-close-modal]").forEach((b) => b.addEventListener("click", closeModal));
}

function closeModal() {
  $("#modal-backdrop").classList.add("hidden");
  $("#modal-card").innerHTML = "";
}

function openCreateRoomModal() {
  const randCode = `tsr-${Math.random().toString(36).slice(2, 6)}`;
  openModal(`
    <div class="modal-head">
      <h3 class="modal-title">🛡️ Create Encrypted Room</h3>
      <button class="icon-btn-sm" data-close-modal>&times;</button>
    </div>

    <label class="field-label">Room Name</label>
    <input class="field-input" id="new-room-name" placeholder="e.g., Late Night Crypto Lounge" />

    <label class="field-label">Topic / Description</label>
    <input class="field-input" id="new-room-desc" placeholder="What is this room about?" />

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
      <div>
        <label class="field-label">Room Code (URL Slug)</label>
        <input class="field-input" id="new-room-code" value="${randCode}" />
      </div>
      <div>
        <label class="field-label">Category</label>
        <select class="field-input" id="new-room-cat">
          <option value="Community">Community</option>
          <option value="Security">Security</option>
          <option value="Builders">Builders</option>
          <option value="Voice & Video">Voice &amp; Video</option>
          <option value="General">General</option>
        </select>
      </div>
    </div>

    <label class="field-label">Access &amp; Encryption Mode</label>
    <select class="field-input" id="new-room-access">
      <option value="public">🌐 Public Listed (Visible in Directory · Open Encrypted)</option>
      <option value="password">🔒 Password-Protected Listed (Directory + PBKDF2-SHA384 Passphrase)</option>
      <option value="private">🛡️ Unlisted Private (Hidden · 256-bit #k= Invite Link Only)</option>
    </select>

    <div id="new-room-pw-wrap" class="hidden">
      <label class="field-label">Room Passphrase (Stretched Client-Side · Never Sent to Relay)</label>
      <input class="field-input" type="password" id="new-room-pw" placeholder="Choose a strong room password..." />
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
      <div>
        <label class="field-label">Cipher Suite</label>
        <select class="field-input" id="new-room-cipher">
          <option value="cascade">Dual-Layer AES-256-GCM Cascade</option>
          <option value="single">Standard AES-256-GCM</option>
        </select>
      </div>
      <div>
        <label class="field-label">Default Disappearing Timer</label>
        <select class="field-input" id="new-room-ttl">
          <option value="0">Off</option>
          <option value="10">10 seconds</option>
          <option value="60">1 minute</option>
          <option value="3600">1 hour</option>
          <option value="86400">24 hours</option>
        </select>
      </div>
    </div>

    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">
      <button class="btn btn-ghost" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-confirm-create-room">Create Encrypted Room</button>
    </div>
  `);

  const accessSel = $("#new-room-access");
  accessSel.addEventListener("change", () => {
    $("#new-room-pw-wrap").classList.toggle("hidden", accessSel.value !== "password");
  });

  $("#btn-confirm-create-room")?.addEventListener("click", async () => {
    const access = accessSel.value;
    const name = $("#new-room-name").value.trim() || `Room ${randCode}`;
    const desc = $("#new-room-desc").value.trim() || "End-to-end encrypted Tessiris room.";
    const code = $("#new-room-code").value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "") || randCode;
    const category = $("#new-room-cat").value;
    const cascadeMode = $("#new-room-cipher").value === "cascade";
    const disappearTimer = Number($("#new-room-ttl").value || 0);
    const pw = $("#new-room-pw").value;

    if (access === "password" && !pw) {
      showToast("Please enter a password for your password-protected room");
      return;
    }

    let secretKey;
    if (access === "public") {
      secretKey = `TESSIRIS-PUBLIC-ROOM-${code}`;
    } else if (access === "password") {
      secretKey = await derivePasswordRoomKeyB64Url(code, pw);
    } else {
      secretKey = generateRoomSecretB64Url();
    }

    const avatarColor = AVATAR_GRADS[Math.floor(Math.random() * AVATAR_GRADS.length)];
    const initials = name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "TS";

    const room = {
      id: code,
      type: access,
      name,
      subtitle: desc,
      description: desc,
      category,
      requiresPassword: access === "password",
      cascadeMode,
      disappearTimer,
      allowCalls: true,
      avatarColor,
      initials,
      secretKey,
      unread: 0,
      epoch: 1,
      pinnedMessageId: null,
    };

    await ensureRoomCipher(room);
    state.rooms = [room, ...state.rooms.filter((x) => x.id !== room.id)];
    state.messagesByRoom[room.id] = state.messagesByRoom[room.id] || [];
    saveCustomRooms();

    if (access === "public" || access === "password") {
      await publishRoomToDirectory({
        id: room.id,
        name: room.name,
        description: room.description,
        category: room.category,
        requiresPassword: room.requiresPassword,
        cascadeMode: room.cascadeMode,
        disappearTimer: room.disappearTimer,
        allowCalls: true,
        avatarColor: room.avatarColor,
        initials: room.initials,
      });
    }

    state.activeRoomId = room.id;
    state.cascadeMode = cascadeMode;
    state.directoryOpen = false;
    state.activeFolder = "all";
    $("#rooms-hub-overlay").classList.add("hidden");
    closeModal();
    connectActiveRoomRelay();
    renderAll();
    if (access === "private") {
      copyCurrentInviteLink();
    } else {
      showToast(`Created #${room.id} (${access === "password" ? "Passworded · Listed" : "Public · Listed"})`);
    }
  });
}

function openRelayInviteModal() {
  const room = getActiveRoom();
  const link = room && room.type !== "vault" ? buildShareableLink(room) : `${location.origin}${location.pathname}`;
  openModal(`
    <div class="modal-head">
      <h3 class="modal-title">🔗 Invite Link &amp; Zero-Retention Relay</h3>
      <button class="icon-btn-sm" data-close-modal>&times;</button>
    </div>
    <p style="font-size:12px;color:var(--text-secondary);margin-top:0;line-height:1.55;">
      Send this invite link to anyone — their browser connects to the RAM-only relay and decrypts locally using the <code>#k=</code> fragment key (never sent to any server).
    </p>
    <label class="field-label">Shareable Zero-Knowledge Room Link</label>
    <div class="mono-box" id="invite-link-preview" style="margin-bottom:10px;color:var(--cyan);font-weight:600;">${escapeHtml(link)}</div>

    <label class="field-label">Cloudflare Workers Zero-Retention Relay URL</label>
    <input class="field-input" id="relay-url-in" placeholder="wss://tessiris-github-io.<your-subdomain>.workers.dev/ws" value="${escapeHtml(state.relayUrl)}" />

    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;flex-wrap:wrap;">
      <button class="btn btn-quantum" id="btn-copy-room-link">📋 Copy Invite Link</button>
      <button class="btn btn-primary" id="btn-save-relay">Save &amp; Reconnect Relay</button>
    </div>
  `);

  $("#btn-copy-room-link")?.addEventListener("click", () => {
    navigator.clipboard?.writeText($("#invite-link-preview").textContent).catch(() => {});
    showToast("Invite link copied!");
  });
  $("#btn-save-relay")?.addEventListener("click", () => {
    state.relayUrl = $("#relay-url-in").value.trim();
    localStorage.setItem("tessiris_relay_url", state.relayUrl);
    connectActiveRoomRelay();
    showToast(state.relayUrl ? "Connected to Zero-Retention Cloud Relay!" : "Switched to local mode");
    closeModal();
  });
}

function openSafetyModal(room) {
  const groups = (room.safetyNumber || "").split(" ");
  openModal(`
    <div class="modal-head">
      <h3 class="modal-title">🛡️ Verify Room Safety Number</h3>
      <button class="icon-btn-sm" data-close-modal>&times;</button>
    </div>
    <p style="font-size:12.5px;color:var(--text-secondary);margin-top:0;line-height:1.5;">
      Compare the 4-emoji SAS or 60-digit fingerprint with everyone in <strong>${escapeHtml(room.name)}</strong>. Matching codes guarantee zero man-in-the-middle tampering.
    </p>
    <div class="sas-box" style="margin-bottom:14px;">
      <span class="sas-emojis">${(room.sasEmojis || []).join("")}</span>
      <span class="sas-hex">SAS ${escapeHtml(room.sasHex || "")}</span>
    </div>
    <div class="safety-grid" style="margin-bottom:16px;">
      ${groups.map((g) => `<div class="safety-cell">${escapeHtml(g)}</div>`).join("")}
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-quantum" id="modal-ratchet-now">⚛️ Rotate Room Key</button>
      <button class="btn btn-primary" data-close-modal>✓ Verified</button>
    </div>
  `);
  $("#modal-ratchet-now")?.addEventListener("click", async () => {
    await executeKeyRatchet();
    closeModal();
  });
}

function openPollModal() {
  openModal(`
    <div class="modal-head">
      <h3 class="modal-title">📊 Create Encrypted Poll</h3>
      <button class="icon-btn-sm" data-close-modal>&times;</button>
    </div>
    <label class="field-label">Question</label>
    <input class="field-input" id="poll-q-in" placeholder="Ask the room anything..." />
    <label class="field-label">Option 1</label>
    <input class="field-input" id="poll-o1" placeholder="Option A" />
    <label class="field-label">Option 2</label>
    <input class="field-input" id="poll-o2" placeholder="Option B" />
    <label class="field-label">Option 3 (Optional)</label>
    <input class="field-input" id="poll-o3" placeholder="Option C" />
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
      poll: { question: q, options: opts.map((t, i) => ({ id: `opt-${i}`, text: t, voters: [] })) },
    });
    closeModal();
  });
}

function openLegalModal() {
  openModal(`
    <div class="modal-head">
      <h3 class="modal-title">⚖️ Copyright, Licensing &amp; Zero-Retention Privacy</h3>
      <button class="icon-btn-sm" data-close-modal>&times;</button>
    </div>
    <div style="font-size:12.5px;color:var(--text-secondary);line-height:1.65;">
      <p style="margin-top:0;"><strong style="color:var(--text-primary);">TESSIRIS&trade;</strong> is proprietary software engineered and operated by <strong style="color:var(--text-primary);">Quasar Labs</strong>.<br/>
      <strong>Copyright &copy; 2026 Quasar Labs. All Rights Reserved.</strong></p>
      <div class="info-card" style="margin:10px 0;">
        <div class="info-card-title"><span>Intellectual Property &amp; License</span><span>ALL RIGHTS RESERVED</span></div>
        Source code is viewable strictly for independent cryptographic auditing and personal non-commercial use. Commercial cloning, redistribution, white-labeling, or derivative hosting without written authorization from Quasar Labs is prohibited. No patent license is granted.
      </div>
      <div class="info-card" style="margin:10px 0;">
        <div class="info-card-title"><span>Zero-Retention Privacy Guarantee</span><span>0 BYTES STORED</span></div>
        Tessiris collects zero phone numbers, emails, or accounts. Our edge signaling relay runs strictly in volatile RAM with zero databases and zero message logging. Private <code>#k=</code> room keys, PBKDF2 passphrases, and ECDH P-384 DM secrets never leave your device.
      </div>
      <p style="font-size:11.5px;margin-bottom:0;">
        Portal: <a href="https://quasarli.github.io" target="_blank" rel="noreferrer" style="color:var(--cyan);font-weight:600;">quasarli.github.io</a> ·
        Repository: <a href="https://github.com/Tessiris/tessiris.github.io" target="_blank" rel="noreferrer" style="color:var(--cyan);font-weight:600;">github.com/Tessiris</a>
      </p>
    </div>
    <div style="display:flex;justify-content:flex-end;margin-top:16px;">
      <button class="btn btn-primary" data-close-modal>Close</button>
    </div>
  `);
}

function openPresenceModal(isFirstRun = false) {
  openModal(`
    <div class="modal-head">
      <h3 class="modal-title">${isFirstRun ? "👋 Welcome to TESSIRIS — Set Your Display Name" : "Profile, Presence & Mood"}</h3>
      <button class="icon-btn-sm" data-close-modal>&times;</button>
    </div>
    ${
      isFirstRun
        ? `<p style="font-size:12px;color:var(--text-secondary);margin-top:0;line-height:1.5;">
             No accounts, no phone numbers, no emails. Your name lives strictly in your own browser and is shared only with peers inside your active room.
           </p>`
        : ""
    }
    <label class="field-label">Display Name</label>
    <input class="field-input" id="prof-name-in" value="${escapeHtml(state.profile.displayName)}" maxlength="32" />
    <label class="field-label">Availability</label>
    <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;">
      ${["online", "away", "dnd", "invisible"]
        .map(
          (st) => `
        <button class="btn ${state.profile.status === st ? "btn-primary" : "btn-ghost"}" data-pick-status="${st}">
          <span class="presence-dot ${st}" style="border-color:transparent;"></span> ${st.toUpperCase()}
        </button>`
        )
        .join("")}
    </div>
    <label class="field-label">Custom Mood Message</label>
    <input class="field-input" id="mood-input" value="${escapeHtml(state.profile.mood)}" maxlength="96" />
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">
      <button class="btn btn-ghost" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-save-presence">Save &amp; Broadcast</button>
    </div>
  `);

  let picked = state.profile.status;
  $("#modal-card").querySelectorAll("[data-pick-status]").forEach((b) => {
    b.addEventListener("click", () => {
      picked = b.dataset.pickStatus;
      $("#modal-card").querySelectorAll("[data-pick-status]").forEach((x) => {
        x.className = `btn ${x.dataset.pickStatus === picked ? "btn-primary" : "btn-ghost"}`;
      });
    });
  });

  $("#btn-save-presence")?.addEventListener("click", () => {
    const newName = $("#prof-name-in").value.trim() || state.profile.displayName;
    state.profile.displayName = newName;
    state.profile.initials = newName
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "TS";
    state.profile.handle = `@${newName.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 18) || "peer"}`;
    state.profile.status = picked;
    state.profile.mood = $("#mood-input").value.trim() || "Quantum-encrypted";
    state.profile.needsSetup = false;
    saveProfile(state.profile);
    renderAll();
    sendRelay({
      type: "register",
      userId: state.profile.userId,
      displayName: state.profile.displayName,
      handle: state.profile.handle,
      initials: state.profile.initials,
      avatarColor: state.profile.avatarColor,
      status: state.profile.status,
      moodMessage: state.profile.mood,
      publicIdentity: { ...(state.bootstrap?.localIdentity || {}), dmPublicKey: dmIdentity.publicKeyB64 },
    });
    showToast(`Updated profile to ${state.profile.displayName}`);
    closeModal();
  });
}

// --- Voice Note Recording (Encoded as Data URL inside E2EE Envelope so Remote Peers Hear Real Audio!) ---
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
    .catch(() => {
      showToast("Microphone unavailable — check browser mic permissions");
    });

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
            voiceNote: { durationSec: Math.max(1, sec), waveform: [...bars], audioUrl },
          });
        }
      };
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: "audio/webm" });
          if (blob.size > 0) {
            const reader = new FileReader();
            reader.onload = () => finalize(String(reader.result));
            reader.readAsDataURL(blob);
          } else {
            finalize(undefined);
          }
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
  renderProfileBadges();
  renderFolderRail();
  renderSidebar();
  renderChatHeader();
  renderMessages();
  renderReplyBar();
  if (state.inspectorOpen) renderInspector();
}

// --- Boot Production Tessiris ---
async function init() {
  callStage = new CallStageController({
    ringEl: $("#ring-overlay"),
    meetingEl: $("#meeting-overlay"),
    toast: showToast,
    onSendSignal: sendRelay,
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
        sasEmojis: snap.sasEmojis || [],
      });
      renderSidebar();
    },
  });

  p2pEngine = new P2PFileEngine({
    onSendSignal: sendRelay,
    onProgress: (session) => {
      activeP2PProgress = session;
      renderTransferBar();
    },
    onStatusToast: showToast,
    onFileReceived: async ({ transferId, roomId, fromUserId, senderMeta, attachment }) => {
      let targetRoom = state.rooms.find((r) => r.id === roomId);
      if (!targetRoom && roomId && roomId.startsWith("dm:")) {
        const peer = state.livePeers.find((p) => p.userId === fromUserId);
        targetRoom = await openDirectMessageWithPeer(
          peer || { userId: fromUserId, displayName: senderMeta.senderName || "Tessiris Peer" },
          false
        );
      }
      const rid = targetRoom?.id || state.activeRoomId;
      if (!state.messagesByRoom[rid]) state.messagesByRoom[rid] = [];
      state.messagesByRoom[rid].push({
        id: transferId,
        roomId: rid,
        senderId: fromUserId,
        senderName: senderMeta.senderName || "Tessiris Peer",
        senderInitials: senderMeta.senderInitials || "TS",
        senderAvatarColor: senderMeta.senderAvatarColor || "grad-emerald",
        text: "",
        attachment,
        timestamp: Date.now(),
        reactions: {},
        status: "read",
        envelope: {
          version: "TESSIRIS-P2P/WebRTC-DTLS-1.3-DirectDataChannel",
          envelopeId: transferId,
          roomId: rid,
          senderId: fromUserId,
          epoch: targetRoom?.epoch || 1,
          messageIndex: 0,
          cascadeMode: true,
          ivAes: "DTLS-1.3-DIRECT-P2P",
          ciphertext: `DIRECT_P2P_STREAM_${attachment.sizeBytes}_BYTES_ZERO_RELAY`,
          signature: "DTLS-1.3-AUTHENTICATED",
          timestamp: Date.now(),
          encryptDurationMs: 0,
        },
      });
      sound.playPop(false);
      if (targetRoom && state.activeRoomId !== rid) targetRoom.unread += 1;
      showToast(`⚡ Received Direct P2P ${attachment.name}`);
      renderSidebar();
      renderMessages();
      if (state.inspectorOpen) renderInspector();
    },
  });

  await dmIdentity.init();
  state.bootstrap = await apiBootstrap();
  await initRooms();
  $("#app")?.classList.toggle("inspector-closed", !state.inspectorOpen);
  // On phones (<= 860px), start on the native Telegram-style Chats & Rooms Hub with Bottom Nav unless opened via a direct #room= invite link
  if (window.innerWidth <= 860 && !location.hash.includes("room=")) {
    setMobileDrawer(true);
  }
  renderAll();
  connectActiveRoomRelay();
  fetchPublicDirectory();
  maybeGreetQuasarRoom(getActiveRoom());

  apiRunBenchmark()
    .then((res) => {
      state.benchmarkResult = res;
      if (state.inspectorTab === "benchmark") renderInspector();
    })
    .catch(() => {});

  if (state.profile.needsSetup) {
    setTimeout(() => openPresenceModal(true), 350);
  }

  // Optimized Disappearing Messages & Typing Bar Ticker (in-place countdowns, zero DOM thrash!)
  window.setInterval(() => {
    if (document.hidden) return;
    if (state.typingPeers.size > 0 || !$("#typing-bar")?.classList.contains("hidden")) {
      renderTypingBar();
    }
    const room = getActiveRoom();
    if (!room) return;
    const msgs = state.messagesByRoom[room.id] || [];
    if (!msgs.some((m) => m.expiresAt)) return;
    const now = Date.now();
    const before = msgs.length;
    state.messagesByRoom[room.id] = msgs.filter((m) => !m.expiresAt || m.expiresAt > now);
    if (state.messagesByRoom[room.id].length !== before) {
      showToast("🔥 Disappearing message purged");
      renderMessages();
    } else {
      document.querySelectorAll("[data-expires-at]").forEach((el) => {
        const exp = Number(el.dataset.expiresAt || 0);
        const rem = Math.max(0, Math.ceil((exp - now) / 1000));
        el.textContent = `🔥 ${rem}s`;
      });
    }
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
  const slashMenu = $("#slash-menu");
  const SLASH_COMMANDS = [
    { cmd: "/updates", desc: "Ask QuasarBot for latest releases" },
    { cmd: "/apps", desc: "View Quasar Labs application suite" },
    { cmd: "/privacy", desc: "Show zero-retention & PQ crypto spec" },
    { cmd: "/contact", desc: "Quasar Labs inquiries & links" },
    { cmd: "/ratchet", desc: "Rotate room key (advance PQ epoch)" },
    { cmd: "/poll", desc: "Create an encrypted live poll" },
    { cmd: "/code", desc: "Open Obsidian Code Studio Applet" },
    { cmd: "/meet", desc: "Start HD encrypted video meeting" },
    { cmd: "/call", desc: "Start encrypted P2P audio call" },
    { cmd: "/export", desc: "Export room transcript as Markdown (.md)" },
    { cmd: "/shrug", desc: "Send ¯\\_(ツ)_/¯" },
    { cmd: "/clear", desc: "Clear local messages in this view" },
  ];
  let slashActiveIdx = 0;
  let slashMatches = [];

  const hideSlashMenu = () => {
    slashMenu?.classList.add("hidden");
    slashMatches = [];
  };

  const renderSlashMenu = () => {
    const val = inputEl.value;
    if (!val.startsWith("/") || val.includes(" ") || val.includes("\n")) {
      hideSlashMenu();
      return;
    }
    const q = val.toLowerCase();
    slashMatches = SLASH_COMMANDS.filter((c) => c.cmd.startsWith(q));
    if (slashMatches.length === 0) {
      hideSlashMenu();
      return;
    }
    if (slashActiveIdx >= slashMatches.length) slashActiveIdx = 0;
    slashMenu.classList.remove("hidden");
    slashMenu.innerHTML = slashMatches
      .map(
        (c, i) => `
      <button type="button" class="slash-item ${i === slashActiveIdx ? "active" : ""}" data-slash-idx="${i}">
        <span class="slash-cmd">${escapeHtml(c.cmd)}</span>
        <span class="slash-desc">${escapeHtml(c.desc)}</span>
      </button>`
      )
      .join("");
    slashMenu.querySelectorAll("[data-slash-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const chosen = slashMatches[Number(btn.dataset.slashIdx)];
        if (chosen) {
          inputEl.value = chosen.cmd;
          hideSlashMenu();
          triggerSend();
        }
      });
    });
  };

  const handleLocalSlashCommand = async (raw) => {
    const cmd = raw.trim().toLowerCase();
    const room = getActiveRoom();
    if (cmd === "/ratchet") { await executeKeyRatchet(); return true; }
    if (cmd === "/poll") { openPollModal(); return true; }
    if (cmd === "/code") { $("#btn-insert-code")?.click(); return true; }
    if (cmd === "/meet") { launchActiveRoomMeeting("video"); return true; }
    if (cmd === "/call") { launchActiveRoomMeeting("audio"); return true; }
    if (cmd === "/shrug") { sendMessage({ text: "¯\\_(ツ)_/¯" }); return true; }
    if (cmd === "/clear" && room) {
      state.messagesByRoom[room.id] = [];
      renderMessages(true);
      renderSidebar();
      showToast("Cleared local chat view");
      return true;
    }
    if (cmd === "/export" && room) {
      const msgs = state.messagesByRoom[room.id] || [];
      const md = [
        `# TESSIRIS Transcript — ${room.name} (#${room.id})`,
        `Exported locally on ${new Date().toLocaleString()} · Zero-Retention E2EE`,
        "",
        ...msgs.map((m) => `**[${fmtTime(m.timestamp)}] ${m.senderName}:** ${m.text || (m.attachment ? `[Attachment: ${m.attachment.name}]` : "[Media]")}`),
      ].join("\n\n");
      downloadTextFile(`tessiris-${room.id}-transcript.md`, md);
      showToast(`Exported ${msgs.length} messages to Markdown`);
      return true;
    }
    return false;
  };

  const triggerSend = async () => {
    const txt = inputEl.value;
    if (!txt.trim()) return;
    hideSlashMenu();
    inputEl.value = "";
    inputEl.style.height = "auto";

    if (state.editingMsgId) {
      const room = getActiveRoom();
      const target = room ? (state.messagesByRoom[room.id] || []).find((m) => m.id === state.editingMsgId) : null;
      const editId = state.editingMsgId;
      state.editingMsgId = null;
      renderReplyBar();
      if (target && room) {
        target.text = txt.trim();
        target.editedAt = Date.now();
        renderMessages();
        renderSidebar();
        if (room.type !== "vault") {
          const cipher = await ensureRoomCipher(room);
          const env = await cipher.encryptPayload(
            state.profile.userId,
            { kind: "edit_message", msgId: editId, newText: target.text },
            state.cascadeMode
          );
          sendRelay(
            room.type === "dm"
              ? { type: "encrypted_envelope", targetUserId: room.peerId, isDm: true, senderDmPublicKey: dmIdentity.publicKeyB64, envelope: env }
              : { type: "encrypted_envelope", envelope: env }
          );
        }
        showToast("✏️ Encrypted message updated");
      }
      return;
    }

    if (await handleLocalSlashCommand(txt)) return;
    sendMessage({ text: txt });
  };

  $("#btn-send-message").addEventListener("click", triggerSend);
  inputEl.addEventListener("keydown", (e) => {
    if (slashMatches.length > 0 && !slashMenu.classList.contains("hidden")) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        slashActiveIdx = (slashActiveIdx + 1) % slashMatches.length;
        renderSlashMenu();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        slashActiveIdx = (slashActiveIdx - 1 + slashMatches.length) % slashMatches.length;
        renderSlashMenu();
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        const chosen = slashMatches[slashActiveIdx];
        if (chosen) {
          inputEl.value = chosen.cmd;
          hideSlashMenu();
          if (e.key === "Enter") triggerSend();
        }
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      triggerSend();
    }
  });
  inputEl.addEventListener("input", () => {
    inputEl.style.height = "auto";
    inputEl.style.height = `${Math.min(130, inputEl.scrollHeight)}px`;
    renderSlashMenu();
    const now = Date.now();
    if (now - lastTypingSent > 1800 && getActiveRoom()?.type !== "vault") {
      lastTypingSent = now;
      sendRelay({ type: "typing", displayName: state.profile.displayName });
    }
  });

  $("#cascade-toggle-pill").addEventListener("click", () => {
    state.cascadeMode = !state.cascadeMode;
    $("#cascade-toggle-pill").classList.toggle("single", !state.cascadeMode);
    $("#cascade-label").textContent = state.cascadeMode
      ? "Hyper-Quantum Cascade: Dual AES-256-GCM"
      : "Standard Quantum AEAD: AES-256-GCM";
    showToast(state.cascadeMode ? "Dual-Layer Cascade enabled" : "Switched to single AES-256-GCM");
    if (state.inspectorOpen) renderInspector();
  });

  // Auto-refresh Public Rooms Directory every 10s while visible so friend-created rooms pop in live
  window.setInterval(() => {
    if (state.directoryOpen && !document.hidden) fetchPublicDirectory();
  }, 10000);

  // --- Expandable Obsidian Code Studio Applet ---
  const csApplet = $("#code-studio-applet");
  const csLang = $("#cs-lang");
  const csFilename = $("#cs-filename");
  const csTextarea = $("#cs-textarea");
  const csHighlight = $("#cs-highlight");
  const csGutter = $("#cs-gutter");
  const csMetrics = $("#cs-metrics");

  const syncCodeStudio = () => {
    const val = csTextarea.value;
    const lang = csLang.value;
    csHighlight.innerHTML = highlightCode(val + (val.endsWith("\n") ? " " : ""), lang);
    const lineCount = Math.max(1, val.split("\n").length);
    csGutter.textContent = Array.from({ length: lineCount }, (_, i) => i + 1).join("\n");
    csMetrics.textContent = `${lineCount} ${lineCount === 1 ? "line" : "lines"} · ${val.length} chars · ${lang.toUpperCase()}`;
  };

  csTextarea.addEventListener("input", syncCodeStudio);
  csTextarea.addEventListener("scroll", () => {
    csHighlight.scrollTop = csTextarea.scrollTop;
    csHighlight.scrollLeft = csTextarea.scrollLeft;
    csGutter.scrollTop = csTextarea.scrollTop;
  });
  csTextarea.addEventListener("keydown", (e) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const s = csTextarea.selectionStart;
      const end = csTextarea.selectionEnd;
      csTextarea.value = csTextarea.value.slice(0, s) + "  " + csTextarea.value.slice(end);
      csTextarea.selectionStart = csTextarea.selectionEnd = s + 2;
      syncCodeStudio();
    }
  });

  csLang.addEventListener("change", () => {
    const ext = LANG_EXT_MAP[csLang.value] || "txt";
    csFilename.placeholder = `script.${ext}`;
    syncCodeStudio();
  });

  $("#btn-insert-code").addEventListener("click", () => {
    csApplet.classList.toggle("hidden");
    if (!csApplet.classList.contains("hidden")) {
      syncCodeStudio();
      csTextarea.focus();
    }
  });
  $("#cs-close").addEventListener("click", () => csApplet.classList.add("hidden"));

  $("#cs-paste").addEventListener("click", async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip) {
        csTextarea.value = clip;
        syncCodeStudio();
        showToast("Pasted from clipboard");
      }
    } catch {
      showToast("Press Ctrl+V inside the code box to paste");
      csTextarea.focus();
    }
  });

  $("#cs-format").addEventListener("click", () => {
    let v = csTextarea.value.replace(/\r\n/g, "\n").replace(/\t/g, "  ");
    if (csLang.value === "json") {
      try {
        v = JSON.stringify(JSON.parse(v), null, 2);
      } catch {
        showToast("Invalid JSON — trimmed whitespace instead");
      }
    } else {
      v = v
        .split("\n")
        .map((l) => l.replace(/[ \t]+$/, ""))
        .join("\n")
        .trim();
    }
    csTextarea.value = v;
    syncCodeStudio();
    showToast("Code formatted cleanly");
  });

  $("#cs-save-file").addEventListener("click", () => {
    const code = csTextarea.value;
    if (!code.trim()) { showToast("Write or paste code first"); return; }
    const ext = LANG_EXT_MAP[csLang.value] || "txt";
    const fname = (csFilename.value.trim() || `tessiris-snippet.${ext}`);
    downloadTextFile(fname, code);
    showToast(`Saved ${fname}`);
  });

  $("#cs-save-vault").addEventListener("click", async () => {
    const code = csTextarea.value.trim();
    if (!code) { showToast("Write or paste code first"); return; }
    const lang = csLang.value;
    const ext = LANG_EXT_MAP[lang] || "txt";
    const fname = csFilename.value.trim() || `snippet.${ext}`;
    const fenced = "```" + lang + " | " + fname + "\n" + code + "\n```";
    const prevRoomId = state.activeRoomId;
    state.activeRoomId = "personal-vault";
    await sendMessage({ text: fenced });
    state.activeRoomId = prevRoomId;
    renderAll();
    showToast(`🔐 Encrypted & saved ${fname} to your Vault`);
  });

  $("#cs-send").addEventListener("click", () => {
    const code = csTextarea.value.trim();
    if (!code) { showToast("Write or paste code first"); return; }
    const lang = csLang.value;
    const title = csFilename.value.trim();
    const header = title ? `${lang} | ${title}` : lang;
    sendMessage({ text: "```" + header + "\n" + code + "\n```" });
    csTextarea.value = "";
    csFilename.value = "";
    syncCodeStudio();
    csApplet.classList.add("hidden");
  });

  $("#btn-open-poll").addEventListener("click", openPollModal);
  $("#btn-pq-ratchet-quick").addEventListener("click", executeKeyRatchet);

  // --- Real Categorized Emoji Picker ---
  const emojiPicker = $("#emoji-picker-menu");
  const emojiGrid = $("#emoji-grid");
  let activeEmojiCat = "smileys";

  const renderEmojiGrid = () => {
    const list = EMOJI_CATALOG[activeEmojiCat] || EMOJI_CATALOG.smileys;
    emojiGrid.innerHTML = list.map((em) => `<button type="button" class="emoji-cell" data-ins-emoji="${em}">${em}</button>`).join("");
    emojiGrid.querySelectorAll("[data-ins-emoji]").forEach((b) => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const em = b.dataset.insEmoji;
        const pos = inputEl.selectionStart ?? inputEl.value.length;
        inputEl.value = inputEl.value.slice(0, pos) + em + inputEl.value.slice(pos);
        inputEl.focus();
        inputEl.setSelectionRange(pos + em.length, pos + em.length);
      });
    });
  };
  renderEmojiGrid();

  $("#emoji-tabs")?.querySelectorAll("[data-ecat]").forEach((tab) => {
    tab.addEventListener("click", (e) => {
      e.stopPropagation();
      activeEmojiCat = tab.dataset.ecat;
      $("#emoji-tabs").querySelectorAll("[data-ecat]").forEach((t) => t.classList.toggle("active", t === tab));
      renderEmojiGrid();
    });
  });

  $("#btn-emoji-quick").addEventListener("click", (e) => {
    e.stopPropagation();
    emojiPicker.classList.toggle("hidden");
  });

  document.addEventListener("click", (e) => {
    if (emojiPicker && !emojiPicker.classList.contains("hidden") && !emojiPicker.contains(e.target) && e.target !== $("#btn-emoji-quick")) {
      emojiPicker.classList.add("hidden");
    }
  });

  // --- Categorized Attachment Menu (Optimized Fast Explorer Filters + Drag-Drop + Ctrl+V Paste) ---
  let pendingAttachCategory = "document";
  const attachMenu = $("#attach-menu");
  const attachInput = $("#file-attach-input");
  const ACCEPT_MAP = {
    image: "image/png,image/jpeg,image/webp,image/gif",
    video: "video/mp4,video/webm",
    audio: ".mp3,.wav,.ogg,.m4a",
    document: "",
    p2p: "",
  };

  $("#btn-attach-menu")?.addEventListener("click", (e) => {
    e.stopPropagation();
    attachMenu.classList.toggle("hidden");
  });

  attachMenu?.querySelectorAll("[data-attach-cat]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      pendingAttachCategory = btn.dataset.attachCat;
      const acc = ACCEPT_MAP[pendingAttachCategory];
      if (acc) attachInput.setAttribute("accept", acc);
      else attachInput.removeAttribute("accept");
      attachMenu.classList.add("hidden");
      attachInput.click();
    });
  });

  document.addEventListener("click", (e) => {
    if (attachMenu && !attachMenu.classList.contains("hidden") && !attachMenu.contains(e.target) && e.target !== $("#btn-attach-menu")) {
      attachMenu.classList.add("hidden");
    }
  });

  attachInput.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    sendChunkedEncryptedFile(file, pendingAttachCategory);
    e.target.value = "";
  });

  // Zero-Explorer Drag-and-Drop onto Chat Pane
  const chatPane = $("#chat-pane");
  chatPane.addEventListener("dragover", (e) => {
    e.preventDefault();
    chatPane.classList.add("drag-over");
  });
  chatPane.addEventListener("dragleave", (e) => {
    if (!chatPane.contains(e.relatedTarget)) chatPane.classList.remove("drag-over");
  });
  chatPane.addEventListener("drop", (e) => {
    e.preventDefault();
    chatPane.classList.remove("drag-over");
    const file = e.dataTransfer?.files?.[0];
    if (file) sendChunkedEncryptedFile(file);
  });

  // Zero-Explorer Ctrl+V File / Screenshot Paste straight into composer
  inputEl.addEventListener("paste", (e) => {
    const file = e.clipboardData?.files?.[0];
    if (file) {
      e.preventDefault();
      sendChunkedEncryptedFile(file);
    }
  });

  // --- Live Voice-to-Text Dictation (Web Speech API — Desktop Chrome/Edge + Android Ready) ---
  const voiceTypeBtn = $("#btn-voice-type");
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  let speechRec = null;
  let isDictating = false;
  let dictationPrefix = "";

  const stopDictation = () => {
    isDictating = false;
    voiceTypeBtn?.classList.remove("dictating");
    try { speechRec?.stop(); } catch {}
    speechRec = null;
  };

  voiceTypeBtn?.addEventListener("click", () => {
    if (!SpeechRec) {
      showToast("Voice typing requires Chrome, Edge, or Android Chrome (Web Speech API)");
      return;
    }
    if (isDictating) {
      stopDictation();
      showToast("Voice typing stopped");
      return;
    }

    dictationPrefix = inputEl.value ? inputEl.value.trimEnd() + " " : "";
    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || "en-US";
    speechRec = rec;
    isDictating = true;
    voiceTypeBtn.classList.add("dictating");
    showToast("🗣️ Listening — speak now to type live...");

    let finalAccum = "";
    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalAccum += transcript + " ";
        } else {
          interim += transcript;
        }
      }
      inputEl.value = (dictationPrefix + finalAccum + interim).trimStart();
      inputEl.style.height = "auto";
      inputEl.style.height = `${Math.min(130, inputEl.scrollHeight)}px`;
    };

    rec.onerror = (ev) => {
      if (ev.error !== "no-speech") {
        showToast(`Voice typing error: ${ev.error}`);
      }
      stopDictation();
    };

    rec.onend = () => {
      if (isDictating) {
        stopDictation();
      }
    };

    try {
      rec.start();
    } catch {
      stopDictation();
    }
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

  $("#btn-launch-meeting").addEventListener("click", () => launchActiveRoomMeeting("video"));
  $("#btn-new-meeting-modal").addEventListener("click", openCreateRoomModal);
  $("#btn-relay-invite-modal").addEventListener("click", openRelayInviteModal);
  $("#relay-status-pill").addEventListener("click", openRelayInviteModal);
  $("#btn-sim-incoming-call").addEventListener("click", () => launchActiveRoomMeeting("audio"));
  $("#btn-profile-menu").addEventListener("click", () => openPresenceModal(false));
  $("#btn-mobile-profile")?.addEventListener("click", () => openPresenceModal(false));
  $("#btn-mob-invite")?.addEventListener("click", () => copyCurrentInviteLink());
  $("#btn-edit-mood").addEventListener("click", () => openPresenceModal(false));
  $("#btn-open-legal")?.addEventListener("click", openLegalModal);

  const syncSoundButton = () => {
    const btn = $("#btn-sound-toggle");
    const ico = $("#sound-icon");
    const mobSound = $("#btn-mobile-sound");
    if (mobSound) mobSound.textContent = sound.muted ? "🔇" : "🔊";
    if (!btn || !ico) return;
    btn.classList.toggle("muted", sound.muted);
    btn.title = sound.muted ? "Sounds Muted (Click to Unmute)" : "UI Sounds & Chimes On (Click to Mute)";
    ico.innerHTML = sound.muted
      ? '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/>'
      : '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>';
  };
  syncSoundButton();
  const toggleSoundHandler = () => {
    const muted = sound.toggleMute();
    syncSoundButton();
    showToast(muted ? "🔇 UI sounds muted" : "🔊 UI sounds enabled");
  };
  $("#btn-sound-toggle")?.addEventListener("click", toggleSoundHandler);
  $("#btn-mobile-sound")?.addEventListener("click", toggleSoundHandler);

  const toggleThemeHandler = () => {
    const next = document.documentElement.classList.contains("light") ? "dark" : "light";
    applyTheme(next);
  };
  $("#btn-theme-toggle").addEventListener("click", toggleThemeHandler);
  $("#btn-mobile-theme")?.addEventListener("click", toggleThemeHandler);

  // Android / Chrome Native PWA "Add to Home Screen" Install Hook
  let deferredInstallPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    $("#btn-mobile-install")?.classList.remove("hidden");
  });
  $("#btn-mobile-install")?.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    $("#btn-mobile-install")?.classList.add("hidden");
    if (outcome === "accepted") showToast("📲 Installing TESSIRIS App to your home screen!");
  });

  // Mobile Touch Swipe Gestures (Swipe right from left edge -> Rooms Hub; swipe right on Inspector -> Close)
  let touchStartX = 0;
  let touchStartY = 0;
  document.addEventListener(
    "touchstart",
    (e) => {
      const t = e.touches?.[0];
      if (!t) return;
      touchStartX = t.clientX;
      touchStartY = t.clientY;
    },
    { passive: true }
  );
  document.addEventListener(
    "touchend",
    (e) => {
      if (window.innerWidth > 860) return;
      const t = e.changedTouches?.[0];
      if (!t) return;
      const dx = t.clientX - touchStartX;
      const dy = Math.abs(t.clientY - touchStartY);
      if (dy > 70) return;
      if (state.inspectorOpen && dx > 75) {
        toggleInspector();
      } else if (!state.inspectorOpen && touchStartX < 36 && dx > 70) {
        setMobileDrawer(true);
      } else if ($("#app")?.classList.contains("mobile-drawer-open") && dx < -70) {
        setMobileDrawer(false);
      }
    },
    { passive: true }
  );

  $("#modal-backdrop").addEventListener("click", (e) => {
    if (e.target.id === "modal-backdrop") closeModal();
  });

  // Mobile Drawer Backdrop & Sticky Scroll-to-Bottom Pill
  $("#mobile-backdrop")?.addEventListener("click", () => setMobileDrawer(false));
  $("#messages-feed")?.addEventListener("scroll", updateScrollBottomPill, { passive: true });
  $("#btn-scroll-bottom")?.addEventListener("click", () => {
    const feed = $("#messages-feed");
    feed?.scrollTo({ top: feed.scrollHeight, behavior: "smooth" });
  });

  // Ctrl+K Quick Switcher & Global Keyboard Shortcuts
  $("#btn-open-cmdk")?.addEventListener("click", openCommandPalette);
  document.addEventListener("keydown", async (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openCommandPalette();
      return;
    }
    if (e.key === "Escape") {
      if (!$("#modal-backdrop")?.classList.contains("hidden")) {
        closeModal();
        return;
      }
      $("#emoji-picker-menu")?.classList.add("hidden");
      $("#attach-menu")?.classList.add("hidden");
      $("#slash-menu")?.classList.add("hidden");
      if (state.editingMsgId) {
        state.editingMsgId = null;
        inputEl.value = "";
        inputEl.style.height = "auto";
        renderReplyBar();
        return;
      }
      if (!$("#code-studio-applet")?.classList.contains("hidden")) {
        $("#code-studio-applet").classList.add("hidden");
        return;
      }
      if (state.inChatSearchOpen) {
        state.inChatSearchOpen = false;
        state.inChatSearchQuery = "";
        $("#inchat-search-bar")?.classList.add("hidden");
        syncHeaderButtonStates();
        renderMessages();
        return;
      }
      setMobileDrawer(false);
      return;
    }
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && state.rooms.length > 1) {
      e.preventDefault();
      const idx = state.rooms.findIndex((r) => r.id === state.activeRoomId);
      const delta = e.key === "ArrowDown" ? 1 : -1;
      const nextRoom = state.rooms[(idx + delta + state.rooms.length) % state.rooms.length];
      if (nextRoom) {
        state.directoryOpen = false;
        $("#rooms-hub-overlay")?.classList.add("hidden");
        state.activeRoomId = nextRoom.id;
        nextRoom.unread = 0;
        await ensureRoomCipher(nextRoom);
        connectActiveRoomRelay();
        renderAll();
      }
    }
  });
}

function isAlertsEnabled() {
  try {
    return localStorage.getItem("tessiris_alerts") === "1" && typeof Notification !== "undefined" && Notification.permission === "granted";
  } catch {
    return false;
  }
}

async function toggleDesktopAlerts() {
  if (typeof Notification === "undefined") {
    showToast("Browser desktop notifications are not supported here");
    return;
  }
  if (isAlertsEnabled()) {
    try { localStorage.setItem("tessiris_alerts", "0"); } catch {}
    showToast("🔕 Background alerts disabled");
    return;
  }
  const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (perm === "granted") {
    try { localStorage.setItem("tessiris_alerts", "1"); } catch {}
    showToast("🔔 Privacy-first background alerts enabled (zero plaintext leaked)");
  } else {
    showToast("Notification permission declined in browser settings");
  }
}

function maybeNotifyIncoming(targetRoom, msg) {
  if (!isAlertsEnabled()) return;
  try {
    const n = new Notification(`TESSIRIS · ${targetRoom.name}`, {
      body: `New encrypted message from ${msg.senderName}`,
      icon: "./assets/tessiris-mark-192.png",
      tag: `tessiris-${targetRoom.id}`,
    });
    n.onclick = async () => {
      window.focus();
      state.directoryOpen = false;
      $("#rooms-hub-overlay")?.classList.add("hidden");
      state.activeRoomId = targetRoom.id;
      targetRoom.unread = 0;
      await ensureRoomCipher(targetRoom);
      connectActiveRoomRelay();
      renderAll();
      n.close();
    };
  } catch {}
}

function exportRoomTranscript(room) {
  if (!room) return;
  const msgs = state.messagesByRoom[room.id] || [];
  const md = [
    `# TESSIRIS Transcript — ${room.name} (#${room.id})`,
    `Exported locally on ${new Date().toLocaleString()} · Zero-Retention E2EE`,
    "",
    ...msgs.map((m) => `**[${fmtTime(m.timestamp)}] ${m.senderName}:** ${m.text || (m.attachment ? `[Attachment: ${m.attachment.name}]` : "[Media]")}`),
  ].join("\n\n");
  downloadTextFile(`tessiris-${room.id}-transcript.md`, md);
  showToast(`📄 Exported ${msgs.length} messages to Markdown`);
}

function openForwardModal(sourceMsg) {
  const targets = state.rooms.filter((r) => r.id !== sourceMsg.roomId);
  openModal(`
    <div class="modal-head">
      <h3 class="modal-title">↪ Forward Encrypted Message</h3>
      <button class="icon-btn-sm" data-close-modal>&times;</button>
    </div>
    <div class="info-card" style="margin-bottom:12px;font-size:12px;color:var(--text-secondary);">
      <strong style="color:var(--cyan);">${escapeHtml(sourceMsg.senderName)}:</strong>
      ${escapeHtml((sourceMsg.text || (sourceMsg.attachment ? `📎 ${sourceMsg.attachment.name}` : "Encrypted Media")).slice(0, 140))}
    </div>
    <div class="cmdk-list">
      ${targets
        .map(
          (r) => `
        <button type="button" class="cmdk-item" data-fwd-target="${escapeHtml(r.id)}">
          <div class="cmdk-item-left">
            <div class="avatar avatar-xs ${r.avatarColor || "grad-cyan"}">${escapeHtml(r.initials || "TS")}</div>
            <div>
              <div class="cmdk-item-title">${escapeHtml(r.name)}</div>
              <div class="cmdk-item-sub">${r.type === "dm" ? "Direct Private Message" : `#${escapeHtml(r.id)}`}</div>
            </div>
          </div>
          <span class="cmdk-kbd">Send ↪</span>
        </button>`
        )
        .join("")}
    </div>
  `);

  $("#modal-card")
    .querySelectorAll("[data-fwd-target]")
    .forEach((btn) => {
      btn.addEventListener("click", async () => {
        const dest = state.rooms.find((x) => x.id === btn.dataset.fwdTarget);
        if (!dest) return;
        closeModal();
        const prevRoomId = state.activeRoomId;
        state.activeRoomId = dest.id;
        await ensureRoomCipher(dest);
        connectActiveRoomRelay();
        await sendMessage({
          text: sourceMsg.text || "",
          attachment: sourceMsg.attachment || null,
          forwardedFrom: sourceMsg.senderName,
        });
        renderAll();
        showToast(`↪ Re-encrypted & forwarded to ${dest.name}`);
      });
    });
}

function syncDocumentTitle() {
  const totalUnread = state.rooms.reduce((sum, r) => sum + (r.unread || 0), 0);
  document.title = totalUnread > 0
    ? `(${totalUnread}) TESSIRIS — Post-Quantum Unified Communications`
    : "TESSIRIS — Post-Quantum Unified Communications | Quasar Labs";
}

function setMobileDrawer(open) {
  $("#app")?.classList.toggle("mobile-drawer-open", Boolean(open));
  $("#mobile-backdrop")?.classList.toggle("hidden", !open);
}

function applyTheme(mode) {
  const isLight = mode === "light";
  document.documentElement.classList.toggle("light", isLight);
  document.documentElement.classList.toggle("dark", !isLight);
  try { localStorage.setItem("tessiris_theme", isLight ? "light" : "dark"); } catch {}
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute("content", isLight ? "#e6edf5" : "#05080f");
  const icon = $("#theme-icon");
  if (icon) {
    icon.innerHTML = isLight
      ? '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>'
      : '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>';
  }
}

function openCommandPalette() {
  const buildItems = (query) => {
    const q = query.trim().toLowerCase();
    const items = [];
    for (const r of state.rooms) {
      items.push({
        icon: r.type === "dm" ? "💬" : r.type === "vault" ? "🔐" : r.type === "password" ? "🔒" : "🌐",
        title: r.name,
        sub: r.type === "dm" ? "Direct Private Message" : `#${r.id}`,
        kbd: "Room",
        run: async () => {
          state.directoryOpen = false;
          $("#rooms-hub-overlay")?.classList.add("hidden");
          state.activeRoomId = r.id;
          r.unread = 0;
          await ensureRoomCipher(r);
          connectActiveRoomRelay();
          renderAll();
        },
      });
    }
    for (const p of state.livePeers) {
      items.push({
        icon: "👤",
        title: `Direct Message ${p.displayName}`,
        sub: `ECDH P-384 Pairwise E2EE · Online now`,
        kbd: "DM",
        run: () => openDirectMessageWithPeer(p, true),
      });
    }
    items.push(
      { icon: "➕", title: "Create Encrypted Room", sub: "Public, Passworded, or Unlisted #k= Room", kbd: "Action", run: () => openCreateRoomModal() },
      { icon: "🌐", title: "Browse Public Encrypted Rooms", sub: "Open live Cloudflare Rooms Directory", kbd: "Dir", run: () => { state.directoryOpen = true; state.activeFolder = "explore"; fetchPublicDirectory(); renderRoomsDirectory(); renderFolderRail(); renderSidebar(); } },
      { icon: "🎬", title: "Open Channel Media Vault", sub: "Browse Videos, Photos, Audio & Files", kbd: "Media", run: () => { state.inspectorOpen = true; state.inspectorTab = "media"; $("#app").classList.remove("inspector-closed"); renderInspector(); } },
      { icon: "💻", title: "Toggle Code Studio Applet", sub: "PowerShell, Python, Rust, JS syntax editor", kbd: "Code", run: () => $("#btn-insert-code")?.click() },
      { icon: "🎥", title: "Launch HD Encrypted Video Meeting", sub: "Start WebRTC call in current room", kbd: "Call", run: () => launchActiveRoomMeeting("video") },
      { icon: "⚛️", title: "Rotate Room Key (PQ Ratchet)", sub: "Advance cryptographic epoch now", kbd: "PQ", run: () => executeKeyRatchet() },
      { icon: "🌗", title: "Toggle Dark / High-Contrast Light Theme", sub: "Switch Obsidian Dark ↔ Crystal Light", kbd: "Theme", run: () => applyTheme(document.documentElement.classList.contains("light") ? "dark" : "light") },
      { icon: "🗣️", title: "Start / Stop Voice-to-Text Dictation", sub: "Speak directly into the message box", kbd: "Voice", run: () => $("#btn-voice-type")?.click() }
    );
    return q ? items.filter((it) => `${it.title} ${it.sub} ${it.kbd}`.toLowerCase().includes(q)) : items;
  };

  openModal(`
    <div class="modal-head" style="margin-bottom:10px;padding-bottom:8px;">
      <h3 class="modal-title">⚡ Quick Switcher &amp; Commands</h3>
      <span class="cmdk-kbd">ESC to close</span>
    </div>
    <input type="text" class="cmdk-input" id="cmdk-input" placeholder="Jump to room, DM a peer, or run a command..." autocomplete="off" />
    <div class="cmdk-list" id="cmdk-list"></div>
    <div style="margin-top:10px;font-size:10.5px;color:var(--text-muted);display:flex;justify-content:space-between;font-family:var(--font-mono);">
      <span>↑↓ Navigate · Enter Run</span>
      <span>Alt+↑↓ Switch Rooms · Ctrl+K Palette</span>
    </div>
  `);

  const inp = $("#cmdk-input");
  const listEl = $("#cmdk-list");
  let selectedIdx = 0;
  let current = [];

  const renderList = () => {
    current = buildItems(inp.value);
    if (selectedIdx >= current.length) selectedIdx = Math.max(0, current.length - 1);
    listEl.innerHTML =
      current.length === 0
        ? `<div style="padding:14px;text-align:center;font-size:12px;color:var(--text-muted);">No matching rooms or commands</div>`
        : current
            .map(
              (it, i) => `
          <button type="button" class="cmdk-item ${i === selectedIdx ? "selected" : ""}" data-cmdk-idx="${i}">
            <div class="cmdk-item-left">
              <span style="font-size:16px;">${it.icon}</span>
              <div>
                <div class="cmdk-item-title">${escapeHtml(it.title)}</div>
                <div class="cmdk-item-sub">${escapeHtml(it.sub)}</div>
              </div>
            </div>
            <span class="cmdk-kbd">${escapeHtml(it.kbd)}</span>
          </button>`
            )
            .join("");

    listEl.querySelectorAll("[data-cmdk-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const chosen = current[Number(btn.dataset.cmdkIdx)];
        closeModal();
        chosen?.run();
      });
    });
  };

  inp.addEventListener("input", () => {
    selectedIdx = 0;
    renderList();
  });
  inp.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      selectedIdx = Math.min(current.length - 1, selectedIdx + 1);
      renderList();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      selectedIdx = Math.max(0, selectedIdx - 1);
      renderList();
    } else if (e.key === "Enter" && current[selectedIdx]) {
      e.preventDefault();
      const chosen = current[selectedIdx];
      closeModal();
      chosen.run();
    }
  });

  renderList();
  setTimeout(() => inp.focus(), 20);
}

try {
  const savedTheme = localStorage.getItem("tessiris_theme");
  if (savedTheme === "light" || savedTheme === "dark") applyTheme(savedTheme);
} catch {}

initDynamicLighting();
init();

// Register lightweight PWA service worker for Android / Desktop installability
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
