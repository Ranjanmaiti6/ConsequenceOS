"""Authentication, JWT validation, multi-tenant authorization, and rate limiting."""

from __future__ import annotations

import hashlib
import hmac
import os
import time
import uuid
from collections import defaultdict, deque
from typing import Optional

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..config import settings
from ..database import OrganizationMemberORM, OrganizationORM, ProfileORM, get_db

bearer_scheme = HTTPBearer(auto_error=False)


class CurrentUser(BaseModel):
    user_id: str
    email: str
    full_name: str
    is_demo_guest: bool = False


def hash_password(password: str) -> str:
    salt = os.urandom(16).hex()
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1)
    return f"{salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt, hex_digest = stored_hash.split("$", 1)
        dk = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1)
        return hmac.compare_digest(dk.hex(), hex_digest)
    except Exception:
        return False


def create_access_token(user_id: str, email: str, full_name: str, is_demo_guest: bool = False) -> str:
    now = int(time.time())
    payload = {
        "sub": user_id,
        "email": email,
        "full_name": full_name,
        "is_demo_guest": is_demo_guest,
        "iat": now,
        "exp": now + 60 * 60 * 24 * 7,
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_token(token: str) -> dict:
    # Try local JWT secret first, then Supabase JWT secret if configured
    secrets_to_try = [settings.jwt_secret]
    if settings.supabase_jwt_secret:
        secrets_to_try.append(settings.supabase_jwt_secret)

    last_err: Exception | None = None
    for secret in secrets_to_try:
        try:
            return jwt.decode(
                token,
                secret,
                algorithms=["HS256"],
                options={"verify_aud": False},
            )
        except Exception as exc:
            last_err = exc
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=f"Invalid or expired authentication token: {last_err}",
    )


def get_optional_user(
    creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> Optional[CurrentUser]:
    if not creds or not creds.credentials:
        return None
    payload = decode_token(creds.credentials)
    return CurrentUser(
        user_id=str(payload["sub"]),
        email=str(payload.get("email", "")),
        full_name=str(payload.get("full_name", payload.get("email", "User"))),
        is_demo_guest=bool(payload.get("is_demo_guest", False)),
    )


def get_current_user(user: Optional[CurrentUser] = Depends(get_optional_user)) -> CurrentUser:
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Sign in or start a demo session.",
        )
    return user


def require_org_access(
    org_id: str,
    db: Session = Depends(get_db),
    user: Optional[CurrentUser] = Depends(get_optional_user),
    write: bool = False,
    require_authenticated: bool = False,
) -> tuple[OrganizationORM, Optional[CurrentUser]]:
    org = db.query(OrganizationORM).filter(OrganizationORM.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail=f"Organization '{org_id}' not found.")

    if org.is_demo and settings.demo_mode:
        if write:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Canonical demonstration ecosystems are read-only. Create a personal workspace copy to edit.",
            )
        if require_authenticated and user is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required for private exports.",
            )
        return org, user

    if user is None:
        raise HTTPException(status_code=401, detail="Authentication required to access this organization.")

    member = (
        db.query(OrganizationMemberORM)
        .filter(
            OrganizationMemberORM.organization_id == org_id,
            OrganizationMemberORM.user_id == user.user_id,
        )
        .first()
    )
    if not member:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: you are not a member of this organization.",
        )
    if write and member.role == "viewer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Read-only viewer role cannot mutate this organization.",
        )
    return org, user


def ensure_profile(db: Session, user_id: str, email: str, full_name: str, password: str | None = None) -> ProfileORM:
    prof = db.query(ProfileORM).filter(ProfileORM.id == user_id).first()
    if prof:
        return prof
    prof = ProfileORM(
        id=user_id,
        email=email,
        full_name=full_name,
        password_hash=hash_password(password) if password else "",
    )
    db.add(prof)
    db.flush()
    return prof


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


class RateLimiter:
    """In-memory sliding window rate limiter per client IP."""

    def __init__(self, max_per_minute: int) -> None:
        self.max_per_minute = max_per_minute
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, request: Request) -> None:
        if settings.env == "test":
            return
        ip = request.client.host if request.client else "unknown"
        now = time.time()
        window = self._hits[ip]
        while window and now - window[0] > 60.0:
            window.popleft()
        if len(window) >= self.max_per_minute:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded. Please wait briefly before retrying.",
            )
        window.append(now)


rate_limiter = RateLimiter(settings.rate_limit_per_min)
