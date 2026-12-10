"""Python loader for ConsequenceOS synthetic demo datasets and public case studies."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

_DATA_PATH = Path(__file__).resolve().parent.parent / "demo_data.json"


def load_demo_organizations() -> list[dict[str, Any]]:
    raw = json.loads(_DATA_PATH.read_text(encoding="utf-8"))
    return raw["organizations"]


def get_demo_organization(org_id: str) -> dict[str, Any] | None:
    for org in load_demo_organizations():
        if org["id"] == org_id:
            return org
    return None


def get_case_study(key: str = "github_2018") -> dict[str, Any] | None:
    raw = json.loads(_DATA_PATH.read_text(encoding="utf-8"))
    return raw.get("case_studies", {}).get(key)
