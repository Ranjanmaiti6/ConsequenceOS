# ConsequenceOS API Reference

Base URL: `http://localhost:8000`

## Health & Auth
- `GET /health` — Service & active AI provider status
- `POST /api/v1/auth/signup` — Create user account and issue Bearer JWT
- `POST /api/v1/auth/login` — Authenticate and issue Bearer JWT
- `POST /api/v1/auth/demo-session` — Issue local demo session token
- `GET /api/v1/auth/me` — Current authenticated user

## Organizations & Multi-Tenancy
- `GET /api/v1/orgs` — List accessible organizations (user-owned + synthetic demo orgs)
- `POST /api/v1/orgs` — Create isolated organization
- `GET /api/v1/orgs/{org_id}` — Organization details
- `DELETE /api/v1/orgs/{org_id}` — Delete non-demo organization
- `GET /api/v1/orgs/{org_id}/audit-logs` — Organization audit trail

## Ecosystem Management
- `GET /api/v1/orgs/{org_id}/ecosystem` — Snapshot + departments, systems, dependencies, workflows, demo scenarios
- `POST /api/v1/orgs/{org_id}/departments` — Create district
- `POST /api/v1/orgs/{org_id}/systems` — Add system
- `PATCH /api/v1/orgs/{org_id}/systems/{system_id}` — Update system
- `DELETE /api/v1/orgs/{org_id}/systems/{system_id}` — Remove system
- `POST /api/v1/orgs/{org_id}/dependencies` — Create directed dependency
- `POST /api/v1/orgs/{org_id}/dependencies/{dep_id}/confirm` — Confirm AI-inferred dependency
- `DELETE /api/v1/orgs/{org_id}/dependencies/{dep_id}` — Delete dependency
- `POST /api/v1/orgs/{org_id}/workflows` — Add business workflow
- `POST /api/v1/orgs/{org_id}/import/preview` — Dry-run CSV/JSON validation & duplicate check
- `POST /api/v1/orgs/{org_id}/import/commit` — Commit validated import

## Simulations & Parallel Futures
- `POST /api/v1/orgs/{org_id}/simulations/interpret` — Parse natural language into validated `SimulationCommand`
- `POST /api/v1/orgs/{org_id}/simulations/run` — Execute simulation + generate validated alternative strategies
- `POST /api/v1/orgs/{org_id}/simulations/stream` — SSE stream of timestamped state transitions
- `GET /api/v1/orgs/{org_id}/simulations` — List simulation history
- `GET /api/v1/orgs/{org_id}/simulations/{sim_id}` — Get immutable simulation snapshot & result
- `POST /api/v1/orgs/{org_id}/compare` — Run Parallel Futures A/B comparison

## Reports & Exports
- `POST /api/v1/orgs/{org_id}/reports` — Create snapshot-backed report from simulation
- `GET /api/v1/orgs/{org_id}/reports` — List organization reports
- `GET /api/v1/orgs/{org_id}/reports/{report_id}` — Full interactive report payload
- `GET /api/v1/orgs/{org_id}/reports/{report_id}/export?format=json|csv|pdf` — Download JSON, CSV, or static PDF export
