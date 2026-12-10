"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Boxes, GitCompare, Network } from "lucide-react";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { apiFetch, type EcosystemResponse } from "@/lib/api-client";
import {
  ErrorState,
  GlassPanel,
  LoadingState,
  MetricTile,
  ProvenanceBadge,
  StatusBadge,
} from "@consequenceos/ui";

export default function OrganizationOverviewPage() {
  const params = useParams<{ organizationId: string }>();
  const orgId = params.organizationId;

  const { data: eco, isLoading, error, refetch } = useQuery({
    queryKey: ["ecosystem", orgId],
    queryFn: () => apiFetch<EcosystemResponse>(`/api/v1/orgs/${orgId}/ecosystem`),
  });

  const { data: sims } = useQuery({
    queryKey: ["simulations", orgId],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          title: string;
          unavailable_count: number;
          degraded_count: number;
          created_at: string;
        }>
      >(`/api/v1/orgs/${orgId}/simulations`),
  });

  return (
    <WorkspaceShell organizationId={orgId}>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {isLoading ? (
          <LoadingState message="Loading organization overview..." />
        ) : error || !eco ? (
          <ErrorState
            message={error instanceof Error ? error.message : "Failed to load ecosystem"}
            onRetry={() => refetch()}
          />
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-semibold text-white">{eco.organization_name}</h1>
                  {eco.is_demo ? <ProvenanceBadge provenance="synthetic_demo" /> : null}
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {eco.industry || "Digital Twin Workspace"} · Model Version{" "}
                  <span className="font-mono text-cyan-300">v{eco.model_version}</span>
                </p>
              </div>
              <div className="flex gap-2">
                <Link
                  href={`/workspace/${orgId}/ecosystem`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F172A] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-500"
                >
                  <Network className="h-3.5 w-3.5" />
                  Manage Ecosystem
                </Link>
                <Link
                  href={`/workspace/${orgId}/city`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                >
                  <Boxes className="h-3.5 w-3.5" />
                  Launch 3D City
                </Link>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricTile label="Systems" value={eco.systems.length} sublabel="Active digital twin nodes" tone="cyan" />
              <MetricTile label="Districts" value={eco.departments.length} sublabel="Organizational departments" tone="violet" />
              <MetricTile
                label="Dependencies"
                value={eco.dependencies.filter((d) => d.confirmed).length}
                sublabel={`${eco.dependencies.filter((d) => !d.confirmed).length} pending confirmation`}
                tone="emerald"
              />
              <MetricTile label="Workflows" value={eco.workflows.length} sublabel="Modeled operational flows" />
            </div>

            <div className="grid gap-6 lg:grid-cols-12">
              <GlassPanel className="p-5 lg:col-span-7">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white">Systems by District</h2>
                  <Link href={`/workspace/${orgId}/city`} className="text-xs text-cyan-400 hover:underline">
                    View in 3D →
                  </Link>
                </div>
                <div className="mt-4 divide-y divide-slate-800/70">
                  {eco.systems.slice(0, 10).map((sys) => {
                    const dept = eco.departments.find((d) => d.id === sys.department_id);
                    const util = Math.round((sys.current_workload / sys.max_capacity) * 100);
                    return (
                      <div key={sys.id} className="flex items-center justify-between py-2.5 text-xs">
                        <div>
                          <div className="font-medium text-slate-200">{sys.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {dept?.name ?? "General"} · {sys.category} · {sys.criticality}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-[11px] text-slate-400">{util}% load</span>
                          <StatusBadge status={sys.operational_status} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </GlassPanel>

              <GlassPanel className="p-5 lg:col-span-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white">Recent Simulations</h2>
                  <Link href={`/workspace/${orgId}/compare`} className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:underline">
                    <GitCompare className="h-3 w-3" /> Compare
                  </Link>
                </div>
                <div className="mt-4 space-y-2.5">
                  {!sims || sims.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      No simulations recorded yet. Launch the 3D City to run your first decision scenario.
                    </p>
                  ) : (
                    sims.slice(0, 6).map((s) => (
                      <Link
                        key={s.id}
                        href={`/workspace/${orgId}/simulations/${s.id}`}
                        className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0F172A]/60 px-3 py-2.5 text-xs transition hover:border-slate-700"
                      >
                        <div>
                          <div className="font-medium text-slate-200">{s.title}</div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {s.unavailable_count} unavailable · {s.degraded_count} degraded
                          </div>
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
                      </Link>
                    ))
                  )}
                </div>
              </GlassPanel>
            </div>
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
