"""Repository functions for seeding, snapshot versioning, cloning, and audit logging."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from demo_data import get_case_study, get_demo_organization, load_demo_organizations
from simulation_engine import (
    ConsequenceSimulationEngine,
    DependencyEdge,
    Department,
    EcosystemSnapshot,
    SimulationCommand,
    SystemEntity,
    Workflow,
)

from ..database import (
    AuditLogORM,
    DependencyORM,
    DepartmentORM,
    EcosystemVersionORM,
    OrganizationMemberORM,
    OrganizationORM,
    SimulationORM,
    SystemORM,
    WorkflowORM,
)


def seed_demo_organizations(db: Session) -> None:
    """Idempotently seed canonical demo orgs & engine-generated featured simulations."""
    for org_data in load_demo_organizations():
        org_id = org_data["id"]
        existing = db.query(OrganizationORM).filter(OrganizationORM.id == org_id).first()
        if not existing:
            db.add(
                OrganizationORM(
                    id=org_id,
                    name=org_data["name"],
                    slug=org_data["slug"],
                    industry=org_data["industry"],
                    description=org_data["description"],
                    is_demo=True,
                    provenance="synthetic_demo",
                    model_version=1,
                )
            )
            for d in org_data["departments"]:
                db.add(
                    DepartmentORM(
                        id=d["id"],
                        organization_id=org_id,
                        name=d["name"],
                        description=d.get("description", ""),
                        color_hex=d.get("color_hex", "#06B6D4"),
                        provenance=d.get("provenance", "synthetic_demo"),
                    )
                )
            for s in org_data["systems"]:
                db.add(
                    SystemORM(
                        id=s["id"],
                        organization_id=org_id,
                        department_id=s["department_id"],
                        name=s["name"],
                        description=s.get("description", ""),
                        category=s["category"],
                        criticality=s.get("criticality", "medium"),
                        operational_status=s.get("operational_status", "healthy"),
                        max_capacity=float(s["max_capacity"]),
                        current_workload=float(s["current_workload"]),
                        monthly_cost=float(s.get("monthly_cost", 0)),
                        recovery_time_sec=float(s.get("recovery_time_sec", 120)),
                        metadata_json=s.get("metadata", {}),
                        provenance=s.get("provenance", "synthetic_demo"),
                        confirmed=bool(s.get("confirmed", True)),
                    )
                )
            for dep in org_data["dependencies"]:
                db.add(
                    DependencyORM(
                        id=dep["id"],
                        organization_id=org_id,
                        source_system_id=dep["source_system_id"],
                        target_system_id=dep["target_system_id"],
                        dependency_type=dep.get("dependency_type", "synchronous_api"),
                        required=bool(dep.get("required", True)),
                        strength=float(dep.get("strength", 0.8)),
                        propagation_delay_sec=float(dep.get("propagation_delay_sec", 15)),
                        fallback_system_id=dep.get("fallback_system_id"),
                        capacity_limit=dep.get("capacity_limit"),
                        provenance=dep.get("provenance", "synthetic_demo"),
                        confirmed=bool(dep.get("confirmed", True)),
                    )
                )
            for wf in org_data["workflows"]:
                db.add(
                    WorkflowORM(
                        id=wf["id"],
                        organization_id=org_id,
                        name=wf["name"],
                        description=wf.get("description", ""),
                        criticality=wf.get("criticality", "high"),
                        step_system_ids=wf.get("step_system_ids", []),
                        revenue_impact_per_hour=float(wf.get("revenue_impact_per_hour", 0)),
                        provenance=wf.get("provenance", "synthetic_demo"),
                    )
                )
            db.flush()
            snap = build_ecosystem_snapshot(db, org_id, model_version=1)
            ev = EcosystemVersionORM(
                id=f"ev_{org_id}_v1",
                organization_id=org_id,
                version_number=1,
                snapshot_json=snap.model_dump(mode="json"),
            )
            db.add(ev)
            db.flush()

        # Ensure featured engine-generated simulation exists for org_github_recovery and org_novacommerce
        if org_id in ("org_github_recovery", "org_novacommerce") and org_data.get("demo_scenarios"):
            featured_id = f"sim_featured_{org_id}"
            existing_sim = db.query(SimulationORM).filter(SimulationORM.id == featured_id).first()
            if not existing_sim:
                ev = (
                    db.query(EcosystemVersionORM)
                    .filter(EcosystemVersionORM.organization_id == org_id)
                    .order_by(EcosystemVersionORM.version_number.asc())
                    .first()
                )
                if ev:
                    snap = EcosystemSnapshot(**ev.snapshot_json)
                    sc0 = org_data["demo_scenarios"][0]
                    cmd = SimulationCommand(**sc0["command"])
                    res = ConsequenceSimulationEngine(snap).run(cmd, simulation_id=featured_id)
                    db.add(
                        SimulationORM(
                            id=featured_id,
                            organization_id=org_id,
                            ecosystem_version_id=ev.id,
                            model_version=snap.model_version,
                            engine_version=res.engine_version,
                            title=sc0["title"],
                            natural_language_prompt=sc0.get("description"),
                            command_json=cmd.model_dump(mode="json"),
                            result_json=res.model_dump(mode="json"),
                        )
                    )
    db.commit()


def clone_organization_for_user(
    db: Session,
    source_org: OrganizationORM,
    user_id: str,
    custom_name: str | None = None,
) -> OrganizationORM:
    """Clone an organization into a private, editable personal workspace owned by user_id."""
    new_org_id = f"org_{uuid.uuid4().hex[:10]}"
    slug = f"{source_org.slug}-personal-{uuid.uuid4().hex[:6]}"
    title = custom_name.strip() if custom_name else f"{source_org.name} (Personal Workspace)"

    new_org = OrganizationORM(
        id=new_org_id,
        name=title[:160],
        slug=slug[:160],
        industry=source_org.industry,
        description=source_org.description,
        is_demo=False,
        provenance=source_org.provenance,
        model_version=1,
        created_by=user_id,
    )
    db.add(new_org)
    db.flush()

    db.add(
        OrganizationMemberORM(
            id=f"mem_{uuid.uuid4().hex[:10]}",
            organization_id=new_org_id,
            user_id=user_id,
            role="owner",
        )
    )

    # Preserve canonical IDs when possible? No — PKs are global on departments/systems/dependencies/workflows,
    # so map old IDs -> new IDs and preserve metadata/source_case_study tag!
    dept_map: dict[str, str] = {}
    for d in db.query(DepartmentORM).filter(DepartmentORM.organization_id == source_org.id).all():
        nd_id = f"dept_{uuid.uuid4().hex[:10]}"
        dept_map[d.id] = nd_id
        db.add(
            DepartmentORM(
                id=nd_id,
                organization_id=new_org_id,
                name=d.name,
                description=d.description,
                color_hex=d.color_hex,
                provenance=d.provenance,
            )
        )
    db.flush()

    sys_map: dict[str, str] = {}
    for s in db.query(SystemORM).filter(SystemORM.organization_id == source_org.id).all():
        ns_id = f"sys_{uuid.uuid4().hex[:10]}"
        sys_map[s.id] = ns_id
        meta = dict(s.metadata_json or {})
        meta["canonical_system_id"] = meta.get("canonical_system_id") or s.id
        meta["canonical_org_id"] = meta.get("canonical_org_id") or source_org.id
        db.add(
            SystemORM(
                id=ns_id,
                organization_id=new_org_id,
                department_id=dept_map.get(s.department_id, next(iter(dept_map.values()))),
                name=s.name,
                description=s.description,
                category=s.category,
                criticality=s.criticality,
                operational_status=s.operational_status,
                max_capacity=s.max_capacity,
                current_workload=s.current_workload,
                monthly_cost=s.monthly_cost,
                recovery_time_sec=s.recovery_time_sec,
                metadata_json=meta,
                provenance=s.provenance,
                confirmed=s.confirmed,
            )
        )
    db.flush()

    for dep in db.query(DependencyORM).filter(DependencyORM.organization_id == source_org.id).all():
        if dep.source_system_id in sys_map and dep.target_system_id in sys_map:
            db.add(
                DependencyORM(
                    id=f"dep_{uuid.uuid4().hex[:10]}",
                    organization_id=new_org_id,
                    source_system_id=sys_map[dep.source_system_id],
                    target_system_id=sys_map[dep.target_system_id],
                    dependency_type=dep.dependency_type,
                    required=dep.required,
                    strength=dep.strength,
                    propagation_delay_sec=dep.propagation_delay_sec,
                    fallback_system_id=sys_map.get(dep.fallback_system_id) if dep.fallback_system_id else None,
                    capacity_limit=dep.capacity_limit,
                    provenance=dep.provenance,
                    confirmed=dep.confirmed,
                )
            )

    for wf in db.query(WorkflowORM).filter(WorkflowORM.organization_id == source_org.id).all():
        db.add(
            WorkflowORM(
                id=f"wf_{uuid.uuid4().hex[:10]}",
                organization_id=new_org_id,
                name=wf.name,
                description=wf.description,
                criticality=wf.criticality,
                step_system_ids=[sys_map.get(sid, sid) for sid in (wf.step_system_ids or []) if sid in sys_map],
                revenue_impact_per_hour=wf.revenue_impact_per_hour,
                provenance=wf.provenance,
            )
        )

    db.flush()
    snap = build_ecosystem_snapshot(db, new_org_id, model_version=1)
    db.add(
        EcosystemVersionORM(
            id=f"ev_{new_org_id}_v1",
            organization_id=new_org_id,
            version_number=1,
            snapshot_json=snap.model_dump(mode="json"),
        )
    )
    log_audit(db, new_org_id, user_id, "fork_personal_workspace", "organization", new_org_id, {"source_org_id": source_org.id})
    db.commit()
    return new_org


def resolve_case_study_for_org(db: Session, org: OrganizationORM) -> dict[str, Any] | None:
    """Return case study public evidence & remapped demo scenarios for canonical or forked GitHub orgs."""
    canonical_id = org.id
    systems = db.query(SystemORM).filter(SystemORM.organization_id == org.id).all()
    if canonical_id != "org_github_recovery":
        for s in systems:
            if (s.metadata_json or {}).get("canonical_org_id") == "org_github_recovery":
                canonical_id = "org_github_recovery"
                break
    if canonical_id != "org_github_recovery":
        return None
    return get_case_study("github_2018")


def remap_demo_scenarios_for_org(db: Session, org: OrganizationORM) -> list[dict[str, Any]]:
    demo_org = get_demo_organization(org.id)
    if demo_org:
        return demo_org.get("demo_scenarios", [])

    # Check if this personal workspace was forked from a canonical demo org
    systems = db.query(SystemORM).filter(SystemORM.organization_id == org.id).all()
    canonical_org_id: str | None = None
    canon_to_local: dict[str, str] = {}
    for s in systems:
        meta = s.metadata_json or {}
        if meta.get("canonical_org_id"):
            canonical_org_id = meta["canonical_org_id"]
        if meta.get("canonical_system_id"):
            canon_to_local[meta["canonical_system_id"]] = s.id
    if not canonical_org_id:
        return []
    src_demo = get_demo_organization(canonical_org_id)
    if not src_demo:
        return []

    import copy
    scenarios = copy.deepcopy(src_demo.get("demo_scenarios", []))
    for sc in scenarios:
        cmd = sc.get("command", {})
        cmd["target_system_ids"] = [canon_to_local.get(tid, tid) for tid in cmd.get("target_system_ids", [])]
        if cmd.get("replacement_system_id"):
            cmd["replacement_system_id"] = canon_to_local.get(cmd["replacement_system_id"], cmd["replacement_system_id"])
        if cmd.get("fallback_system_id"):
            cmd["fallback_system_id"] = canon_to_local.get(cmd["fallback_system_id"], cmd["fallback_system_id"])
        qp = cmd.get("queue_policy")
        if qp:
            if qp.get("priority_system_id"):
                qp["priority_system_id"] = canon_to_local.get(qp["priority_system_id"], qp["priority_system_id"])
            for q in qp.get("queues", []):
                q["system_id"] = canon_to_local.get(q["system_id"], q["system_id"])
                if q.get("downstream_system_id"):
                    q["downstream_system_id"] = canon_to_local.get(q["downstream_system_id"], q["downstream_system_id"])
    return scenarios


def build_ecosystem_snapshot(db: Session, org_id: str, model_version: int | None = None) -> EcosystemSnapshot:
    org = db.query(OrganizationORM).filter(OrganizationORM.id == org_id).first()
    mv = model_version if model_version is not None else (org.model_version if org else 1)

    depts = [
        Department(
            id=d.id,
            organization_id=d.organization_id,
            name=d.name,
            description=d.description,
            color_hex=d.color_hex,
            provenance=d.provenance,
        )
        for d in db.query(DepartmentORM).filter(DepartmentORM.organization_id == org_id).all()
    ]
    systems = [
        SystemEntity(
            id=s.id,
            organization_id=s.organization_id,
            department_id=s.department_id,
            name=s.name,
            description=s.description,
            category=s.category,
            criticality=s.criticality,
            operational_status=s.operational_status,
            max_capacity=s.max_capacity,
            current_workload=s.current_workload,
            monthly_cost=s.monthly_cost,
            recovery_time_sec=s.recovery_time_sec,
            metadata=s.metadata_json or {},
            provenance=s.provenance,
            confirmed=s.confirmed,
        )
        for s in db.query(SystemORM).filter(SystemORM.organization_id == org_id).all()
    ]
    deps = [
        DependencyEdge(
            id=e.id,
            organization_id=e.organization_id,
            source_system_id=e.source_system_id,
            target_system_id=e.target_system_id,
            dependency_type=e.dependency_type,
            required=e.required,
            strength=e.strength,
            propagation_delay_sec=e.propagation_delay_sec,
            fallback_system_id=e.fallback_system_id,
            capacity_limit=e.capacity_limit,
            provenance=e.provenance,
            confirmed=e.confirmed,
        )
        for e in db.query(DependencyORM).filter(DependencyORM.organization_id == org_id).all()
    ]
    wfs = [
        Workflow(
            id=w.id,
            organization_id=w.organization_id,
            name=w.name,
            description=w.description,
            criticality=w.criticality,
            step_system_ids=w.step_system_ids or [],
            revenue_impact_per_hour=w.revenue_impact_per_hour,
            provenance=w.provenance,
        )
        for w in db.query(WorkflowORM).filter(WorkflowORM.organization_id == org_id).all()
    ]
    return EcosystemSnapshot(
        organization_id=org_id,
        model_version=mv,
        departments=depts,
        systems=systems,
        dependencies=deps,
        workflows=wfs,
    )


def bump_model_version(db: Session, org: OrganizationORM) -> EcosystemVersionORM:
    org.model_version += 1
    db.flush()
    snap = build_ecosystem_snapshot(db, org.id, model_version=org.model_version)
    ev = EcosystemVersionORM(
        id=f"ev_{org.id}_v{org.model_version}_{uuid.uuid4().hex[:6]}",
        organization_id=org.id,
        version_number=org.model_version,
        snapshot_json=snap.model_dump(mode="json"),
    )
    db.add(ev)
    db.flush()
    return ev


def get_or_create_current_version(db: Session, org: OrganizationORM) -> EcosystemVersionORM:
    ev = (
        db.query(EcosystemVersionORM)
        .filter(
            EcosystemVersionORM.organization_id == org.id,
            EcosystemVersionORM.version_number == org.model_version,
        )
        .first()
    )
    if ev:
        return ev
    snap = build_ecosystem_snapshot(db, org.id, model_version=org.model_version)
    ev = EcosystemVersionORM(
        id=f"ev_{org.id}_v{org.model_version}_{uuid.uuid4().hex[:6]}",
        organization_id=org.id,
        version_number=org.model_version,
        snapshot_json=snap.model_dump(mode="json"),
    )
    db.add(ev)
    db.flush()
    return ev


def log_audit(
    db: Session,
    org_id: str,
    actor_id: str,
    action: str,
    entity_type: str,
    entity_id: str,
    details: dict[str, Any] | None = None,
) -> None:
    db.add(
        AuditLogORM(
            id=f"aud_{uuid.uuid4().hex[:12]}",
            organization_id=org_id,
            actor_id=actor_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details_json=details or {},
        )
    )
