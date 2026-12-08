"""Utility helpers for invite codes and secure tokens."""
import secrets

# Exclude visually ambiguous characters: 0, O, 1, I, L
INVITE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
PROXY_TOKEN_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def generate_invite_code(length: int = 6) -> str:
    """Generate a human-readable unique class invite code."""
    return "".join(secrets.choice(INVITE_CODE_ALPHABET) for _ in range(length))


def generate_proxy_token(length: int = 20) -> str:
    """Generate a secure short token (<=24 chars, compatible with wxacodeunlimit scene)."""
    return "".join(secrets.choice(PROXY_TOKEN_ALPHABET) for _ in range(length))
