"""Snapshot-backed report synthesis and JSON/CSV/PDF export service."""

from __future__ import annotations

import csv
import io
from typing import Any


def build_report_payload(
    org_name: str,
    sim_title: str,
    sim_result: dict[str, Any],
    snapshot_json: dict[str, Any],
    strategies: list[dict[str, Any]] | None = None,
    case_study: dict[str, Any] | None = None,
    comparison: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Assemble a reproducible report grounded solely in simulation snapshot data."""
    unavail = sim_result.get("unavailable_system_ids", [])
    degraded = sim_result.get("degraded_system_ids", [])
    warnings = sim_result.get("warning_system_ids", [])
    direct = sim_result.get("directly_affected_ids", [])
    indirect = sim_result.get("indirectly_affected_ids", [])
    workflows = sim_result.get("affected_workflows", [])
    disrupted_wfs = [w for w in workflows if w.get("peak_status") == "disrupted" or w.get("status") == "disrupted"]
    cost = sim_result.get("estimated_downtime_cost")
    queue_metrics = sim_result.get("queue_metrics", [])

    # Department breakdown
    dept_lookup = {d["id"]: d for d in snapshot_json.get("departments", [])}
    dept_counts: dict[str, dict[str, Any]] = {}
    for d in snapshot_json.get("departments", []):
        dept_counts[d["id"]] = {
            "department_id": d["id"],
            "department_name": d["name"],
            "color_hex": d.get("color_hex", "#06B6D4"),
            "total": 0,
            "unavailable": 0,
            "degraded": 0,
            "warning": 0,
            "healthy": 0,
        }
    for imp in sim_result.get("system_impacts", []):
        did = imp.get("department_id", "")
        if did not in dept_counts:
            dept_counts[did] = {
                "department_id": did,
                "department_name": dept_lookup.get(did, {}).get("name", "General"),
                "color_hex": "#06B6D4",
                "total": 0,
                "unavailable": 0,
                "degraded": 0,
                "warning": 0,
                "healthy": 0,
            }
        bucket = dept_counts[did]
        bucket["total"] += 1
        st = imp.get("final_state", "healthy")
        if st == "unavailable":
            bucket["unavailable"] += 1
        elif st == "degraded":
            bucket["degraded"] += 1
        elif st == "warning":
            bucket["warning"] += 1
        else:
            bucket["healthy"] += 1

    cost_clause = (
        f" Time-integrated operational exposure is ${cost:,.2f}."
        if cost is not None
        else " Financial exposure is omitted (no hourly cost rate published or configured)."
    )
    exec_summary = (
        f"Run {sim_result.get('simulation_id', '')} ('{sim_title}') for {org_name} "
        f"(Model v{sim_result.get('model_version', 1)}, Engine v{sim_result.get('engine_version', '1.0.0')}) "
        f"ended with {len(unavail)} unavailable, {len(degraded)} degraded, and {len(warnings)} warning systems "
        f"across {len(direct)} direct and {len(indirect)} indirect dependencies; {len(disrupted_wfs)} workflow(s) experienced disruption."
        + cost_clause
    )

    if queue_metrics:
        q_clauses = []
        for q in queue_metrics:
            d_txt = f"drained at {q['time_to_drain_min']:.0f} min" if q.get("drained") else "did not drain within horizon"
            q_clauses.append(f"{q['system_name']}: {d_txt} (avg wait {q['avg_wait_min']} min)")
        exec_summary += " Queue recovery summary — " + "; ".join(q_clauses) + "."

    evidence_sources: list[dict[str, str]] = []
    if case_study:
        evidence_sources.append({
            "label": "Historical Incident Analysis (Oct 21–22, 2018)",
            "url": case_study.get("historical_source_url", ""),
            "scope": "Historical observations & operator pauses",
        })
        evidence_sources.append({
            "label": "GitHub Status Public Components",
            "url": case_study.get("status_source_url", ""),
            "scope": "Current public component names only (separate from 2018 evidence)",
        })

    next_steps = [
        "Inspect workflow peak impact, disruption duration, and recovery timestamps in the interactive timeline.",
        "Compare Policy A (Shared Budget) and Policy B (Priority Window) in Parallel Futures under varied capacity assumptions.",
    ]
    if sim_result.get("missing_information"):
        next_steps.append("Review illustrative assumptions and unpublished metadata flagged in Missing Information.")

    return {
        "run_id": sim_result.get("simulation_id"),
        "baseline_model_version": sim_result.get("model_version", 1),
        "organization_name": org_name,
        "simulation_title": sim_title,
        "executive_summary": exec_summary,
        "baseline_snapshot": snapshot_json,
        "simulation_result": sim_result,
        "department_breakdown": list(dept_counts.values()),
        "alternative_strategies": strategies or [],
        "case_study": case_study,
        "comparison": comparison,
        "evidence_sources": evidence_sources,
        "recommended_next_steps": next_steps,
    }


def export_report_csv(report_json: dict[str, Any]) -> str:
    """Render run metadata, assumptions, sources, queue metrics, workflow delays, and events into CSV."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    sim = report_json.get("simulation_result", {})

    writer.writerow(["SECTION", "KEY", "VALUE"])
    writer.writerow(["META", "run_id", report_json.get("run_id") or sim.get("simulation_id")])
    writer.writerow(["META", "baseline_model_version", report_json.get("baseline_model_version") or sim.get("model_version")])
    writer.writerow(["META", "engine_version", sim.get("engine_version")])
    writer.writerow(["META", "organization_name", report_json.get("organization_name")])
    writer.writerow(["META", "cost_estimation_basis", sim.get("cost_estimation_basis")])

    for idx, a in enumerate(sim.get("assumptions", []), start=1):
        writer.writerow(["ASSUMPTION", f"A{idx}", a])
    for src in report_json.get("evidence_sources", []):
        writer.writerow(["SOURCE", src.get("label"), f"{src.get('url')} ({src.get('scope')})"])

    if sim.get("queue_metrics"):
        writer.writerow([])
        writer.writerow(["SECTION", "QUEUE_NAME", "INITIAL_BACKLOG", "PEAK_BACKLOG", "FINAL_BACKLOG", "DRAINED", "TIME_TO_DRAIN_MIN", "AVG_WAIT_MIN", "MAX_WAIT_MIN", "PROVENANCE"])
        for q in sim.get("queue_metrics", []):
            writer.writerow([
                "QUEUE_METRIC",
                q.get("system_name"),
                q.get("initial_backlog"),
                q.get("peak_backlog"),
                q.get("final_backlog"),
                q.get("drained"),
                q.get("time_to_drain_min"),
                q.get("avg_wait_min"),
                q.get("max_wait_min"),
                q.get("input_provenance"),
            ])

    writer.writerow([])
    writer.writerow(["SECTION", "WORKFLOW_NAME", "PEAK_STATUS", "FINAL_STATUS", "DISRUPTION_SEC", "DEGRADED_SEC", "MODELED_EXPOSURE", "FORMULA"])
    for wf in sim.get("affected_workflows", []):
        writer.writerow([
            "WORKFLOW_IMPACT",
            wf.get("workflow_name"),
            wf.get("peak_status"),
            wf.get("final_status"),
            wf.get("disruption_duration_sec"),
            wf.get("degraded_duration_sec"),
            wf.get("modeled_exposure") if wf.get("modeled_exposure") is not None else "unavailable",
            wf.get("exposure_formula"),
        ])

    writer.writerow([])
    writer.writerow(["SECTION", "SYSTEM_ID", "SYSTEM_NAME", "SCOPE", "WORST_STATE", "FINAL_STATE", "FIRST_IMPACT_SEC", "EXPLANATION"])
    for imp in sim.get("system_impacts", []):
        writer.writerow([
            "SYSTEM_IMPACT",
            imp.get("system_id"),
            imp.get("system_name"),
            imp.get("impact_scope"),
            imp.get("worst_state"),
            imp.get("final_state"),
            imp.get("first_impact_sec"),
            imp.get("explanation"),
        ])

    writer.writerow([])
    writer.writerow(["SECTION", "EVENT_ID", "SIM_TIME_SEC", "SYSTEM_NAME", "PREV_STATE", "NEW_STATE", "CAUSE_SYSTEM_ID", "REASON"])
    for evt in sim.get("events", []):
        writer.writerow([
            "EVENT",
            evt.get("event_id"),
            evt.get("sim_time_sec"),
            evt.get("system_name"),
            evt.get("previous_state"),
            evt.get("new_state"),
            evt.get("cause_system_id"),
            evt.get("reason"),
        ])
    return buf.getvalue()


def _pdf_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def export_report_pdf(title: str, report_json: dict[str, Any]) -> bytes:
    """Generate a clean, valid PDF 1.4 impact report containing run ID, model version, assumptions, sources, and timeline."""
    sim = report_json.get("simulation_result", {})
    run_id = report_json.get("run_id") or sim.get("simulation_id")
    mv = report_json.get("baseline_model_version") or sim.get("model_version", 1)

    lines: list[str] = [
        f"CONSEQUENCEOS IMPACT REPORT -- {title}",
        f"Run ID: {run_id} | Baseline Model v{mv} | Engine v{sim.get('engine_version', '1.0.0')}",
        f"Organization: {report_json.get('organization_name', '')}",
        "Note: Static PDF export. Open web report for live interactive 3D Digital Twin.",
        "-" * 88,
        "EXECUTIVE SUMMARY:",
    ]

    summary = str(report_json.get("executive_summary", ""))
    while summary:
        lines.append(summary[:90])
        summary = summary[90:]

    cost = sim.get("estimated_downtime_cost")
    lines.append("-" * 88)
    lines.append(
        f"Financial Exposure: ${cost:,.2f}" if cost is not None else "Financial Exposure: Unavailable (no cost rate published)"
    )

    if sim.get("queue_metrics"):
        lines.append("QUEUE RECOVERY METRICS:")
        for q in sim.get("queue_metrics", []):
            drain_s = f"{q['time_to_drain_min']:.0f} min" if q.get("drained") else "DID NOT DRAIN"
            lines.append(
                f"  * {q['system_name']}: drain={drain_s}, avg_wait={q['avg_wait_min']}m, max_wait={q['max_wait_min']}m"
            )

    lines.append("WORKFLOW IMPACT OVER TIME:")
    for wf in sim.get("affected_workflows", []):
        lines.append(
            f"  * {wf.get('workflow_name')}: peak={wf.get('peak_status')}, final={wf.get('final_status')}, disrupted={wf.get('disruption_duration_sec')}s"
        )

    lines.append("-" * 88)
    lines.append("ASSUMPTIONS & SOURCES:")
    for a in sim.get("assumptions", [])[:5]:
        lines.append(f"  - {a[:86]}")
    for src in report_json.get("evidence_sources", []):
        lines.append(f"  * {src.get('label')}: {src.get('url')}")

    lines.append("-" * 88)
    lines.append("PROPAGATION TIMELINE (FIRST 12 EVENTS):")
    for evt in sim.get("events", [])[:12]:
        msg = f"  T+{evt['sim_time_sec']}s | {evt['system_name']}: {evt['previous_state']} -> {evt['new_state']}"
        lines.append(msg[:92])

    content_ops = ["BT", "/F1 10 Tf", "40 760 Td", "13 TL"]
    for idx, line in enumerate(lines[:54]):
        safe = _pdf_escape(line.encode("latin-1", "replace").decode("latin-1"))
        if idx == 0:
            content_ops.append(f"/F1 12.5 Tf ({safe}) Tj /F1 9 Tf T*")
        else:
            content_ops.append(f"({safe}) Tj T*")
    content_ops.append("ET")
    stream_bytes = "\n".join(content_ops).encode("latin-1")

    objects = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        f"4 0 obj << /Length {len(stream_bytes)} >> stream\n".encode("latin-1") + stream_bytes + b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]

    pdf = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = [0]
    for obj in objects:
        offsets.append(len(pdf))
        pdf.extend(obj)

    xref_pos = len(pdf)
    pdf.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("latin-1"))
    for off in offsets[1:]:
        pdf.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
    pdf.extend(
        f"trailer << /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1")
    )
    return bytes(pdf)
