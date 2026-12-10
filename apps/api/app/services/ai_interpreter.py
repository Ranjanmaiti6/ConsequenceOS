"""Provider-independent AI Decision Interpreter with deterministic fallback."""

from __future__ import annotations

import json
import re
from typing import Any, Optional

import httpx
from pydantic import BaseModel, Field

from simulation_engine import (
    EcosystemSnapshot,
    SimulationActionType,
    SimulationCommand,
)

from ..config import settings


class InterpretationResponse(BaseModel):
    provider_used: str
    interpreted_title: str
    command: SimulationCommand
    confidence: float = Field(ge=0.0, le=1.0)
    requires_confirmation: bool = True
    matched_system_names: list[str] = Field(default_factory=list)
    ambiguous_matches: list[str] = Field(default_factory=list)
    explanation: str


def _match_systems(prompt: str, snapshot: EcosystemSnapshot) -> list[tuple[str, str, int]]:
    """Return [(system_id, system_name, score)] sorted by descending match strength."""
    q = prompt.lower()
    matches: list[tuple[str, str, int]] = []
    for s in snapshot.systems:
        if not s.confirmed:
            continue
        name_l = s.name.lower()
        score = 0
        if re.search(rf"\b{re.escape(name_l)}\b", q):
            score = 100 + len(name_l)
        elif name_l in q:
            score = 80 + len(name_l)
        else:
            tokens = [t for t in re.split(r"[^a-z0-9]+", name_l) if len(t) >= 3]
            hit_tokens = sum(1 for t in tokens if re.search(rf"\b{re.escape(t)}\b", q))
            if hit_tokens > 0:
                score = hit_tokens * 25
        if score > 0:
            matches.append((s.id, s.name, score))
    matches.sort(key=lambda item: -item[2])
    return matches


def deterministic_interpret(prompt: str, snapshot: EcosystemSnapshot) -> InterpretationResponse:
    """Deterministic command parser fallback — requires zero external AI API keys."""
    q = prompt.lower().strip()
    matches = _match_systems(prompt, snapshot)
    systems_by_id = {s.id: s for s in snapshot.systems if s.confirmed}

    # Determine action type via deterministic keyword rules
    action = SimulationActionType.DISABLE_SERVICE
    workload_mult: Optional[float] = None
    cap_factor: Optional[float] = None
    recovery_sec: Optional[float] = None
    replacement_id: Optional[str] = None
    fallback_id: Optional[str] = None
    missing_info: list[str] = []
    assumptions: list[str] = []

    if any(w in q for w in ("phased", "migrate", "migration", "transition")):
        action = SimulationActionType.PHASED_MIGRATION
    elif any(w in q for w in ("replace", "swap", "cutover")):
        action = SimulationActionType.REPLACE_SERVICE
    elif any(w in q for w in ("fallback", "failover", "backup")):
        action = SimulationActionType.INTRODUCE_FALLBACK
    elif any(w in q for w in ("discontinue", "remove", "decommission", "retire", "delete", "sunset", "drop")):
        action = SimulationActionType.REMOVE_SERVICE
    elif any(w in q for w in ("surge", "spike", "traffic", "load", "workload", "increase")):
        action = SimulationActionType.INCREASE_WORKLOAD
        pct_match = re.search(r"(\d+(?:\.\d+)?)\s*%", q)
        mult_match = re.search(r"(\d+(?:\.\d+)?)\s*x\b", q)
        if mult_match:
            workload_mult = float(mult_match.group(1))
        elif pct_match:
            pct = float(pct_match.group(1))
            workload_mult = round(1.0 + pct / 100.0, 2) if ("increase" in q or "above" in q or "surge" in q) else round(pct / 100.0, 2)
        else:
            workload_mult = 3.0
            assumptions.append("No explicit traffic percentage provided; defaulted to 3.0x baseline traffic.")
    elif any(w in q for w in ("capacity", "throttle", "reduce", "shrink", "limit")):
        action = SimulationActionType.REDUCE_CAPACITY
        pct_match = re.search(r"(\d+(?:\.\d+)?)\s*%", q)
        if pct_match:
            pct = float(pct_match.group(1))
            cap_factor = max(0.05, min(1.0, round(pct / 100.0, 2)))
        else:
            cap_factor = 0.5
            assumptions.append("No target capacity percentage provided; defaulted to 50% capacity.")
    elif any(w in q for w in ("dependency", "optional", "decouple")):
        action = SimulationActionType.CHANGE_DEPENDENCY
    else:
        action = SimulationActionType.DISABLE_SERVICE

    # Check recovery window mention e.g. "for 120 seconds" or "for 2 minutes"
    sec_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b", q)
    min_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)\b", q)
    if sec_match and action == SimulationActionType.DISABLE_SERVICE:
        recovery_sec = float(sec_match.group(1))
    elif min_match and action == SimulationActionType.DISABLE_SERVICE:
        recovery_sec = float(min_match.group(1)) * 60.0

    ambiguous: list[str] = []
    if not matches:
        # Fallback to highest criticality confirmed system only as a flagged suggestion requiring confirmation
        confirmed = [s for s in snapshot.systems if s.confirmed]
        if not confirmed:
            raise ValueError("Ecosystem has no confirmed systems to simulate.")
        target_ids = [confirmed[0].id]
        matched_names = [confirmed[0].name]
        ambiguous = [s.name for s in confirmed[:4]]
        missing_info.append(
            f"Could not unambiguously identify a system from prompt '{prompt}'. Selected '{confirmed[0].name}' as provisional suggestion — please confirm or adjust target system."
        )
        confidence = 0.35
    else:
        primary_id, primary_name, top_score = matches[0]
        target_ids = [primary_id]
        matched_names = [primary_name]
        if len(matches) > 1 and matches[1][2] >= top_score - 15:
            ambiguous = [m[1] for m in matches[:3]]
        # If migration/replace/fallback, see if a second system was mentioned as target/replacement
        if action in (
            SimulationActionType.PHASED_MIGRATION,
            SimulationActionType.REPLACE_SERVICE,
            SimulationActionType.INTRODUCE_FALLBACK,
        ):
            if len(matches) > 1:
                second_id = matches[1][0]
                if action == SimulationActionType.INTRODUCE_FALLBACK:
                    fallback_id = second_id
                else:
                    replacement_id = second_id
            else:
                # Look for a compatible standby candidate
                standby = next(
                    (
                        s
                        for s in systems_by_id.values()
                        if s.id != primary_id and ("replacement" in s.name.lower() or "standby" in s.name.lower())
                    ),
                    None,
                )
                if standby:
                    if action == SimulationActionType.INTRODUCE_FALLBACK:
                        fallback_id = standby.id
                    else:
                        replacement_id = standby.id
                    assumptions.append(f"Matched standby candidate '{standby.name}' for transition.")
                else:
                    missing_info.append("Specify a replacement or fallback system ID for full mitigation modeling.")
        confidence = 0.88 if not ambiguous and not missing_info else 0.65

    cmd = SimulationCommand(
        action_type=action,
        target_system_ids=target_ids,
        replacement_system_id=replacement_id,
        fallback_system_id=fallback_id,
        workload_multiplier=workload_mult,
        capacity_factor=cap_factor,
        migration_phase_sec=45.0 if action == SimulationActionType.PHASED_MIGRATION else None,
        recovery_window_sec=recovery_sec,
        assumptions=assumptions,
        missing_information=missing_info,
    )
    title = f"{action.value.replace('_', ' ').title()}: {', '.join(matched_names)}"
    return InterpretationResponse(
        provider_used="deterministic",
        interpreted_title=title,
        command=cmd,
        confidence=confidence,
        requires_confirmation=True,
        matched_system_names=matched_names,
        ambiguous_matches=ambiguous,
        explanation=(
            f"Parsed decision into `{action.value}` targeting {', '.join(matched_names)}. "
            "Review and confirm parameters before executing the simulation engine."
        ),
    )


async def interpret_natural_language_decision(
    prompt: str,
    snapshot: EcosystemSnapshot,
) -> InterpretationResponse:
    """Interpret user request via Gemini (if configured) or deterministic fallback."""
    if settings.ai_provider == "gemini" and settings.gemini_api_key:
        try:
            return await _gemini_interpret(prompt, snapshot)
        except Exception:
            # Safe automatic fallback to deterministic parser
            resp = deterministic_interpret(prompt, snapshot)
            resp.command.assumptions.append("Gemini provider unavailable or returned invalid schema; used deterministic fallback.")
            return resp
    return deterministic_interpret(prompt, snapshot)


async def _gemini_interpret(prompt: str, snapshot: EcosystemSnapshot) -> InterpretationResponse:
    system_catalog = [
        {"id": s.id, "name": s.name, "category": s.category.value, "department_id": s.department_id}
        for s in snapshot.systems
        if s.confirmed
    ]
    instruction = (
        "You are a decision command parser for ConsequenceOS. "
        "Map the user's request strictly to the provided system catalog and return ONLY JSON matching: "
        "{action_type: one of [disable_service, remove_service, increase_workload, reduce_capacity, change_dependency, replace_service, introduce_fallback, phased_migration], "
        "target_system_ids: string[], replacement_system_id: string|null, fallback_system_id: string|null, "
        "workload_multiplier: number|null, capacity_factor: number|null, recovery_window_sec: number|null, "
        "assumptions: string[], missing_information: string[], confidence: number, explanation: string}. "
        f"Catalog: {json.dumps(system_catalog)}"
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
    async with httpx.AsyncClient(timeout=12.0) as client:
        r = await client.post(
            url,
            params={"key": settings.gemini_api_key},
            json={
                "contents": [{"parts": [{"text": f"{instruction}\n\nUser request: {prompt}"}]}],
                "generationConfig": {"responseMimeType": "application/json", "temperature": 0.1},
            },
        )
        r.raise_for_status()
        data = r.json()
    text = data["candidates"][0]["content"]["parts"][0]["text"]
    parsed: dict[str, Any] = json.loads(text)

    # Validate every returned ID against actual ecosystem
    valid_ids = {s.id for s in snapshot.systems if s.confirmed}
    target_ids = [tid for tid in parsed.get("target_system_ids", []) if tid in valid_ids]
    if not target_ids:
        return deterministic_interpret(prompt, snapshot)

    rep_id = parsed.get("replacement_system_id")
    if rep_id not in valid_ids:
        rep_id = None
    fb_id = parsed.get("fallback_system_id")
    if fb_id not in valid_ids:
        fb_id = None

    cmd = SimulationCommand(
        action_type=SimulationActionType(parsed["action_type"]),
        target_system_ids=target_ids,
        replacement_system_id=rep_id,
        fallback_system_id=fb_id,
        workload_multiplier=parsed.get("workload_multiplier"),
        capacity_factor=parsed.get("capacity_factor"),
        recovery_window_sec=parsed.get("recovery_window_sec"),
        assumptions=list(parsed.get("assumptions", [])),
        missing_information=list(parsed.get("missing_information", [])),
    )
    names = [s.name for s in snapshot.systems if s.id in target_ids]
    return InterpretationResponse(
        provider_used=f"gemini:{settings.gemini_model}",
        interpreted_title=f"{cmd.action_type.value.replace('_', ' ').title()}: {', '.join(names)}",
        command=cmd,
        confidence=float(parsed.get("confidence", 0.85)),
        requires_confirmation=True,
        matched_system_names=names,
        ambiguous_matches=[],
        explanation=str(parsed.get("explanation", "Interpreted via Gemini structured JSON schema.")),
    )
