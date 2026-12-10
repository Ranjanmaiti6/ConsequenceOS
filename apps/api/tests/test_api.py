"""FastAPI backend, auth, tenant isolation, import, and E2E simulation/report tests."""

from __future__ import annotations

import os
import sys
from pathlib import Path

os.environ["CONSEQUENCEOS_ENV"] = "test"

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "packages/simulation-engine"))
sys.path.insert(0, str(ROOT / "packages/demo-data"))
sys.path.insert(0, str(ROOT / "apps/api"))

from app.database import Base, get_db
from app.main import app
from app.repositories.ecosystem_repo import seed_demo_organizations


@pytest.fixture()
def client():
    test_engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    Base.metadata.create_all(bind=test_engine)

    db = TestingSessionLocal()
    seed_demo_organizations(db)
    db.close()

    def override_get_db():
        s = TestingSessionLocal()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _signup(client: TestClient, email: str, name: str) -> str:
    r = client.post("/api/v1/auth/signup", json={"email": email, "password": "Password123!", "full_name": name})
    assert r.status_code == 201, r.text
    return r.json()["access_token"]


def test_health_and_seeded_demo_orgs(client: TestClient):
    assert client.get("/health").status_code == 200
    r = client.get("/api/v1/orgs")
    assert r.status_code == 200
    ids = {o["id"] for o in r.json()}
    assert "org_novacommerce" in ids
    assert "org_aerogrid" in ids

    eco = client.get("/api/v1/orgs/org_novacommerce/ecosystem")
    assert eco.status_code == 200
    data = eco.json()
    assert len(data["systems"]) == 16
    assert len(data["departments"]) == 5


def test_multi_tenant_isolation(client: TestClient):
    token_a = _signup(client, "alice@corp.io", "Alice")
    token_b = _signup(client, "bob@rival.io", "Bob")

    org_res = client.post(
        "/api/v1/orgs",
        json={"name": "Alice Private FinTech", "industry": "FinTech"},
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert org_res.status_code == 201
    org_id = org_res.json()["id"]

    # Bob cannot read Alice's org
    r_read = client.get(f"/api/v1/orgs/{org_id}/ecosystem", headers={"Authorization": f"Bearer {token_b}"})
    assert r_read.status_code == 403

    # Bob cannot create a system in Alice's org
    r_mut = client.post(
        f"/api/v1/orgs/{org_id}/departments",
        json={"name": "Breach"},
        headers={"Authorization": f"Bearer {token_b}"},
    )
    assert r_mut.status_code == 403

    # Unauthenticated access is also rejected
    r_anon = client.get(f"/api/v1/orgs/{org_id}/ecosystem")
    assert r_anon.status_code == 401


def test_invalid_and_valid_imports_with_duplicate_detection(client: TestClient):
    token = _signup(client, "importer@corp.io", "Importer")
    org = client.post(
        "/api/v1/orgs",
        json={"name": "Import Org"},
        headers={"Authorization": f"Bearer {token}"},
    ).json()
    org_id = org["id"]

    # Invalid CSV
    bad = client.post(
        f"/api/v1/orgs/{org_id}/import/preview",
        json={"format": "csv", "content": "wrong_col\nfoo"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert bad.status_code == 200
    assert bad.json()["valid"] is False
    assert len(bad.json()["errors"]) >= 1

    # Valid CSV
    csv_payload = (
        "name,category,criticality,max_capacity,current_workload,monthly_cost\n"
        "Billing API,api,high,5000,1200,1800\n"
        "Billing API,api,high,5000,1200,1800\n"
        "Ledger DB,database,critical,8000,2500,3200\n"
    )
    commit = client.post(
        f"/api/v1/orgs/{org_id}/import/commit",
        json={"format": "csv", "content": csv_payload},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert commit.status_code == 200
    assert commit.json()["imported_systems"] == 2
    assert len(commit.json()["duplicates_skipped"]) == 1


def test_ai_inferred_dependency_requires_confirmation(client: TestClient):
    token = _signup(client, "confirm@corp.io", "Confirmer")
    org_id = client.post(
        "/api/v1/orgs",
        json={"name": "Confirm Org"},
        headers={"Authorization": f"Bearer {token}"},
    ).json()["id"]
    hdrs = {"Authorization": f"Bearer {token}"}
    dept_id = client.get(f"/api/v1/orgs/{org_id}/ecosystem", headers=hdrs).json()["departments"][0]["id"]

    s1 = client.post(
        f"/api/v1/orgs/{org_id}/systems",
        json={"department_id": dept_id, "name": "Auth Core", "category": "auth", "max_capacity": 1000, "current_workload": 300},
        headers=hdrs,
    ).json()["id"]
    s2 = client.post(
        f"/api/v1/orgs/{org_id}/systems",
        json={"department_id": dept_id, "name": "Portal UI", "category": "application", "max_capacity": 1000, "current_workload": 300},
        headers=hdrs,
    ).json()["id"]

    # Add AI-inferred dependency (unconfirmed by default)
    dep = client.post(
        f"/api/v1/orgs/{org_id}/dependencies",
        json={"source_system_id": s1, "target_system_id": s2, "provenance": "ai_inferred", "required": True, "strength": 0.9},
        headers=hdrs,
    ).json()
    assert dep["confirmed"] is False

    # Simulation BEFORE confirmation: s2 is NOT affected
    sim1 = client.post(
        f"/api/v1/orgs/{org_id}/simulations/run",
        json={"title": "Before confirm", "command": {"action_type": "remove_service", "target_system_ids": [s1]}},
        headers=hdrs,
    ).json()["result"]
    assert s2 not in sim1["unavailable_system_ids"]

    # Confirm dependency
    assert client.post(f"/api/v1/orgs/{org_id}/dependencies/{dep['id']}/confirm", headers=hdrs).status_code == 200

    # Simulation AFTER confirmation: s2 IS affected
    sim2 = client.post(
        f"/api/v1/orgs/{org_id}/simulations/run",
        json={"title": "After confirm", "command": {"action_type": "remove_service", "target_system_ids": [s1]}},
        headers=hdrs,
    ).json()["result"]
    assert s2 in sim2["unavailable_system_ids"]


def test_full_e2e_lifecycle_create_simulate_modify_compare_report_export(client: TestClient):
    token = _signup(client, "architect@acme.io", "Lead Architect")
    hdrs = {"Authorization": f"Bearer {token}"}

    # 1. Create organization
    org = client.post(
        "/api/v1/orgs",
        json={"name": "Acme Cloud", "industry": "SaaS"},
        headers=hdrs,
    ).json()
    org_id = org["id"]
    dept_id = client.get(f"/api/v1/orgs/{org_id}/ecosystem", headers=hdrs).json()["departments"][0]["id"]

    # 2. Add systems
    crm = client.post(
        f"/api/v1/orgs/{org_id}/systems",
        json={"department_id": dept_id, "name": "CRM", "category": "application", "criticality": "high", "max_capacity": 4000, "current_workload": 1500},
        headers=hdrs,
    ).json()
    support = client.post(
        f"/api/v1/orgs/{org_id}/systems",
        json={"department_id": dept_id, "name": "Support Desk", "category": "application", "criticality": "medium", "max_capacity": 3000, "current_workload": 900},
        headers=hdrs,
    ).json()
    crm_alt = client.post(
        f"/api/v1/orgs/{org_id}/systems",
        json={"department_id": dept_id, "name": "CRM Standby", "category": "external", "criticality": "medium", "max_capacity": 6000, "current_workload": 200},
        headers=hdrs,
    ).json()

    # 3. Connect dependencies
    client.post(
        f"/api/v1/orgs/{org_id}/dependencies",
        json={"source_system_id": crm["id"], "target_system_id": support["id"], "required": True, "strength": 0.9, "propagation_delay_sec": 10},
        headers=hdrs,
    )

    # 4. Natural-language interpret + Run simulation
    interp = client.post(
        f"/api/v1/orgs/{org_id}/simulations/interpret",
        json={"prompt": "What happens if we discontinue our CRM service?"},
        headers=hdrs,
    ).json()
    assert interp["command"]["action_type"] == "remove_service"
    assert crm["id"] in interp["command"]["target_system_ids"]

    sim1_resp = client.post(
        f"/api/v1/orgs/{org_id}/simulations/run",
        json={"title": "Remove CRM v1", "command": interp["command"]},
        headers=hdrs,
    ).json()
    sim1_id = sim1_resp["simulation"]["id"]
    assert set(sim1_resp["result"]["unavailable_system_ids"]) == {crm["id"], support["id"]}

    # 5. Add another dependent system dynamically
    billing = client.post(
        f"/api/v1/orgs/{org_id}/systems",
        json={"department_id": dept_id, "name": "Billing Sync", "category": "workflow", "criticality": "high", "max_capacity": 2000, "current_workload": 600},
        headers=hdrs,
    ).json()
    client.post(
        f"/api/v1/orgs/{org_id}/dependencies",
        json={"source_system_id": support["id"], "target_system_id": billing["id"], "required": True, "strength": 0.85, "propagation_delay_sec": 15},
        headers=hdrs,
    )

    # 6. Run simulation again -> observes new calculated consequence (Billing Sync now affected!)
    sim2_resp = client.post(
        f"/api/v1/orgs/{org_id}/simulations/run",
        json={"title": "Remove CRM v2", "command": interp["command"]},
        headers=hdrs,
    ).json()
    assert billing["id"] in sim2_resp["result"]["indirectly_affected_ids"]
    assert billing["id"] in sim2_resp["result"]["unavailable_system_ids"]

    # 7. Compare alternative strategies (Immediate Removal vs Phased Migration)
    comp = client.post(
        f"/api/v1/orgs/{org_id}/compare",
        json={
            "title": "Immediate vs Phased",
            "scenario_a_title": "Immediate Removal",
            "command_a": {"action_type": "remove_service", "target_system_ids": [crm["id"]]},
            "scenario_b_title": "Phased Migration",
            "command_b": {"action_type": "phased_migration", "target_system_ids": [crm["id"]], "replacement_system_id": crm_alt["id"]},
        },
        headers=hdrs,
    ).json()
    assert comp["deltas"]["unavailable_systems"] < 0

    # 8. Create report from sim1 snapshot and verify historical reproducibility + exports
    rep = client.post(
        f"/api/v1/orgs/{org_id}/reports",
        json={"simulation_id": sim1_id, "title": "CRM V1 Snapshot Report"},
        headers=hdrs,
    ).json()
    rep_id = rep["id"]
    # Historical snapshot of sim1 still has only 2 unavailable (not Billing Sync added later!)
    assert len(rep["simulation_result"]["unavailable_system_ids"]) == 2

    exp_json = client.get(f"/api/v1/orgs/{org_id}/reports/{rep_id}/export?format=json", headers=hdrs)
    assert exp_json.status_code == 200
    exp_csv = client.get(f"/api/v1/orgs/{org_id}/reports/{rep_id}/export?format=csv", headers=hdrs)
    assert exp_csv.status_code == 200
    assert "SYSTEM_IMPACT" in exp_csv.text
    exp_pdf = client.get(f"/api/v1/orgs/{org_id}/reports/{rep_id}/export?format=pdf", headers=hdrs)
    assert exp_pdf.status_code == 200
    assert exp_pdf.content.startswith(b"%PDF-1.4")


def test_github_featured_run_personal_fork_isolation_rerun_compare_and_private_exports(client: TestClient):
    # 1. Featured run on homepage is engine-generated and versioned
    feat = client.get("/api/v1/orgs/public/featured-run")
    assert feat.status_code == 200
    fdata = feat.json()
    assert fdata["organization"]["id"] == "org_github_recovery"
    assert fdata["simulation"]["model_version"] == 1
    assert len(fdata["result"]["queue_metrics"]) == 2
    assert fdata["result"]["estimated_downtime_cost"] is None
    assert fdata["case_study"]["historical_source_url"].startswith("https://github.blog")

    # 2. Canonical demo org cannot be mutated directly
    v1_sess = client.post("/api/v1/auth/demo-session").json()
    v2_sess = client.post("/api/v1/auth/demo-session").json()
    assert v1_sess["user"]["user_id"] != v2_sess["user"]["user_id"]
    h1 = {"Authorization": f"Bearer {v1_sess['access_token']}"}
    h2 = {"Authorization": f"Bearer {v2_sess['access_token']}"}

    direct_mut = client.post(
        "/api/v1/orgs/org_github_recovery/departments",
        json={"name": "Unauthorized Edit"},
        headers=h1,
    )
    assert direct_mut.status_code == 403

    # 3. Visitor 1 forks personal workspace; Visitor 2 cannot read or mutate it
    fork_res = client.post("/api/v1/orgs/org_github_recovery/fork", json={}, headers=h1)
    assert fork_res.status_code == 201
    fork_id = fork_res.json()["id"]
    assert client.get(f"/api/v1/orgs/{fork_id}/ecosystem", headers=h2).status_code == 403

    # 4. Run simulation on fork v1, edit ecosystem -> v2, verify historical snapshot & rerun
    eco1 = client.get(f"/api/v1/orgs/{fork_id}/ecosystem", headers=h1).json()
    cmd_a = eco1["demo_scenarios"][0]["command"]
    cmd_b = eco1["demo_scenarios"][1]["command"]
    sim1 = client.post(
        f"/api/v1/orgs/{fork_id}/simulations/run",
        json={"title": "Policy A v1", "command": cmd_a},
        headers=h1,
    ).json()
    sim1_id = sim1["simulation"]["id"]

    # Edit ecosystem -> model becomes v2
    dept_id = eco1["departments"][0]["id"]
    client.post(
        f"/api/v1/orgs/{fork_id}/systems",
        json={"department_id": dept_id, "name": "Extra Mirror", "category": "database", "max_capacity": 5000, "current_workload": 500},
        headers=h1,
    )
    hist = client.get(f"/api/v1/orgs/{fork_id}/simulations/{sim1_id}", headers=h1).json()
    assert hist["model_version"] == 1
    assert hist["current_model_version"] == 2
    assert hist["is_stale_snapshot"] is True
    assert len(hist["snapshot"]["systems"]) == 6

    rerun = client.post(f"/api/v1/orgs/{fork_id}/simulations/{sim1_id}/rerun", headers=h1).json()
    assert rerun["simulation"]["id"] != sim1_id
    assert rerun["simulation"]["model_version"] == 2

    # 5. Parallel Futures persistence across refresh
    comp = client.post(
        f"/api/v1/orgs/{fork_id}/compare",
        json={
            "title": "Policy A vs Policy B",
            "source_simulation_id": sim1_id,
            "scenario_a_title": "Policy A",
            "command_a": cmd_a,
            "scenario_b_title": "Policy B",
            "command_b": cmd_b,
        },
        headers=h1,
    ).json()
    assert len(comp["queue_comparisons"]) == 2
    comp_get = client.get(f"/api/v1/orgs/{fork_id}/compare/{comp['id']}", headers=h1)
    assert comp_get.status_code == 200
    assert comp_get.json()["baseline_model_version"] == 1

    # 6. Private report downloads require auth & membership
    rep = client.post(
        f"/api/v1/orgs/{fork_id}/reports",
        json={"simulation_id": sim1_id, "comparison_id": comp["id"], "title": "GitHub Recovery Report"},
        headers=h1,
    ).json()
    rep_id = rep["id"]
    assert client.get(f"/api/v1/orgs/{fork_id}/reports/{rep_id}/export?format=json").status_code == 401
    assert client.get(f"/api/v1/orgs/{fork_id}/reports/{rep_id}/export?format=json", headers=h2).status_code == 403

    exp_json = client.get(f"/api/v1/orgs/{fork_id}/reports/{rep_id}/export?format=json", headers=h1)
    assert exp_json.status_code == 200
    assert exp_json.json()["run_id"] == sim1_id
    exp_csv = client.get(f"/api/v1/orgs/{fork_id}/reports/{rep_id}/export?format=csv", headers=h1)
    assert "QUEUE_METRIC" in exp_csv.text
    assert "github.blog" in exp_csv.text
    exp_pdf = client.get(f"/api/v1/orgs/{fork_id}/reports/{rep_id}/export?format=pdf", headers=h1)
    assert exp_pdf.content.startswith(b"%PDF-1.4")
