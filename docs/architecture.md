# ConsequenceOS Architecture

## Architectural Boundaries

1. **Pure Computational Engine (`packages/simulation-engine`)**:
   - Independent of HTTP, SQL, Three.js, and AI providers.
   - Takes an immutable `EcosystemSnapshot` and a `SimulationCommand` and returns a deterministic `SimulationResult`.
2. **Deterministic Procedural City (`packages/city-layout`)**:
   - Maps `Department` entities to spatial districts and `SystemEntity` nodes to collision-free 3D building coordinates.
   - Maps `DependencyEdge` links to elevated corridor road polylines weighted by `strength` and `required` status.
3. **Interactive 3D Renderer (`apps/web/features/city`)**:
   - React Three Fiber + Three.js procedural buildings differentiated by `SystemCategory`.
   - Consumes live `SimulationEvent[]` at the active `simTimeSec` cursor from the Consequence Time Machine.
   - Includes a 2D SVG fallback when WebGL is disabled or toggled off.
4. **Multi-Tenant Backend (`apps/api`)**:
   - Enforces organization isolation via `require_org_access` and Supabase PostgreSQL RLS (`001_initial_schema.sql`).
   - Snapshots ecosystem models (`ecosystem_versions`) on every mutation so historical simulations and reports remain 100% reproducible.
5. **Provider-Independent AI Interpreter (`apps/api/app/services/ai_interpreter.py`)**:
   - Supports Gemini structured JSON output when `AI_PROVIDER=gemini` and `GEMINI_API_KEY` are configured, with automatic fallback to a deterministic entity-matching command parser.
   - Always validates IDs against the organization's confirmed ecosystem and requires user confirmation before execution.
