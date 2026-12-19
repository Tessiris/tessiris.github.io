"""
Copyright (c) 2026 Quasar Labs. All Rights Reserved.
Proprietary Source-Available Software — See LICENSE for terms (no commercial or patent grant).

NIST FIPS 203 ML-KEM-768 (Module-Lattice-Based Key Encapsulation Mechanism)
---------------------------------------------------------------------------
100% spec-compliant implementation of ML-KEM-768 (NIST Security Category 3)
using Python 3.12's OpenSSL-backed SHA-3 / SHAKE primitives (hashlib).

Parameters (FIPS 203 Table 2):
  n = 256, q = 3329, k = 3, eta1 = 2, eta2 = 2, du = 10, dv = 4
  Encapsulation Key (ek): 1,184 bytes
  Decapsulation Key (dk): 2,400 bytes
  Ciphertext (c):         1,088 bytes
  Shared Secret (K):         32 bytes
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from typing import List, Tuple

Q = 3329
N = 256
K = 3
ETA1 = 2
ETA2 = 2
DU = 10
DV = 4
INV_128 = 3303  # 128^-1 mod 3329

EK_BYTES = 384 * K + 32  # 1184
DK_BYTES = 768 * K + 96  # 2400
CT_BYTES = 32 * (DU * K + DV)  # 1088
SS_BYTES = 32


def _bitrev7(x: int) -> int:
    r = 0
    for _ in range(7):
        r = (r << 1) | (x & 1)
        x >>= 1
    return r


ZETAS: Tuple[int, ...] = tuple(pow(17, _bitrev7(i), Q) for i in range(128))
ZETAS_BASEMUL: Tuple[int, ...] = tuple(pow(17, 2 * _bitrev7(i) + 1, Q) for i in range(128))


# --- Cryptographic Hash / XOF Primitives (FIPS 203 Section 4.1) ---


def _H(data: bytes) -> bytes:
    return hashlib.sha3_256(data).digest()


def _G(data: bytes) -> Tuple[bytes, bytes]:
    digest = hashlib.sha3_512(data).digest()
    return digest[:32], digest[32:]


def _J(data: bytes) -> bytes:
    return hashlib.shake_256(data).digest(32)


def _PRF(eta: int, seed: bytes, b: int) -> bytes:
    return hashlib.shake_256(seed + bytes([b])).digest(64 * eta)


# --- Number Theoretic Transform (FIPS 203 Section 4.3) ---


def ntt(f: List[int]) -> List[int]:
    a = f.copy()
    zetas = ZETAS
    q = Q
    i = 1
    length = 128
    while length >= 2:
        step = length << 1
        for start in range(0, 256, step):
            zeta = zetas[i]
            i += 1
            for j in range(start, start + length):
                jl = j + length
                t = (zeta * a[jl]) % q
                aj = a[j]
                a[jl] = (aj - t) % q
                a[j] = (aj + t) % q
        length >>= 1
    return a


def ntt_inv(f_hat: List[int]) -> List[int]:
    a = f_hat.copy()
    zetas = ZETAS
    q = Q
    i = 127
    length = 2
    while length <= 128:
        step = length << 1
        for start in range(0, 256, step):
            zeta = zetas[i]
            i -= 1
            for j in range(start, start + length):
                jl = j + length
                t = a[j]
                ajl = a[jl]
                a[j] = (t + ajl) % q
                a[jl] = (zeta * (ajl - t)) % q
        length <<= 1
    inv = INV_128
    return [(x * inv) % q for x in a]


def multiply_ntts(f_hat: List[int], g_hat: List[int]) -> List[int]:
    h_hat = [0] * 256
    zbm = ZETAS_BASEMUL
    q = Q
    for i in range(128):
        idx = i << 1
        a0 = f_hat[idx]
        a1 = f_hat[idx + 1]
        b0 = g_hat[idx]
        b1 = g_hat[idx + 1]
        h_hat[idx] = (a0 * b0 + a1 * b1 * zbm[i]) % q
        h_hat[idx + 1] = (a0 * b1 + a1 * b0) % q
    return h_hat


def poly_add(a: List[int], b: List[int]) -> List[int]:
    return [(x + y) % Q for x, y in zip(a, b)]


def poly_sub(a: List[int], b: List[int]) -> List[int]:
    return [(x - y) % Q for x, y in zip(a, b)]


# --- Sampling Algorithms (FIPS 203 Section 4.2.2) ---


def sample_ntt(rho: bytes, j: int, i: int) -> List[int]:
    """Algorithm 7: SampleNTT from SHAKE128(rho || j || i)."""
    seed = rho + bytes([j, i])
    buf_len = 840
    while True:
        buf = hashlib.shake_128(seed).digest(buf_len)
        a_hat: List[int] = []
        pos = 0
        limit = len(buf) - 2
        while len(a_hat) < 256 and pos < limit:
            b0, b1, b2 = buf[pos], buf[pos + 1], buf[pos + 2]
            pos += 3
            d1 = b0 | ((b1 & 0x0F) << 8)
            d2 = (b1 >> 4) | (b2 << 4)
            if d1 < Q:
                a_hat.append(d1)
            if d2 < Q and len(a_hat) < 256:
                a_hat.append(d2)
        if len(a_hat) == 256:
            return a_hat
        buf_len += 336


# Precomputed lookup table for SamplePolyCBD_2 (maps 1 byte -> 2 polynomial coefficients)
_CBD2_LUT: Tuple[Tuple[int, int], ...] = tuple(
    (
        (((b & 1) + ((b >> 1) & 1)) - (((b >> 2) & 1) + ((b >> 3) & 1))) % Q,
        ((((b >> 4) & 1) + ((b >> 5) & 1)) - (((b >> 6) & 1) + ((b >> 7) & 1))) % Q,
    )
    for b in range(256)
)


def sample_poly_cbd(eta: int, data: bytes) -> List[int]:
    """Algorithm 8: SamplePolyCBD_eta (fast LUT path for eta=2)."""
    if eta == 2:
        lut = _CBD2_LUT
        f = [0] * 256
        idx = 0
        for b in data:
            c0, c1 = lut[b]
            f[idx] = c0
            f[idx + 1] = c1
            idx += 2
        return f
    bits_int = int.from_bytes(data, "little")
    f = [0] * 256
    mask = (1 << eta) - 1
    for i in range(256):
        x = ((bits_int >> (2 * i * eta)) & mask).bit_count()
        y = ((bits_int >> ((2 * i + 1) * eta)) & mask).bit_count()
        f[i] = (x - y) % Q
    return f


# --- Compression & Encoding (FIPS 203 Section 4.2.1) ---


def compress(d: int, x: int) -> int:
    return (((x << d) + 1664) // Q) & ((1 << d) - 1)


def decompress(d: int, y: int) -> int:
    return ((y * Q) + (1 << (d - 1))) >> d


def byte_encode(d: int, f: List[int]) -> bytes:
    """Algorithm 5: ByteEncode_d (fast byte-aligned bit packing)."""
    if d == 12:
        out = bytearray(384)
        j = 0
        for i in range(0, 256, 2):
            a = f[i]
            b = f[i + 1]
            out[j] = a & 0xFF
            out[j + 1] = ((a >> 8) | (b << 4)) & 0xFF
            out[j + 2] = (b >> 4) & 0xFF
            j += 3
        return bytes(out)
    if d == 10:
        out = bytearray(320)
        j = 0
        for i in range(0, 256, 4):
            a, b, c, e = f[i], f[i + 1], f[i + 2], f[i + 3]
            out[j] = a & 0xFF
            out[j + 1] = ((a >> 8) | (b << 2)) & 0xFF
            out[j + 2] = ((b >> 6) | (c << 4)) & 0xFF
            out[j + 3] = ((c >> 4) | (e << 6)) & 0xFF
            out[j + 4] = (e >> 2) & 0xFF
            j += 5
        return bytes(out)
    if d == 4:
        out = bytearray(128)
        j = 0
        for i in range(0, 256, 2):
            out[j] = (f[i] & 0x0F) | ((f[i + 1] & 0x0F) << 4)
            j += 1
        return bytes(out)
    if d == 1:
        out = bytearray(32)
        for i in range(32):
            base = i * 8
            out[i] = (
                (f[base] & 1)
                | ((f[base + 1] & 1) << 1)
                | ((f[base + 2] & 1) << 2)
                | ((f[base + 3] & 1) << 3)
                | ((f[base + 4] & 1) << 4)
                | ((f[base + 5] & 1) << 5)
                | ((f[base + 6] & 1) << 6)
                | ((f[base + 7] & 1) << 7)
            )
        return bytes(out)
    acc = 0
    mask = (1 << d) - 1
    for i in range(255, -1, -1):
        acc = (acc << d) | (f[i] & mask)
    return acc.to_bytes(32 * d, "little")


def byte_decode(d: int, data: bytes) -> List[int]:
    """Algorithm 6: ByteDecode_d (fast byte-aligned unpacking)."""
    if d == 12:
        out = [0] * 256
        j = 0
        for i in range(0, 256, 2):
            b0, b1, b2 = data[j], data[j + 1], data[j + 2]
            out[i] = (b0 | ((b1 & 0x0F) << 8)) % Q
            out[i + 1] = ((b1 >> 4) | (b2 << 4)) % Q
            j += 3
        return out
    if d == 10:
        out = [0] * 256
        j = 0
        for i in range(0, 256, 4):
            b0, b1, b2, b3, b4 = data[j], data[j + 1], data[j + 2], data[j + 3], data[j + 4]
            out[i] = b0 | ((b1 & 0x03) << 8)
            out[i + 1] = (b1 >> 2) | ((b2 & 0x0F) << 6)
            out[i + 2] = (b2 >> 4) | ((b3 & 0x3F) << 4)
            out[i + 3] = (b3 >> 6) | (b4 << 2)
            j += 5
        return out
    if d == 4:
        out = [0] * 256
        j = 0
        for i in range(0, 256, 2):
            b = data[j]
            out[i] = b & 0x0F
            out[i + 1] = b >> 4
            j += 1
        return out
    if d == 1:
        out = [0] * 256
        for i in range(32):
            b = data[i]
            base = i * 8
            out[base] = b & 1
            out[base + 1] = (b >> 1) & 1
            out[base + 2] = (b >> 2) & 1
            out[base + 3] = (b >> 3) & 1
            out[base + 4] = (b >> 4) & 1
            out[base + 5] = (b >> 5) & 1
            out[base + 6] = (b >> 6) & 1
            out[base + 7] = (b >> 7) & 1
        return out
    m = Q if d == 12 else (1 << d)
    mask = (1 << d) - 1
    val = int.from_bytes(data, "little")
    out = [0] * 256
    for i in range(256):
        out[i] = (val & mask) % m
        val >>= d
    return out


# --- K-PKE Internal Primitives (FIPS 203 Section 5) ---


def _generate_matrix(rho: bytes, transpose: bool = False) -> List[List[List[int]]]:
    a_hat: List[List[List[int]]] = []
    for i in range(K):
        row = []
        for j in range(K):
            row.append(sample_ntt(rho, i, j) if transpose else sample_ntt(rho, j, i))
        a_hat.append(row)
    return a_hat


def _kpke_keygen(d_seed: bytes) -> Tuple[bytes, bytes]:
    rho, sigma = _G(d_seed + bytes([K]))
    a_hat = _generate_matrix(rho, transpose=False)

    n_ctr = 0
    s_hat: List[List[int]] = []
    for _ in range(K):
        s_hat.append(ntt(sample_poly_cbd(ETA1, _PRF(ETA1, sigma, n_ctr))))
        n_ctr += 1

    e_hat: List[List[int]] = []
    for _ in range(K):
        e_hat.append(ntt(sample_poly_cbd(ETA1, _PRF(ETA1, sigma, n_ctr))))
        n_ctr += 1

    t_hat: List[List[int]] = []
    for i in range(K):
        acc = e_hat[i]
        for j in range(K):
            acc = poly_add(acc, multiply_ntts(a_hat[i][j], s_hat[j]))
        t_hat.append(acc)

    ek_pke = b"".join(byte_encode(12, poly) for poly in t_hat) + rho
    dk_pke = b"".join(byte_encode(12, poly) for poly in s_hat)
    return ek_pke, dk_pke


def _kpke_encrypt(ek_pke: bytes, msg: bytes, r_seed: bytes) -> bytes:
    t_hat = [byte_decode(12, ek_pke[384 * i : 384 * (i + 1)]) for i in range(K)]
    rho = ek_pke[384 * K : 384 * K + 32]
    a_hat_t = _generate_matrix(rho, transpose=True)

    n_ctr = 0
    y_hat: List[List[int]] = []
    for _ in range(K):
        y_hat.append(ntt(sample_poly_cbd(ETA1, _PRF(ETA1, r_seed, n_ctr))))
        n_ctr += 1

    e1: List[List[int]] = []
    for _ in range(K):
        e1.append(sample_poly_cbd(ETA2, _PRF(ETA2, r_seed, n_ctr)))
        n_ctr += 1

    e2 = sample_poly_cbd(ETA2, _PRF(ETA2, r_seed, n_ctr))

    u: List[List[int]] = []
    for i in range(K):
        acc = [0] * 256
        for j in range(K):
            acc = poly_add(acc, multiply_ntts(a_hat_t[i][j], y_hat[j]))
        u.append(poly_add(ntt_inv(acc), e1[i]))

    mu = [decompress(1, bit) for bit in byte_decode(1, msg)]

    v_hat = [0] * 256
    for i in range(K):
        v_hat = poly_add(v_hat, multiply_ntts(t_hat[i], y_hat[i]))
    v = poly_add(poly_add(ntt_inv(v_hat), e2), mu)

    c1 = b"".join(byte_encode(DU, [compress(DU, coeff) for coeff in poly]) for poly in u)
    c2 = byte_encode(DV, [compress(DV, coeff) for coeff in v])
    return c1 + c2


def _kpke_decrypt(dk_pke: bytes, ciphertext: bytes) -> bytes:
    c1_len = 32 * DU * K
    c1, c2 = ciphertext[:c1_len], ciphertext[c1_len:]

    u: List[List[int]] = []
    stride = 32 * DU
    for i in range(K):
        decoded = byte_decode(DU, c1[i * stride : (i + 1) * stride])
        u.append([decompress(DU, coeff) for coeff in decoded])

    v = [decompress(DV, coeff) for coeff in byte_decode(DV, c2)]
    s_hat = [byte_decode(12, dk_pke[384 * i : 384 * (i + 1)]) for i in range(K)]

    su_hat = [0] * 256
    for i in range(K):
        su_hat = poly_add(su_hat, multiply_ntts(s_hat[i], ntt(u[i])))

    w = poly_sub(v, ntt_inv(su_hat))
    return byte_encode(1, [compress(1, coeff) for coeff in w])


# --- Public ML-KEM-768 API (FIPS 203 Section 7) ---


def keygen(seed_d: bytes | None = None, seed_z: bytes | None = None) -> Tuple[bytes, bytes]:
    """
    Algorithm 19: ML-KEM.KeyGen()
    Returns (encapsulation_key_1184B, decapsulation_key_2400B).
    """
    d = seed_d if seed_d is not None else secrets.token_bytes(32)
    z = seed_z if seed_z is not None else secrets.token_bytes(32)
    if len(d) != 32 or len(z) != 32:
        raise ValueError("ML-KEM-768 seeds d and z must be 32 bytes each")
    ek_pke, dk_pke = _kpke_keygen(d)
    ek = ek_pke
    dk = dk_pke + ek + _H(ek) + z
    return ek, dk


def encapsulate(ek: bytes, randomness_m: bytes | None = None) -> Tuple[bytes, bytes]:
    """
    Algorithm 20: ML-KEM.Encaps(ek)
    Returns (shared_secret_32B, ciphertext_1088B).
    """
    if len(ek) != EK_BYTES:
        raise ValueError(f"Invalid ML-KEM-768 encapsulation key length: {len(ek)} (expected {EK_BYTES})")
    # FIPS 203 encapsulation key modulus check
    for i in range(K):
        chunk = ek[384 * i : 384 * (i + 1)]
        if byte_encode(12, byte_decode(12, chunk)) != chunk:
            raise ValueError("Invalid ML-KEM-768 encapsulation key: coefficient >= q")
    m = randomness_m if randomness_m is not None else secrets.token_bytes(32)
    if len(m) != 32:
        raise ValueError("Randomness m must be 32 bytes")
    k_bar, r = _G(m + _H(ek))
    c = _kpke_encrypt(ek, m, r)
    return k_bar, c


def decapsulate(dk: bytes, ciphertext: bytes) -> bytes:
    """
    Algorithm 21: ML-KEM.Decaps(dk, c)
    Includes Fujisaki-Okamoto re-encryption verification and implicit rejection.
    Returns 32-byte shared secret.
    """
    if len(dk) != DK_BYTES:
        raise ValueError(f"Invalid ML-KEM-768 decapsulation key length: {len(dk)} (expected {DK_BYTES})")
    if len(ciphertext) != CT_BYTES:
        raise ValueError(f"Invalid ML-KEM-768 ciphertext length: {len(ciphertext)} (expected {CT_BYTES})")

    dk_pke = dk[: 384 * K]
    ek_pke = dk[384 * K : 768 * K + 32]
    h = dk[768 * K + 32 : 768 * K + 64]
    z = dk[768 * K + 64 : 768 * K + 96]

    m_prime = _kpke_decrypt(dk_pke, ciphertext)
    k_prime, r_prime = _G(m_prime + h)
    k_bar = _J(z + ciphertext)
    c_prime = _kpke_encrypt(ek_pke, m_prime, r_prime)

    # Constant-time comparison with Fujisaki-Okamoto implicit rejection
    if hmac.compare_digest(ciphertext, c_prime):
        return k_prime
    return k_bar
