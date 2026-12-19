# Tessiris Privacy & Zero-Retention Architecture Policy

**Effective Date:** December 2026  
**Operator:** Quasar Labs (`https://quasarli.github.io`)

## 1. Zero-Retention Technical Posture
Tessiris is engineered from the ground up so Quasar Labs cannot read, mine, sell, or hand over your private communications:

- **No Accounts Required:** Tessiris does not collect phone numbers, email addresses, government IDs, or passwords. Display names live strictly in your local browser storage.
- **Zero Database / Zero Disk Storage:** Our edge signaling relay (`relay-worker/src/index.ts`) runs strictly in volatile RAM using Hibernatable WebSockets with **zero databases, zero SQL writes, zero KV/R2 storage, and observability logs disabled**. All ephemeral connection metadata evaporates immediately when a session closes.
- **Client-Side End-to-End Encryption:**
  - **Private Rooms (`#k=`):** 256-bit room keys are generated on your device and placed in the URL `#hash` fragment, which browsers never transmit in HTTP requests.
  - **Passworded Rooms (`🔒`):** Passphrases are stretched locally via **PBKDF2-HMAC-SHA384 (120,000 iterations)** and never leave your device.
  - **Direct Private Messages (DMs):** Pairwise keys are derived directly between peers using **ECDH P-384 → HKDF-SHA-384 → Dual-Layer AES-256-GCM Cascade**.
  - **Desktop / Python Engine:** Combines **NIST FIPS 203 ML-KEM-768** + **X25519** hybrid PQXDH + **AES-256-GCM + ChaCha20-Poly1305** cascade + **Ed25519** signatures.
- **Direct Peer-to-Peer Media:** Voice, HD video, and screen sharing establish direct device-to-device WebRTC DTLS-SRTP tunnels after signaling.

## 2. Public Community Rooms vs. Private Channels
Public rooms listed in the Rooms Directory (such as `#tessiris-lounge` and `#quasar-labs-hq`) are open to anyone who joins them. The official **QuasarBot** operates exclusively in designated public rooms on explicit commands (`/updates`, `/apps`, `/privacy`, `/contact`) and is completely disabled in Private (`#k=`), Passworded (`🔒`), and Direct Message channels.

## 3. Third-Party Infrastructure
The static web client is served over HTTPS via GitHub Pages, and ephemeral WebSocket signaling is routed through Cloudflare Workers. Neither provider receives decryption keys for Private Rooms, Passworded Rooms, or Direct Messages.

*Disclaimer: This document describes the technical privacy architecture of Tessiris and is not formal legal advice. As Quasar Labs expands commercially, formal Terms of Service and jurisdictional compliance reviews will be maintained alongside this specification.*
