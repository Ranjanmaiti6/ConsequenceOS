# ConsequenceOS Simulation Engine Specification

**Engine Version:** `1.0.0`

## Directed Graph Semantics

- Edges are explicitly directed: `source_system_id -> target_system_id` (`A -> B`) means **B depends on A**.
- Consequences propagate along outgoing edges from `A` to `B`.
- Unconfirmed (`confirmed=false`) AI-inferred dependencies are excluded from active simulation runs until confirmed by a user.

## Supported Simulation Actions

1. `disable_service` — Marks target(s) `unavailable` at `T+0s`, optionally scheduling `recovering` -> `restored` at `recovery_window_sec`.
2. `remove_service` — Permanent decommissioning (`unavailable` without auto-recovery).
3. `increase_workload` — Scales target workload by `workload_multiplier` and propagates proportional load across synchronous/routing edges (`traffic_routing`, `synchronous_api`, `payment_rail`, `auth_gate`, `data_replication`, `infrastructure_host`). Asynchronous and batch edges absorb burst traffic.
4. `reduce_capacity` — Scales target `max_capacity` by `capacity_factor` and re-evaluates utilization thresholds (`>=0.80` warning, `>=1.00` degraded, `>=1.35` unavailable).
5. `change_dependency` — Applies a dependency rule patch (e.g., required -> optional) before evaluating downstream impact.
6. `replace_service` — Cuts over outgoing dependents to `replacement_system_id` at `T+0s` and evaluates target replacement capacity.
7. `introduce_fallback` — Attaches `fallback_system_id` to outgoing edges before simulating target outage, verifying failover mitigation.
8. `phased_migration` — Warms replacement, migrates dependent connections in a scheduled wave, and decommissions the original service last.

## Cycle Safety & Determinism

- Uses NetworkX for SCC detection (`strongly_connected_components`) and bounded simple-path reconstruction.
- Uses a `heapq` discrete-event priority queue ordered by `(sim_time_sec, seq_id)`.
- Prevents infinite loops on cyclic graphs via path membership checks and `(edge_id, source_state)` firing guards.
