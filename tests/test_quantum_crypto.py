"""Automated verification tests for Lattice's FIPS 203 ML-KEM-768 & PQXDH-v2 engine."""

import hashlib
import pytest

from lattice import ml_kem_768
from lattice.pqxdh import QuantumIdentity, QuantumSession, run_benchmark


def test_ml_kem_768_keygen_encaps_decaps_and_implicit_rejection():
    ek, dk = ml_kem_768.keygen()
    assert len(ek) == 1184
    assert len(dk) == 2400

    ss_enc, ct = ml_kem_768.encapsulate(ek)
    assert len(ct) == 1088
    assert len(ss_enc) == 32

    ss_dec = ml_kem_768.decapsulate(dk, ct)
    assert ss_enc == ss_dec

    # Deterministic check with fixed seeds (also used for cross-language JS/Python parity!)
    d = hashlib.sha256(b"lattice-deterministic-d").digest()
    z = hashlib.sha256(b"lattice-deterministic-z").digest()
    m = hashlib.sha256(b"lattice-deterministic-m").digest()
    ek1, dk1 = ml_kem_768.keygen(d, z)
    ek2, dk2 = ml_kem_768.keygen(d, z)
    assert ek1 == ek2 and dk1 == dk2
    ss1, ct1 = ml_kem_768.encapsulate(ek1, m)
    ss2 = ml_kem_768.decapsulate(dk1, ct1)
    assert ss1 == ss2

    # Fujisaki-Okamoto implicit rejection: flipping 1 bit in ciphertext must yield a pseudorandom different secret
    tampered = bytes([ct[0] ^ 0x01]) + ct[1:]
    ss_rejected = ml_kem_768.decapsulate(dk, tampered)
    assert len(ss_rejected) == 32
    assert ss_rejected != ss_enc


def test_pqxdh_bidirectional_ratchet_and_tamper_detection():
    alice = QuantumIdentity.generate("alice", "Alice", "@alice", initials="AL")
    bob = QuantumIdentity.generate("bob", "Bob", "@bob", initials="BO")

    alice_sess = QuantumSession.initiate("room-alpha", alice, bob.public())
    assert alice_sess.last_handshake is not None
    bob_sess = QuantumSession.accept("room-alpha", bob, alice.public(), alice_sess.last_handshake)

    # Identical 60-digit Safety Numbers, 4-emoji SAS, and root fingerprints
    assert alice_sess.safety_number == bob_sess.safety_number
    assert alice_sess.sas_emojis == bob_sess.sas_emojis
    assert alice_sess.sas_hex == bob_sess.sas_hex
    assert alice_sess.root_fingerprint_hex() == bob_sess.root_fingerprint_hex()

    # Encrypt with Hyper-Quantum Dual-Cipher Cascade (AES-256-GCM + ChaCha20-Poly1305)
    env1 = alice_sess.encrypt_message(
        {"text": "Hello Bob from ML-KEM-768 + X25519!"},
        cascade_mode=True,
        include_handshake=alice_sess.last_handshake,
    )
    dec1, sig_ok = bob_sess.decrypt_message(env1, alice.public())
    assert sig_ok is True
    assert dec1["text"] == "Hello Bob from ML-KEM-768 + X25519!"

    # Reply from Bob to Alice
    env2 = bob_sess.encrypt_message({"text": "Loud and clear, quantum tunnel locked."})
    dec2, sig_ok2 = alice_sess.decrypt_message(env2, bob.public())
    assert sig_ok2 is True
    assert dec2["text"] == "Loud and clear, quantum tunnel locked."

    # Tampered ciphertext MUST be rejected before decryption
    tampered_env = bob_sess.encrypt_message({"text": "Secret payload"})
    tampered_env.ciphertext = "AAAA" + tampered_env.ciphertext[4:]
    with pytest.raises(Exception):
        alice_sess.decrypt_message(tampered_env, bob.public())


def test_post_quantum_kem_ratchet_post_compromise_security():
    alice = QuantumIdentity.generate("alice", "Alice", "@alice", initials="AL")
    bob = QuantumIdentity.generate("bob", "Bob", "@bob", initials="BO")

    alice_sess = QuantumSession.initiate("room-pcs", alice, bob.public())
    bob_sess = QuantumSession.accept("room-pcs", bob, alice.public(), alice_sess.last_handshake)

    old_root = alice_sess.root_fingerprint_hex()
    ratchet_mat = alice_sess.ratchet_post_quantum()
    bob_sess.apply_peer_ratchet(ratchet_mat)

    assert alice_sess.epoch == 2 and bob_sess.epoch == 2
    assert alice_sess.root_fingerprint_hex() != old_root
    assert alice_sess.root_fingerprint_hex() == bob_sess.root_fingerprint_hex()

    env = alice_sess.encrypt_message({"text": "Post-ratchet epoch 2 secured"})
    dec, ok = bob_sess.decrypt_message(env, alice.public())
    assert ok and dec["text"] == "Post-ratchet epoch 2 secured"


def test_live_benchmark_all_steps_verified():
    res = run_benchmark()
    assert len(res["steps"]) == 5
    assert all(step["verified"] for step in res["steps"])
    assert len(res["sasEmojis"]) == 4
