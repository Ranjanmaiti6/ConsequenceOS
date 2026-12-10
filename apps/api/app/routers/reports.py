"""Snapshot-backed interactive reports and authenticated JSON/CSV/PDF exports router."""

from __future__ import annotations

import json
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from simulation_engine import (
    EcosystemSnapshot,
    SimulationCommand,
    SimulationResult,
    generate_validated_strategies,
)

from ..database import EcosystemVersionORM, ReportORM, ScenarioComparisonORM, SimulationORM, get_db
from ..repositories.ecosystem_repo import log_audit, resolve_case_study_for_org
from ..security.auth import CurrentUser, get_optional_user, require_org_access
from ..services.report_exporter import build_report_payload, export_report_csv, export_report_pdf

router = APIRouter(prefix="/api/v1/orgs/{org_id}/reports", tags=["reports"])


class CreateReportRequest(BaseModel):
    simulation_id: str
    comparison_id: Optional[str] = None
    title: str = Field(default="", max_length=200)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_report(
    org_id: str,
    req: CreateReportRequest,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, actor = require_org_access(org_id, db, user, write=False)
    sim = (
        db.query(SimulationORM)
        .filter(SimulationORM.id == req.simulation_id, SimulationORM.organization_id == org_id)
        .first()
    )
    if not sim:
        raise HTTPException(status_code=404, detail="Simulation not found for this organization.")

    ev = db.query(EcosystemVersionORM).filter(EcosystemVersionORM.id == sim.ecosystem_version_id).first()
    if not ev:
        raise HTTPException(status_code=500, detail="Referenced ecosystem snapshot version not found.")

    comp_json = None
    if req.comparison_id:
        comp = (
            db.query(ScenarioComparisonORM)
            .filter(ScenarioComparisonORM.id == req.comparison_id, ScenarioComparisonORM.organization_id == org_id)
            .first()
        )
        if comp:
            comp_json = {"id": comp.id, "title": comp.title, **comp.comparison_json}

    snap = EcosystemSnapshot(**ev.snapshot_json)
    strategies = generate_validated_strategies(
        snap,
        SimulationCommand(**sim.command_json),
        SimulationResult(**sim.result_json),
    )

    title = req.title.strip() or f"Impact Report — {sim.title}"
    payload = build_report_payload(
        org_name=org.name,
        sim_title=sim.title,
        sim_result=sim.result_json,
        snapshot_json=ev.snapshot_json,
        strategies=[s.model_dump(mode="json") for s in strategies],
        case_study=resolve_case_study_for_org(db, org),
        comparison=comp_json,
    )

    rep_id = f"rep_{uuid.uuid4().hex[:10]}"
    rep = ReportORM(
        id=rep_id,
        organization_id=org_id,
        simulation_id=sim.id,
        title=title,
        executive_summary=payload["executive_summary"],
        report_json=payload,
        created_by=actor.user_id if actor else None,
    )
    db.add(rep)
    log_audit(db, org_id, actor.user_id if actor else "demo", "create_report", "report", rep_id)
    db.commit()
    return {
        "id": rep.id,
        "organization_id": rep.organization_id,
        "simulation_id": rep.simulation_id,
        "title": rep.title,
        "created_at": rep.created_at.isoformat(),
        **payload,
    }


@router.get("")
def list_reports(
    org_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    require_org_access(org_id, db, user, write=False)
    reps = (
        db.query(ReportORM)
        .filter(ReportORM.organization_id == org_id)
        .order_by(ReportORM.created_at.desc())
        .limit(50)
        .all()
    )
    return [
        {
            "id": r.id,
            "simulation_id": r.simulation_id,
            "title": r.title,
            "executive_summary": r.executive_summary,
            "unavailable_count": len(r.report_json.get("simulation_result", {}).get("unavailable_system_ids", [])),
            "created_at": r.created_at.isoformat(),
        }
        for r in reps
    ]


@router.get("/{report_id}")
def get_report(
    org_id: str,
    report_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    require_org_access(org_id, db, user, write=False)
    rep = (
        db.query(ReportORM)
        .filter(ReportORM.id == report_id, ReportORM.organization_id == org_id)
        .first()
    )
    if not rep:
        raise HTTPException(status_code=404, detail="Report not found.")
    return {
        "id": rep.id,
        "organization_id": rep.organization_id,
        "simulation_id": rep.simulation_id,
        "title": rep.title,
        "created_at": rep.created_at.isoformat(),
        **rep.report_json,
    }


@router.get("/{report_id}/export")
def export_report(
    org_id: str,
    report_id: str,
    format: str = Query(default="json", pattern="^(json|csv|pdf)$"),
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    require_org_access(org_id, db, user, write=False, require_authenticated=True)
    rep = (
        db.query(ReportORM)
        .filter(ReportORM.id == report_id, ReportORM.organization_id == org_id)
        .first()
    )
    if not rep:
        raise HTTPException(status_code=404, detail="Report not found.")

    if format == "json":
        content = json.dumps({"id": rep.id, "title": rep.title, **rep.report_json}, indent=2)
        return Response(
            content=content,
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="{rep.id}.json"'},
        )
    if format == "csv":
        csv_text = export_report_csv(rep.report_json)
        return Response(
            content=csv_text,
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{rep.id}.csv"'},
        )
    pdf_bytes = export_report_pdf(rep.title, rep.report_json)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{rep.id}.pdf"'},
    )
