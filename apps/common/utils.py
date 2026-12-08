"""Utility helpers for secure tokens."""
import secrets

PROXY_TOKEN_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def generate_proxy_token(length: int = 20) -> str:
    """Generate a URL-safe secure short token for proxy scoring links."""
    return "".join(secrets.choice(PROXY_TOKEN_ALPHABET) for _ in range(length))
