"""Multi-tenant organization management & audit log router."""

from __future__ import annotations

import re
import uuid
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..database import (
    AuditLogORM,
    DepartmentORM,
    EcosystemVersionORM,
    OrganizationMemberORM,
    OrganizationORM,
    get_db,
)
from ..repositories.ecosystem_repo import build_ecosystem_snapshot, clone_organization_for_user, log_audit
from ..security.auth import CurrentUser, ensure_profile, get_current_user, get_optional_user, require_org_access

router = APIRouter(prefix="/api/v1/orgs", tags=["organizations"])


class CreateOrgRequest(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    industry: str = Field(default="", max_length=160)
    description: str = Field(default="", max_length=1000)
    default_department_name: str = Field(default="Core Systems", max_length=120)


class ForkOrgRequest(BaseModel):
    name: str | None = Field(default=None, max_length=160)


class OrganizationSummary(BaseModel):
    id: str
    name: str
    slug: str
    industry: str
    description: str
    is_demo: bool
    provenance: str
    model_version: int


@router.get("/public/featured-run")
def get_featured_run(
    org_id: str = "org_github_recovery",
    db: Session = Depends(get_db),
):
    """Return the canonical engine-generated, versioned featured simulation run for homepage preview."""
    from demo_data import get_case_study
    from ..database import EcosystemVersionORM, SimulationORM

    org = db.query(OrganizationORM).filter(OrganizationORM.id == org_id, OrganizationORM.is_demo == True).first()
    if not org:
        raise HTTPException(status_code=404, detail="Featured demo organization not found.")

    sim = (
        db.query(SimulationORM)
        .filter(SimulationORM.organization_id == org.id)
        .order_by(SimulationORM.created_at.asc())
        .first()
    )
    if not sim:
        raise HTTPException(status_code=404, detail="Featured simulation run not found.")

    ev = db.query(EcosystemVersionORM).filter(EcosystemVersionORM.id == sim.ecosystem_version_id).first()
    events = sim.result_json.get("events", [])
    # Default preview timestamp highlights the queue-recovery pause/resume inflection point
    default_ts = 1800.0 if any(e.get("sim_time_sec") == 1800.0 for e in events) else sim.result_json.get("total_duration_sec", 0.0)

    return {
        "organization": {
            "id": org.id,
            "name": org.name,
            "industry": org.industry,
            "description": org.description,
            "model_version": sim.model_version,
        },
        "simulation": {
            "id": sim.id,
            "title": sim.title,
            "model_version": sim.model_version,
            "engine_version": sim.engine_version,
            "ecosystem_version_id": sim.ecosystem_version_id,
            "default_timestamp_sec": default_ts,
        },
        "snapshot": ev.snapshot_json if ev else build_ecosystem_snapshot(db, org.id, sim.model_version).model_dump(mode="json"),
        "result": sim.result_json,
        "case_study": get_case_study("github_2018") if org.id == "org_github_recovery" else None,
    }


@router.get("", response_model=list[OrganizationSummary])
def list_organizations(
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    orgs: list[OrganizationORM] = []
    # Always include synthetic demo orgs in demo mode
    demo_orgs = db.query(OrganizationORM).filter(OrganizationORM.is_demo == True).all()
    orgs.extend(demo_orgs)

    if user is not None:
        member_org_ids = [
            m.organization_id
            for m in db.query(OrganizationMemberORM).filter(OrganizationMemberORM.user_id == user.user_id).all()
        ]
        if member_org_ids:
            user_orgs = (
                db.query(OrganizationORM)
                .filter(OrganizationORM.id.in_(member_org_ids), OrganizationORM.is_demo == False)
                .all()
            )
            orgs.extend(user_orgs)

    return [
        OrganizationSummary(
            id=o.id,
            name=o.name,
            slug=o.slug,
            industry=o.industry,
            description=o.description,
            is_demo=o.is_demo,
            provenance=o.provenance,
            model_version=o.model_version,
        )
        for o in orgs
    ]


@router.post("", response_model=OrganizationSummary, status_code=status.HTTP_201_CREATED)
def create_organization(
    req: CreateOrgRequest,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
):
    ensure_profile(db, user.user_id, user.email, user.full_name)
    base_slug = re.sub(r"[^a-z0-9]+", "-", req.name.lower()).strip("-") or "org"
    slug = f"{base_slug}-{uuid.uuid4().hex[:6]}"
    org_id = f"org_{uuid.uuid4().hex[:10]}"

    org = OrganizationORM(
        id=org_id,
        name=req.name.strip(),
        slug=slug,
        industry=req.industry.strip(),
        description=req.description.strip(),
        is_demo=False,
        provenance="user_provided",
        model_version=1,
        created_by=user.user_id,
    )
    db.add(org)
    db.flush()

    db.add(
        OrganizationMemberORM(
            id=f"mem_{uuid.uuid4().hex[:10]}",
            organization_id=org_id,
            user_id=user.user_id,
            role="owner",
        )
    )
    db.add(
        DepartmentORM(
            id=f"dept_{uuid.uuid4().hex[:10]}",
            organization_id=org_id,
            name=req.default_department_name.strip() or "Core Systems",
            description="Initial organizational district.",
            color_hex="#06B6D4",
            provenance="user_provided",
        )
    )
    db.flush()

    snap = build_ecosystem_snapshot(db, org_id, model_version=1)
    db.add(
        EcosystemVersionORM(
            id=f"ev_{org_id}_v1",
            organization_id=org_id,
            version_number=1,
            snapshot_json=snap.model_dump(mode="json"),
        )
    )
    log_audit(db, org_id, user.user_id, "create_organization", "organization", org_id, {"name": org.name})
    db.commit()

    return OrganizationSummary(
        id=org.id,
        name=org.name,
        slug=org.slug,
        industry=org.industry,
        description=org.description,
        is_demo=org.is_demo,
        provenance=org.provenance,
        model_version=org.model_version,
    )


@router.post("/{org_id}/fork", response_model=OrganizationSummary, status_code=status.HTTP_201_CREATED)
def fork_personal_workspace(
    org_id: str,
    req: ForkOrgRequest | None = None,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
):
    """Clone a canonical demo or accessible organization into a private personal editable workspace."""
    ensure_profile(db, user.user_id, user.email, user.full_name)
    src_org, _ = require_org_access(org_id, db, user, write=False)
    cloned = clone_organization_for_user(db, src_org, user.user_id, req.name if req else None)
    return OrganizationSummary(
        id=cloned.id,
        name=cloned.name,
        slug=cloned.slug,
        industry=cloned.industry,
        description=cloned.description,
        is_demo=cloned.is_demo,
        provenance=cloned.provenance,
        model_version=cloned.model_version,
    )


@router.get("/{org_id}", response_model=OrganizationSummary)
def get_organization(
    org_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, _ = require_org_access(org_id, db, user, write=False)
    return OrganizationSummary(
        id=org.id,
        name=org.name,
        slug=org.slug,
        industry=org.industry,
        description=org.description,
        is_demo=org.is_demo,
        provenance=org.provenance,
        model_version=org.model_version,
    )


@router.delete("/{org_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_organization(
    org_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
):
    org, _ = require_org_access(org_id, db, user, write=True)
    if org.is_demo:
        raise HTTPException(status_code=400, detail="Synthetic demo organizations cannot be deleted.")
    db.delete(org)
    db.commit()


@router.get("/{org_id}/audit-logs")
def get_audit_logs(
    org_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    require_org_access(org_id, db, user, write=False)
    logs = (
        db.query(AuditLogORM)
        .filter(AuditLogORM.organization_id == org_id)
        .order_by(AuditLogORM.created_at.desc())
        .limit(100)
        .all()
    )
    return [
        {
            "id": l.id,
            "actor_id": l.actor_id,
            "action": l.action,
            "entity_type": l.entity_type,
            "entity_id": l.entity_id,
            "details": l.details_json,
            "created_at": l.created_at.isoformat(),
        }
        for l in logs
    ]
