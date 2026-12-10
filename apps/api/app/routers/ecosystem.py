"""Ecosystem CRUD, AI-inferred confirmation, and validated CSV/JSON import router."""

from __future__ import annotations

import uuid
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from demo_data import get_demo_organization
from simulation_engine import (
    CriticalityLevel,
    DataProvenance,
    DependencyType,
    OperationalState,
    SystemCategory,
)

from ..database import (
    DependencyORM,
    DepartmentORM,
    ImportJobORM,
    SystemORM,
    WorkflowORM,
    get_db,
)
from ..repositories.ecosystem_repo import (
    build_ecosystem_snapshot,
    bump_model_version,
    log_audit,
    remap_demo_scenarios_for_org,
    resolve_case_study_for_org,
)
from ..security.auth import CurrentUser, get_optional_user, require_org_access
from ..services.importer import ImportPreviewSummary, parse_and_validate_import

router = APIRouter(prefix="/api/v1/orgs/{org_id}", tags=["ecosystem"])


class DepartmentCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = ""
    color_hex: str = "#06B6D4"


class SystemCreate(BaseModel):
    department_id: str
    name: str = Field(min_length=1, max_length=120)
    description: str = ""
    category: SystemCategory
    criticality: CriticalityLevel = CriticalityLevel.MEDIUM
    operational_status: OperationalState = OperationalState.HEALTHY
    max_capacity: float = Field(gt=0)
    current_workload: float = Field(ge=0)
    monthly_cost: float = Field(ge=0, default=0.0)
    recovery_time_sec: float = Field(ge=0, default=120.0)
    metadata: dict[str, Any] = Field(default_factory=dict)
    provenance: DataProvenance = DataProvenance.USER_PROVIDED
    confirmed: Optional[bool] = None


class SystemUpdate(BaseModel):
    department_id: Optional[str] = None
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = None
    category: Optional[SystemCategory] = None
    criticality: Optional[CriticalityLevel] = None
    operational_status: Optional[OperationalState] = None
    max_capacity: Optional[float] = Field(default=None, gt=0)
    current_workload: Optional[float] = Field(default=None, ge=0)
    monthly_cost: Optional[float] = Field(default=None, ge=0)
    recovery_time_sec: Optional[float] = Field(default=None, ge=0)


class DependencyCreate(BaseModel):
    source_system_id: str
    target_system_id: str
    dependency_type: DependencyType = DependencyType.SYNCHRONOUS_API
    required: bool = True
    strength: float = Field(ge=0.1, le=1.0, default=0.8)
    propagation_delay_sec: float = Field(ge=0.0, default=15.0)
    fallback_system_id: Optional[str] = None
    capacity_limit: Optional[float] = Field(default=None, gt=0)
    provenance: DataProvenance = DataProvenance.USER_PROVIDED


class WorkflowCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    description: str = ""
    criticality: CriticalityLevel = CriticalityLevel.HIGH
    step_system_ids: list[str] = Field(min_length=1)
    revenue_impact_per_hour: float = Field(ge=0, default=0.0)


class ImportPayloadRequest(BaseModel):
    format: str = Field(pattern="^(csv|json)$")
    content: str = Field(min_length=1)


@router.get("/ecosystem")
def get_ecosystem(
    org_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, _ = require_org_access(org_id, db, user, write=False)
    snap = build_ecosystem_snapshot(db, org_id, org.model_version)
    return {
        **snap.model_dump(mode="json"),
        "organization_name": org.name,
        "industry": org.industry,
        "is_demo": org.is_demo,
        "demo_scenarios": remap_demo_scenarios_for_org(db, org),
        "case_study": resolve_case_study_for_org(db, org),
    }


@router.post("/departments", status_code=status.HTTP_201_CREATED)
def create_department(
    org_id: str,
    req: DepartmentCreate,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, actor = require_org_access(org_id, db, user, write=True)
    dept = DepartmentORM(
        id=f"dept_{uuid.uuid4().hex[:10]}",
        organization_id=org_id,
        name=req.name.strip(),
        description=req.description.strip(),
        color_hex=req.color_hex,
        provenance="user_provided",
    )
    db.add(dept)
    bump_model_version(db, org)
    log_audit(db, org_id, actor.user_id if actor else "demo", "create_department", "department", dept.id)
    db.commit()
    return {
        "id": dept.id,
        "organization_id": dept.organization_id,
        "name": dept.name,
        "description": dept.description,
        "color_hex": dept.color_hex,
        "provenance": dept.provenance,
    }


@router.post("/systems", status_code=status.HTTP_201_CREATED)
def create_system(
    org_id: str,
    req: SystemCreate,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, actor = require_org_access(org_id, db, user, write=True)
    dept = (
        db.query(DepartmentORM)
        .filter(DepartmentORM.id == req.department_id, DepartmentORM.organization_id == org_id)
        .first()
    )
    if not dept:
        raise HTTPException(status_code=400, detail="Department does not exist in this organization.")

    is_confirmed = req.confirmed if req.confirmed is not None else (req.provenance != DataProvenance.AI_INFERRED)
    sys_orm = SystemORM(
        id=f"sys_{uuid.uuid4().hex[:10]}",
        organization_id=org_id,
        department_id=req.department_id,
        name=req.name.strip(),
        description=req.description.strip(),
        category=req.category.value,
        criticality=req.criticality.value,
        operational_status=req.operational_status.value,
        max_capacity=req.max_capacity,
        current_workload=req.current_workload,
        monthly_cost=req.monthly_cost,
        recovery_time_sec=req.recovery_time_sec,
        metadata_json=req.metadata,
        provenance=req.provenance.value,
        confirmed=is_confirmed,
    )
    db.add(sys_orm)
    bump_model_version(db, org)
    log_audit(db, org_id, actor.user_id if actor else "demo", "create_system", "system", sys_orm.id, {"name": sys_orm.name})
    db.commit()
    return {
        "id": sys_orm.id,
        "organization_id": sys_orm.organization_id,
        "department_id": sys_orm.department_id,
        "name": sys_orm.name,
        "description": sys_orm.description,
        "category": sys_orm.category,
        "criticality": sys_orm.criticality,
        "operational_status": sys_orm.operational_status,
        "max_capacity": sys_orm.max_capacity,
        "current_workload": sys_orm.current_workload,
        "monthly_cost": sys_orm.monthly_cost,
        "recovery_time_sec": sys_orm.recovery_time_sec,
        "metadata": sys_orm.metadata_json,
        "provenance": sys_orm.provenance,
        "confirmed": sys_orm.confirmed,
    }


@router.patch("/systems/{system_id}")
def update_system(
    org_id: str,
    system_id: str,
    req: SystemUpdate,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, actor = require_org_access(org_id, db, user, write=True)
    sys_orm = (
        db.query(SystemORM)
        .filter(SystemORM.id == system_id, SystemORM.organization_id == org_id)
        .first()
    )
    if not sys_orm:
        raise HTTPException(status_code=404, detail="System not found.")

    if req.department_id is not None:
        dept = db.query(DepartmentORM).filter(DepartmentORM.id == req.department_id, DepartmentORM.organization_id == org_id).first()
        if not dept:
            raise HTTPException(status_code=400, detail="Department does not belong to this organization.")
        sys_orm.department_id = req.department_id
    if req.name is not None:
        sys_orm.name = req.name.strip()
    if req.description is not None:
        sys_orm.description = req.description.strip()
    if req.category is not None:
        sys_orm.category = req.category.value
    if req.criticality is not None:
        sys_orm.criticality = req.criticality.value
    if req.operational_status is not None:
        sys_orm.operational_status = req.operational_status.value
    if req.max_capacity is not None:
        sys_orm.max_capacity = req.max_capacity
    if req.current_workload is not None:
        sys_orm.current_workload = req.current_workload
    if req.monthly_cost is not None:
        sys_orm.monthly_cost = req.monthly_cost
    if req.recovery_time_sec is not None:
        sys_orm.recovery_time_sec = req.recovery_time_sec

    bump_model_version(db, org)
    log_audit(db, org_id, actor.user_id if actor else "demo", "update_system", "system", system_id)
    db.commit()
    return {"id": sys_orm.id, "model_version": org.model_version}


@router.delete("/systems/{system_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_system(
    org_id: str,
    system_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, actor = require_org_access(org_id, db, user, write=True)
    sys_orm = db.query(SystemORM).filter(SystemORM.id == system_id, SystemORM.organization_id == org_id).first()
    if not sys_orm:
        raise HTTPException(status_code=404, detail="System not found.")
    db.query(DependencyORM).filter(
        DependencyORM.organization_id == org_id,
        (DependencyORM.source_system_id == system_id) | (DependencyORM.target_system_id == system_id),
    ).delete(synchronize_session=False)
    db.delete(sys_orm)
    bump_model_version(db, org)
    log_audit(db, org_id, actor.user_id if actor else "demo", "delete_system", "system", system_id)
    db.commit()


@router.post("/dependencies", status_code=status.HTTP_201_CREATED)
def create_dependency(
    org_id: str,
    req: DependencyCreate,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, actor = require_org_access(org_id, db, user, write=True)
    if req.source_system_id == req.target_system_id:
        raise HTTPException(status_code=400, detail="Source and target systems must be distinct.")

    src = db.query(SystemORM).filter(SystemORM.id == req.source_system_id, SystemORM.organization_id == org_id).first()
    tgt = db.query(SystemORM).filter(SystemORM.id == req.target_system_id, SystemORM.organization_id == org_id).first()
    if not src or not tgt:
        raise HTTPException(status_code=400, detail="Both source and target systems must belong to this organization.")

    if req.fallback_system_id:
        fb = db.query(SystemORM).filter(SystemORM.id == req.fallback_system_id, SystemORM.organization_id == org_id).first()
        if not fb:
            raise HTTPException(status_code=400, detail="Fallback system must belong to this organization.")

    confirmed = req.provenance != DataProvenance.AI_INFERRED
    dep = DependencyORM(
        id=f"dep_{uuid.uuid4().hex[:10]}",
        organization_id=org_id,
        source_system_id=req.source_system_id,
        target_system_id=req.target_system_id,
        dependency_type=req.dependency_type.value,
        required=req.required,
        strength=req.strength,
        propagation_delay_sec=req.propagation_delay_sec,
        fallback_system_id=req.fallback_system_id,
        capacity_limit=req.capacity_limit,
        provenance=req.provenance.value,
        confirmed=confirmed,
    )
    db.add(dep)
    bump_model_version(db, org)
    log_audit(db, org_id, actor.user_id if actor else "demo", "create_dependency", "dependency", dep.id)
    db.commit()
    return {
        "id": dep.id,
        "organization_id": dep.organization_id,
        "source_system_id": dep.source_system_id,
        "target_system_id": dep.target_system_id,
        "dependency_type": dep.dependency_type,
        "required": dep.required,
        "strength": dep.strength,
        "propagation_delay_sec": dep.propagation_delay_sec,
        "fallback_system_id": dep.fallback_system_id,
        "capacity_limit": dep.capacity_limit,
        "provenance": dep.provenance,
        "confirmed": dep.confirmed,
    }


@router.post("/dependencies/{dep_id}/confirm")
def confirm_dependency(
    org_id: str,
    dep_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, actor = require_org_access(org_id, db, user, write=True)
    dep = db.query(DependencyORM).filter(DependencyORM.id == dep_id, DependencyORM.organization_id == org_id).first()
    if not dep:
        raise HTTPException(status_code=404, detail="Dependency not found.")
    dep.confirmed = True
    bump_model_version(db, org)
    log_audit(db, org_id, actor.user_id if actor else "demo", "confirm_dependency", "dependency", dep_id)
    db.commit()
    return {"id": dep.id, "confirmed": True}


@router.delete("/dependencies/{dep_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_dependency(
    org_id: str,
    dep_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, actor = require_org_access(org_id, db, user, write=True)
    dep = db.query(DependencyORM).filter(DependencyORM.id == dep_id, DependencyORM.organization_id == org_id).first()
    if not dep:
        raise HTTPException(status_code=404, detail="Dependency not found.")
    db.delete(dep)
    bump_model_version(db, org)
    log_audit(db, org_id, actor.user_id if actor else "demo", "delete_dependency", "dependency", dep_id)
    db.commit()


@router.post("/workflows", status_code=status.HTTP_201_CREATED)
def create_workflow(
    org_id: str,
    req: WorkflowCreate,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, actor = require_org_access(org_id, db, user, write=True)
    wf = WorkflowORM(
        id=f"wf_{uuid.uuid4().hex[:10]}",
        organization_id=org_id,
        name=req.name.strip(),
        description=req.description.strip(),
        criticality=req.criticality.value,
        step_system_ids=req.step_system_ids,
        revenue_impact_per_hour=req.revenue_impact_per_hour,
        provenance="user_provided",
    )
    db.add(wf)
    bump_model_version(db, org)
    log_audit(db, org_id, actor.user_id if actor else "demo", "create_workflow", "workflow", wf.id)
    db.commit()
    return {
        "id": wf.id,
        "organization_id": wf.organization_id,
        "name": wf.name,
        "description": wf.description,
        "criticality": wf.criticality,
        "step_system_ids": wf.step_system_ids,
        "revenue_impact_per_hour": wf.revenue_impact_per_hour,
        "provenance": wf.provenance,
    }


@router.post("/import/preview", response_model=ImportPreviewSummary)
def preview_import(
    org_id: str,
    req: ImportPayloadRequest,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    require_org_access(org_id, db, user, write=True)
    systems = db.query(SystemORM).filter(SystemORM.organization_id == org_id).all()
    depts = db.query(DepartmentORM).filter(DepartmentORM.organization_id == org_id).all()
    if not depts:
        raise HTTPException(status_code=400, detail="Create at least one department before importing systems.")

    try:
        summary = parse_and_validate_import(
            raw_bytes=req.content.encode("utf-8"),
            fmt=req.format,
            existing_system_ids={s.id for s in systems},
            existing_system_names={s.name for s in systems},
            existing_dept_ids={d.id for d in depts},
            default_dept_id=depts[0].id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    db.add(
        ImportJobORM(
            id=f"imp_{uuid.uuid4().hex[:10]}",
            organization_id=org_id,
            format=req.format,
            status="previewed" if summary.valid else "failed",
            summary_json=summary.model_dump(mode="json"),
        )
    )
    db.commit()
    return summary


@router.post("/import/commit")
def commit_import(
    org_id: str,
    req: ImportPayloadRequest,
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_optional_user),
):
    org, actor = require_org_access(org_id, db, user, write=True)
    systems = db.query(SystemORM).filter(SystemORM.organization_id == org_id).all()
    depts = db.query(DepartmentORM).filter(DepartmentORM.organization_id == org_id).all()
    if not depts:
        raise HTTPException(status_code=400, detail="Create at least one department before importing systems.")

    try:
        summary = parse_and_validate_import(
            raw_bytes=req.content.encode("utf-8"),
            fmt=req.format,
            existing_system_ids={s.id for s in systems},
            existing_system_names={s.name for s in systems},
            existing_dept_ids={d.id for d in depts},
            default_dept_id=depts[0].id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if not summary.valid:
        raise HTTPException(status_code=400, detail={"message": "Import validation failed", "errors": [e.model_dump() for e in summary.errors]})

    for s in summary.systems_to_add:
        db.add(
            SystemORM(
                id=s["id"],
                organization_id=org_id,
                department_id=s["department_id"],
                name=s["name"],
                description=s["description"],
                category=s["category"],
                criticality=s["criticality"],
                operational_status="healthy",
                max_capacity=s["max_capacity"],
                current_workload=s["current_workload"],
                monthly_cost=s["monthly_cost"],
                recovery_time_sec=s["recovery_time_sec"],
                provenance="imported",
                confirmed=True,
            )
        )
    db.flush()
    for d in summary.dependencies_to_add:
        db.add(
            DependencyORM(
                id=d["id"],
                organization_id=org_id,
                source_system_id=d["source_system_id"],
                target_system_id=d["target_system_id"],
                dependency_type=d["dependency_type"],
                required=d["required"],
                strength=d["strength"],
                propagation_delay_sec=d["propagation_delay_sec"],
                provenance="imported",
                confirmed=True,
            )
        )
    bump_model_version(db, org)
    db.add(
        ImportJobORM(
            id=f"imp_{uuid.uuid4().hex[:10]}",
            organization_id=org_id,
            format=req.format,
            status="committed",
            summary_json=summary.model_dump(mode="json"),
        )
    )
    log_audit(
        db,
        org_id,
        actor.user_id if actor else "demo",
        "commit_import",
        "import_job",
        req.format,
        {"added_systems": len(summary.systems_to_add), "added_dependencies": len(summary.dependencies_to_add)},
    )
    db.commit()
    return {
        "imported_systems": len(summary.systems_to_add),
        "imported_dependencies": len(summary.dependencies_to_add),
        "duplicates_skipped": summary.duplicates_skipped,
        "model_version": org.model_version,
    }
