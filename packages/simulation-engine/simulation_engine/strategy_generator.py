"""Explainable Alternative Strategy Generator — validates every proposal via the engine."""

from __future__ import annotations

from pydantic import BaseModel

from .engine import ConsequenceSimulationEngine
from .models import (
    EcosystemSnapshot,
    SimulationActionType,
    SimulationCommand,
    SimulationResult,
)


class StrategyComparison(BaseModel):
    strategy_id: str
    title: str
    rationale: str
    command: SimulationCommand
    result: SimulationResult
    delta_unavailable: int
    delta_degraded: int
    delta_disrupted_workflows: int
    comparison_summary: str
    caveat: str = "Modeled outcome depends on configured dependencies and capacity limits; not a guarantee of zero production risk."


def _count_disrupted(res: SimulationResult) -> int:
    return sum(1 for w in res.affected_workflows if w.status == "disrupted")


def generate_validated_strategies(
    snapshot: EcosystemSnapshot,
    baseline_command: SimulationCommand,
    baseline_result: SimulationResult,
) -> list[StrategyComparison]:
    """Generate and run candidate mitigation strategies through the simulation engine."""
    engine = ConsequenceSimulationEngine(snapshot)
    candidates: list[tuple[str, str, str, SimulationCommand]] = []

    target_id = baseline_command.target_system_ids[0]
    systems_by_id = {s.id: s for s in snapshot.systems if s.confirmed}
    target_sys = systems_by_id.get(target_id)
    if not target_sys:
        return []

    base_unavail = len(baseline_result.unavailable_system_ids)
    base_degraded = len(baseline_result.degraded_system_ids)
    base_wf = _count_disrupted(baseline_result)

    # Candidate 1: Phased Migration if another system of compatible category or external/application exists
    replacement_candidates = [
        s for s in systems_by_id.values()
        if s.id != target_id
        and (s.category == target_sys.category or s.category.value in ("external", "application", "api"))
        and (s.max_capacity - s.current_workload) > 0
    ]
    if replacement_candidates and baseline_command.action_type in (
        SimulationActionType.REMOVE_SERVICE,
        SimulationActionType.DISABLE_SERVICE,
        SimulationActionType.REPLACE_SERVICE,
    ):
        # Prefer system with highest available capacity headroom
        best_rep = max(replacement_candidates, key=lambda s: s.max_capacity - s.current_workload)
        candidates.append((
            "strat_phased_migration",
            f"Phased Migration to {best_rep.name}",
            f"Provision {best_rep.name} first, migrate dependent links sequentially, then decommission {target_sys.name}.",
            SimulationCommand(
                action_type=SimulationActionType.PHASED_MIGRATION,
                target_system_ids=[target_id],
                replacement_system_id=best_rep.id,
                migration_phase_sec=45.0,
                assumptions=[f"Uses {best_rep.name} as phased migration target."],
            ),
        ))

    # Candidate 2: Introduce Fallback before disabling/removing
    if replacement_candidates and baseline_command.action_type in (
        SimulationActionType.REMOVE_SERVICE,
        SimulationActionType.DISABLE_SERVICE,
    ):
        best_fb = max(replacement_candidates, key=lambda s: s.max_capacity - s.current_workload)
        candidates.append((
            "strat_introduce_fallback",
            f"Introduce {best_fb.name} as Active Fallback",
            f"Attach {best_fb.name} as a configured fallback on outgoing dependencies of {target_sys.name} before outage.",
            SimulationCommand(
                action_type=SimulationActionType.INTRODUCE_FALLBACK,
                target_system_ids=[target_id],
                fallback_system_id=best_fb.id,
            ),
        ))

    # Candidate 3: Capacity & Recovery Window Strategy for surge or outage scenarios
    if baseline_command.action_type == SimulationActionType.INCREASE_WORKLOAD:
        mult = baseline_command.workload_multiplier or 4.0
        scaled_mult = max(1.5, round(mult * 0.55, 2))
        candidates.append((
            "strat_traffic_throttling",
            f"Edge Rate Limiting (Cap Surge at {scaled_mult:.1f}x)",
            f"Apply upstream rate limiting/shedding to keep incoming surge on {target_sys.name} within {scaled_mult:.1f}x instead of {mult:.1f}x.",
            SimulationCommand(
                action_type=SimulationActionType.INCREASE_WORKLOAD,
                target_system_ids=baseline_command.target_system_ids,
                workload_multiplier=scaled_mult,
                assumptions=[f"Assumes edge rate limiting caps load at {scaled_mult:.1f}x baseline."],
            ),
        ))
    elif baseline_command.action_type == SimulationActionType.DISABLE_SERVICE:
        candidates.append((
            "strat_rapid_recovery",
            "Automated Runbook Recovery (45s Window)",
            f"Execute automated rollback/restart within 45s on {target_sys.name} to restore dependent services.",
            SimulationCommand(
                action_type=SimulationActionType.DISABLE_SERVICE,
                target_system_ids=baseline_command.target_system_ids,
                recovery_window_sec=45.0,
                assumptions=["Assumes automated runbook restores service health in 45s."],
            ),
        ))

    # Candidate 3b: Counterfactual Queue Recovery Policy (Policy A <-> Policy B)
    if (
        baseline_command.action_type == SimulationActionType.QUEUE_RECOVERY
        and baseline_command.queue_policy is not None
    ):
        qp = baseline_command.queue_policy
        if qp.policy_id == "shared_budget" and qp.queues:
            pri_q = qp.queues[0]
            pri_name = systems_by_id[pri_q.system_id].name if pri_q.system_id in systems_by_id else pri_q.system_id
            alt_qp = qp.model_copy(
                update={
                    "policy_id": "priority_queue",
                    "policy_label": "Policy B — Webhook Priority Window",
                    "priority_system_id": pri_q.system_id,
                    "priority_share": 0.95,
                    "priority_duration_min": 60.0,
                }
            )
            candidates.append((
                "strat_queue_priority_window",
                "Policy B — Webhook Priority Window",
                f"Allocate 95% of shared worker budget to {pri_name} for 60 simulated minutes before returning to shared processing.",
                SimulationCommand(
                    action_type=SimulationActionType.QUEUE_RECOVERY,
                    target_system_ids=baseline_command.target_system_ids,
                    queue_policy=alt_qp,
                    assumptions=[
                        f"Allocates 95% of {qp.total_capacity_per_min:.0f}/min shared capacity to {pri_name} for 60 min.",
                        "Preserves identical initial backlog, arrival rate, total budget, and horizon.",
                    ],
                ),
            ))
        else:
            alt_qp = qp.model_copy(
                update={
                    "policy_id": "shared_budget",
                    "policy_label": "Policy A — Shared Equal Budget",
                    "priority_system_id": None,
                    "priority_share": 0.5,
                    "priority_duration_min": 0.0,
                }
            )
            candidates.append((
                "strat_queue_shared_budget",
                "Policy A — Shared Equal Budget",
                "Split shared recovery worker budget equally across both active backlog queues throughout the horizon.",
                SimulationCommand(
                    action_type=SimulationActionType.QUEUE_RECOVERY,
                    target_system_ids=baseline_command.target_system_ids,
                    queue_policy=alt_qp,
                    assumptions=[
                        f"Splits {qp.total_capacity_per_min:.0f}/min shared capacity 50/50 across queues.",
                        "Preserves identical initial backlog, arrival rate, total budget, and horizon.",
                    ],
                ),
            ))

    # Candidate 4: Decouple strongest required dependency to optional
    outgoing_req = [
        e for e in snapshot.dependencies
        if e.confirmed and e.source_system_id == target_id and e.required
    ]
    if outgoing_req and baseline_command.action_type != SimulationActionType.QUEUE_RECOVERY:
        strongest = max(outgoing_req, key=lambda e: e.strength)
        tgt_name = systems_by_id.get(strongest.target_system_id, target_sys).name
        candidates.append((
            "strat_decouple_edge",
            f"Decouple Required Dependency to {tgt_name}",
            f"Downgrade {target_sys.name} -> {tgt_name} from required to optional circuit-breaker behavior.",
            SimulationCommand(
                action_type=SimulationActionType.CHANGE_DEPENDENCY,
                target_system_ids=[target_id],
                dependency_id=strongest.id,
                custom_dependency_patch={"required": False, "strength": 0.4},
            ),
        ))

    strategies: list[StrategyComparison] = []
    for strat_id, title, rationale, cmd in candidates:
        sim_res = engine.run(cmd)
        d_unavail = len(sim_res.unavailable_system_ids) - base_unavail
        d_degraded = len(sim_res.degraded_system_ids) - base_degraded
        d_wf = _count_disrupted(sim_res) - base_wf

        if d_unavail < 0 or d_wf < 0:
            perf = (
                f"Performed better: reduced unavailable systems by {abs(d_unavail)} "
                f"and disrupted workflows by {abs(d_wf)}."
            )
        elif d_unavail == 0 and d_degraded < 0:
            perf = f"Performed moderately better: reduced degraded systems by {abs(d_degraded)}."
        else:
            perf = (
                f"Mixed or higher impact ({d_unavail:+d} unavailable, {d_degraded:+d} degraded) "
                "due to capacity or coupling constraints on the alternate path."
            )

        strategies.append(
            StrategyComparison(
                strategy_id=strat_id,
                title=title,
                rationale=rationale,
                command=cmd,
                result=sim_res,
                delta_unavailable=d_unavail,
                delta_degraded=d_degraded,
                delta_disrupted_workflows=d_wf,
                comparison_summary=perf,
            )
        )

    # Sort best reduction first
    strategies.sort(key=lambda s: (s.delta_unavailable, s.delta_disrupted_workflows, s.delta_degraded))
    return strategies
