import { describe, expect, it } from "vitest";
import { generateCityLayout } from "@consequenceos/city-layout";
import { DEMO_ORGANIZATIONS } from "@consequenceos/demo-data";
import { computeStateAtTime } from "../features/city/cityStateUtils";
import type { OperationalState, SimulationEvent, SystemEntity } from "@consequenceos/shared-contracts";

describe("Procedural City Layout Engine", () => {
  it("generates collision-free buildings and roads for NovaCommerce", () => {
    const nova = DEMO_ORGANIZATIONS.find((o) => o.id === "org_novacommerce")!;
    const layout = generateCityLayout(nova.id, nova.departments, nova.systems, nova.dependencies);

    expect(layout.districts.length).toBe(5);
    expect(layout.buildings.length).toBe(nova.systems.length);
    expect(layout.roads.length).toBe(nova.dependencies.length);

    // Verify no two buildings overlap in XZ plane
    for (let i = 0; i < layout.buildings.length; i++) {
      for (let j = i + 1; j < layout.buildings.length; j++) {
        const a = layout.buildings[i];
        const b = layout.buildings[j];
        const dx = Math.abs(a.position[0] - b.position[0]);
        const dz = Math.abs(a.position[2] - b.position[2]);
        const minDistX = (a.width + b.width) / 2;
        const minDistZ = (a.depth + b.depth) / 2;
        expect(dx >= minDistX || dz >= minDistZ).toBe(true);
      }
    }
  });

  it("dynamically adds a new system building without colliding", () => {
    const aero = DEMO_ORGANIZATIONS.find((o) => o.id === "org_aerogrid")!;
    const extraSys: SystemEntity = {
      id: "sys_ag_extra",
      organization_id: aero.id,
      department_id: aero.departments[0].id,
      name: "Customs Clearance",
      description: "New system",
      category: "api",
      criticality: "high",
      operational_status: "healthy",
      max_capacity: 4000,
      current_workload: 900,
      monthly_cost: 1200,
      recovery_time_sec: 90,
      metadata: {},
      provenance: "user_provided",
      confirmed: true,
    };
    const layout = generateCityLayout(
      aero.id,
      aero.departments,
      [...aero.systems, extraSys],
      aero.dependencies
    );
    expect(layout.buildings.some((b) => b.system_id === "sys_ag_extra")).toBe(true);
  });

  it("generates distinct buildings and roads for GitHub Service Recovery 2018 case study", () => {
    const gh = DEMO_ORGANIZATIONS.find((o) => o.id === "org_github_recovery")!;
    expect(gh).toBeDefined();
    const layout = generateCityLayout(gh.id, gh.departments, gh.systems, gh.dependencies);
    expect(layout.districts.length).toBe(3);
    expect(layout.buildings.length).toBe(6);
    expect(layout.roads.length).toBe(4);
  });
});

describe("Consequence Time Machine State Computation", () => {
  it("computes building states and fallback flags at any simulated timestamp", () => {
    const baseline: Record<string, OperationalState> = {
      crm: "healthy",
      support: "healthy",
      notify: "healthy",
    };
    const events: SimulationEvent[] = [
      {
        event_id: "e1",
        sim_time_sec: 0,
        system_id: "crm",
        system_name: "CRM",
        previous_state: "healthy",
        new_state: "unavailable",
        workload_before: 100,
        workload_after: 0,
        cause_system_id: null,
        cause_dependency_id: null,
        used_fallback_id: null,
        dependency_path: ["crm"],
        reason: "Removed",
        severity: "critical",
      },
      {
        event_id: "e2",
        sim_time_sec: 15,
        system_id: "support",
        system_name: "Support",
        previous_state: "healthy",
        new_state: "unavailable",
        workload_before: 100,
        workload_after: 100,
        cause_system_id: "crm",
        cause_dependency_id: "d1",
        used_fallback_id: null,
        dependency_path: ["crm", "support"],
        reason: "Cascade",
        severity: "critical",
      },
      {
        event_id: "e3",
        sim_time_sec: 30,
        system_id: "notify",
        system_name: "Notify",
        previous_state: "healthy",
        new_state: "warning",
        workload_before: 100,
        workload_after: 100,
        cause_system_id: "support",
        cause_dependency_id: "d2",
        used_fallback_id: "email",
        dependency_path: ["crm", "support", "notify"],
        reason: "Fallback activated",
        severity: "warning",
      },
    ];

    const t5 = computeStateAtTime(baseline, events, 5);
    expect(t5.states.crm).toBe("unavailable");
    expect(t5.states.support).toBe("healthy");
    expect(t5.states.notify).toBe("healthy");

    const t20 = computeStateAtTime(baseline, events, 20);
    expect(t20.states.support).toBe("unavailable");
    expect(t20.states.notify).toBe("healthy");

    const t35 = computeStateAtTime(baseline, events, 35);
    expect(t35.states.notify).toBe("warning");
    expect(t35.activeFallbackDeps.has("d2")).toBe(true);
  });
});
