# TESSIRIS — Post-Quantum Unified Communications *(by Quasar Labs)*

> *Tesseract + Iris* — Uniting **Signal** post-quantum E2EE, **Telegram** rich messaging, **Zoom** HD WebRTC conferencing, and **Skype** instant calling in one zero-retention suite.

## 1. Live Web App (`https://tessiris.github.io`) + Zero-Retention Cloudflare Relay

1. **Publish Web App on GitHub Pages (`https://tessiris.github.io`)**:
   - Push this repo to **`https://github.com/Tessiris/tessiris.github.io`**.
   - In repo **Settings → Pages**: Source = **Deploy from a branch** → Branch = **`main`**, Folder = **`/docs`** → **Save**.
2. **Deploy the RAM-Only Cloudflare Workers Relay (Free Tier, No Card, 0ms Cold Start)**:
   ```powershell
   cd D:\EncryptedVideoChat\relay-worker
   npx wrangler login
   npx wrangler deploy
   ```
   Copy your live `wss://tessiris-relay.<your-subdomain>.workers.dev/ws` URL, click the **🔗 Link** button in Tessiris, paste it in, and share your **1-click Tessiris Room Invite Link** so anyone on Earth can chat & HD video-call you peer-to-peer with **zero stored data**.

## 2. Standalone Windows Desktop App

```text
D:\EncryptedVideoChat\dist\Tessiris\Tessiris.exe
```

Rebuild anytime with Logo #1 baked in:
```powershell
cd D:\EncryptedVideoChat
python sync_pages.py
python build_exe.py
```

## 4. Copyright, Trademarks & Privacy

- **Copyright &copy; 2026 Quasar Labs. All Rights Reserved.**
- Licensed under the **Tessiris Proprietary Source-Available License** ([LICENSE](./LICENSE)) — publicly auditable for cryptographic verification; no commercial, redistribution, or patent license granted without written consent from Quasar Labs.
- Brand & visual mark guidelines: [TRADEMARKS.md](./TRADEMARKS.md)
- Zero-retention architecture specification: [PRIVACY.md](./PRIVACY.md)

```powershell
cd D:\EncryptedVideoChat
python main.py --open        # Browser mode (http://127.0.0.1:8000)
python main.py --desktop     # Native Qt6 Desktop window
python -m pytest -v          # Verify NIST FIPS 203 ML-KEM-768 + PQXDH-v2 + API
```
