"""Validated CSV & JSON ecosystem importer with duplicate detection and dry-run preview."""

from __future__ import annotations

import csv
import io
import json
import uuid
from typing import Any

from pydantic import BaseModel, Field

from simulation_engine import CriticalityLevel, DependencyType, SystemCategory

from ..config import settings


class ImportErrorItem(BaseModel):
    row: int
    entity_type: str
    message: str


class ImportPreviewSummary(BaseModel):
    valid: bool
    format: str
    systems_to_add: list[dict[str, Any]] = Field(default_factory=list)
    dependencies_to_add: list[dict[str, Any]] = Field(default_factory=list)
    duplicates_skipped: list[str] = Field(default_factory=list)
    errors: list[ImportErrorItem] = Field(default_factory=list)


def _validate_system_row(
    row: dict[str, Any],
    row_idx: int,
    existing_names: set[str],
    existing_ids: set[str],
    dept_ids: set[str],
    default_dept_id: str,
) -> tuple[dict[str, Any] | None, str | None, ImportErrorItem | None]:
    name = str(row.get("name", "")).strip()
    if not name:
        return None, None, ImportErrorItem(row=row_idx, entity_type="system", message="Missing required 'name'.")
    sid = str(row.get("id") or f"sys_imp_{uuid.uuid4().hex[:8]}").strip()
    if sid in existing_ids or name.lower() in existing_names:
        return None, f"System '{name}' ({sid}) already exists.", None

    cat_raw = str(row.get("category", "application")).strip().lower()
    try:
        cat = SystemCategory(cat_raw).value
    except ValueError:
        return None, None, ImportErrorItem(
            row=row_idx,
            entity_type="system",
            message=f"Invalid category '{cat_raw}'. Must be one of {[c.value for c in SystemCategory]}.",
        )

    crit_raw = str(row.get("criticality", "medium")).strip().lower()
    try:
        crit = CriticalityLevel(crit_raw).value
    except ValueError:
        return None, None, ImportErrorItem(row=row_idx, entity_type="system", message=f"Invalid criticality '{crit_raw}'.")

    try:
        max_cap = float(row.get("max_capacity", 1000))
        workload = float(row.get("current_workload", 300))
        cost = float(row.get("monthly_cost", 0))
    except (TypeError, ValueError):
        return None, None, ImportErrorItem(row=row_idx, entity_type="system", message="Numeric fields (max_capacity, current_workload, monthly_cost) must be valid numbers.")

    if max_cap <= 0 or workload < 0:
        return None, None, ImportErrorItem(row=row_idx, entity_type="system", message="max_capacity must be > 0 and current_workload >= 0.")

    dept_id = str(row.get("department_id", "")).strip()
    if dept_id not in dept_ids:
        dept_id = default_dept_id

    return {
        "id": sid,
        "name": name,
        "description": str(row.get("description", "")).strip(),
        "category": cat,
        "department_id": dept_id,
        "criticality": crit,
        "max_capacity": max_cap,
        "current_workload": workload,
        "monthly_cost": cost,
        "recovery_time_sec": float(row.get("recovery_time_sec", 120)),
        "provenance": "imported",
    }, None, None


def parse_and_validate_import(
    raw_bytes: bytes,
    fmt: str,
    existing_system_ids: set[str],
    existing_system_names: set[str],
    existing_dept_ids: set[str],
    default_dept_id: str,
) -> ImportPreviewSummary:
    if len(raw_bytes) > settings.max_import_bytes:
        raise ValueError(f"Import payload exceeds maximum allowed size of {settings.max_import_bytes} bytes.")

    text = raw_bytes.decode("utf-8", errors="strict")
    systems_to_add: list[dict[str, Any]] = []
    deps_to_add: list[dict[str, Any]] = []
    duplicates: list[str] = []
    errors: list[ImportErrorItem] = []

    seen_ids = set(existing_system_ids)
    seen_names = {n.lower() for n in existing_system_names}
    name_to_id: dict[str, str] = {}

    if fmt == "json":
        try:
            payload = json.loads(text)
        except json.JSONDecodeError as exc:
            return ImportPreviewSummary(
                valid=False,
                format="json",
                errors=[ImportErrorItem(row=0, entity_type="file", message=f"Invalid JSON: {exc}")],
            )
        if not isinstance(payload, dict):
            return ImportPreviewSummary(
                valid=False,
                format="json",
                errors=[ImportErrorItem(row=0, entity_type="file", message="Root JSON value must be an object with 'systems' and optional 'dependencies'.")],
            )
        raw_systems = payload.get("systems", [])
        raw_deps = payload.get("dependencies", [])
        if not isinstance(raw_systems, list) or not isinstance(raw_deps, list):
            return ImportPreviewSummary(
                valid=False,
                format="json",
                errors=[ImportErrorItem(row=0, entity_type="file", message="'systems' and 'dependencies' must be arrays.")],
            )
        for idx, row in enumerate(raw_systems, start=1):
            if not isinstance(row, dict):
                errors.append(ImportErrorItem(row=idx, entity_type="system", message="System entry must be an object."))
                continue
            item, dup, err = _validate_system_row(row, idx, seen_names, seen_ids, existing_dept_ids, default_dept_id)
            if err:
                errors.append(err)
            elif dup:
                duplicates.append(dup)
            elif item:
                systems_to_add.append(item)
                seen_ids.add(item["id"])
                seen_names.add(item["name"].lower())
                name_to_id[item["name"].lower()] = item["id"]

        for idx, drow in enumerate(raw_deps, start=1):
            if not isinstance(drow, dict):
                errors.append(ImportErrorItem(row=idx, entity_type="dependency", message="Dependency entry must be an object."))
                continue
            src = str(drow.get("source_system_id", "")).strip()
            tgt = str(drow.get("target_system_id", "")).strip()
            if src not in seen_ids and src.lower() in name_to_id:
                src = name_to_id[src.lower()]
            if tgt not in seen_ids and tgt.lower() in name_to_id:
                tgt = name_to_id[tgt.lower()]
            if src not in seen_ids or tgt not in seen_ids:
                errors.append(ImportErrorItem(row=idx, entity_type="dependency", message=f"Unknown source '{src}' or target '{tgt}'."))
                continue
            if src == tgt:
                errors.append(ImportErrorItem(row=idx, entity_type="dependency", message="Self-dependency is not permitted."))
                continue
            dep_type_raw = str(drow.get("dependency_type", "synchronous_api")).strip().lower()
            try:
                dep_type = DependencyType(dep_type_raw).value
            except ValueError:
                errors.append(ImportErrorItem(row=idx, entity_type="dependency", message=f"Invalid dependency_type '{dep_type_raw}'."))
                continue
            deps_to_add.append({
                "id": str(drow.get("id") or f"dep_imp_{uuid.uuid4().hex[:8]}"),
                "source_system_id": src,
                "target_system_id": tgt,
                "dependency_type": dep_type,
                "required": bool(drow.get("required", True)),
                "strength": float(drow.get("strength", 0.8)),
                "propagation_delay_sec": float(drow.get("propagation_delay_sec", 15)),
                "provenance": "imported",
            })

    elif fmt == "csv":
        reader = csv.DictReader(io.StringIO(text))
        if not reader.fieldnames or "name" not in reader.fieldnames:
            return ImportPreviewSummary(
                valid=False,
                format="csv",
                errors=[ImportErrorItem(row=1, entity_type="file", message="CSV must include a header row with at least 'name' and 'category'.")],
            )
        for idx, row in enumerate(reader, start=2):
            item, dup, err = _validate_system_row(row, idx, seen_names, seen_ids, existing_dept_ids, default_dept_id)
            if err:
                errors.append(err)
            elif dup:
                duplicates.append(dup)
            elif item:
                systems_to_add.append(item)
                seen_ids.add(item["id"])
                seen_names.add(item["name"].lower())
    else:
        raise ValueError(f"Unsupported import format '{fmt}'. Use 'csv' or 'json'.")

    return ImportPreviewSummary(
        valid=len(errors) == 0,
        format=fmt,
        systems_to_add=systems_to_add,
        dependencies_to_add=deps_to_add,
        duplicates_skipped=duplicates,
        errors=errors,
    )
