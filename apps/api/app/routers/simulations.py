"""Simulation execution, SSE streaming, AI interpretation, strategies, and Parallel Futures router."""

from __future__ import annotations

import asyncio
import json
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from simulation_engine import (
    ConsequenceSimulationEngine,
    EcosystemSnapshot,
    SimulationCommand,
    generate_validated_strategies,
)

from ..database import EcosystemVersionORM, ScenarioComparisonORM, SimulationORM, get_db
from ..repositories.ecosystem_repo import (
    build_ecosystem_snapshot,
    get_or_create_current_version,
    log_audit,
    resolve_case_study_for_org,
)
from ..security.auth import CurrentUser, get_optional_user, require_org_access
from ..services.ai_interpreter import InterpretationResponse, interpret_natural_language_decision

router = APIRouter(prefix="/api/v1/orgs/{org_id}", tags=["simulations"])


class InterpretRequest(BaseModel):
    prompt: str = Field(min_length=3, max_length=2000)


class RunSimulationRequest(BaseModel):
    title: str = Field(default="Decision Simulation", max_length=200)
    natural_language_prompt: Optional[str] = None
    command: SimulationCommand


class CompareScenariosRequest(BaseModel):
    title: str = Field(default="Parallel Futures Comparison", max_length=200)
    source_simulation_id: Optional[str] = None
    scenario_a_title: str = "Scenario A"
    command_a: SimulationCommand
    scenario_b_title: str = "Scenario B"
    command_b: SimulationCommand


def _persist_simulation(
    db: Session,
    org_id: str,
    title: str,
    prompt: str | None,
    command: SimulationCommand,
    actor_id: str,
):
    org, _ = require_org_access(org_id, db, None, write=False) if False else (None, None)
    snap = build_ecosystem_snapshot(db, org_id)
    ev = get_or_create_current_version(db, db.query.__self__ if False else None)  # unused placeholder
    return snap


@router.post("/simulations/interpret", response_model=InterpretationResponse)
async def interpret_decision(
    org_id: str,
    req: InterpretRequest,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, _ = require_org_access(org_id, db, user, write=False)
    snap = build_ecosystem_snapshot(db, org_id, org.model_version)
    try:
        return await interpret_natural_language_decision(req.prompt, snap)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/simulations/run")
def run_simulation(
    org_id: str,
    req: RunSimulationRequest,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, actor = require_org_access(org_id, db, user, write=False)
    ev = get_or_create_current_version(db, org)
    snap = EcosystemSnapshot(**ev.snapshot_json)

    try:
        result = ConsequenceSimulationEngine(snap).run(req.command)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    sim_orm = SimulationORM(
        id=result.simulation_id,
        organization_id=org_id,
        ecosystem_version_id=ev.id,
        model_version=snap.model_version,
        engine_version=result.engine_version,
        title=req.title.strip() or "Decision Simulation",
        natural_language_prompt=req.natural_language_prompt,
        command_json=req.command.model_dump(mode="json"),
        result_json=result.model_dump(mode="json"),
        created_by=actor.user_id if actor else None,
    )
    db.add(sim_orm)
    log_audit(
        db,
        org_id,
        actor.user_id if actor else "demo",
        "run_simulation",
        "simulation",
        result.simulation_id,
        {"title": sim_orm.title, "model_version": snap.model_version},
    )
    db.commit()

    strategies = generate_validated_strategies(snap, req.command, result)
    return {
        "simulation": {
            "id": sim_orm.id,
            "title": sim_orm.title,
            "natural_language_prompt": sim_orm.natural_language_prompt,
            "model_version": sim_orm.model_version,
            "engine_version": sim_orm.engine_version,
            "created_at": sim_orm.created_at.isoformat(),
        },
        "result": result.model_dump(mode="json"),
        "strategies": [s.model_dump(mode="json") for s in strategies],
    }


@router.post("/simulations/stream")
async def stream_simulation(
    org_id: str,
    req: RunSimulationRequest,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, actor = require_org_access(org_id, db, user, write=False)
    ev = get_or_create_current_version(db, org)
    snap = EcosystemSnapshot(**ev.snapshot_json)

    try:
        result = ConsequenceSimulationEngine(snap).run(req.command)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    sim_orm = SimulationORM(
        id=result.simulation_id,
        organization_id=org_id,
        ecosystem_version_id=ev.id,
        model_version=snap.model_version,
        engine_version=result.engine_version,
        title=req.title.strip() or "Live Simulation",
        natural_language_prompt=req.natural_language_prompt,
        command_json=req.command.model_dump(mode="json"),
        result_json=result.model_dump(mode="json"),
        created_by=actor.user_id if actor else None,
    )
    db.add(sim_orm)
    db.commit()
    strategies = generate_validated_strategies(snap, req.command, result)

    async def event_generator():
        init_payload = {
            "simulation_id": result.simulation_id,
            "model_version": snap.model_version,
            "total_events": len(result.events),
        }
        yield f"event: init\ndata: {json.dumps(init_payload)}\n\n"
        for evt in result.events:
            yield f"event: transition\ndata: {json.dumps(evt.model_dump(mode='json'))}\n\n"
            await asyncio.sleep(0.06)
        complete_payload = {
            "result": result.model_dump(mode="json"),
            "strategies": [s.model_dump(mode="json") for s in strategies],
        }
        yield f"event: complete\ndata: {json.dumps(complete_payload)}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@router.get("/simulations")
def list_simulations(
    org_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    require_org_access(org_id, db, user, write=False)
    sims = (
        db.query(SimulationORM)
        .filter(SimulationORM.organization_id == org_id)
        .order_by(SimulationORM.created_at.desc())
        .limit(50)
        .all()
    )
    return [
        {
            "id": s.id,
            "title": s.title,
            "natural_language_prompt": s.natural_language_prompt,
            "model_version": s.model_version,
            "engine_version": s.engine_version,
            "command": s.command_json,
            "unavailable_count": len(s.result_json.get("unavailable_system_ids", [])),
            "degraded_count": len(s.result_json.get("degraded_system_ids", [])),
            "estimated_downtime_cost": s.result_json.get("estimated_downtime_cost"),
            "created_at": s.created_at.isoformat(),
        }
        for s in sims
    ]


@router.get("/simulations/{sim_id}")
def get_simulation(
    org_id: str,
    sim_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, _ = require_org_access(org_id, db, user, write=False)
    sim = (
        db.query(SimulationORM)
        .filter(SimulationORM.id == sim_id, SimulationORM.organization_id == org_id)
        .first()
    )
    if not sim:
        raise HTTPException(status_code=404, detail="Simulation not found.")
    ev = db.query(EcosystemVersionORM).filter(EcosystemVersionORM.id == sim.ecosystem_version_id).first()
    return {
        "id": sim.id,
        "title": sim.title,
        "natural_language_prompt": sim.natural_language_prompt,
        "model_version": sim.model_version,
        "current_model_version": org.model_version,
        "is_stale_snapshot": sim.model_version != org.model_version,
        "engine_version": sim.engine_version,
        "command": sim.command_json,
        "snapshot": ev.snapshot_json if ev else None,
        "result": sim.result_json,
        "case_study": resolve_case_study_for_org(db, org),
        "created_at": sim.created_at.isoformat(),
    }


@router.post("/simulations/{sim_id}/rerun")
def rerun_simulation_on_latest(
    org_id: str,
    sim_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    """Explicitly re-execute a saved simulation's command on the latest ecosystem model without altering the original run."""
    org, actor = require_org_access(org_id, db, user, write=False)
    orig = (
        db.query(SimulationORM)
        .filter(SimulationORM.id == sim_id, SimulationORM.organization_id == org_id)
        .first()
    )
    if not orig:
        raise HTTPException(status_code=404, detail="Original simulation not found.")

    ev = get_or_create_current_version(db, org)
    snap = EcosystemSnapshot(**ev.snapshot_json)
    cmd = SimulationCommand(**orig.command_json)

    try:
        result = ConsequenceSimulationEngine(snap).run(cmd)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    new_sim = SimulationORM(
        id=result.simulation_id,
        organization_id=org_id,
        ecosystem_version_id=ev.id,
        model_version=snap.model_version,
        engine_version=result.engine_version,
        title=f"{orig.title} (Rerun on v{snap.model_version})",
        natural_language_prompt=orig.natural_language_prompt,
        command_json=cmd.model_dump(mode="json"),
        result_json=result.model_dump(mode="json"),
        created_by=actor.user_id if actor else None,
    )
    db.add(new_sim)
    log_audit(
        db,
        org_id,
        actor.user_id if actor else "demo",
        "rerun_simulation",
        "simulation",
        result.simulation_id,
        {"source_simulation_id": sim_id, "model_version": snap.model_version},
    )
    db.commit()

    strategies = generate_validated_strategies(snap, cmd, result)
    return {
        "simulation": {
            "id": new_sim.id,
            "title": new_sim.title,
            "model_version": new_sim.model_version,
            "engine_version": new_sim.engine_version,
            "created_at": new_sim.created_at.isoformat(),
        },
        "result": result.model_dump(mode="json"),
        "strategies": [s.model_dump(mode="json") for s in strategies],
    }


@router.post("/simulations/{sim_id}/strategies")
def generate_strategies_for_sim(
    org_id: str,
    sim_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    require_org_access(org_id, db, user, write=False)
    sim = (
        db.query(SimulationORM)
        .filter(SimulationORM.id == sim_id, SimulationORM.organization_id == org_id)
        .first()
    )
    if not sim:
        raise HTTPException(status_code=404, detail="Simulation not found.")
    from ..database import EcosystemVersionORM
    from simulation_engine import SimulationResult

    ev = db.query(EcosystemVersionORM).filter(EcosystemVersionORM.id == sim.ecosystem_version_id).first()
    snap = EcosystemSnapshot(**ev.snapshot_json) if ev else build_ecosystem_snapshot(db, org_id)
    cmd = SimulationCommand(**sim.command_json)
    res = SimulationResult(**sim.result_json)
    strategies = generate_validated_strategies(snap, cmd, res)
    return [s.model_dump(mode="json") for s in strategies]


@router.post("/compare")
def compare_scenarios(
    org_id: str,
    req: CompareScenariosRequest,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, actor = require_org_access(org_id, db, user, write=False)

    ev = None
    if req.source_simulation_id:
        src_sim = (
            db.query(SimulationORM)
            .filter(SimulationORM.id == req.source_simulation_id, SimulationORM.organization_id == org_id)
            .first()
        )
        if src_sim:
            ev = db.query(EcosystemVersionORM).filter(EcosystemVersionORM.id == src_sim.ecosystem_version_id).first()
    if ev is None:
        ev = get_or_create_current_version(db, org)
    snap = EcosystemSnapshot(**ev.snapshot_json)

    engine = ConsequenceSimulationEngine(snap)
    try:
        res_a = engine.run(req.command_a)
        res_b = engine.run(req.command_b)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    sim_a = SimulationORM(
        id=res_a.simulation_id,
        organization_id=org_id,
        ecosystem_version_id=ev.id,
        model_version=snap.model_version,
        engine_version=res_a.engine_version,
        title=req.scenario_a_title,
        command_json=req.command_a.model_dump(mode="json"),
        result_json=res_a.model_dump(mode="json"),
        created_by=actor.user_id if actor else None,
    )
    sim_b = SimulationORM(
        id=res_b.simulation_id,
        organization_id=org_id,
        ecosystem_version_id=ev.id,
        model_version=snap.model_version,
        engine_version=res_b.engine_version,
        title=req.scenario_b_title,
        command_json=req.command_b.model_dump(mode="json"),
        result_json=res_b.model_dump(mode="json"),
        created_by=actor.user_id if actor else None,
    )
    db.add(sim_a)
    db.add(sim_b)

    disrupted_a = sum(1 for w in res_a.affected_workflows if w.peak_status == "disrupted" or w.status == "disrupted")
    disrupted_b = sum(1 for w in res_b.affected_workflows if w.peak_status == "disrupted" or w.status == "disrupted")
    delta_unavail = len(res_b.unavailable_system_ids) - len(res_a.unavailable_system_ids)
    delta_degraded = len(res_b.degraded_system_ids) - len(res_a.degraded_system_ids)
    delta_wf = disrupted_b - disrupted_a

    # Per-system difference matrix
    imp_a = {s.system_id: s for s in res_a.system_impacts}
    imp_b = {s.system_id: s for s in res_b.system_impacts}
    system_diffs = []
    for sid, sa in imp_a.items():
        sb = imp_b[sid]
        if sa.final_state != sb.final_state or sa.worst_state != sb.worst_state:
            system_diffs.append({
                "system_id": sid,
                "system_name": sa.system_name,
                "scenario_a_state": sa.final_state.value,
                "scenario_b_state": sb.final_state.value,
            })

    # Queue comparison deltas (for queue recovery policies)
    qa_map = {q.system_id: q for q in res_a.queue_metrics}
    qb_map = {q.system_id: q for q in res_b.queue_metrics}
    queue_comparisons = []
    for qid, qa in qa_map.items():
        qb = qb_map.get(qid)
        if not qb:
            continue
        drain_delta = (
            round(qb.time_to_drain_min - qa.time_to_drain_min, 1)
            if (qa.time_to_drain_min is not None and qb.time_to_drain_min is not None)
            else None
        )
        queue_comparisons.append({
            "system_id": qid,
            "system_name": qa.system_name,
            "downstream_system_name": qa.downstream_system_name,
            "a_drained": qa.drained,
            "b_drained": qb.drained,
            "a_time_to_drain_min": qa.time_to_drain_min,
            "b_time_to_drain_min": qb.time_to_drain_min,
            "drain_delta_min": drain_delta,
            "a_avg_wait_min": qa.avg_wait_min,
            "b_avg_wait_min": qb.avg_wait_min,
            "a_max_wait_min": qa.max_wait_min,
            "b_max_wait_min": qb.max_wait_min,
            "a_peak_backlog": qa.peak_backlog,
            "b_peak_backlog": qb.peak_backlog,
        })

    if queue_comparisons:
        parts = []
        for qc in queue_comparisons:
            a_str = f"{qc['a_time_to_drain_min']:.0f} min" if qc["a_drained"] else "did not drain in window"
            b_str = f"{qc['b_time_to_drain_min']:.0f} min" if qc["b_drained"] else "did not drain in window"
            parts.append(f"{qc['system_name']}: A cleared in {a_str} vs B cleared in {b_str}")
        tradeoff = "Queue recovery comparison — " + "; ".join(parts) + "."
    else:
        tradeoff = (
            f"{req.scenario_b_title} resulted in {len(res_b.unavailable_system_ids)} unavailable and "
            f"{len(res_b.degraded_system_ids)} degraded systems ({disrupted_b} disrupted workflows), "
            f"compared to {req.scenario_a_title} with {len(res_a.unavailable_system_ids)} unavailable and "
            f"{len(res_a.degraded_system_ids)} degraded systems ({disrupted_a} disrupted workflows)."
        )

    comp_payload = {
        "baseline_model_version": snap.model_version,
        "source_simulation_id": req.source_simulation_id,
        "scenario_a": {"title": req.scenario_a_title, "command": req.command_a.model_dump(mode="json"), "result": res_a.model_dump(mode="json")},
        "scenario_b": {"title": req.scenario_b_title, "command": req.command_b.model_dump(mode="json"), "result": res_b.model_dump(mode="json")},
        "deltas": {
            "unavailable_systems": delta_unavail,
            "degraded_systems": delta_degraded,
            "disrupted_workflows": delta_wf,
            "estimated_cost_diff": (
                round(res_b.estimated_downtime_cost - res_a.estimated_downtime_cost, 2)
                if (res_a.estimated_downtime_cost is not None and res_b.estimated_downtime_cost is not None)
                else None
            ),
        },
        "system_differences": system_diffs,
        "queue_comparisons": queue_comparisons,
        "tradeoff_explanation": tradeoff,
    }

    comp_id = f"cmp_{uuid.uuid4().hex[:10]}"
    db.add(
        ScenarioComparisonORM(
            id=comp_id,
            organization_id=org_id,
            title=req.title,
            simulation_a_id=sim_a.id,
            simulation_b_id=sim_b.id,
            comparison_json=comp_payload,
        )
    )
    db.commit()
    return {"id": comp_id, "title": req.title, **comp_payload}


@router.get("/compare/{comparison_id}")
def get_comparison(
    org_id: str,
    comparison_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    require_org_access(org_id, db, user, write=False)
    comp = (
        db.query(ScenarioComparisonORM)
        .filter(ScenarioComparisonORM.id == comparison_id, ScenarioComparisonORM.organization_id == org_id)
        .first()
    )
    if not comp:
        raise HTTPException(status_code=404, detail="Scenario comparison not found.")
    return {"id": comp.id, "title": comp.title, **comp.comparison_json}
