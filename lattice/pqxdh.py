"""
Copyright (c) 2026 Quasar Labs. All Rights Reserved.
Proprietary Source-Available Software — See LICENSE for terms (no commercial or patent grant).

Tessiris PQXDH-v2 Enhanced Post-Quantum Cryptography Engine
----------------------------------------------------------
Combines:
  - NIST FIPS 203 ML-KEM-768 (Module-Lattice KEM, 1184B pub / 1088B ct / 32B ss)
  - RFC 7748 X25519 (Rust-backed Elliptic-Curve Diffie-Hellman via `cryptography`)
  - Ed25519 Authenticated Envelope Signatures (verify-before-decrypt)
  - HKDF-SHA3-256 (Keccak-based KDF for 256-bit quantum-safe key separation)
  - Dual-Layer AEAD Cascade: AES-256-GCM + ChaCha20-Poly1305 (Hyper-Quantum Mode)
  - Forward-Secrecy Symmetric Chain Ratchet + Post-Compromise ML-KEM Re-Keying
  - Signal-style 60-digit Safety Numbers + 4-Emoji Call SAS Verification
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

from cryptography.hazmat.primitives.asymmetric import ed25519, x25519
from cryptography.hazmat.primitives.ciphers.aead import AESGCM, ChaCha20Poly1305
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from lattice import ml_kem_768

PROTOCOL_VERSION = "PQXDH-v2/ML-KEM-768+X25519+AES256GCM+ChaCha20+Ed25519"
DOMAIN_PQXDH = b"LATTICE-PQXDH-HYBRID-V2"
DOMAIN_RATCHET = b"LATTICE-PQ-KEM-RATCHET-V2"
DOMAIN_CHAIN = b"LATTICE-SYMMETRIC-CHAIN-NEXT"
DOMAIN_MSG_KEYS = b"LATTICE-DUAL-AEAD-MSG-KEYS"
DOMAIN_SAS = b"LATTICE-CALL-SAS-V2"

SAS_EMOJI_ALPHABET = [
    "🛡️", "⚛️", "🔐", "🌌", "💎", "🛰️", "⚡", "🔮",
    "🧬", "🧭", "🚀", "🌊", "🔥", "🌿", "🪐", "🧩",
    "🦊", "🦉", "🐬", "🦋", "🏔️", "🌙", "☀️", "⭐",
    "🎯", "🔑", "📡", "🧊", "🧲", "💠", "🌀", "✨",
]


def b64e(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def b64d(text: str) -> bytes:
    return base64.b64decode(text.encode("ascii"))


def hkdf_sha3_256(ikm: bytes, length: int, salt: bytes = b"", info: bytes = b"") -> bytes:
    """RFC 5869 HKDF instantiated with SHA3-256 (quantum-resistant sponge hash)."""
    if not salt:
        salt = b"\x00" * 32
    prk = hmac.new(salt, ikm, hashlib.sha3_256).digest()
    okm = bytearray()
    t = b""
    counter = 1
    while len(okm) < length:
        t = hmac.new(prk, t + info + bytes([counter]), hashlib.sha3_256).digest()
        okm.extend(t)
        counter += 1
    return bytes(okm[:length])


def compute_safety_number(pub_a: bytes, pub_b: Optional[bytes] = None) -> str:
    """Compute Signal-style 60-digit order-independent Safety Number."""
    if pub_b is not None:
        ha = hashlib.sha3_256(pub_a).digest()
        hb = hashlib.sha3_256(pub_b).digest()
        ordered = (pub_a + pub_b) if ha <= hb else (pub_b + pub_a)
    else:
        ordered = pub_a

    d1 = hashlib.sha3_256(b"LATTICE-FP-1" + ordered).digest()
    d2 = hashlib.sha3_256(b"LATTICE-FP-2" + d1).digest()
    combined = d1 + d2
    groups = []
    for i in range(12):
        val = int.from_bytes(combined[i * 4 : (i + 1) * 4], "big")
        groups.append(f"{val % 100000:05d}")
    return " ".join(groups)


def derive_sas(secret: bytes) -> Tuple[List[str], str]:
    """Derive deterministic 4-emoji + 8-char hex Short Authentication String."""
    digest = hkdf_sha3_256(secret, 16, info=DOMAIN_SAS)
    emojis = [SAS_EMOJI_ALPHABET[digest[i] % len(SAS_EMOJI_ALPHABET)] for i in range(4)]
    hex_code = digest[4:8].hex().upper()
    return emojis, hex_code


@dataclass
class PublicIdentity:
    user_id: str
    display_name: str
    handle: str
    avatar_color: str
    initials: str
    x25519_pub: str
    ml_kem_768_pub: str
    ed25519_pub: str
    fingerprint: str
    created_at: int

    def composite_bytes(self) -> bytes:
        return b64d(self.x25519_pub) + b64d(self.ml_kem_768_pub) + b64d(self.ed25519_pub)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "userId": self.user_id,
            "displayName": self.display_name,
            "handle": self.handle,
            "avatarColor": self.avatar_color,
            "initials": self.initials,
            "x25519PublicKey": self.x25519_pub,
            "mlKem768PublicKey": self.ml_kem_768_pub,
            "ed25519PublicKey": self.ed25519_pub,
            "fingerprint": self.fingerprint,
            "createdAt": self.created_at,
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "PublicIdentity":
        return cls(
            user_id=data["userId"],
            display_name=data["displayName"],
            handle=data["handle"],
            avatar_color=data.get("avatarColor", "from-cyan-500 to-blue-600"),
            initials=data.get("initials", "LT"),
            x25519_pub=data["x25519PublicKey"],
            ml_kem_768_pub=data["mlKem768PublicKey"],
            ed25519_pub=data["ed25519PublicKey"],
            fingerprint=data["fingerprint"],
            created_at=int(data.get("createdAt", time.time() * 1000)),
        )


@dataclass
class QuantumIdentity:
    user_id: str
    display_name: str
    handle: str
    avatar_color: str
    initials: str
    x25519_priv: x25519.X25519PrivateKey
    x25519_pub_bytes: bytes
    ml_kem_ek: bytes
    ml_kem_dk: bytes
    ed25519_priv: ed25519.Ed25519PrivateKey
    ed25519_pub_bytes: bytes
    fingerprint: str
    created_at: int

    @classmethod
    def generate(
        cls,
        user_id: str,
        display_name: str,
        handle: str,
        avatar_color: str = "from-cyan-500 to-blue-600",
        initials: str = "LT",
    ) -> "QuantumIdentity":
        x_priv = x25519.X25519PrivateKey.generate()
        x_pub = x_priv.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        ek, dk = ml_kem_768.keygen()
        ed_priv = ed25519.Ed25519PrivateKey.generate()
        ed_pub = ed_priv.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        fp = compute_safety_number(x_pub + ek + ed_pub)
        return cls(
            user_id=user_id,
            display_name=display_name,
            handle=handle,
            avatar_color=avatar_color,
            initials=initials,
            x25519_priv=x_priv,
            x25519_pub_bytes=x_pub,
            ml_kem_ek=ek,
            ml_kem_dk=dk,
            ed25519_priv=ed_priv,
            ed25519_pub_bytes=ed_pub,
            fingerprint=fp,
            created_at=int(time.time() * 1000),
        )

    def public(self) -> PublicIdentity:
        return PublicIdentity(
            user_id=self.user_id,
            display_name=self.display_name,
            handle=self.handle,
            avatar_color=self.avatar_color,
            initials=self.initials,
            x25519_pub=b64e(self.x25519_pub_bytes),
            ml_kem_768_pub=b64e(self.ml_kem_ek),
            ed25519_pub=b64e(self.ed25519_pub_bytes),
            fingerprint=self.fingerprint,
            created_at=self.created_at,
        )


@dataclass
class HandshakeMaterial:
    kem_ciphertext: str
    ephemeral_x25519_pub: str

    def to_dict(self) -> Dict[str, str]:
        return {
            "kemCiphertext": self.kem_ciphertext,
            "ephemeralX25519PublicKey": self.ephemeral_x25519_pub,
        }


@dataclass
class QuantumEnvelope:
    version: str
    envelope_id: str
    room_id: str
    sender_id: str
    epoch: int
    message_index: int
    cascade_mode: bool
    iv_aes: str
    iv_chacha: Optional[str]
    ciphertext: str
    aad: str
    signature: str
    kem_ciphertext: Optional[str] = None
    ephemeral_x25519_pub: Optional[str] = None
    signature_verified: bool = True
    timestamp: int = field(default_factory=lambda: int(time.time() * 1000))
    encrypt_duration_ms: float = 0.0

    def to_dict(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "envelopeId": self.envelope_id,
            "roomId": self.room_id,
            "senderId": self.sender_id,
            "epoch": self.epoch,
            "messageIndex": self.message_index,
            "cascadeMode": self.cascade_mode,
            "ivAes": self.iv_aes,
            "ivChaCha": self.iv_chacha,
            "ciphertext": self.ciphertext,
            "aad": self.aad,
            "kemCiphertext": self.kem_ciphertext,
            "ephemeralX25519PublicKey": self.ephemeral_x25519_pub,
            "signature": self.signature,
            "signatureVerified": self.signature_verified,
            "timestamp": self.timestamp,
            "encryptDurationMs": self.encrypt_duration_ms,
        }


class QuantumSession:
    """Bidirectional Post-Quantum Ratcheting Session between two peers."""

    def __init__(
        self,
        room_id: str,
        local_identity: QuantumIdentity,
        peer_identity: PublicIdentity,
        root_key: bytes,
        send_chain_key: bytes,
        recv_chain_key: bytes,
        handshake_material: Optional[HandshakeMaterial] = None,
    ) -> None:
        self.room_id = room_id
        self.local_identity = local_identity
        self.peer_identity = peer_identity
        self._root_key = root_key
        self._send_chain_key = send_chain_key
        self._recv_chain_key = recv_chain_key
        self.epoch = 1
        self.send_index = 0
        self.recv_index = 0
        self.last_handshake = handshake_material
        self.safety_number = compute_safety_number(
            local_identity.public().composite_bytes(),
            peer_identity.composite_bytes(),
        )
        self.sas_emojis, self.sas_hex = derive_sas(self._root_key)

    @classmethod
    def initiate(
        cls,
        room_id: str,
        local_identity: QuantumIdentity,
        peer_identity: PublicIdentity,
    ) -> "QuantumSession":
        peer_x_pub = x25519.X25519PublicKey.from_public_bytes(b64d(peer_identity.x25519_pub))
        peer_kem_ek = b64d(peer_identity.ml_kem_768_pub)

        eph_priv = x25519.X25519PrivateKey.generate()
        eph_pub_bytes = eph_priv.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)

        dh1 = eph_priv.exchange(peer_x_pub)
        dh2 = local_identity.x25519_priv.exchange(peer_x_pub)
        pq_ss, kem_ct = ml_kem_768.encapsulate(peer_kem_ek)

        ikm = dh1 + dh2 + pq_ss
        derived = hkdf_sha3_256(ikm, 96, salt=room_id.encode("utf-8"), info=DOMAIN_PQXDH)

        return cls(
            room_id=room_id,
            local_identity=local_identity,
            peer_identity=peer_identity,
            root_key=derived[0:32],
            send_chain_key=derived[32:64],
            recv_chain_key=derived[64:96],
            handshake_material=HandshakeMaterial(
                kem_ciphertext=b64e(kem_ct),
                ephemeral_x25519_pub=b64e(eph_pub_bytes),
            ),
        )

    @classmethod
    def accept(
        cls,
        room_id: str,
        local_identity: QuantumIdentity,
        sender_identity: PublicIdentity,
        handshake: HandshakeMaterial,
    ) -> "QuantumSession":
        sender_x_pub = x25519.X25519PublicKey.from_public_bytes(b64d(sender_identity.x25519_pub))
        sender_eph_pub = x25519.X25519PublicKey.from_public_bytes(b64d(handshake.ephemeral_x25519_pub))
        kem_ct = b64d(handshake.kem_ciphertext)

        dh1 = local_identity.x25519_priv.exchange(sender_eph_pub)
        dh2 = local_identity.x25519_priv.exchange(sender_x_pub)
        pq_ss = ml_kem_768.decapsulate(local_identity.ml_kem_dk, kem_ct)

        ikm = dh1 + dh2 + pq_ss
        derived = hkdf_sha3_256(ikm, 96, salt=room_id.encode("utf-8"), info=DOMAIN_PQXDH)

        return cls(
            room_id=room_id,
            local_identity=local_identity,
            peer_identity=sender_identity,
            root_key=derived[0:32],
            send_chain_key=derived[64:96],
            recv_chain_key=derived[32:64],
            handshake_material=handshake,
        )

    def ratchet_post_quantum(self) -> HandshakeMaterial:
        """Execute Post-Quantum KEM Ratchet (Post-Compromise Security)."""
        peer_x_pub = x25519.X25519PublicKey.from_public_bytes(b64d(self.peer_identity.x25519_pub))
        peer_kem_ek = b64d(self.peer_identity.ml_kem_768_pub)

        eph_priv = x25519.X25519PrivateKey.generate()
        eph_pub_bytes = eph_priv.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        dh = eph_priv.exchange(peer_x_pub)
        pq_ss, kem_ct = ml_kem_768.encapsulate(peer_kem_ek)

        salt = f"{self.room_id}:epoch:{self.epoch + 1}".encode("utf-8")
        derived = hkdf_sha3_256(self._root_key + dh + pq_ss, 96, salt=salt, info=DOMAIN_RATCHET)
        self._root_key = derived[0:32]
        self._send_chain_key = derived[32:64]
        self._recv_chain_key = derived[64:96]
        self.epoch += 1
        self.send_index = 0
        self.recv_index = 0
        self.sas_emojis, self.sas_hex = derive_sas(self._root_key)

        material = HandshakeMaterial(kem_ciphertext=b64e(kem_ct), ephemeral_x25519_pub=b64e(eph_pub_bytes))
        self.last_handshake = material
        return material

    def apply_peer_ratchet(self, material: HandshakeMaterial) -> None:
        eph_pub = x25519.X25519PublicKey.from_public_bytes(b64d(material.ephemeral_x25519_pub))
        kem_ct = b64d(material.kem_ciphertext)
        dh = self.local_identity.x25519_priv.exchange(eph_pub)
        pq_ss = ml_kem_768.decapsulate(self.local_identity.ml_kem_dk, kem_ct)

        salt = f"{self.room_id}:epoch:{self.epoch + 1}".encode("utf-8")
        derived = hkdf_sha3_256(self._root_key + dh + pq_ss, 96, salt=salt, info=DOMAIN_RATCHET)
        self._root_key = derived[0:32]
        self._send_chain_key = derived[64:96]
        self._recv_chain_key = derived[32:64]
        self.epoch += 1
        self.send_index = 0
        self.recv_index = 0
        self.sas_emojis, self.sas_hex = derive_sas(self._root_key)
        self.last_handshake = material

    def _advance_chain(self, sending: bool) -> Tuple[bytes, bytes]:
        chain = self._send_chain_key if sending else self._recv_chain_key
        key_material = hkdf_sha3_256(chain, 64, info=DOMAIN_MSG_KEYS)
        next_chain = hkdf_sha3_256(chain, 32, info=DOMAIN_CHAIN)
        if sending:
            self._send_chain_key = next_chain
        else:
            self._recv_chain_key = next_chain
        return key_material[:32], key_material[32:64]

    def encrypt_message(
        self,
        payload: Dict[str, Any],
        cascade_mode: bool = True,
        include_handshake: Optional[HandshakeMaterial] = None,
    ) -> QuantumEnvelope:
        t0 = time.perf_counter()
        idx = self.send_index
        self.send_index += 1
        aes_key, chacha_key = self._advance_chain(sending=True)

        aad = f"{PROTOCOL_VERSION}|{self.room_id}|{self.local_identity.user_id}|{self.epoch}|{idx}|{int(cascade_mode)}".encode(
            "utf-8"
        )
        plaintext = json.dumps(payload, separators=(",", ":")).encode("utf-8")

        iv_aes = os.urandom(12)
        inner_ct = AESGCM(aes_key).encrypt(iv_aes, plaintext, aad)

        iv_chacha: Optional[bytes] = None
        if cascade_mode:
            iv_chacha = os.urandom(12)
            final_ct = ChaCha20Poly1305(chacha_key).encrypt(iv_chacha, inner_ct, aad)
        else:
            final_ct = inner_ct

        kem_b = b64d(include_handshake.kem_ciphertext) if include_handshake else b""
        eph_b = b64d(include_handshake.ephemeral_x25519_pub) if include_handshake else b""
        transcript = hashlib.sha3_256(
            aad + iv_aes + (iv_chacha or b"") + final_ct + kem_b + eph_b
        ).digest()
        sig = self.local_identity.ed25519_priv.sign(transcript)

        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        return QuantumEnvelope(
            version=PROTOCOL_VERSION,
            envelope_id=f"env-{int(time.time()*1000)}-{os.urandom(3).hex()}",
            room_id=self.room_id,
            sender_id=self.local_identity.user_id,
            epoch=self.epoch,
            message_index=idx,
            cascade_mode=cascade_mode,
            iv_aes=b64e(iv_aes),
            iv_chacha=b64e(iv_chacha) if iv_chacha else None,
            ciphertext=b64e(final_ct),
            aad=b64e(aad),
            kem_ciphertext=include_handshake.kem_ciphertext if include_handshake else None,
            ephemeral_x25519_pub=include_handshake.ephemeral_x25519_pub if include_handshake else None,
            signature=b64e(sig),
            signature_verified=True,
            encrypt_duration_ms=elapsed_ms,
        )

    def decrypt_message(
        self,
        envelope: QuantumEnvelope,
        sender_public: PublicIdentity,
    ) -> Tuple[Dict[str, Any], bool]:
        aad = b64d(envelope.aad)
        iv_aes = b64d(envelope.iv_aes)
        iv_chacha = b64d(envelope.iv_chacha) if envelope.iv_chacha else None
        final_ct = b64d(envelope.ciphertext)
        sig = b64d(envelope.signature)
        kem_b = b64d(envelope.kem_ciphertext) if envelope.kem_ciphertext else b""
        eph_b = b64d(envelope.ephemeral_x25519_pub) if envelope.ephemeral_x25519_pub else b""

        transcript = hashlib.sha3_256(
            aad + iv_aes + (iv_chacha or b"") + final_ct + kem_b + eph_b
        ).digest()
        sender_ed_pub = ed25519.Ed25519PublicKey.from_public_bytes(b64d(sender_public.ed25519_pub))
        # Raises InvalidSignature if tampered!
        sender_ed_pub.verify(sig, transcript)

        aes_key, chacha_key = self._advance_chain(sending=False)
        self.recv_index += 1

        if envelope.cascade_mode:
            if not iv_chacha:
                raise ValueError("Missing ChaCha20-Poly1305 cascade nonce")
            inner_ct = ChaCha20Poly1305(chacha_key).decrypt(iv_chacha, final_ct, aad)
        else:
            inner_ct = final_ct

        plaintext = AESGCM(aes_key).decrypt(iv_aes, inner_ct, aad)
        return json.loads(plaintext.decode("utf-8")), True

    def root_fingerprint_hex(self) -> str:
        return hashlib.sha3_256(self._root_key).hexdigest()[:16].upper()


def run_benchmark() -> Dict[str, Any]:
    """Execute a live cryptographic verification & timing benchmark in Python."""
    t_all = time.perf_counter()
    steps: List[Dict[str, Any]] = []

    # 1. X25519 ECDH
    t0 = time.perf_counter()
    a_priv = x25519.X25519PrivateKey.generate()
    b_priv = x25519.X25519PrivateKey.generate()
    ss_a = a_priv.exchange(b_priv.public_key())
    ss_b = b_priv.exchange(a_priv.public_key())
    steps.append(
        {
            "name": "X25519 Elliptic-Curve DH",
            "standard": "RFC 7748 (Rust cryptography)",
            "durationMs": round((time.perf_counter() - t0) * 1000, 2),
            "bytes": 32,
            "verified": hmac.compare_digest(ss_a, ss_b),
            "detail": "32B Public Key · 32B Classical Shared Secret",
        }
    )

    # 2. NIST FIPS 203 ML-KEM-768
    t0 = time.perf_counter()
    ek, dk = ml_kem_768.keygen()
    pq_ss_a, ct = ml_kem_768.encapsulate(ek)
    pq_ss_b = ml_kem_768.decapsulate(dk, ct)
    # Also verify implicit rejection on corrupted ciphertext!
    bad_ct = bytes([ct[0] ^ 0xFF]) + ct[1:]
    pq_ss_rejected = ml_kem_768.decapsulate(dk, bad_ct)
    kem_ok = hmac.compare_digest(pq_ss_a, pq_ss_b) and not hmac.compare_digest(pq_ss_a, pq_ss_rejected)
    steps.append(
        {
            "name": "ML-KEM-768 Lattice KEM",
            "standard": "NIST FIPS 203 (Level 3 PQ)",
            "durationMs": round((time.perf_counter() - t0) * 1000, 2),
            "bytes": len(ct),
            "verified": kem_ok,
            "detail": f"EK {len(ek)}B · CT {len(ct)}B · FO Implicit Reject Verified",
        }
    )

    # 3. HKDF-SHA3-256 Hybrid Key Schedule
    t0 = time.perf_counter()
    hybrid_root = hkdf_sha3_256(ss_a + pq_ss_a, 64, info=DOMAIN_PQXDH)
    aes_key, chacha_key = hybrid_root[:32], hybrid_root[32:]
    steps.append(
        {
            "name": "HKDF-SHA3-256 Hybrid Combiner",
            "standard": "FIPS 202 Keccak Sponge KDF",
            "durationMs": round((time.perf_counter() - t0) * 1000, 2),
            "bytes": 64,
            "verified": len(hybrid_root) == 64,
            "detail": "Fuses X25519 || ML-KEM-768 into dual 256-bit AEAD keys",
        }
    )

    # 4. Dual-Cipher AEAD Cascade (AES-256-GCM + ChaCha20-Poly1305)
    t0 = time.perf_counter()
    sample = b"Lattice Hyper-Quantum Dual-Layer Authenticated Frame Payload"
    aad = b"LATTICE-BENCH-AAD"
    iv1, iv2 = os.urandom(12), os.urandom(12)
    c1 = AESGCM(aes_key).encrypt(iv1, sample, aad)
    c2 = ChaCha20Poly1305(chacha_key).encrypt(iv2, c1, aad)
    p1 = ChaCha20Poly1305(chacha_key).decrypt(iv2, c2, aad)
    p2 = AESGCM(aes_key).decrypt(iv1, p1, aad)
    steps.append(
        {
            "name": "Dual-Cipher AEAD Cascade",
            "standard": "AES-256-GCM + ChaCha20-Poly1305",
            "durationMs": round((time.perf_counter() - t0) * 1000, 2),
            "bytes": len(c2),
            "verified": p2 == sample,
            "detail": "Two independent 256-bit authenticated ciphers (128-bit PQ Grover)",
        }
    )

    # 5. Ed25519 Transcript Authentication
    t0 = time.perf_counter()
    ed_priv = ed25519.Ed25519PrivateKey.generate()
    digest = hashlib.sha3_256(c2 + ct).digest()
    sig = ed_priv.sign(digest)
    ed_priv.public_key().verify(sig, digest)
    steps.append(
        {
            "name": "Ed25519 Transcript Signature",
            "standard": "RFC 8032 Verify-Before-Decrypt",
            "durationMs": round((time.perf_counter() - t0) * 1000, 2),
            "bytes": len(sig),
            "verified": True,
            "detail": "64B Signature binds AAD + Ciphertext + ML-KEM-768 CT",
        }
    )

    sas_emojis, sas_hex = derive_sas(hybrid_root[:32])
    return {
        "engine": "Python 3.12 + Rust PyCA Cryptography + FIPS 203 ML-KEM-768",
        "totalMs": round((time.perf_counter() - t_all) * 1000, 2),
        "steps": steps,
        "hybridSecretHex": hybrid_root[:32].hex(),
        "sasEmojis": sas_emojis,
        "sasHex": sas_hex,
    }
