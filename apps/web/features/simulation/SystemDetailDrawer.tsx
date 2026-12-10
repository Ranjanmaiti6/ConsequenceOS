"use client";

import React from "react";
import { ArrowDownRight, ArrowUpRight, Focus, X } from "lucide-react";
import type {
  Department,
  DependencyEdge,
  OperationalState,
  SimulationResult,
  SystemEntity,
  Workflow,
} from "@consequenceos/shared-contracts";
import { CATEGORY_LABELS } from "@consequenceos/shared-contracts";
import { ProvenanceBadge, StatusBadge } from "@consequenceos/ui";

export function SystemDetailDrawer({
  system,
  department,
  systems,
  dependencies,
  workflows,
  liveState,
  simulation,
  onSelectSystem,
  onClose,
}: {
  system: SystemEntity;
  department?: Department;
  systems: SystemEntity[];
  dependencies: DependencyEdge[];
  workflows: Workflow[];
  liveState: OperationalState;
  simulation: SimulationResult | null;
  onSelectSystem: (id: string) => void;
  onClose: () => void;
}) {
  const sysMap = new Map(systems.map((s) => [s.id, s]));
  const incoming = dependencies.filter((d) => d.confirmed && d.target_system_id === system.id);
  const outgoing = dependencies.filter((d) => d.confirmed && d.source_system_id === system.id);
  const connectedWfs = workflows.filter((w) => w.step_system_ids.includes(system.id));
  const impact = simulation?.system_impacts.find((i) => i.system_id === system.id);
  const utilPct = Math.round((system.current_workload / system.max_capacity) * 100);

  return (
    <div className="flex h-full flex-col overflow-y-auto p-4 text-[13px]">
      <div className="flex items-start justify-between gap-2 border-b border-white/[0.08] pb-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-[15px] font-semibold text-white">{system.name}</h3>
            <StatusBadge status={liveState} />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
            <span>{CATEGORY_LABELS[system.category]}</span>
            <span>·</span>
            <span style={{ color: department?.color_hex ?? "#06B6D4" }}>{department?.name ?? "General"}</span>
            <ProvenanceBadge provenance={system.provenance} />
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {system.description ? (
        <p className="mt-3 leading-relaxed text-slate-400">{system.description}</p>
      ) : null}

      {/* Capacity & Metrics */}
      <div className="mt-4 space-y-2 rounded-lg border border-slate-800 bg-[#0F172A]/70 p-3">
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Load / Capacity</span>
          <span className="font-mono text-slate-200">
            {system.current_workload.toLocaleString()} / {system.max_capacity.toLocaleString()} ({utilPct}%)
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className={`h-full rounded-full ${
              utilPct >= 95 ? "bg-rose-500" : utilPct >= 75 ? "bg-amber-400" : "bg-cyan-400"
            }`}
            style={{ width: `${Math.min(100, utilPct)}%` }}
          />
        </div>
        <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
          <div>
            <span className="text-slate-500">Criticality</span>
            <div className="font-medium capitalize text-slate-200">{system.criticality}</div>
          </div>
          <div>
            <span className="text-slate-500">Monthly Cost</span>
            <div className="font-mono text-slate-200">${system.monthly_cost.toLocaleString()}</div>
          </div>
          <div>
            <span className="text-slate-500">Est. Recovery</span>
            <div className="font-mono text-slate-200">{system.recovery_time_sec}s</div>
          </div>
        </div>
      </div>

      {/* Simulation Impact Section */}
      {impact ? (
        <div className="mt-4 rounded-lg border border-cyan-500/30 bg-cyan-500/5 p-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-cyan-300">Simulation Impact</span>
            <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-300">
              {impact.impact_scope}
            </span>
          </div>
          <p className="mt-1.5 leading-relaxed text-slate-300">{impact.explanation}</p>
          {impact.dependency_paths.length > 0 ? (
            <div className="mt-2.5 space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Propagation Paths</div>
              {impact.dependency_paths.map((path, idx) => (
                <div key={idx} className="rounded bg-[#060913] px-2 py-1 font-mono text-[10px] text-cyan-200">
                  {path.map((pid) => sysMap.get(pid)?.name ?? pid).join(" → ")}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Dependencies */}
      <div className="mt-4 space-y-3">
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <ArrowDownRight className="h-3.5 w-3.5 text-cyan-400" />
            Depends On ({incoming.length})
          </div>
          {incoming.length === 0 ? (
            <div className="text-slate-500">No upstream dependencies.</div>
          ) : (
            <div className="space-y-1">
              {incoming.map((dep) => {
                const src = sysMap.get(dep.source_system_id);
                return (
                  <button
                    key={dep.id}
                    type="button"
                    onClick={() => onSelectSystem(dep.source_system_id)}
                    className="flex w-full items-center justify-between rounded-md border border-slate-800 bg-[#0F172A]/60 px-2.5 py-1.5 text-left hover:border-slate-600"
                  >
                    <span className="flex items-center gap-1.5 font-medium text-slate-200">
                      <Focus className="h-3 w-3 text-slate-500" />
                      {src?.name ?? dep.source_system_id}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {dep.required ? "REQ" : "OPT"} · {dep.propagation_delay_sec}s
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <ArrowUpRight className="h-3.5 w-3.5 text-violet-400" />
            Depended By ({outgoing.length})
          </div>
          {outgoing.length === 0 ? (
            <div className="text-slate-500">No downstream dependents.</div>
          ) : (
            <div className="space-y-1">
              {outgoing.map((dep) => {
                const tgt = sysMap.get(dep.target_system_id);
                return (
                  <button
                    key={dep.id}
                    type="button"
                    onClick={() => onSelectSystem(dep.target_system_id)}
                    className="flex w-full items-center justify-between rounded-md border border-slate-800 bg-[#0F172A]/60 px-2.5 py-1.5 text-left hover:border-slate-600"
                  >
                    <span className="flex items-center gap-1.5 font-medium text-slate-200">
                      <Focus className="h-3 w-3 text-slate-500" />
                      {tgt?.name ?? dep.target_system_id}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {dep.required ? "REQ" : "OPT"} · {dep.propagation_delay_sec}s
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Connected Workflows ({connectedWfs.length})
          </div>
          {connectedWfs.length === 0 ? (
            <div className="text-slate-500">Not part of a modeled workflow.</div>
          ) : (
            <div className="space-y-1">
              {connectedWfs.map((wf) => (
                <div key={wf.id} className="rounded-md border border-slate-800 bg-[#0F172A]/50 px-2.5 py-1.5">
                  <div className="font-medium text-slate-200">{wf.name}</div>
                  <div className="text-[10px] text-slate-400">
                    {wf.revenue_impact_per_hour > 0
                      ? `$${wf.revenue_impact_per_hour.toLocaleString()}/hr exposure`
                      : "Operational workflow"}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
