# Tessiris Zero-Retention Cloudflare Workers Relay

A ~150-line **RAM-only, zero-database** Cloudflare Workers + Durable Objects WebSocket relay for **Tessiris** (`https://tessiris.github.io` & `Tessiris.exe`).

- **Zero storage**: never writes messages, keys, IPs, or metadata to disk, SQL, KV, or R2.
- **Free Tier**: runs on Cloudflare Workers Free (100k req/day, no credit card needed, 0ms cold start).

## Deploy in 2 Commands

```powershell
cd D:\EncryptedVideoChat\relay-worker
npx wrangler login
npx wrangler deploy
```

Wrangler prints your live URL, e.g. `https://tessiris-relay.<your-subdomain>.workers.dev`.
Convert `https://` to `wss://` and append `/ws` (e.g. `wss://tessiris-relay.<your-subdomain>.workers.dev/ws`), then paste it into **Tessiris → Relay Settings** (or set `DEFAULT_CLOUD_RELAY_URL` in `static/js/app.js` and run `python sync_pages.py` to bake it in for everyone visiting `https://tessiris.github.io`!).
