import os


def _required_secret(name: str, minimum_length: int = 1) -> str:
    value = os.getenv(name, "").strip()
    if len(value.encode("utf-8")) < minimum_length:
        raise RuntimeError(f"{name} must be set and contain at least {minimum_length} bytes")
    return value


DATABASE_URL = _required_secret("DATABASE_URL")
SESSION_SECRET = _required_secret("SESSION_SECRET", minimum_length=32)
SESSION_SECURE = os.getenv("SESSION_SECURE", "false").lower() == "true"
SESSION_MAX_AGE_SECONDS = int(os.getenv("SESSION_MAX_AGE_SECONDS", "28800"))
