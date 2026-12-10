# AGENTS.md — ConsequenceOS Engineering Rules

This document defines the permanent architectural, security, quality, and verification rules for **ConsequenceOS**.

## 1. Core Architectural Principles

1. **Simulation-First Truth**: The computational dependency graph and deterministic simulation engine are the single source of truth. The 3D city is strictly a reactive visual projection of actual ecosystem data and simulation events.
2. **Strict Separation of Concerns**:
   - `packages/simulation-engine`: Pure Python graph & discrete-event simulation engine. Zero dependencies on FastAPI, SQL, HTTP, or Three.js.
   - `packages/city-layout`: Deterministic procedural 3D city layout engine (TypeScript & shared contracts). Maps ecosystem entities & dependencies to 3D coordinates, districts, buildings, and roads.
   - `packages/shared-contracts`: Shared schemas/types/constants aligned between frontend TypeScript (`zod`) and backend Python (`pydantic`).
   - `packages/demo-data`: Clearly labeled synthetic demonstration organizations (`NovaCommerce` and `AeroGrid Logistics`) and scenarios.
   - `apps/api`: FastAPI REST + SSE backend, organization isolation, persistence, import validation, AI interpreter adapter, report generator.
   - `apps/web`: Next.js App Router frontend, Three.js/R3F 3D city, Consequence Time Machine, Parallel Futures, Live Reporting.
3. **Zero Fabrication**:
   - Never hardcode simulation outcomes, impact percentages, or fake metrics.
   - Never pre-script 3D city animations for demo scenarios; animations must consume real simulation events.
   - Never allow AI/LLM outputs to fabricate simulation results or mutate the baseline ecosystem without explicit user confirmation.
   - Distinguish `user_provided`, `imported`, `synthetic_demo`, and `ai_inferred` data provenance everywhere.

## 2. Security & Multi-Tenancy Rules

1. **Tenant Isolation**: Every organization resource (`departments`, `systems`, `dependencies`, `workflows`, `simulations`, `reports`, `city_layouts`) MUST enforce `organization_id` membership checks on the backend AND Supabase PostgreSQL RLS policies.
2. **Secret Hygiene**: Never expose `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, or JWT signing secrets to the client bundle (`NEXT_PUBLIC_*`).
3. **Untrusted Inputs**: Treat all CSV/JSON imports and AI-generated commands as untrusted. Enforce file size limits, row limits, strict Pydantic/Zod schema validation, and human confirmation before applying AI-inferred mutations.
4. **No Arbitrary Execution**: Imported files and AI outputs must never execute shell commands, SQL, or eval expressions.

## 3. Coding & Design Standards

1. **TypeScript**: `strict: true`, no `any` in domain/simulation contracts, Zod validation on API boundaries.
2. **Python**: Type annotations on all functions, Pydantic v2 models, pure deterministic functions in `simulation-engine`.
3. **Visual Design System**:
   - Deep Midnight Navy (`#060913`, `#0B1120`) backgrounds, Graphite (`#111827`, `#161E31`) surfaces.
   - Semantic status palette: Healthy Emerald (`#10B981`), Warning Amber (`#F59E0B`), Degraded Orange (`#F97316`), Critical Crimson (`#EF4444`), Recovering Cyan (`#06B6D4`), Accent Violet (`#8B5CF6`).
   - Every view must support loading, empty, error, and success states.
   - WebGL 3D city must include low/medium/high quality presets, reduced-motion support, offscreen pause, and a 2D dependency graph fallback.

## 4. Verification & Honesty Policy

1. Run unit, integration, and browser E2E tests after changes before claiming success.
2. Never claim tests pass unless executed after the latest edit.
3. Explicitly document any remaining limitations or unimplemented external integrations.
