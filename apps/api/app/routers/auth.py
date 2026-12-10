"""Authentication & demo session router."""

from __future__ import annotations

import uuid
from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..database import ProfileORM, UserPreferenceORM, get_db
from ..security.auth import (
    CurrentUser,
    create_access_token,
    get_current_user,
    hash_password,
    verify_password,
)

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


class SignupRequest(BaseModel):
    email: str = Field(min_length=4, max_length=255)
    password: str = Field(min_length=6, max_length=128)
    full_name: str = Field(min_length=1, max_length=200)


class LoginRequest(BaseModel):
    email: str
    password: str


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: CurrentUser


@router.post("/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(req: SignupRequest, db: Session = Depends(get_db)):
    email = req.email.strip().lower()
    if "@" not in email:
        raise HTTPException(status_code=400, detail="Valid email address is required.")
    existing = db.query(ProfileORM).filter(ProfileORM.email == email).first()
    if existing:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    uid = f"usr_{uuid.uuid4().hex[:12]}"
    prof = ProfileORM(
        id=uid,
        email=email,
        full_name=req.full_name.strip(),
        password_hash=hash_password(req.password),
    )
    db.add(prof)
    db.add(UserPreferenceORM(user_id=uid))
    db.commit()

    token = create_access_token(uid, email, prof.full_name)
    return AuthResponse(
        access_token=token,
        user=CurrentUser(user_id=uid, email=email, full_name=prof.full_name),
    )


@router.post("/login", response_model=AuthResponse)
def login(req: LoginRequest, db: Session = Depends(get_db)):
    email = req.email.strip().lower()
    prof = db.query(ProfileORM).filter(ProfileORM.email == email).first()
    if not prof or not verify_password(req.password, prof.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    token = create_access_token(prof.id, prof.email, prof.full_name)
    return AuthResponse(
        access_token=token,
        user=CurrentUser(user_id=prof.id, email=prof.email, full_name=prof.full_name),
    )


@router.post("/demo-session", response_model=AuthResponse)
def demo_session(db: Session = Depends(get_db)):
    # Issue an isolated per-visitor demo identity so personal workspace forks never collide
    uid = f"usr_visitor_{uuid.uuid4().hex[:10]}"
    email = f"{uid}@visitor.consequenceos.local"
    full_name = f"Visitor {uid[-4:].upper()}"
    prof = ProfileORM(id=uid, email=email, full_name=full_name, password_hash="")
    db.add(prof)
    db.add(UserPreferenceORM(user_id=uid))
    db.commit()
    token = create_access_token(uid, email, full_name, is_demo_guest=True)
    return AuthResponse(
        access_token=token,
        user=CurrentUser(user_id=uid, email=email, full_name=full_name, is_demo_guest=True),
    )


@router.get("/me", response_model=CurrentUser)
def me(user: CurrentUser = Depends(get_current_user)):
    return user
