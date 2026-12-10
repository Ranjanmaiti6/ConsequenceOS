"""Comprehensive unit tests for ConsequenceOS simulation engine."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "packages/simulation-engine"))
sys.path.insert(0, str(ROOT / "packages/demo-data"))

from demo_data import get_demo_organization
from simulation_engine import (
    ConsequenceSimulationEngine,
    DependencyEdge,
    DependencyType,
    Department,
    EcosystemGraphAnalyzer,
    EcosystemSnapshot,
    OperationalState,
    SimulationActionType,
    SimulationCommand,
    SystemEntity,
    SystemCategory,
    Workflow,
    generate_validated_strategies,
    generate_validated_strategies,
)


def _novacommerce_snapshot() -> EcosystemSnapshot:
    org = get_demo_organization("org_novacommerce")
    assert org is not None
    return EcosystemSnapshot(
        organization_id=org["id"],
        model_version=1,
        departments=[Department(**d) for d in org["departments"]],
        systems=[SystemEntity(**s) for s in org["systems"]],
        dependencies=[DependencyEdge(**e) for e in org["dependencies"]],
        workflows=[Workflow(**w) for w in org["workflows"]],
    )


def _mini_snapshot(edges: list[DependencyEdge], systems: list[SystemEntity] | None = None) -> EcosystemSnapshot:
    if systems is None:
        systems = [
            SystemEntity(
                id="A", organization_id="org_test", department_id="d1", name="Service A",
                category=SystemCategory.API, max_capacity=100, current_workload=40,
            ),
            SystemEntity(
                id="B", organization_id="org_test", department_id="d1", name="Service B",
                category=SystemCategory.APPLICATION, max_capacity=100, current_workload=40,
            ),
            SystemEntity(
                id="C", organization_id="org_test", department_id="d1", name="Service C",
                category=SystemCategory.DATABASE, max_capacity=100, current_workload=40,
            ),
            SystemEntity(
                id="D_isolated", organization_id="org_test", department_id="d1", name="Isolated D",
                category=SystemCategory.EXTERNAL, max_capacity=100, current_workload=20,
            ),
        ]
    return EcosystemSnapshot(
        organization_id="org_test",
        model_version=1,
        departments=[Department(id="d1", organization_id="org_test", name="Core")],
        systems=systems,
        dependencies=edges,
        workflows=[],
    )


def test_dependency_direction_and_cascading_impact():
    snap = _mini_snapshot([
        DependencyEdge(id="e1", organization_id="org_test", source_system_id="A", target_system_id="B", required=True, strength=0.9, propagation_delay_sec=10),
        DependencyEdge(id="e2", organization_id="org_test", source_system_id="B", target_system_id="C", required=True, strength=0.85, propagation_delay_sec=15),
    ])
    res = ConsequenceSimulationEngine(snap).run(
        SimulationCommand(action_type=SimulationActionType.REMOVE_SERVICE, target_system_ids=["A"])
    )
    assert "B" in res.directly_affected_ids
    assert "C" in res.indirectly_affected_ids
    assert "D_isolated" not in res.directly_affected_ids
    assert "D_isolated" not in res.indirectly_affected_ids
    assert set(res.unavailable_system_ids) == {"A", "B", "C"}
    # Temporal ordering: A at 0s, B at 10s, C at 25s
    times = {e.system_id: e.sim_time_sec for e in res.events}
    assert times["A"] == 0.0
    assert times["B"] == 10.0
    assert times["C"] == 25.0


def test_optional_dependency_degrades_or_warns_without_total_outage():
    snap = _mini_snapshot([
        DependencyEdge(id="e1", organization_id="org_test", source_system_id="A", target_system_id="B", required=False, strength=0.4, propagation_delay_sec=10),
    ])
    res = ConsequenceSimulationEngine(snap).run(
        SimulationCommand(action_type=SimulationActionType.REMOVE_SERVICE, target_system_ids=["A"])
    )
    assert "B" in res.warning_system_ids
    assert "B" not in res.unavailable_system_ids


def test_fallback_mitigates_failure():
    systems = [
        SystemEntity(id="A", organization_id="org_test", department_id="d1", name="Primary A", category=SystemCategory.API, max_capacity=100, current_workload=40),
        SystemEntity(id="B", organization_id="org_test", department_id="d1", name="Consumer B", category=SystemCategory.APPLICATION, max_capacity=100, current_workload=40),
        SystemEntity(id="FB", organization_id="org_test", department_id="d1", name="Fallback FB", category=SystemCategory.EXTERNAL, max_capacity=200, current_workload=20),
    ]
    snap = _mini_snapshot(
        [
            DependencyEdge(
                id="e1", organization_id="org_test", source_system_id="A", target_system_id="B",
                required=True, strength=0.95, propagation_delay_sec=10, fallback_system_id="FB",
            )
        ],
        systems=systems,
    )
    res = ConsequenceSimulationEngine(snap).run(
        SimulationCommand(action_type=SimulationActionType.REMOVE_SERVICE, target_system_ids=["A"])
    )
    assert "FB" in res.fallback_activated_ids
    assert "B" not in res.unavailable_system_ids
    assert "B" in res.warning_system_ids


def test_cyclic_dependencies_terminate_safely():
    snap = _mini_snapshot([
        DependencyEdge(id="e1", organization_id="org_test", source_system_id="A", target_system_id="B", required=True, strength=0.9, propagation_delay_sec=5),
        DependencyEdge(id="e2", organization_id="org_test", source_system_id="B", target_system_id="C", required=True, strength=0.9, propagation_delay_sec=5),
        DependencyEdge(id="e3", organization_id="org_test", source_system_id="C", target_system_id="A", required=True, strength=0.9, propagation_delay_sec=5),
    ])
    analyzer = EcosystemGraphAnalyzer(snap)
    sccs = analyzer.strongly_connected_components()
    assert ["A", "B", "C"] in sccs

    res = ConsequenceSimulationEngine(snap).run(
        SimulationCommand(action_type=SimulationActionType.DISABLE_SERVICE, target_system_ids=["A"])
    )
    assert len(res.events) < 20
    assert set(res.unavailable_system_ids) == {"A", "B", "C"}


def test_disable_with_recovery_restores_dependents():
    snap = _mini_snapshot([
        DependencyEdge(id="e1", organization_id="org_test", source_system_id="A", target_system_id="B", required=True, strength=0.9, propagation_delay_sec=10),
    ])
    res = ConsequenceSimulationEngine(snap).run(
        SimulationCommand(
            action_type=SimulationActionType.DISABLE_SERVICE,
            target_system_ids=["A"],
            recovery_window_sec=60.0,
        )
    )
    by_id = {s.system_id: s for s in res.system_impacts}
    assert by_id["A"].worst_state == OperationalState.UNAVAILABLE
    assert by_id["A"].final_state == OperationalState.RESTORED
    assert by_id["B"].final_state == OperationalState.RESTORED


def test_novacommerce_demo_a_crm_removal_and_reproducibility():
    snap = _novacommerce_snapshot()
    cmd = SimulationCommand(action_type=SimulationActionType.REMOVE_SERVICE, target_system_ids=["sys_nc_crm"])
    r1 = ConsequenceSimulationEngine(snap).run(cmd, simulation_id="sim_fixed")
    r2 = ConsequenceSimulationEngine(snap).run(cmd, simulation_id="sim_fixed")
    assert [e.model_dump() for e in r1.events] == [e.model_dump() for e in r2.events]
    assert "sys_nc_support" in r1.unavailable_system_ids
    assert "sys_nc_marketing" in r1.unavailable_system_ids
    # Storefront has optional dependency on CRM -> warning, not unavailable
    assert "sys_nc_storefront" in r1.warning_system_ids
    assert "sys_nc_storefront" not in r1.unavailable_system_ids
    assert r1.estimated_downtime_cost is not None and r1.estimated_downtime_cost > 0


def test_novacommerce_demo_b_demand_surge_and_batch_buffering():
    snap = _novacommerce_snapshot()
    cmd = SimulationCommand(
        action_type=SimulationActionType.INCREASE_WORKLOAD,
        target_system_ids=["sys_nc_storefront"],
        workload_multiplier=4.0,
    )
    res = ConsequenceSimulationEngine(snap).run(cmd)
    assert "sys_nc_storefront" in res.unavailable_system_ids or "sys_nc_storefront" in res.degraded_system_ids
    assert "sys_nc_orders" in res.directly_affected_ids
    # Analytics receives only batch/async edges from orders -> no workload surge propagates; at most a missing-stream warning
    by_id = {s.system_id: s for s in res.system_impacts}
    assert by_id["sys_nc_analytics"].final_state in (OperationalState.HEALTHY, OperationalState.WARNING)
    assert by_id["sys_nc_analytics"].peak_workload_ratio < 0.5


def test_novacommerce_demo_c_phased_migration_outperforms_immediate_removal():
    snap = _novacommerce_snapshot()
    remove_res = ConsequenceSimulationEngine(snap).run(
        SimulationCommand(action_type=SimulationActionType.REMOVE_SERVICE, target_system_ids=["sys_nc_crm"])
    )
    strategies = generate_validated_strategies(
        snap,
        SimulationCommand(action_type=SimulationActionType.REMOVE_SERVICE, target_system_ids=["sys_nc_crm"]),
        remove_res,
    )
    assert len(strategies) >= 2
    phased = next((s for s in strategies if s.command.action_type == SimulationActionType.PHASED_MIGRATION), None)
    assert phased is not None
    assert phased.delta_unavailable < 0


def test_adding_new_dependent_system_changes_calculated_consequences():
    snap = _novacommerce_snapshot()
    cmd = SimulationCommand(action_type=SimulationActionType.REMOVE_SERVICE, target_system_ids=["sys_nc_crm"])
    before = ConsequenceSimulationEngine(snap).run(cmd)

    # Add a brand new system depending on CRM
    snap.systems.append(
        SystemEntity(
            id="sys_nc_loyalty",
            organization_id="org_novacommerce",
            department_id="dept_nc_cx",
            name="Loyalty Engine",
            category=SystemCategory.APPLICATION,
            max_capacity=3000,
            current_workload=900,
        )
    )
    snap.dependencies.append(
        DependencyEdge(
            id="dep_nc_loyalty",
            organization_id="org_novacommerce",
            source_system_id="sys_nc_crm",
            target_system_id="sys_nc_loyalty",
            dependency_type=DependencyType.SYNCHRONOUS_API,
            required=True,
            strength=0.9,
            propagation_delay_sec=12,
        )
    )
    after = ConsequenceSimulationEngine(snap).run(cmd)
    assert "sys_nc_loyalty" in after.directly_affected_ids
    assert "sys_nc_loyalty" in after.unavailable_system_ids
    assert len(after.unavailable_system_ids) == len(before.unavailable_system_ids) + 1


def _github_snapshot() -> EcosystemSnapshot:
    org = get_demo_organization("org_github_recovery")
    assert org is not None
    return EcosystemSnapshot(
        organization_id=org["id"],
        model_version=1,
        departments=[Department(**d) for d in org["departments"]],
        systems=[SystemEntity(**s) for s in org["systems"]],
        dependencies=[DependencyEdge(**e) for e in org["dependencies"]],
        workflows=[Workflow(**w) for w in org["workflows"]],
    )


def test_github_queue_recovery_policy_a_vs_policy_b_tradeoffs():
    org = get_demo_organization("org_github_recovery")
    assert org is not None
    snap = _github_snapshot()
    cmd_a = SimulationCommand(**org["demo_scenarios"][0]["command"])
    cmd_b = SimulationCommand(**org["demo_scenarios"][1]["command"])

    res_a = ConsequenceSimulationEngine(snap).run(cmd_a)
    res_b = ConsequenceSimulationEngine(snap).run(cmd_b)

    qa = {q.system_id: q for q in res_a.queue_metrics}
    qb = {q.system_id: q for q in res_b.queue_metrics}

    # Policy B clears webhooks sooner than Policy A, while Pages waits longer under Policy B
    assert qb["sys_gh_webhooks_q"].drained is True
    assert qa["sys_gh_webhooks_q"].drained is True
    assert qb["sys_gh_webhooks_q"].time_to_drain_min < qa["sys_gh_webhooks_q"].time_to_drain_min
    assert qb["sys_gh_pages_q"].time_to_drain_min > qa["sys_gh_pages_q"].time_to_drain_min

    # Workflows that recover still preserve earlier disruption duration & peak status
    wf_a = {w.workflow_id: w for w in res_a.affected_workflows}
    assert wf_a["wf_gh_webhooks"].peak_status == "disrupted"
    assert wf_a["wf_gh_webhooks"].final_status == "operational"
    assert wf_a["wf_gh_webhooks"].disruption_duration_sec > 0
    assert wf_a["wf_gh_git_ops"].peak_status == "operational"

    # Financial exposure must remain unavailable for GitHub
    assert res_a.estimated_downtime_cost is None
    assert res_b.estimated_downtime_cost is None
    assert wf_a["wf_gh_webhooks"].modeled_exposure is None


def test_github_queue_recovery_reports_undrained_when_capacity_too_low():
    org = get_demo_organization("org_github_recovery")
    assert org is not None
    snap = _github_snapshot()
    cmd = SimulationCommand(**org["demo_scenarios"][0]["command"])
    # Reduce total shared capacity below arrival rate (380/min combined arrival vs 350/min capacity)
    assert cmd.queue_policy is not None
    cmd.queue_policy.total_capacity_per_min = 350.0
    cmd.queue_policy.horizon_min = 120.0

    res = ConsequenceSimulationEngine(snap).run(cmd)
    qa = {q.system_id: q for q in res.queue_metrics}
    assert qa["sys_gh_webhooks_q"].drained is False
    assert qa["sys_gh_webhooks_q"].time_to_drain_min is None
    assert qa["sys_gh_webhooks_q"].final_backlog > 0
    assert qa["sys_gh_webhooks_q"].max_wait_min == 120.0


def test_workflow_recovery_retains_disruption_duration_and_time_integrated_cost():
    systems = [
        SystemEntity(id="A", organization_id="org_test", department_id="d1", name="Service A", category=SystemCategory.API, max_capacity=100, current_workload=40),
        SystemEntity(id="B", organization_id="org_test", department_id="d1", name="Service B", category=SystemCategory.APPLICATION, max_capacity=100, current_workload=40),
    ]
    snap = EcosystemSnapshot(
        organization_id="org_test",
        model_version=1,
        departments=[Department(id="d1", organization_id="org_test", name="Core")],
        systems=systems,
        dependencies=[
            DependencyEdge(id="e1", organization_id="org_test", source_system_id="A", target_system_id="B", required=True, strength=0.9, propagation_delay_sec=10),
        ],
        workflows=[
            Workflow(id="wf1", organization_id="org_test", name="Checkout", step_system_ids=["A", "B"], revenue_impact_per_hour=3600.0),
        ],
    )
    res = ConsequenceSimulationEngine(snap).run(
        SimulationCommand(action_type=SimulationActionType.DISABLE_SERVICE, target_system_ids=["A"], recovery_window_sec=60.0)
    )
    wf = res.affected_workflows[0]
    assert wf.peak_status == "disrupted"
    assert wf.final_status == "operational"
    assert wf.disruption_duration_sec > 0
    assert wf.modeled_exposure is not None and wf.modeled_exposure > 0
    assert "3,600.00/hr" in wf.exposure_formula


def test_generate_validated_strategies_for_queue_recovery():
    org = get_demo_organization("org_github_recovery")
    assert org is not None
    snap = _github_snapshot()
    cmd_a = SimulationCommand(**org["demo_scenarios"][0]["command"])
    res_a = ConsequenceSimulationEngine(snap).run(cmd_a)
    strategies = generate_validated_strategies(snap, cmd_a, res_a)
    assert len(strategies) >= 1
    assert strategies[0].command.action_type == SimulationActionType.QUEUE_RECOVERY
    assert strategies[0].command.queue_policy is not None
    assert strategies[0].command.queue_policy.policy_id == "priority_queue"
