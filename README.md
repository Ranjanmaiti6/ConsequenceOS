# ConsequenceOS

**Simulate Decisions. Visualize Consequences. Act Smarter.**

ConsequenceOS is a multi-tenant intelligent decision simulation and 3D digital twin platform built for **REFRACT 1.0 (Open Innovation)**. It transforms an organization's interconnected applications, APIs, databases, authentication gates, infrastructure, and business workflows into an interactive 3D city driven by a deterministic discrete-event graph simulation engine.

## Repository Structure

```
ConsequenceOS/
  apps/
    web/                 # Next.js 16 App Router + React Three Fiber 3D Digital Twin
    api/                 # FastAPI + SQLAlchemy + SSE streaming + Multi-tenant Auth
  packages/
    simulation-engine/   # Pure Python NetworkX + heapq discrete-event engine
    city-layout/         # Deterministic procedural 3D city & road router (TS)
    shared-contracts/    # Zod schemas & domain constants
    demo-data/           # Synthetic NovaCommerce (16 systems) & AeroGrid (8 systems)
    ui/                  # Midnight Navy & Graphite design system components
  supabase/
    migrations/          # Normalized PostgreSQL schema + Row Level Security (RLS)
    seed/                # Synthetic demo seed SQL
  infrastructure/        # Dockerfiles for web & api
  docs/                  # Architecture, engine, API, roadmap & demo walkthrough
```

## Quick Local Development (No Paid API Keys Required)

ConsequenceOS runs out-of-the-box with local SQLite persistence, JWT session auth, and a deterministic NLP command parser fallback—no external API keys or Docker required.

### 1. Start the FastAPI Backend (Port 8000)

```bash
python3 -m venv apps/api/.venv
apps/api/.venv/bin/pip install -r apps/api/requirements.txt
cd apps/api && .venv/bin/uvicorn app.main:app --reload --port 8000
```

### 2. Start the Next.js Frontend (Port 3000)

```bash
npm install
npm run dev:web
```

Open **http://localhost:3000** in your browser.

### 3. Run Automated Tests

```bash
# Python Simulation Engine + FastAPI Multi-Tenant & E2E Tests
apps/api/.venv/bin/pytest packages/simulation-engine/tests apps/api/tests -v

# Frontend Typecheck, Vitest Unit Tests & Production Build
npm run typecheck
npm run test:web
npm run build:web
```

## Docker Compose & Cloud Deployment

- Copy `.env.example` to `.env` and populate `DATABASE_URL`, `SUPABASE_JWT_SECRET`, or optional `GEMINI_API_KEY`.
- Run `docker compose up --build` for containerized deployment.
- Frontend (`apps/web`) is compatible with Vercel; backend (`apps/api`) deploys cleanly via `infrastructure/Dockerfile.api`.
- Apply `supabase/migrations/001_initial_schema.sql` and `supabase/seed/seed.sql` when connecting to Supabase PostgreSQL.

## Documentation

- [Architecture Overview](docs/architecture.md)
- [Simulation Engine Specification](docs/simulation-engine.md)
- [API Reference](docs/api.md)
- [Hackathon Demonstration Walkthrough](docs/demo-walkthrough.md)
- [Development Roadmap & Status](docs/roadmap.md)
