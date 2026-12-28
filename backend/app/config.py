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

REGISTER_INVITE_CODE = os.getenv("REGISTER_INVITE_CODE", "").strip()
if os.getenv("REGISTER_INVITE_CODE") and not REGISTER_INVITE_CODE:
    raise RuntimeError("REGISTER_INVITE_CODE cannot contain only whitespace")
if len(REGISTER_INVITE_CODE) > 128:
    raise RuntimeError("REGISTER_INVITE_CODE must contain at most 128 characters")
MAX_RESEARCHER_ACCOUNTS = int(os.getenv("MAX_RESEARCHER_ACCOUNTS", "200"))
if MAX_RESEARCHER_ACCOUNTS < 1:
    raise RuntimeError("MAX_RESEARCHER_ACCOUNTS must be positive")
