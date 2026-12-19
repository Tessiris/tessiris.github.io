"""End-to-end tests for the Lattice aiohttp Zero-Knowledge Relay & PQXDH API handlers."""

import json
from typing import Any, Coroutine

from lattice.server import LatticeRelayServer, create_app, STATIC_DIR


def _drive(coro: Coroutine[Any, Any, Any]) -> Any:
    """Step an in-process async coroutine to completion without creating OS sockets."""
    try:
        coro.send(None)
    except StopIteration as exc:
        return exc.value
    raise RuntimeError("Coroutine yielded unexpectedly")


def _make_json_request(payload: dict):
    class _JsonRequest:
        async def json(self):
            return payload

    return _JsonRequest()


def test_app_routes_and_static_assets():
    app = create_app()
    paths = {r.canonical for r in app.router.resources()}

    assert "/api/health" in paths
    assert "/api/bootstrap" in paths
    assert "/api/crypto/encrypt" in paths
    assert "/api/crypto/ratchet" in paths
    assert "/api/crypto/benchmark" in paths
    assert "/ws" in paths
    assert "/" in paths
    assert "/static/{filepath}" in paths

    index_html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
    assert "TESSIRIS" in index_html
    assert (STATIC_DIR / "assets" / "tessiris.ico").exists()
    assert (STATIC_DIR / "assets" / "tessiris-logo-512.png").exists()
    assert (STATIC_DIR / "css" / "lattice.css").exists()
    assert (STATIC_DIR / "js" / "app.js").exists()
    assert (STATIC_DIR / "js" / "webrtc_stage.js").exists()
    assert (STATIC_DIR / "js" / "crypto_client.js").exists()


def test_full_pq_api_lifecycle_in_process():
    async def run():
        relay = LatticeRelayServer()
        dummy_req = _make_json_request({})

        # 1. Health & Zero-Knowledge guarantee
        r_health = await relay.handle_health(dummy_req)
        assert r_health.status == 200
        h = json.loads(r_health.text)
        assert h["ok"] is True
        assert h["stats"]["plaintextAccess"] is False
        assert h["stats"]["zeroKnowledgeMode"] is True

        # 2. Bootstrap real ML-KEM-768 + X25519 identities & sessions
        r_boot = await relay.handle_bootstrap(dummy_req)
        assert r_boot.status == 200
        boot = json.loads(r_boot.text)
        assert "room-elena" in boot["sessions"]
        assert len(boot["sessions"]["room-elena"]["sasEmojis"]) == 4

        # 3. Encrypt with Hyper-Quantum Dual-Cipher Cascade + peer verification + reply
        r_enc = await relay.handle_encrypt_and_verify(
            _make_json_request(
                {
                    "roomId": "room-elena",
                    "text": "Testing end-to-end quantum encryption!",
                    "cascadeMode": True,
                    "wantPeerReply": True,
                }
            )
        )
        assert r_enc.status == 200
        enc = json.loads(r_enc.text)
        assert enc["peerVerified"] is True
        assert enc["envelope"]["cascadeMode"] is True
        assert enc["peerReply"] is not None
        assert enc["peerReply"]["signatureValid"] is True

        # 4. Live Post-Quantum ML-KEM-768 KEM Ratchet
        r_rat = await relay.handle_ratchet(_make_json_request({"roomId": "room-elena"}))
        assert r_rat.status == 200
        rat = json.loads(r_rat.text)
        assert rat["epoch"] == 2
        assert rat["peerRootMatches"] is True

        # 5. Live Python Post-Quantum Benchmark
        r_bench = await relay.handle_benchmark(dummy_req)
        assert r_bench.status == 200
        bench = json.loads(r_bench.text)
        assert len(bench["steps"]) == 5
        assert all(step["verified"] for step in bench["steps"])

    _drive(run())
