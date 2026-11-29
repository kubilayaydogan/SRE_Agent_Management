"""Parola özeti (scrypt, standart kütüphane) ve JWT erişim belirteci."""
from __future__ import annotations

from airlab_agent.errors import UserError

import base64
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

import jwt

_N, _R, _P, _LEN = 2 ** 14, 8, 1, 32
ALGO = "HS256"


# Parolayı scrypt ile özetler.
def hash_password(password: str) -> str:
    if len(password) < 10:
        raise UserError("parola en az 10 karakter olmalı")
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, dklen=_LEN)
    b = lambda x: base64.b64encode(x).decode()  # noqa: E731
    return f"scrypt${_N}${_R}${_P}${b(salt)}${b(dk)}"


# Parolayı saklanan scrypt özetiyle sabit zamanlı karşılaştırır.
def verify_password(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, dk = stored.split("$")
        if algo != "scrypt":
            return False
        got = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p),
                             dklen=len(base64.b64decode(dk)))
        return hmac.compare_digest(got, base64.b64decode(dk))
    except (ValueError, TypeError):
        return False


# Zamanlama saldırısını azaltmak için: kullanıcı yoksa da aynı maliyette doğrulama yapılır
DUMMY_HASH = "scrypt$16384$8$1$" + base64.b64encode(b"0" * 16).decode() + "$" + base64.b64encode(b"0" * 32).decode()


# Kullanıcı, rol ve oturum kimliği (jti) içeren JWT access token üretir.
def create_token(user_id: str, role: str, secret: str, ttl_minutes: int, *, jti: str | None = None,
                 exp: datetime | None = None) -> tuple[str, datetime]:
    """jti = sunucu tarafı oturum kimliği (sre.auth_sessions.id); token ancak oturum aktifse geçerlidir."""
    exp = exp or datetime.now(timezone.utc) + timedelta(minutes=ttl_minutes)
    tok = jwt.encode({"sub": user_id, "role": role, "exp": exp, "iat": datetime.now(timezone.utc),
                      "jti": jti or secrets.token_hex(8)}, secret, algorithm=ALGO)
    return tok, exp


# JWT'yi sabit algoritma ve zorunlu alanlarla doğrulayıp çözer.
def decode_token(token: str, secret: str) -> dict:
    # Algoritma sabit (alg=none / RS-HS karışıklığı yok); sub, exp, role, jti zorunlu.
    return jwt.decode(token, secret, algorithms=[ALGO], options={"require": ["sub", "exp", "role", "jti"]})
