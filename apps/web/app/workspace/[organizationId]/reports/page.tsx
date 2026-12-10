"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, FileBarChart2 } from "lucide-react";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { apiFetch } from "@/lib/api-client";
import { EmptyState, ErrorState, GlassPanel, LoadingState } from "@consequenceos/ui";

export default function ReportsListPage() {
  const params = useParams<{ organizationId: string }>();
  const orgId = params.organizationId;

  const { data: reports, isLoading, error, refetch } = useQuery({
    queryKey: ["reports", orgId],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          simulation_id: string;
          title: string;
          executive_summary: string;
          unavailable_count: number;
          created_at: string;
        }>
      >(`/api/v1/orgs/${orgId}/reports`),
  });

  return (
    <WorkspaceShell organizationId={orgId}>
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-white">Interactive Impact Reports</h1>
            <p className="mt-1 text-xs text-slate-400">
              Reproducible executive reports anchored to immutable ecosystem &amp; simulation snapshots.
            </p>
          </div>
          <Link
            href={`/workspace/${orgId}/city`}
            className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            Simulate &amp; Generate Report
          </Link>
        </div>

        <div className="mt-6 space-y-3">
          {isLoading ? (
            <LoadingState message="Loading reports..." />
          ) : error ? (
            <ErrorState message={error instanceof Error ? error.message : "Failed"} onRetry={() => refetch()} />
          ) : !reports || reports.length === 0 ? (
            <EmptyState
              title="No reports created yet"
              description="Run a simulation in the 3D City and click 'Report' to create an interactive 3D snapshot report."
            />
          ) : (
            reports.map((r) => (
              <GlassPanel key={r.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="max-w-2xl">
                    <div className="flex items-center gap-2">
                      <FileBarChart2 className="h-4 w-4 text-cyan-400" />
                      <h2 className="text-base font-semibold text-white">{r.title}</h2>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{r.executive_summary}</p>
                  </div>
                  <Link
                    href={`/workspace/${orgId}/reports/${r.id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3.5 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20"
                  >
                    Open Live 3D Report <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </GlassPanel>
            ))
          )}
        </div>
      </div>
    </WorkspaceShell>
  );
}
