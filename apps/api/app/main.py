"""ConsequenceOS FastAPI Application Entrypoint."""

from __future__ import annotations

import sys
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

# Ensure workspace Python packages are importable even without editable install
_ROOT = Path(__file__).resolve().parents[3]
for _pkg in ("packages/simulation-engine", "packages/demo-data"):
    _p = str(_ROOT / _pkg)
    if _p not in sys.path:
        sys.path.insert(0, _p)

from .config import settings
from .database import Base, SessionLocal, engine
from .repositories.ecosystem_repo import seed_demo_organizations
from .routers import auth, ecosystem, organizations, reports, simulations
from .security.auth import rate_limiter


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_organizations(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="ConsequenceOS API",
    version="1.0.0",
    description="Intelligent Decision Simulation and 3D Digital Twin Platform API",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    rate_limiter.check(request)
    return await call_next(request)


@app.get("/health")
def health():
    from sqlalchemy import text
    db_connected = False
    try:
        db = SessionLocal()
        db.execute(text("SELECT 1"))
        db_connected = True
        db.close()
    except Exception:
        db_connected = False

    db_scheme = "postgresql" if settings.database_url.startswith("postgres") else "sqlite"
    ai_active = "gemini" if (settings.ai_provider == "gemini" and settings.gemini_api_key) else "deterministic"
    return {
        "status": "ok" if db_connected else "degraded",
        "service": "consequenceos-api",
        "env": settings.env,
        "database_backend": db_scheme,
        "database_connected": db_connected,
        "migrations_path": "supabase/migrations/001_initial_schema.sql",
        "ai_provider": ai_active,
        "gemini_configured": bool(settings.gemini_api_key),
        "auth_mode": "supabase_jwt" if settings.supabase_jwt_secret else "local_jwt",
    }


app.include_router(auth.router)
app.include_router(organizations.router)
app.include_router(ecosystem.router)
app.include_router(simulations.router)
app.include_router(reports.router)
