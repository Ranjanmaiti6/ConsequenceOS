"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Activity, ArrowRight } from "lucide-react";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { apiFetch } from "@/lib/api-client";
import { EmptyState, ErrorState, GlassPanel, LoadingState } from "@consequenceos/ui";

export default function SimulationsListPage() {
  const params = useParams<{ organizationId: string }>();
  const orgId = params.organizationId;

  const { data: sims, isLoading, error, refetch } = useQuery({
    queryKey: ["simulations", orgId],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          title: string;
          model_version: number;
          engine_version: string;
          unavailable_count: number;
          degraded_count: number;
          estimated_downtime_cost: number | null;
          created_at: string;
        }>
      >(`/api/v1/orgs/${orgId}/simulations`),
  });

  return (
    <WorkspaceShell organizationId={orgId}>
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-white">Simulation History</h1>
            <p className="mt-1 text-xs text-slate-400">
              Every simulation records its source model version, engine version, and timestamped transition sequence.
            </p>
          </div>
          <Link
            href={`/workspace/${orgId}/city`}
            className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            New Simulation
          </Link>
        </div>

        <div className="mt-6 space-y-3">
          {isLoading ? (
            <LoadingState message="Loading simulation history..." />
          ) : error ? (
            <ErrorState message={error instanceof Error ? error.message : "Failed"} onRetry={() => refetch()} />
          ) : !sims || sims.length === 0 ? (
            <EmptyState
              title="No simulations recorded"
              description="Run a scenario inside the 3D Digital Twin City to record your first simulation."
              action={
                <Link
                  href={`/workspace/${orgId}/city`}
                  className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950"
                >
                  Open 3D City
                </Link>
              }
            />
          ) : (
            sims.map((s) => (
              <GlassPanel key={s.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="flex items-start gap-3">
                  <Activity className="mt-0.5 h-4 w-4 text-cyan-400" />
                  <div>
                    <div className="text-sm font-semibold text-white">{s.title}</div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      Model v{s.model_version} · Engine v{s.engine_version} ·{" "}
                      <span className="text-rose-300">{s.unavailable_count} unavailable</span> ·{" "}
                      <span className="text-orange-300">{s.degraded_count} degraded</span>
                    </div>
                  </div>
                </div>
                <Link
                  href={`/workspace/${orgId}/simulations/${s.id}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-1.5 text-xs font-medium text-cyan-200 hover:border-cyan-500/50"
                >
                  Inspect &amp; Replay <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </GlassPanel>
            ))
          )}
        </div>
      </div>
    </WorkspaceShell>
  );
}
