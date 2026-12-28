import base64
import hashlib
import hmac
import secrets
from threading import BoundedSemaphore


MAX_PASSWORD_LENGTH = 512

_SCRYPT_SLOTS = BoundedSemaphore(2)
_SCRYPT_N = 2**15
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_LENGTH = 32
_SCRYPT_MAX_MEMORY = 64 * 1024 * 1024


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    with _SCRYPT_SLOTS:
        digest = hashlib.scrypt(
            password.encode("utf-8"), salt=salt, n=_SCRYPT_N,
            r=_SCRYPT_R, p=_SCRYPT_P, dklen=_SCRYPT_LENGTH,
            maxmem=_SCRYPT_MAX_MEMORY,
        )
    return "$".join((
        "scrypt", str(_SCRYPT_N), str(_SCRYPT_R), str(_SCRYPT_P),
        base64.urlsafe_b64encode(salt).decode("ascii"),
        base64.urlsafe_b64encode(digest).decode("ascii"),
    ))


def verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, n_value, r_value, p_value, salt_value, digest_value = encoded.split("$")
        if algorithm != "scrypt":
            return False
        salt = base64.urlsafe_b64decode(salt_value.encode("ascii"))
        expected = base64.urlsafe_b64decode(digest_value.encode("ascii"))
        with _SCRYPT_SLOTS:
            actual = hashlib.scrypt(
                password.encode("utf-8"), salt=salt, n=int(n_value),
                r=int(r_value), p=int(p_value), dklen=len(expected),
                maxmem=_SCRYPT_MAX_MEMORY,
            )
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError, MemoryError):
        return False
