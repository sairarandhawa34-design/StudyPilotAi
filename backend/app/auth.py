import base64
import hashlib
import hmac
import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db
from .models import AuditLog, RevokedToken, User


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1, dklen=64)
    return f"{salt}:{derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    parts = stored_hash.split(":")
    if len(parts) != 2:
        return False
    salt, key_hex = parts
    try:
        derived = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1, dklen=64)
        key_bytes = bytes.fromhex(key_hex)
    except ValueError:
        return False
    return hmac.compare_digest(derived, key_bytes)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(raw: str) -> bytes:
    padding = "=" * (-len(raw) % 4)
    return base64.urlsafe_b64decode(raw + padding)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def sign_auth_token(uid: int, email: str, role: str, tv: int = 1) -> str:
    exp_ms = int((datetime.now(timezone.utc) + timedelta(days=7)).timestamp() * 1000)
    payload = {"uid": uid, "email": email, "role": role, "tv": tv, "exp": exp_ms}
    encoded = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(settings.SESSION_SECRET.encode("utf-8"), encoded.encode("utf-8"), hashlib.sha256).digest()
    return f"{encoded}.{_b64url_encode(sig)}"


def verify_auth_token(token: str, db: Session) -> dict[str, Any] | None:
    try:
        parts = token.split(".")
        if len(parts) != 2:
            return None
        encoded, sig = parts
        expected_sig = _b64url_encode(
            hmac.new(settings.SESSION_SECRET.encode("utf-8"), encoded.encode("utf-8"), hashlib.sha256).digest()
        )
        if not hmac.compare_digest(sig, expected_sig):
            return None
        decoded = json.loads(_b64url_decode(encoded).decode("utf-8"))
        exp_ms = decoded.get("exp")
        if not exp_ms or exp_ms < int(datetime.now(timezone.utc).timestamp() * 1000):
            return None

        revoked = db.scalar(select(RevokedToken.token_hash).where(RevokedToken.token_hash == hash_token(token)))
        if revoked:
            return None
        return decoded
    except Exception:
        return None


def revoke_auth_token(token: str, user_id: int | None, exp_ms: int, db: Session) -> None:
    expires_at = datetime.fromtimestamp(exp_ms / 1000, tz=timezone.utc)
    existing = db.get(RevokedToken, hash_token(token))
    if not existing:
        db.add(RevokedToken(token_hash=hash_token(token), user_id=user_id, expires_at=expires_at))
    db.execute(delete(RevokedToken).where(RevokedToken.expires_at < datetime.now(timezone.utc)))
    db.commit()


def get_current_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please sign in.",
        )
    token = authorization[7:].strip()
    payload = verify_auth_token(token, db)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired, revoked, or invalid. Please sign in again.",
        )
    user = db.get(User, int(payload["uid"]))
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is inactive or unavailable.",
        )
    if int(payload.get("tv", 1)) != user.token_version:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session invalidated due to a password change. Please sign in again.",
        )
    return user


def require_role(*allowed_roles: str) -> Callable[[User], User]:
    def dependency(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions for this action.",
            )
        return user

    return dependency


def log_audit(
    db: Session,
    user_id: int | None,
    action: str,
    resource_type: str,
    resource_id: str = "",
    metadata: dict[str, Any] | None = None,
) -> None:
    db.add(
        AuditLog(
            user_id=user_id,
            action=action,
            resource_type=resource_type,
            resource_id=resource_id,
            metadata_json=metadata or {},
        )
    )
    db.commit()
