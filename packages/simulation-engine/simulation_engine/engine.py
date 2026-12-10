"""Deterministic discrete-event simulation engine for ConsequenceOS."""

from __future__ import annotations

import heapq
import uuid
from copy import deepcopy
from datetime import datetime, timezone
from typing import Optional

from .graph_analyzer import EcosystemGraphAnalyzer
from .models import (
    ENGINE_VERSION,
    STATE_SEVERITY,
    DependencyEdge,
    DependencyType,
    EcosystemSnapshot,
    OperationalState,
    QueueMetricSummary,
    QueueTimePoint,
    SimulationActionType,
    SimulationCommand,
    SimulationEvent,
    SimulationResult,
    SystemEntity,
    SystemImpactSummary,
    WorkflowImpactSummary,
)

# Dependency types that synchronously or directly transmit traffic/workload surges.
WORKLOAD_PROPAGATING_TYPES: dict[DependencyType, float] = {
    DependencyType.TRAFFIC_ROUTING: 0.95,
    DependencyType.SYNCHRONOUS_API: 0.85,
    DependencyType.PAYMENT_RAIL: 0.80,
    DependencyType.AUTH_GATE: 0.70,
    DependencyType.DATA_REPLICATION: 0.65,
    DependencyType.INFRASTRUCTURE_HOST: 0.75,
    # Async & batch absorb immediate burst traffic; modeled as buffered unless queue limit exceeded.
    DependencyType.ASYNCHRONOUS_EVENT: 0.15,
    DependencyType.BATCH_SYNC: 0.05,
}

HARD_DEPENDENCY_TYPES: set[DependencyType] = {
    DependencyType.AUTH_GATE,
    DependencyType.INFRASTRUCTURE_HOST,
    DependencyType.PAYMENT_RAIL,
    DependencyType.DATA_REPLICATION,
}


def _severity_label(state: OperationalState) -> str:
    if state == OperationalState.UNAVAILABLE:
        return "critical"
    if state == OperationalState.DEGRADED:
        return "degraded"
    if state == OperationalState.WARNING:
        return "warning"
    if state in (OperationalState.RECOVERING, OperationalState.RESTORED):
        return "recovery"
    return "info"


def _evaluate_utilization_state(workload: float, max_capacity: float) -> OperationalState:
    ratio = workload / max(max_capacity, 1e-6)
    if ratio >= 1.35:
        return OperationalState.UNAVAILABLE
    if ratio >= 1.00:
        return OperationalState.DEGRADED
    if ratio >= 0.80:
        return OperationalState.WARNING
    return OperationalState.HEALTHY


class ConsequenceSimulationEngine:
    """Executes deterministic, reproducible discrete-event consequence simulations."""

    def __init__(self, snapshot: EcosystemSnapshot) -> None:
        self.base_snapshot = snapshot

    def run(
        self,
        command: SimulationCommand,
        simulation_id: Optional[str] = None,
    ) -> SimulationResult:
        sim_id = simulation_id or f"sim_{uuid.uuid4().hex[:12]}"
        snapshot = deepcopy(self.base_snapshot)
        analyzer = EcosystemGraphAnalyzer(snapshot)

        # Validate targets exist in confirmed ecosystem
        valid_targets = [tid for tid in command.target_system_ids if tid in analyzer.systems_by_id]
        if not valid_targets:
            raise ValueError(
                f"No valid confirmed target systems found in ecosystem for IDs: {command.target_system_ids}"
            )

        systems: dict[str, SystemEntity] = analyzer.systems_by_id
        current_state: dict[str, OperationalState] = {
            sid: sys_obj.operational_status for sid, sys_obj in systems.items()
        }
        initial_state: dict[str, OperationalState] = dict(current_state)
        worst_state: dict[str, OperationalState] = dict(current_state)
        current_workload: dict[str, float] = {sid: sys_obj.current_workload for sid, sys_obj in systems.items()}
        current_capacity: dict[str, float] = {sid: sys_obj.max_capacity for sid, sys_obj in systems.items()}
        peak_workload_ratio: dict[str, float] = {
            sid: round(sys_obj.current_workload / max(sys_obj.max_capacity, 1e-6), 4)
            for sid, sys_obj in systems.items()
        }
        first_impact_sec: dict[str, Optional[float]] = {sid: None for sid in systems}
        impact_causes: dict[str, list[str]] = {sid: [] for sid in systems}
        fallback_activated: set[str] = set()

        # Working mutable edges (needed for change_dependency, introduce_fallback, replace_service, phased_migration)
        outgoing: dict[str, list[DependencyEdge]] = {
            sid: list(edges) for sid, edges in analyzer.outgoing_edges.items()
        }
        incoming: dict[str, list[DependencyEdge]] = {
            sid: list(edges) for sid, edges in analyzer.incoming_edges.items()
        }

        events: list[SimulationEvent] = []
        # Priority queue items: (sim_time_sec, seq_no, kind, payload)
        pq: list[tuple[float, int, str, dict]] = []
        seq = 0

        def schedule(sim_time: float, kind: str, payload: dict) -> None:
            nonlocal seq
            seq += 1
            heapq.heappush(pq, (round(sim_time, 3), seq, kind, payload))

        # Cycle & redundant-trigger guards
        edge_state_fired: set[tuple[str, str]] = set()
        load_propagated_edges: set[str] = set()

        def record_transition(
            sim_time: float,
            sys_id: str,
            new_state: OperationalState,
            new_workload: float,
            cause_sys_id: Optional[str],
            cause_dep_id: Optional[str],
            used_fallback_id: Optional[str],
            path: list[str],
            reason: str,
        ) -> bool:
            prev = current_state[sys_id]
            wl_before = current_workload[sys_id]
            current_workload[sys_id] = round(new_workload, 2)
            ratio = round(new_workload / max(current_capacity[sys_id], 1e-6), 4)
            if ratio > peak_workload_ratio[sys_id]:
                peak_workload_ratio[sys_id] = ratio

            # Never downgrade an ongoing worse state unless explicit recovery/restoration
            is_recovery = new_state in (OperationalState.RECOVERING, OperationalState.RESTORED, OperationalState.HEALTHY)
            if not is_recovery and STATE_SEVERITY[new_state] <= STATE_SEVERITY[prev] and prev != OperationalState.HEALTHY:
                return False
            if new_state == prev and abs(new_workload - wl_before) < 1e-3:
                return False

            current_state[sys_id] = new_state
            if STATE_SEVERITY[new_state] > STATE_SEVERITY[worst_state[sys_id]]:
                worst_state[sys_id] = new_state
            if first_impact_sec[sys_id] is None and new_state not in (OperationalState.HEALTHY, OperationalState.RESTORED):
                first_impact_sec[sys_id] = round(sim_time, 2)
            impact_causes[sys_id].append(reason)

            events.append(
                SimulationEvent(
                    event_id=f"evt_{len(events) + 1:04d}",
                    sim_time_sec=round(sim_time, 2),
                    system_id=sys_id,
                    system_name=systems[sys_id].name,
                    previous_state=prev,
                    new_state=new_state,
                    workload_before=round(wl_before, 2),
                    workload_after=round(new_workload, 2),
                    cause_system_id=cause_sys_id,
                    cause_dependency_id=cause_dep_id,
                    used_fallback_id=used_fallback_id,
                    dependency_path=path,
                    reason=reason,
                    severity=_severity_label(new_state),
                )
            )
            return True

        def propagate_from_state_change(
            source_id: str,
            source_state: OperationalState,
            sim_time: float,
            path_so_far: list[str],
        ) -> None:
            for edge in outgoing.get(source_id, []):
                tgt_id = edge.target_system_id
                if tgt_id in path_so_far:
                    # Cycle detected: break infinite propagation loop deterministically
                    continue
                fire_key = (edge.id, source_state.value)
                if fire_key in edge_state_fired:
                    continue
                edge_state_fired.add(fire_key)

                delay = edge.propagation_delay_sec
                next_path = [*path_so_far, tgt_id]

                # Recovery propagation
                if source_state == OperationalState.RESTORED:
                    schedule(
                        sim_time + delay,
                        "evaluate_recovery",
                        {
                            "system_id": tgt_id,
                            "cause_system_id": source_id,
                            "cause_dependency_id": edge.id,
                            "path": next_path,
                        },
                    )
                    continue

                if source_state == OperationalState.UNAVAILABLE:
                    # Check fallback availability and capacity headroom
                    fb_id = edge.fallback_system_id
                    if fb_id and fb_id in systems and current_state.get(fb_id) in (
                        OperationalState.HEALTHY,
                        OperationalState.RESTORED,
                        OperationalState.WARNING,
                    ):
                        fb_headroom = current_capacity[fb_id] - current_workload[fb_id]
                        if fb_headroom > 0:
                            fallback_activated.add(fb_id)
                            schedule(
                                sim_time + max(2.0, delay * 0.5),
                                "fallback_failover",
                                {
                                    "system_id": tgt_id,
                                    "fallback_id": fb_id,
                                    "cause_system_id": source_id,
                                    "cause_dependency_id": edge.id,
                                    "path": next_path,
                                },
                            )
                            continue

                    if edge.required:
                        next_state = (
                            OperationalState.UNAVAILABLE
                            if (edge.strength >= 0.65 or edge.dependency_type in HARD_DEPENDENCY_TYPES)
                            else OperationalState.DEGRADED
                        )
                        reason = (
                            f"Required {edge.dependency_type.value} dependency on "
                            f"{systems[source_id].name} became unavailable (strength {edge.strength:.2f})."
                        )
                    else:
                        next_state = (
                            OperationalState.DEGRADED
                            if edge.strength >= 0.6
                            else OperationalState.WARNING
                        )
                        reason = (
                            f"Optional {edge.dependency_type.value} dependency on "
                            f"{systems[source_id].name} is unavailable; operating in reduced mode."
                        )
                    schedule(
                        sim_time + delay,
                        "state_transition",
                        {
                            "system_id": tgt_id,
                            "new_state": next_state,
                            "new_workload": current_workload[tgt_id],
                            "cause_system_id": source_id,
                            "cause_dependency_id": edge.id,
                            "path": next_path,
                            "reason": reason,
                        },
                    )

                elif source_state == OperationalState.DEGRADED:
                    fb_id = edge.fallback_system_id
                    if fb_id and fb_id in systems and current_state.get(fb_id) == OperationalState.HEALTHY:
                        fallback_activated.add(fb_id)
                        schedule(
                            sim_time + delay,
                            "fallback_failover",
                            {
                                "system_id": tgt_id,
                                "fallback_id": fb_id,
                                "cause_system_id": source_id,
                                "cause_dependency_id": edge.id,
                                "path": next_path,
                            },
                        )
                        continue
                    if edge.required:
                        next_state = (
                            OperationalState.DEGRADED
                            if edge.strength >= 0.75
                            else OperationalState.WARNING
                        )
                        reason = (
                            f"Required upstream {systems[source_id].name} degraded "
                            f"({edge.dependency_type.value}, strength {edge.strength:.2f})."
                        )
                        schedule(
                            sim_time + delay,
                            "state_transition",
                            {
                                "system_id": tgt_id,
                                "new_state": next_state,
                                "new_workload": current_workload[tgt_id],
                                "cause_system_id": source_id,
                                "cause_dependency_id": edge.id,
                                "path": next_path,
                                "reason": reason,
                            },
                        )
                    elif edge.strength >= 0.5:
                        schedule(
                            sim_time + delay,
                            "state_transition",
                            {
                                "system_id": tgt_id,
                                "new_state": OperationalState.WARNING,
                                "new_workload": current_workload[tgt_id],
                                "cause_system_id": source_id,
                                "cause_dependency_id": edge.id,
                                "path": next_path,
                                "reason": f"Optional upstream {systems[source_id].name} degraded.",
                            },
                        )

                elif source_state == OperationalState.WARNING:
                    if edge.required and edge.strength >= 0.85:
                        schedule(
                            sim_time + delay,
                            "state_transition",
                            {
                                "system_id": tgt_id,
                                "new_state": OperationalState.WARNING,
                                "new_workload": current_workload[tgt_id],
                                "cause_system_id": source_id,
                                "cause_dependency_id": edge.id,
                                "path": next_path,
                                "reason": f"Tightly coupled upstream {systems[source_id].name} entered warning state.",
                            },
                        )

        def propagate_workload_delta(
            source_id: str,
            delta_load: float,
            sim_time: float,
            path_so_far: list[str],
        ) -> None:
            if delta_load <= 0:
                return
            for edge in outgoing.get(source_id, []):
                tgt_id = edge.target_system_id
                if tgt_id in path_so_far or edge.id in load_propagated_edges:
                    continue
                type_weight = WORKLOAD_PROPAGATING_TYPES.get(edge.dependency_type, 0.2)
                if type_weight < 0.2:
                    # Asynchronous / batch dependencies absorb burst without passing synchronous overload
                    continue
                load_propagated_edges.add(edge.id)
                added_load = delta_load * edge.strength * type_weight
                # Scale relative to target's baseline proportion so small downstream services feel realistic surge
                base_src = max(systems[source_id].current_workload, 1.0)
                relative_surge_factor = added_load / base_src
                target_added = systems[tgt_id].current_workload * min(relative_surge_factor, 6.0)
                new_wl = current_workload[tgt_id] + target_added

                edge_cap_breached = edge.capacity_limit is not None and new_wl > edge.capacity_limit
                new_state = _evaluate_utilization_state(new_wl, current_capacity[tgt_id])
                if edge_cap_breached and STATE_SEVERITY[new_state] < STATE_SEVERITY[OperationalState.DEGRADED]:
                    new_state = OperationalState.DEGRADED

                reason = (
                    f"Workload surged from {current_workload[tgt_id]:.0f} to {new_wl:.0f} "
                    f"(capacity {current_capacity[tgt_id]:.0f}) via {edge.dependency_type.value} "
                    f"from {systems[source_id].name}."
                )
                if edge_cap_breached:
                    reason += f" Link capacity limit ({edge.capacity_limit:.0f}) exceeded."

                schedule(
                    sim_time + edge.propagation_delay_sec,
                    "workload_transition",
                    {
                        "system_id": tgt_id,
                        "new_state": new_state,
                        "new_workload": new_wl,
                        "delta_load": target_added,
                        "cause_system_id": source_id,
                        "cause_dependency_id": edge.id,
                        "path": [*path_so_far, tgt_id],
                        "reason": reason,
                    },
                )

        # === Initialize action at t=0 ===
        assumptions = list(command.assumptions)
        missing_info = list(command.missing_information)
        limitations = [
            "Discrete-event model uses configured propagation delays and capacity ratios; real network jitter and retry storms may vary.",
            "Estimated financial exposure is calculated only when workflows explicitly supply an hourly cost rate.",
        ]

        action = command.action_type
        queue_metrics: list[QueueMetricSummary] = []

        if action == SimulationActionType.QUEUE_RECOVERY:
            qp = command.queue_policy
            if not qp or not qp.queues:
                raise ValueError("queue_recovery requires queue_policy with at least one queue specification.")

            pause_sec = round(qp.pause_duration_min * 60.0, 2)
            horizon_min = qp.horizon_min
            assumptions.append(
                f"Policy '{qp.policy_label}' uses total shared budget {qp.total_capacity_per_min:.0f} units/min "
                f"over a {horizon_min:.0f} min horizon after a {qp.pause_duration_min:.0f} min operator pause."
            )
            if qp.policy_id == "priority_queue" and qp.priority_system_id:
                p_name = systems[qp.priority_system_id].name if qp.priority_system_id in systems else qp.priority_system_id
                assumptions.append(
                    f"Prioritizes {p_name} at {qp.priority_share * 100:.0f}% capacity for {qp.priority_duration_min:.0f} min upon resume, then returns to equal shared processing."
                )

            # 1. Operator isolates metadata cluster at t=0 and restores after pause
            for tid in valid_targets:
                record_transition(
                    sim_time=0.0,
                    sys_id=tid,
                    new_state=OperationalState.UNAVAILABLE,
                    new_workload=0.0,
                    cause_sys_id=None,
                    cause_dep_id=None,
                    used_fallback_id=None,
                    path=[tid],
                    reason=f"Operator isolated write cluster on {systems[tid].name} to preserve data integrity.",
                )
                if pause_sec > 60.0:
                    schedule(
                        max(1.0, pause_sec - 60.0),
                        "direct_state",
                        {
                            "system_id": tid,
                            "new_state": OperationalState.RECOVERING,
                            "new_workload": systems[tid].current_workload * 0.5,
                            "cause_system_id": None,
                            "path": [tid],
                            "reason": f"{systems[tid].name} recovering consistency before queue resume.",
                        },
                    )
                schedule(
                    pause_sec,
                    "direct_state",
                    {
                        "system_id": tid,
                        "new_state": OperationalState.RESTORED,
                        "new_workload": systems[tid].current_workload,
                        "cause_system_id": None,
                        "path": [tid],
                        "reason": f"{systems[tid].name} stabilized and restored; queued recovery authorized.",
                    },
                )

            # 2. Simulate deterministic 1-minute discrete queue dynamics across [0, horizon_min]
            q_states: dict[str, dict] = {}
            for qspec in qp.queues:
                if qspec.system_id not in systems:
                    continue
                q_states[qspec.system_id] = {
                    "spec": qspec,
                    "depth": float(qspec.initial_backlog),
                    "peak": float(qspec.initial_backlog),
                    "area_unit_min": 0.0,
                    "processed": 0.0,
                    "drained_min": 0.0 if qspec.initial_backlog == 0 else None,
                    "series": [],
                    "last_emitted_state": OperationalState.HEALTHY,
                }
                # Pause queues & downstream services at t=0
                record_transition(
                    sim_time=0.0,
                    sys_id=qspec.system_id,
                    new_state=OperationalState.UNAVAILABLE,
                    new_workload=qspec.initial_backlog,
                    cause_sys_id=valid_targets[0],
                    cause_dep_id=None,
                    used_fallback_id=None,
                    path=[valid_targets[0], qspec.system_id],
                    reason=f"Operator paused {systems[qspec.system_id].name} while {systems[valid_targets[0]].name} stabilizes (initial backlog {qspec.initial_backlog:,.0f}).",
                )
                q_states[qspec.system_id]["last_emitted_state"] = OperationalState.UNAVAILABLE
                if qspec.downstream_system_id and qspec.downstream_system_id in systems:
                    record_transition(
                        sim_time=0.0,
                        sys_id=qspec.downstream_system_id,
                        new_state=OperationalState.UNAVAILABLE,
                        new_workload=0.0,
                        cause_sys_id=qspec.system_id,
                        cause_dep_id=None,
                        used_fallback_id=None,
                        path=[valid_targets[0], qspec.system_id, qspec.downstream_system_id],
                        reason=f"{systems[qspec.downstream_system_id].name} paused while {systems[qspec.system_id].name} is held.",
                    )

            total_mins = int(horizon_min)
            for m in range(0, total_mins + 1):
                t_sec = float(m * 60)
                active_ids = [
                    qid
                    for qid, qs in q_states.items()
                    if qs["depth"] > 0.0 or qs["spec"].arrival_rate_per_min > 0.0
                ]

                # Compute allocated capacity per queue for minute m (work-conserving above steady-state demand)
                alloc: dict[str, float] = {qid: 0.0 for qid in q_states}
                if m >= qp.pause_duration_min and active_ids:
                    demand = {
                        qid: q_states[qid]["depth"] + q_states[qid]["spec"].arrival_rate_per_min
                        for qid in active_ids
                    }
                    backlogged_ids = [qid for qid in active_ids if q_states[qid]["depth"] > 0.0]
                    in_priority_window = (
                        qp.policy_id == "priority_queue"
                        and qp.priority_system_id in q_states
                        and m < (qp.pause_duration_min + qp.priority_duration_min)
                        and q_states[qp.priority_system_id]["depth"] > 0.0
                    )
                    if in_priority_window and len(backlogged_ids) > 1:
                        pri_id = qp.priority_system_id  # type: ignore[assignment]
                        pri_target = qp.total_capacity_per_min * qp.priority_share
                        alloc[pri_id] = min(demand[pri_id], pri_target)
                        rem_cap = qp.total_capacity_per_min - alloc[pri_id]
                        others = [qid for qid in active_ids if qid != pri_id]
                        for oq in others:
                            alloc[oq] = min(demand[oq], rem_cap / len(others))
                    else:
                        # First satisfy steady-state demand of drained queues, then split remaining budget across backlogged queues
                        remaining = qp.total_capacity_per_min
                        drained_only = [qid for qid in active_ids if q_states[qid]["depth"] <= 0.0]
                        for dqid in drained_only:
                            give = min(demand[dqid], remaining / max(1, len(active_ids)))
                            alloc[dqid] = give
                            remaining -= give
                        if backlogged_ids:
                            share = remaining / len(backlogged_ids)
                            for bqid in backlogged_ids:
                                give = min(demand[bqid], share)
                                alloc[bqid] = give
                                remaining -= give
                            # Redistribute any surplus if one backlogged queue drained mid-minute
                            if remaining > 1e-6:
                                for bqid in backlogged_ids:
                                    extra = min(demand[bqid] - alloc[bqid], remaining)
                                    if extra > 0:
                                        alloc[bqid] += extra
                                        remaining -= extra

                # Record sample points (every 10 min, pause boundary, and final minute)
                for qid, qs in q_states.items():
                    qspec = qs["spec"]
                    depth = qs["depth"]
                    if depth > qs["peak"]:
                        qs["peak"] = depth

                    # Determine queue operational state at minute m
                    if m < qp.pause_duration_min:
                        q_state = OperationalState.UNAVAILABLE
                    elif depth <= 0.0:
                        q_state = OperationalState.RESTORED
                    elif depth <= max(1.0, qs["peak"] * 0.25):
                        q_state = OperationalState.WARNING
                    else:
                        q_state = OperationalState.DEGRADED

                    if m % 10 == 0 or m == int(qp.pause_duration_min) or m == total_mins:
                        qs["series"].append(
                            QueueTimePoint(
                                t_min=float(m),
                                depth=round(depth, 1),
                                allocated_cap_per_min=round(alloc[qid], 1),
                                state=q_state,
                            )
                        )

                    # Emit state transition events when queue state changes after t=0
                    if m > 0 and q_state != qs["last_emitted_state"]:
                        qs["last_emitted_state"] = q_state
                        if q_state == OperationalState.DEGRADED:
                            msg = f"{systems[qid].name} resumed draining ({depth:,.0f} queued, budget {alloc[qid]:.0f}/min)."
                        elif q_state == OperationalState.WARNING:
                            msg = f"{systems[qid].name} backlog below 25% of peak ({depth:,.0f} remaining)."
                        elif q_state == OperationalState.RESTORED:
                            msg = f"{systems[qid].name} drained completely after {m} min."
                        else:
                            msg = f"{systems[qid].name} paused."
                        schedule(
                            t_sec,
                            "direct_state",
                            {
                                "system_id": qid,
                                "new_state": q_state,
                                "new_workload": round(depth, 1),
                                "cause_system_id": valid_targets[0],
                                "path": [valid_targets[0], qid],
                                "reason": msg,
                            },
                        )
                        if qspec.downstream_system_id and qspec.downstream_system_id in systems:
                            ds_id = qspec.downstream_system_id
                            ds_msg = (
                                f"{systems[ds_id].name} caught up with live traffic ({systems[qid].name} drained)."
                                if q_state == OperationalState.RESTORED
                                else f"{systems[ds_id].name} experiencing delayed delivery while {systems[qid].name} drains ({depth:,.0f} queued)."
                            )
                            schedule(
                                t_sec,
                                "direct_state",
                                {
                                    "system_id": ds_id,
                                    "new_state": q_state,
                                    "new_workload": round(alloc[qid], 1),
                                    "cause_system_id": qid,
                                    "path": [valid_targets[0], qid, ds_id],
                                    "reason": ds_msg,
                                },
                            )

                    # Advance queue depth to minute m+1
                    if m < total_mins:
                        qs["area_unit_min"] += depth
                        incoming_u = qspec.arrival_rate_per_min
                        processed_u = min(depth + incoming_u, alloc[qid]) if m >= qp.pause_duration_min else 0.0
                        next_depth = max(0.0, depth + incoming_u - processed_u)
                        qs["processed"] += processed_u
                        if next_depth == 0.0 and qs["drained_min"] is None and m >= qp.pause_duration_min:
                            qs["drained_min"] = float(m + 1)
                        elif next_depth > 0.0:
                            qs["drained_min"] = None
                        qs["depth"] = next_depth

            # Build QueueMetricSummary list
            for qid, qs in q_states.items():
                qspec = qs["spec"]
                drained_m = qs["drained_min"]
                drained = drained_m is not None
                total_units = max(1.0, qs["processed"] + qs["depth"])
                avg_wait = round(qs["area_unit_min"] / total_units, 1)
                max_wait = round(drained_m if drained_m is not None else horizon_min, 1)
                ds_id = qspec.downstream_system_id
                queue_metrics.append(
                    QueueMetricSummary(
                        system_id=qid,
                        system_name=systems[qid].name,
                        downstream_system_id=ds_id,
                        downstream_system_name=systems[ds_id].name if ds_id and ds_id in systems else None,
                        initial_backlog=qspec.initial_backlog,
                        arrival_rate_per_min=qspec.arrival_rate_per_min,
                        peak_backlog=round(qs["peak"], 1),
                        final_backlog=round(qs["depth"], 1),
                        drained=drained,
                        time_to_drain_sec=round(drained_m * 60.0, 1) if drained_m is not None else None,
                        time_to_drain_min=round(drained_m, 1) if drained_m is not None else None,
                        avg_wait_min=avg_wait,
                        max_wait_min=max_wait,
                        paused_until_min=qp.pause_duration_min,
                        input_provenance=qspec.input_provenance,
                        time_series=qs["series"],
                    )
                )

        elif action == SimulationActionType.REMOVE_SERVICE:
            assumptions.append("Target service is permanently decommissioned at T+0s with no automated failover unless an explicit dependency fallback is configured.")
            for tid in valid_targets:
                schedule(
                    0.0,
                    "state_transition",
                    {
                        "system_id": tid,
                        "new_state": OperationalState.UNAVAILABLE,
                        "new_workload": 0.0,
                        "cause_system_id": None,
                        "cause_dependency_id": None,
                        "path": [tid],
                        "reason": f"Simulation action: permanently removed {systems[tid].name}.",
                    },
                )

        elif action == SimulationActionType.DISABLE_SERVICE:
            rec_win = command.recovery_window_sec
            if rec_win is not None:
                assumptions.append(f"Target service disabled at T+0s and scheduled to recover after {rec_win:.0f}s.")
            else:
                assumptions.append("Target service disabled at T+0s without an automatic recovery window.")
            for tid in valid_targets:
                schedule(
                    0.0,
                    "state_transition",
                    {
                        "system_id": tid,
                        "new_state": OperationalState.UNAVAILABLE,
                        "new_workload": 0.0,
                        "cause_system_id": None,
                        "cause_dependency_id": None,
                        "path": [tid],
                        "reason": f"Simulation action: disabled {systems[tid].name}.",
                    },
                )
                if rec_win is not None and rec_win > 0:
                    schedule(
                        rec_win,
                        "state_transition",
                        {
                            "system_id": tid,
                            "new_state": OperationalState.RECOVERING,
                            "new_workload": systems[tid].current_workload * 0.5,
                            "cause_system_id": None,
                            "cause_dependency_id": None,
                            "path": [tid],
                            "reason": f"Recovery initiated for {systems[tid].name}.",
                        },
                    )
                    schedule(
                        rec_win + max(15.0, systems[tid].recovery_time_sec * 0.25),
                        "state_transition",
                        {
                            "system_id": tid,
                            "new_state": OperationalState.RESTORED,
                            "new_workload": systems[tid].current_workload,
                            "cause_system_id": None,
                            "cause_dependency_id": None,
                            "path": [tid],
                            "reason": f"{systems[tid].name} restored to operational capacity.",
                        },
                    )

        elif action == SimulationActionType.INCREASE_WORKLOAD:
            mult = command.workload_multiplier or 4.0
            assumptions.append(
                f"Traffic multiplier of {mult:.2f}x applied to target(s). Burst traffic propagates across synchronous/routing edges and is buffered by async/batch edges."
            )
            for tid in valid_targets:
                base_wl = systems[tid].current_workload
                new_wl = base_wl * mult
                delta = new_wl - base_wl
                new_state = _evaluate_utilization_state(new_wl, current_capacity[tid])
                schedule(
                    0.0,
                    "workload_transition",
                    {
                        "system_id": tid,
                        "new_state": new_state,
                        "new_workload": new_wl,
                        "delta_load": delta,
                        "cause_system_id": None,
                        "cause_dependency_id": None,
                        "path": [tid],
                        "reason": f"Workload increased {mult:.2f}x on {systems[tid].name} ({base_wl:.0f} -> {new_wl:.0f} vs capacity {current_capacity[tid]:.0f}).",
                    },
                )

        elif action == SimulationActionType.REDUCE_CAPACITY:
            factor = command.capacity_factor or 0.4
            assumptions.append(f"Target maximum capacity scaled to {factor * 100:.0f}% of baseline.")
            for tid in valid_targets:
                current_capacity[tid] = round(systems[tid].max_capacity * factor, 2)
                new_state = _evaluate_utilization_state(current_workload[tid], current_capacity[tid])
                schedule(
                    0.0,
                    "state_transition",
                    {
                        "system_id": tid,
                        "new_state": new_state,
                        "new_workload": current_workload[tid],
                        "cause_system_id": None,
                        "cause_dependency_id": None,
                        "path": [tid],
                        "reason": f"Capacity of {systems[tid].name} reduced to {current_capacity[tid]:.0f} (current load {current_workload[tid]:.0f}).",
                    },
                )

        elif action == SimulationActionType.CHANGE_DEPENDENCY:
            dep_id = command.dependency_id
            patch = command.custom_dependency_patch
            if dep_id and dep_id in analyzer.edges_by_id and patch:
                edge = analyzer.edges_by_id[dep_id]
                if patch.required is not None:
                    edge.required = patch.required
                if patch.strength is not None:
                    edge.strength = patch.strength
                if patch.propagation_delay_sec is not None:
                    edge.propagation_delay_sec = patch.propagation_delay_sec
                if patch.fallback_system_id is not None:
                    edge.fallback_system_id = patch.fallback_system_id
                assumptions.append(f"Dependency {dep_id} updated prior to evaluating target impact.")
                schedule(
                    0.0,
                    "state_transition",
                    {
                        "system_id": edge.source_system_id,
                        "new_state": OperationalState.WARNING,
                        "new_workload": current_workload[edge.source_system_id],
                        "cause_system_id": None,
                        "cause_dependency_id": dep_id,
                        "path": [edge.source_system_id],
                        "reason": f"Dependency rule change applied on {systems[edge.source_system_id].name} -> {systems[edge.target_system_id].name}.",
                    },
                )
            else:
                missing_info.append("No matching dependency_id or patch supplied; simulated target health probe.")
                for tid in valid_targets:
                    schedule(
                        0.0,
                        "state_transition",
                        {
                            "system_id": tid,
                            "new_state": OperationalState.WARNING,
                            "new_workload": current_workload[tid],
                            "cause_system_id": None,
                            "cause_dependency_id": None,
                            "path": [tid],
                            "reason": f"Dependency audit warning triggered on {systems[tid].name}.",
                        },
                    )

        elif action == SimulationActionType.INTRODUCE_FALLBACK:
            fb_id = command.fallback_system_id
            if not fb_id or fb_id not in systems:
                # Choose an available healthy system in same department or fallback pool if not provided
                missing_info.append("No explicit fallback_system_id specified; fallback benefit could not be attached to an existing node.")
            else:
                assumptions.append(f"Fallback service {systems[fb_id].name} attached to outgoing dependencies of target(s) prior to stress test.")
                for tid in valid_targets:
                    for edge in outgoing.get(tid, []):
                        edge.fallback_system_id = fb_id
            for tid in valid_targets:
                schedule(
                    0.0,
                    "state_transition",
                    {
                        "system_id": tid,
                        "new_state": OperationalState.UNAVAILABLE,
                        "new_workload": 0.0,
                        "cause_system_id": None,
                        "cause_dependency_id": None,
                        "path": [tid],
                        "reason": f"Failover test: {systems[tid].name} taken offline after configuring fallback.",
                    },
                )

        elif action == SimulationActionType.REPLACE_SERVICE:
            rep_id = command.replacement_system_id
            tid = valid_targets[0]
            if rep_id and rep_id in systems and rep_id != tid:
                assumptions.append(f"All incoming and outgoing traffic for {systems[tid].name} cut over immediately to {systems[rep_id].name}.")
                migrated_load = current_workload[tid] * 0.65
                new_rep_wl = current_workload[rep_id] + migrated_load
                rep_state = _evaluate_utilization_state(new_rep_wl, current_capacity[rep_id])
                # Rewire outgoing edges from tid -> rep_id
                for edge in list(outgoing.get(tid, [])):
                    edge.source_system_id = rep_id
                    outgoing[rep_id].append(edge)
                outgoing[tid] = []
                schedule(
                    0.0,
                    "workload_transition",
                    {
                        "system_id": rep_id,
                        "new_state": rep_state,
                        "new_workload": new_rep_wl,
                        "delta_load": migrated_load,
                        "cause_system_id": tid,
                        "cause_dependency_id": None,
                        "path": [tid, rep_id],
                        "reason": f"Immediate cutover from {systems[tid].name} added {migrated_load:.0f} load to {systems[rep_id].name}.",
                    },
                )
                schedule(
                    5.0,
                    "state_transition",
                    {
                        "system_id": tid,
                        "new_state": OperationalState.UNAVAILABLE,
                        "new_workload": 0.0,
                        "cause_system_id": rep_id,
                        "cause_dependency_id": None,
                        "path": [tid],
                        "reason": f"{systems[tid].name} decommissioned after replacement cutover.",
                    },
                )
            else:
                missing_info.append("No replacement_system_id in ecosystem; modeled as unmitigated removal.")
                schedule(
                    0.0,
                    "state_transition",
                    {
                        "system_id": tid,
                        "new_state": OperationalState.UNAVAILABLE,
                        "new_workload": 0.0,
                        "cause_system_id": None,
                        "cause_dependency_id": None,
                        "path": [tid],
                        "reason": f"{systems[tid].name} removed without active replacement.",
                    },
                )

        elif action == SimulationActionType.PHASED_MIGRATION:
            tid = valid_targets[0]
            rep_id = command.replacement_system_id
            phase_sec = command.migration_phase_sec or 45.0
            if rep_id and rep_id in systems and rep_id != tid:
                assumptions.append(
                    f"Phased migration shifts dependents from {systems[tid].name} to {systems[rep_id].name} over {phase_sec * 2:.0f}s before decommission."
                )
                schedule(
                    0.0,
                    "state_transition",
                    {
                        "system_id": rep_id,
                        "new_state": OperationalState.RECOVERING,
                        "new_workload": current_workload[rep_id],
                        "cause_system_id": tid,
                        "cause_dependency_id": None,
                        "path": [rep_id],
                        "reason": f"Phase 1: Provisioning and warming replacement {systems[rep_id].name} for migration.",
                    },
                )
                schedule(
                    phase_sec * 0.5,
                    "state_transition",
                    {
                        "system_id": rep_id,
                        "new_state": OperationalState.RESTORED,
                        "new_workload": current_workload[rep_id],
                        "cause_system_id": tid,
                        "cause_dependency_id": None,
                        "path": [rep_id],
                        "reason": f"Phase 1 complete: {systems[rep_id].name} healthy and ready for traffic.",
                    },
                )
                # Phase 2: Migrate outgoing dependents cleanly
                edges_to_migrate = list(outgoing.get(tid, []))
                migrated_load = current_workload[tid] * 0.45
                new_rep_wl = current_workload[rep_id] + migrated_load
                rep_state = _evaluate_utilization_state(new_rep_wl, current_capacity[rep_id])
                for idx_e, edge in enumerate(edges_to_migrate):
                    edge.source_system_id = rep_id
                    outgoing[rep_id].append(edge)
                outgoing[tid] = []
                schedule(
                    phase_sec,
                    "workload_transition",
                    {
                        "system_id": rep_id,
                        "new_state": rep_state if rep_state != OperationalState.HEALTHY else OperationalState.HEALTHY,
                        "new_workload": new_rep_wl,
                        "delta_load": migrated_load * 0.5,
                        "cause_system_id": tid,
                        "cause_dependency_id": None,
                        "path": [tid, rep_id],
                        "reason": f"Phase 2: Migrated {len(edges_to_migrate)} dependent connections to {systems[rep_id].name}.",
                    },
                )
                # Phase 3: Decommission original safely
                schedule(
                    phase_sec * 2.0,
                    "state_transition",
                    {
                        "system_id": tid,
                        "new_state": OperationalState.UNAVAILABLE,
                        "new_workload": 0.0,
                        "cause_system_id": rep_id,
                        "cause_dependency_id": None,
                        "path": [tid],
                        "reason": f"Phase 3: Decommissioned {systems[tid].name} after zero-orphan dependency migration.",
                    },
                )
            else:
                # Even without a separate replacement node, phased migration models graceful drain of optional edges first
                assumptions.append("No external replacement system ID provided; modeled graceful drain of optional dependencies before disabling target.")
                missing_info.append("Add a replacement system node to model full zero-downtime migration.")
                for edge in outgoing.get(tid, []):
                    if not edge.required:
                        edge.fallback_system_id = edge.fallback_system_id
                schedule(
                    phase_sec,
                    "state_transition",
                    {
                        "system_id": tid,
                        "new_state": OperationalState.DEGRADED,
                        "new_workload": current_workload[tid] * 0.3,
                        "cause_system_id": None,
                        "cause_dependency_id": None,
                        "path": [tid],
                        "reason": f"Phase 1: Draining connections on {systems[tid].name}.",
                    },
                )
                schedule(
                    phase_sec * 2.0,
                    "state_transition",
                    {
                        "system_id": tid,
                        "new_state": OperationalState.UNAVAILABLE,
                        "new_workload": 0.0,
                        "cause_system_id": None,
                        "cause_dependency_id": None,
                        "path": [tid],
                        "reason": f"Phase 2: Completed shutdown of {systems[tid].name}.",
                    },
                )

        # === Process Priority Queue ===
        max_events = 5000
        while pq and len(events) < max_events:
            sim_time, _seq, kind, payload = heapq.heappop(pq)
            sys_id = payload["system_id"]

            if kind == "direct_state":
                record_transition(
                    sim_time=sim_time,
                    sys_id=sys_id,
                    new_state=payload["new_state"],
                    new_workload=payload["new_workload"],
                    cause_sys_id=payload.get("cause_system_id"),
                    cause_dep_id=None,
                    used_fallback_id=None,
                    path=payload.get("path", [sys_id]),
                    reason=payload["reason"],
                )

            elif kind == "state_transition":
                new_state: OperationalState = payload["new_state"]
                changed = record_transition(
                    sim_time=sim_time,
                    sys_id=sys_id,
                    new_state=new_state,
                    new_workload=payload["new_workload"],
                    cause_sys_id=payload.get("cause_system_id"),
                    cause_dep_id=payload.get("cause_dependency_id"),
                    used_fallback_id=None,
                    path=payload.get("path", [sys_id]),
                    reason=payload["reason"],
                )
                if changed:
                    propagate_from_state_change(sys_id, new_state, sim_time, payload.get("path", [sys_id]))

            elif kind == "workload_transition":
                new_state = payload["new_state"]
                new_wl = payload["new_workload"]
                delta_load = payload.get("delta_load", 0.0)
                changed = record_transition(
                    sim_time=sim_time,
                    sys_id=sys_id,
                    new_state=new_state,
                    new_workload=new_wl,
                    cause_sys_id=payload.get("cause_system_id"),
                    cause_dep_id=payload.get("cause_dependency_id"),
                    used_fallback_id=None,
                    path=payload.get("path", [sys_id]),
                    reason=payload["reason"],
                )
                if changed or delta_load > 0:
                    propagate_workload_delta(sys_id, delta_load, sim_time, payload.get("path", [sys_id]))
                    if new_state in (OperationalState.DEGRADED, OperationalState.UNAVAILABLE):
                        propagate_from_state_change(sys_id, new_state, sim_time, payload.get("path", [sys_id]))

            elif kind == "fallback_failover":
                fb_id = payload["fallback_id"]
                src_id = payload["cause_system_id"]
                reason = (
                    f"Failover activated: {systems[sys_id].name} switched from {systems[src_id].name} "
                    f"to fallback {systems[fb_id].name}."
                )
                record_transition(
                    sim_time=sim_time,
                    sys_id=sys_id,
                    new_state=OperationalState.WARNING,
                    new_workload=current_workload[sys_id],
                    cause_sys_id=src_id,
                    cause_dep_id=payload.get("cause_dependency_id"),
                    used_fallback_id=fb_id,
                    path=payload.get("path", [sys_id]),
                    reason=reason,
                )

            elif kind == "evaluate_recovery":
                # Recover only if all required incoming dependencies are healthy/restored
                all_required_ok = all(
                    current_state[e.source_system_id] in (OperationalState.HEALTHY, OperationalState.RESTORED)
                    or (e.fallback_system_id and current_state.get(e.fallback_system_id) == OperationalState.HEALTHY)
                    for e in incoming.get(sys_id, [])
                    if e.required
                )
                if all_required_ok and current_state[sys_id] != OperationalState.RESTORED:
                    changed = record_transition(
                        sim_time=sim_time,
                        sys_id=sys_id,
                        new_state=OperationalState.RESTORED,
                        new_workload=systems[sys_id].current_workload,
                        cause_sys_id=payload.get("cause_system_id"),
                        cause_dep_id=payload.get("cause_dependency_id"),
                        used_fallback_id=None,
                        path=payload.get("path", [sys_id]),
                        reason=f"Upstream {systems[payload['cause_system_id']].name} restored; {systems[sys_id].name} recovered.",
                    )
                    if changed:
                        propagate_from_state_change(sys_id, OperationalState.RESTORED, sim_time, payload.get("path", [sys_id]))

        # === Summarize impacts ===
        direct_set: set[str] = set()
        for tid in valid_targets:
            for e in outgoing.get(tid, []):
                direct_set.add(e.target_system_id)

        directly_affected_ids: list[str] = []
        indirectly_affected_ids: list[str] = []
        unavailable_ids: list[str] = []
        degraded_ids: list[str] = []
        warning_ids: list[str] = []
        system_impacts: list[SystemImpactSummary] = []

        target_set = set(valid_targets)
        for sid, sys_obj in systems.items():
            ws = worst_state[sid]
            fs = current_state[sid]
            affected = ws not in (OperationalState.HEALTHY, OperationalState.RESTORED)
            if sid in target_set:
                scope = "target"
            elif sid in direct_set and affected:
                scope = "direct"
                directly_affected_ids.append(sid)
            elif affected:
                scope = "indirect"
                indirectly_affected_ids.append(sid)
            else:
                scope = "unaffected"

            if fs == OperationalState.UNAVAILABLE:
                unavailable_ids.append(sid)
            elif fs == OperationalState.DEGRADED:
                degraded_ids.append(sid)
            elif fs == OperationalState.WARNING:
                warning_ids.append(sid)

            paths = (
                [[sid]]
                if sid in target_set
                else analyzer.find_dependency_paths(valid_targets, sid)
            )
            explanation = (
                impact_causes[sid][-1]
                if impact_causes[sid]
                else f"{sys_obj.name} remained {fs.value} with no propagated disruption."
            )
            system_impacts.append(
                SystemImpactSummary(
                    system_id=sid,
                    system_name=sys_obj.name,
                    department_id=sys_obj.department_id,
                    impact_scope=scope,
                    initial_state=initial_state[sid],
                    worst_state=ws,
                    final_state=fs,
                    first_impact_sec=first_impact_sec[sid],
                    peak_workload_ratio=peak_workload_ratio[sid],
                    dependency_paths=paths,
                    explanation=explanation,
                )
            )

        # === Workflow impact over time ===
        total_duration = max((e.sim_time_sec for e in events), default=0.0)
        has_recovery = action == SimulationActionType.QUEUE_RECOVERY or any(
            e.new_state in (OperationalState.RESTORED, OperationalState.HEALTHY) for e in events
        )
        if action == SimulationActionType.QUEUE_RECOVERY and command.queue_policy:
            eval_horizon_sec = command.queue_policy.horizon_min * 60.0
        elif has_recovery:
            eval_horizon_sec = max(total_duration, 60.0)
        else:
            eval_horizon_sec = max(3600.0, total_duration)

        sorted_events = sorted(events, key=lambda e: e.sim_time_sec)
        affected_workflows: list[WorkflowImpactSummary] = []
        total_modeled_exposure = 0.0
        workflows_with_cost = 0

        for wf in snapshot.workflows:
            # Replay step system states over [0, eval_horizon_sec]
            step_states: dict[str, OperationalState] = {
                sid: initial_state.get(sid, OperationalState.HEALTHY) for sid in wf.step_system_ids
            }

            def _wf_state_from_steps(st_map: dict[str, OperationalState]) -> str:
                if any(st == OperationalState.UNAVAILABLE for st in st_map.values()):
                    return "disrupted"
                if any(
                    st in (OperationalState.DEGRADED, OperationalState.WARNING, OperationalState.RECOVERING)
                    for st in st_map.values()
                ):
                    return "degraded"
                return "operational"

            curr_wf_status = _wf_state_from_steps(step_states)
            peak_wf_status = curr_wf_status
            first_imp: Optional[float] = 0.0 if curr_wf_status != "operational" else None
            recovered_at: Optional[float] = None
            disruption_sec = 0.0
            degraded_sec = 0.0
            cursor_t = 0.0

            relevant_events = [e for e in sorted_events if e.system_id in step_states]
            for evt in relevant_events:
                dt = max(0.0, evt.sim_time_sec - cursor_t)
                if curr_wf_status == "disrupted":
                    disruption_sec += dt
                elif curr_wf_status == "degraded":
                    degraded_sec += dt
                cursor_t = evt.sim_time_sec
                step_states[evt.system_id] = evt.new_state
                next_wf_status = _wf_state_from_steps(step_states)
                if next_wf_status != "operational" and first_imp is None:
                    first_imp = evt.sim_time_sec
                if next_wf_status == "disrupted" or (next_wf_status == "degraded" and peak_wf_status == "operational"):
                    peak_wf_status = next_wf_status
                if curr_wf_status != "operational" and next_wf_status == "operational":
                    recovered_at = evt.sim_time_sec
                elif next_wf_status != "operational":
                    recovered_at = None
                curr_wf_status = next_wf_status

            tail_dt = max(0.0, eval_horizon_sec - cursor_t)
            if curr_wf_status == "disrupted":
                disruption_sec += tail_dt
            elif curr_wf_status == "degraded":
                degraded_sec += tail_dt

            blocked = [sid for sid in wf.step_system_ids if current_state.get(sid) == OperationalState.UNAVAILABLE]
            degraded_steps = [
                sid
                for sid in wf.step_system_ids
                if current_state.get(sid) in (OperationalState.DEGRADED, OperationalState.WARNING, OperationalState.RECOVERING)
            ]

            if wf.revenue_impact_per_hour > 0:
                workflows_with_cost += 1
                exposure_val = round(
                    wf.revenue_impact_per_hour * (disruption_sec / 3600.0)
                    + wf.revenue_impact_per_hour * 0.35 * (degraded_sec / 3600.0),
                    2,
                )
                hourly_rate = wf.revenue_impact_per_hour if curr_wf_status == "disrupted" else (
                    round(wf.revenue_impact_per_hour * 0.35, 2) if curr_wf_status == "degraded" else 0.0
                )
                formula = (
                    f"${wf.revenue_impact_per_hour:,.2f}/hr * ({disruption_sec:.0f}s disrupted / 3600) + "
                    f"0.35 * ${wf.revenue_impact_per_hour:,.2f}/hr * ({degraded_sec:.0f}s degraded / 3600)"
                )
                total_modeled_exposure += exposure_val
            else:
                exposure_val = None
                hourly_rate = 0.0
                formula = "Unavailable: no hourly financial cost rate configured for this workflow."

            affected_workflows.append(
                WorkflowImpactSummary(
                    workflow_id=wf.id,
                    workflow_name=wf.name,
                    criticality=wf.criticality,
                    status=curr_wf_status,
                    peak_status=peak_wf_status,
                    final_status=curr_wf_status,
                    first_impact_sec=round(first_imp, 2) if first_imp is not None else None,
                    recovered_at_sec=round(recovered_at, 2) if recovered_at is not None else None,
                    disruption_duration_sec=round(disruption_sec, 2),
                    degraded_duration_sec=round(degraded_sec, 2),
                    blocked_by_system_ids=blocked,
                    degraded_by_system_ids=degraded_steps,
                    estimated_hourly_exposure=round(hourly_rate, 2),
                    modeled_exposure=exposure_val,
                    exposure_formula=formula,
                )
            )

        if workflows_with_cost > 0:
            estimated_cost: Optional[float] = round(total_modeled_exposure, 2)
            cost_basis = (
                f"Time-integrated exposure over {eval_horizon_sec:.0f}s horizon across {workflows_with_cost} workflow(s) "
                f"with configured hourly cost rate: sum(rate * (disrupted_sec/3600) + 0.35 * rate * (degraded_sec/3600))."
            )
        else:
            estimated_cost = None
            cost_basis = "Financial exposure unavailable: no workflows supply an hourly cost rate."
            missing_info.append("Financial exposure omitted because no hourly cost rate is published or configured.")

        return SimulationResult(
            simulation_id=sim_id,
            organization_id=snapshot.organization_id,
            engine_version=ENGINE_VERSION,
            model_version=snapshot.model_version,
            command=command,
            total_duration_sec=round(total_duration, 2),
            evaluation_horizon_sec=round(eval_horizon_sec, 2),
            directly_affected_ids=sorted(directly_affected_ids),
            indirectly_affected_ids=sorted(indirectly_affected_ids),
            unavailable_system_ids=sorted(unavailable_ids),
            degraded_system_ids=sorted(degraded_ids),
            warning_system_ids=sorted(warning_ids),
            fallback_activated_ids=sorted(fallback_activated),
            affected_workflows=affected_workflows,
            system_impacts=system_impacts,
            queue_metrics=queue_metrics,
            events=events,
            estimated_downtime_cost=estimated_cost,
            cost_estimation_basis=cost_basis,
            assumptions=assumptions,
            missing_information=missing_info,
            model_limitations=limitations,
            created_at=datetime.now(timezone.utc).isoformat(),
        )
