// Copyright (c) 2026 Quasar Labs. All Rights Reserved.
// TESSIRIS Direct P2P WebRTC RTCDataChannel Streaming File Engine
// Streams multi-GB files directly browser-to-browser in 64 KB binary slices with
// DTLS 1.3 transport encryption, backpressure throttling, live MB/s + ETA + Cancel,
// and ZERO bytes touching the Cloudflare Worker relay.

const ICE_SERVERS = [
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

const SLICE_BYTES = 64 * 1024; // 64 KB binary slices (optimal SCTP MTU efficiency)
const MAX_BUFFERED = 4 * 1024 * 1024; // 4 MB backpressure ceiling (keeps RAM flat & saturates ISP bandwidth)

export class P2PFileEngine {
  constructor({ onSendSignal, onProgress, onFileReceived, onStatusToast }) {
    this.onSendSignal = onSendSignal;
    this.onProgress = onProgress;
    this.onFileReceived = onFileReceived;
    this.onStatusToast = onStatusToast;
    this.sessions = new Map(); // transferId -> { pc, dc, cancelled, ... }
  }

  /**
   * Stream any file (including 1GB–4GB+ videos) directly P2P to a target online peer.
   */
  async sendFileDirect({ file, targetUserId, targetName, roomId, category, senderMeta }) {
    const transferId = `p2p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const dc = pc.createDataChannel(`tessiris-file-${transferId}`, { ordered: true });
    dc.binaryType = "arraybuffer";
    dc.bufferedAmountLowThreshold = 512 * 1024;

    const session = {
      id: transferId,
      direction: "out",
      pc,
      dc,
      targetUserId,
      roomId,
      name: file.name,
      category,
      mimeType: file.type || "application/octet-stream",
      totalBytes: file.size,
      bytesDone: 0,
      startedAt: Date.now(),
      cancelled: false,
      isP2P: true,
    };
    this.sessions.set(transferId, session);
    this.onProgress?.(session);

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.onSendSignal?.({
          type: "p2p_ice",
          targetUserId,
          transferId,
          candidate: ev.candidate,
        });
      }
    };

    const failTimer = window.setTimeout(() => {
      if (dc.readyState !== "open" && !session.cancelled) {
        this.cancelTransfer(transferId, false);
        this.onStatusToast?.(`Direct P2P connection to ${targetName || "peer"} timed out (strict firewall/NAT)`);
      }
    }, 18000);

    dc.onopen = async () => {
      clearTimeout(failTimer);
      session.startedAt = Date.now();
      this.onStatusToast?.(`⚡ Direct P2P tunnel open to ${targetName || "peer"} — beaming at line speed!`);

      // Send metadata header frame first
      dc.send(
        JSON.stringify({
          type: "meta",
          transferId,
          roomId,
          name: file.name,
          category,
          mimeType: session.mimeType,
          totalBytes: file.size,
          senderMeta,
        })
      );

      let offset = 0;
      try {
        while (offset < file.size) {
          if (session.cancelled || dc.readyState !== "open") {
            return;
          }
          // Backpressure: wait for SCTP send buffer to drain below threshold
          if (dc.bufferedAmount > MAX_BUFFERED) {
            await new Promise((resolve) => {
              const onLow = () => {
                dc.removeEventListener("bufferedamountlow", onLow);
                resolve();
              };
              dc.addEventListener("bufferedamountlow", onLow);
              setTimeout(resolve, 250);
            });
          }
          if (session.cancelled || dc.readyState !== "open") return;

          const slice = file.slice(offset, Math.min(file.size, offset + SLICE_BYTES));
          const buf = await slice.arrayBuffer();
          dc.send(buf);
          offset += buf.byteLength;
          session.bytesDone = offset;
          this.onProgress?.(session);
        }

        dc.send(JSON.stringify({ type: "eof", transferId }));
        // Wait briefly for SCTP flush before closing
        setTimeout(() => this._cleanup(transferId), 1500);
        this.onProgress?.(null);
      } catch (err) {
        this.onStatusToast?.(`P2P transfer interrupted: ${err.message}`);
        this._cleanup(transferId);
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.onSendSignal?.({
      type: "p2p_offer",
      targetUserId,
      transferId,
      roomId,
      sdp: offer,
      meta: { name: file.name, sizeBytes: file.size, category },
    });

    return transferId;
  }

  async handleSignal(data) {
    if (data.type === "p2p_cancel" && data.transferId) {
      const s = this.sessions.get(data.transferId);
      if (s) {
        s.cancelled = true;
        this._cleanup(data.transferId);
        this.onStatusToast?.("Peer cancelled direct P2P file transfer");
      }
      return;
    }

    if (data.type === "p2p_offer" && data.sdp && data.transferId) {
      const transferId = data.transferId;
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      const session = {
        id: transferId,
        direction: "in",
        pc,
        dc: null,
        targetUserId: data.fromUserId,
        roomId: data.roomId,
        name: data.meta?.name || "Incoming P2P File",
        category: data.meta?.category || "document",
        mimeType: "application/octet-stream",
        totalBytes: data.meta?.sizeBytes || 0,
        bytesDone: 0,
        startedAt: Date.now(),
        cancelled: false,
        isP2P: true,
        chunks: [],
        senderMeta: null,
      };
      this.sessions.set(transferId, session);
      this.onProgress?.(session);

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          this.onSendSignal?.({
            type: "p2p_ice",
            targetUserId: data.fromUserId,
            transferId,
            candidate: ev.candidate,
          });
        }
      };

      pc.ondatachannel = (ev) => {
        const dc = ev.channel;
        dc.binaryType = "arraybuffer";
        session.dc = dc;

        dc.onmessage = (msgEv) => {
          if (session.cancelled) return;
          if (typeof msgEv.data === "string") {
            let ctrl;
            try { ctrl = JSON.parse(msgEv.data); } catch { return; }
            if (ctrl.type === "meta") {
              session.name = ctrl.name;
              session.category = ctrl.category;
              session.mimeType = ctrl.mimeType;
              session.totalBytes = ctrl.totalBytes;
              session.roomId = ctrl.roomId || session.roomId;
              session.senderMeta = ctrl.senderMeta || {};
              session.startedAt = Date.now();
              this.onProgress?.(session);
            } else if (ctrl.type === "eof") {
              const blob = new Blob(session.chunks, { type: session.mimeType });
              const objectUrl = URL.createObjectURL(blob);
              const finished = {
                transferId,
                roomId: session.roomId,
                fromUserId: data.fromUserId,
                senderMeta: session.senderMeta || {},
                attachment: {
                  name: session.name,
                  category: session.category,
                  mimeType: session.mimeType,
                  sizeBytes: session.totalBytes,
                  encryptedBytes: session.totalBytes,
                  dataUrl: objectUrl,
                  isP2P: true,
                },
              };
              this._cleanup(transferId);
              this.onFileReceived?.(finished);
            }
            return;
          }

          if (msgEv.data instanceof ArrayBuffer) {
            session.chunks.push(msgEv.data);
            session.bytesDone += msgEv.data.byteLength;
            this.onProgress?.(session);
          }
        };
      };

      await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.onSendSignal?.({
        type: "p2p_answer",
        targetUserId: data.fromUserId,
        transferId,
        sdp: answer,
      });
      return;
    }

    if (data.type === "p2p_answer" && data.sdp && data.transferId) {
      const s = this.sessions.get(data.transferId);
      if (s?.pc) {
        await s.pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      }
      return;
    }

    if (data.type === "p2p_ice" && data.candidate && data.transferId) {
      const s = this.sessions.get(data.transferId);
      if (s?.pc) {
        await s.pc.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => {});
      }
    }
  }

  cancelTransfer(transferId, notifyPeer = true) {
    const s = this.sessions.get(transferId);
    if (!s) return;
    s.cancelled = true;
    if (notifyPeer && s.targetUserId) {
      this.onSendSignal?.({
        type: "p2p_cancel",
        targetUserId: s.targetUserId,
        transferId,
      });
    }
    this._cleanup(transferId);
  }

  _cleanup(transferId) {
    const s = this.sessions.get(transferId);
    if (!s) return;
    try { s.dc?.close(); } catch {}
    try { s.pc?.close(); } catch {}
    this.sessions.delete(transferId);
    this.onProgress?.(null);
  }
}
