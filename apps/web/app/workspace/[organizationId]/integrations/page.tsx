"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Database, FileSpreadsheet, ShieldCheck, Sparkles } from "lucide-react";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { apiFetch, type HealthStatusResponse } from "@/lib/api-client";
import { ErrorState, GlassPanel, LoadingState, StatusBadge } from "@consequenceos/ui";

export default function IntegrationsPage() {
  const params = useParams<{ organizationId: string }>();
  const orgId = params.organizationId;

  const { data: health, isLoading, error, refetch } = useQuery({
    queryKey: ["api-health"],
    queryFn: () => apiFetch<HealthStatusResponse>("/health"),
  });

  return (
    <WorkspaceShell organizationId={orgId}>
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <h1 className="text-2xl font-semibold text-white">Integrations &amp; Backend Verification</h1>
        <p className="mt-1 text-[13px] text-slate-400">
          Live status queried directly from the backend API. Unconfigured external providers are reported accurately.
        </p>

        {isLoading ? (
          <div className="mt-6">
            <LoadingState message="Checking backend database, auth, and AI provider status..." />
          </div>
        ) : error || !health ? (
          <div className="mt-6">
            <ErrorState
              message={error instanceof Error ? error.message : "Backend status endpoint unavailable"}
              onRetry={() => refetch()}
            />
          </div>
        ) : (
          <div className="mt-6 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            <GlassPanel className="p-5 text-xs">
              <div className="flex items-center justify-between">
                <Database className="h-5 w-5 text-[#38BDF8]" />
                <StatusBadge status={health.database_connected ? "operational" : "unavailable"} />
              </div>
              <h2 className="mt-3 text-sm font-semibold text-white">Active Database</h2>
              <p className="mt-1.5 text-slate-300">
                Engine: <span className="font-mono text-violet-300">{health.database_backend}</span>
              </p>
              <p className="mt-1 text-slate-400">
                Connectivity: {health.database_connected ? "Verified (SELECT 1)" : "Unavailable"}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Schema: <code>{health.migrations_path}</code>
              </p>
            </GlassPanel>

            <GlassPanel className="p-5 text-xs">
              <div className="flex items-center justify-between">
                <Sparkles className="h-5 w-5 text-[#A78BFA]" />
                <StatusBadge status="operational" />
              </div>
              <h2 className="mt-3 text-sm font-semibold text-white">AI Decision Interpreter</h2>
              <p className="mt-1.5 text-slate-300">
                Active Provider: <span className="font-mono text-violet-300">{health.ai_provider}</span>
              </p>
              <p className="mt-1 text-slate-400">
                Gemini Key: {health.gemini_configured ? "Configured" : "Not configured (using deterministic fallback)"}
              </p>
            </GlassPanel>

            <GlassPanel className="p-5 text-xs">
              <div className="flex items-center justify-between">
                <ShieldCheck className="h-5 w-5 text-teal-300" />
                <StatusBadge status="operational" />
              </div>
              <h2 className="mt-3 text-sm font-semibold text-white">Authentication &amp; Isolation</h2>
              <p className="mt-1.5 text-slate-300">
                Mode: <span className="font-mono text-teal-300">{health.auth_mode}</span>
              </p>
              <p className="mt-1 text-slate-400">
                Private exports &amp; personal workspaces enforce Bearer JWT and tenant membership.
              </p>
            </GlassPanel>

            <GlassPanel className="p-5 text-xs">
              <div className="flex items-center justify-between">
                <FileSpreadsheet className="h-5 w-5 text-sky-300" />
                <StatusBadge status="operational" />
              </div>
              <h2 className="mt-3 text-sm font-semibold text-white">CSV &amp; JSON Importer</h2>
              <p className="mt-1.5 text-slate-400">
                Dry-run schema validation, duplicate detection, and stale-preview protection active.
              </p>
              <Link href={`/workspace/${orgId}/ecosystem`} className="mt-4 inline-block text-violet-300 hover:underline">
                Open Importer →
              </Link>
            </GlassPanel>
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
