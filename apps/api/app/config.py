"""Backend environment & security configuration."""

from __future__ import annotations

import os
from pathlib import Path
from pydantic import BaseModel


class Settings(BaseModel):
    env: str = os.getenv("CONSEQUENCEOS_ENV", "development")
    demo_mode: bool = os.getenv("CONSEQUENCEOS_DEMO_MODE", "true").lower() == "true"
    cors_origins: list[str] = [
        o.strip()
        for o in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
        if o.strip()
    ]
    database_url: str = os.getenv(
        "DATABASE_URL",
        f"sqlite:///{Path(__file__).resolve().parents[1] / 'consequenceos.db'}",
    )
    jwt_secret: str = os.getenv("JWT_SECRET", "consequenceos-dev-local-jwt-secret-key-2026")
    supabase_jwt_secret: str = os.getenv("SUPABASE_JWT_SECRET", "")
    ai_provider: str = os.getenv("AI_PROVIDER", "deterministic")
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    max_import_bytes: int = int(os.getenv("MAX_IMPORT_BYTES", str(2 * 1024 * 1024)))
    rate_limit_per_min: int = int(os.getenv("RATE_LIMIT_REQUESTS_PER_MINUTE", "240"))


settings = Settings()
