"""Stateless ECDH (P-256) + HKDF-SHA256 + AES-256-GCM transport encryption for auth payloads.

Derives a deterministic P-256 keypair from Django's SECRET_KEY so all Vercel Serverless
instances share the exact same public/private keypair without extra env vars or DB tables.
"""
import base64
import hashlib
import hmac
import json
import os
import time
from typing import Any

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from django.conf import settings
from rest_framework.exceptions import ValidationError

# NIST P-256 curve order n
_P256_ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
_KEY_DERIVATION_CONTEXT = b"arrow-auth-ecdh-p256-v1"
_HKDF_INFO = b"arrow-auth-aes256gcm-v1"
_MAX_SKEW_MS = 5 * 60 * 1000  # 5 minutes anti-replay window


def get_server_ecdh_private_key() -> ec.EllipticCurvePrivateKey:
    """Derive a deterministic P-256 private key from settings.SECRET_KEY."""
    secret_bytes = settings.SECRET_KEY.encode("utf-8")
    digest = hmac.new(secret_bytes, _KEY_DERIVATION_CONTEXT, hashlib.sha256).digest()
    private_value = (int.from_bytes(digest, "big") % (_P256_ORDER - 1)) + 1
    return ec.derive_private_key(private_value, ec.SECP256R1())


def get_server_public_key_payload() -> dict[str, Any]:
    """Return the server's P-256 SPKI public key (Base64) for browser Web Crypto API."""
    private_key = get_server_ecdh_private_key()
    pub_der = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    pub_b64 = base64.b64encode(pub_der).decode("ascii")
    key_id = hashlib.sha256(pub_der).hexdigest()[:12]
    return {
        "algorithm": "ECDH-P256-AES256GCM",
        "public_key": pub_b64,
        "key_id": key_id,
        "max_skew_seconds": _MAX_SKEW_MS // 1000,
    }


def decrypt_auth_payload(encrypted_payload: dict[str, Any]) -> dict[str, Any]:
    """Decrypt an ECDH-P256 + HKDF-SHA256 + AES-256-GCM auth payload from the browser."""
    if not isinstance(encrypted_payload, dict):
        raise ValidationError({"encrypted_payload": "加密数据格式无效。"})

    epk_b64 = encrypted_payload.get("epk")
    iv_b64 = encrypted_payload.get("iv")
    ct_b64 = encrypted_payload.get("ct")
    if not epk_b64 or not iv_b64 or not ct_b64:
        raise ValidationError({"encrypted_payload": "加密数据缺少必要字段（epk/iv/ct）。"})

    try:
        epk_der = base64.b64decode(epk_b64, validate=True)
        iv = base64.b64decode(iv_b64, validate=True)
        ct = base64.b64decode(ct_b64, validate=True)
    except Exception as exc:
        raise ValidationError({"encrypted_payload": "加密数据 Base64 解码失败。"}) from exc

    if len(iv) != 12 or len(ct) < 17:
        raise ValidationError({"encrypted_payload": "加密参数长度无效。"})

    try:
        peer_public_key = serialization.load_der_public_key(epk_der)
        if not isinstance(peer_public_key, ec.EllipticCurvePublicKey):
            raise ValidationError({"encrypted_payload": "客户端临时公钥类型无效。"})

        private_key = get_server_ecdh_private_key()
        shared_secret = private_key.exchange(ec.ECDH(), peer_public_key)
        aes_key = HKDF(
            algorithm=hashes.SHA256(),
            length=32,
            salt=iv,
            info=_HKDF_INFO,
        ).derive(shared_secret)

        plaintext = AESGCM(aes_key).decrypt(iv, ct, None)
        data = json.loads(plaintext.decode("utf-8"))
    except (InvalidTag, ValueError, TypeError) as exc:
        raise ValidationError({"encrypted_payload": "密文校验失败，请刷新页面重试。"}) from exc

    if not isinstance(data, dict):
        raise ValidationError({"encrypted_payload": "解密后的载荷格式无效。"})

    # ts is mandatory: without it a captured ciphertext could be replayed indefinitely.
    ts = data.get("ts")
    if ts is None or isinstance(ts, bool):
        raise ValidationError({"encrypted_payload": "加密请求缺少时间戳，请刷新页面重试。"})
    try:
        ts_ms = int(ts)
    except (TypeError, ValueError) as exc:
        raise ValidationError({"encrypted_payload": "时间戳格式无效。"}) from exc
    now_ms = int(time.time() * 1000)
    if abs(now_ms - ts_ms) > _MAX_SKEW_MS:
        raise ValidationError({"encrypted_payload": "加密请求已过期，请检查系统时间后重试。"})

    return data


def encrypt_auth_payload(payload: dict[str, Any], public_key_b64: str | None = None) -> dict[str, Any]:
    """Encrypt a payload using the same ECDH+HKDF+AES-GCM protocol (for tests / CLI)."""
    if public_key_b64 is None:
        public_key_b64 = get_server_public_key_payload()["public_key"]

    server_pub = serialization.load_der_public_key(base64.b64decode(public_key_b64))
    ephemeral_priv = ec.generate_private_key(ec.SECP256R1())
    shared_secret = ephemeral_priv.exchange(ec.ECDH(), server_pub)
    iv = os.urandom(12)
    aes_key = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=iv,
        info=_HKDF_INFO,
    ).derive(shared_secret)

    plain = dict(payload)
    plain.setdefault("ts", int(time.time() * 1000))
    ct = AESGCM(aes_key).encrypt(iv, json.dumps(plain).encode("utf-8"), None)
    epk_der = ephemeral_priv.public_key().public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    return {
        "v": 1,
        "epk": base64.b64encode(epk_der).decode("ascii"),
        "iv": base64.b64encode(iv).decode("ascii"),
        "ct": base64.b64encode(ct).decode("ascii"),
    }
