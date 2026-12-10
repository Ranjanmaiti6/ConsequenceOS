"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { FileBarChart2, GitCompare, History, RefreshCw } from "lucide-react";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { apiFetch } from "@/lib/api-client";
import { ErrorBanner, ErrorState, GlassPanel, LoadingState, StatusBadge, WarningBanner } from "@consequenceos/ui";
import type {
  Department,
  DependencyEdge,
  SimulationCommand,
  SimulationResult,
  SystemEntity,
} from "@consequenceos/shared-contracts";
import { ConsequenceTimeMachine } from "@/features/simulation/ConsequenceTimeMachine";

const DigitalTwinCity = dynamic(
  () => import("@/features/city/DigitalTwinCity").then((m) => m.DigitalTwinCity),
  { ssr: false }
);

interface SimulationDetailResponse {
  id: string;
  title: string;
  model_version: number;
  current_model_version: number;
  is_stale_snapshot: boolean;
  engine_version: string;
  command: SimulationCommand;
  snapshot: {
    organization_id: string;
    model_version: number;
    departments: Department[];
    systems: SystemEntity[];
    dependencies: DependencyEdge[];
  } | null;
  result: SimulationResult;
}

export default function SimulationDetailPage() {
  const params = useParams<{ organizationId: string; simulationId: string }>();
  const { organizationId: orgId, simulationId: simId } = params;
  const searchParams = useSearchParams();
  const router = useRouter();

  const [simTime, setSimTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [selectedSys, setSelectedSys] = useState<string | null>(null);
  const [creatingReport, setCreatingReport] = useState(false);
  const [rerunning, setRerunning] = useState(false);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const { data: sim, isLoading, error, refetch } = useQuery({
    queryKey: ["simulation", orgId, simId],
    queryFn: async () => {
      const res = await apiFetch<SimulationDetailResponse>(
        `/api/v1/orgs/${orgId}/simulations/${simId}`
      );
      const tParam = searchParams.get("t");
      const parsedT = tParam !== null ? Number(tParam) : NaN;
      setSimTime(
        !Number.isNaN(parsedT)
          ? Math.max(0, Math.min(parsedT, res.result.total_duration_sec))
          : res.result.total_duration_sec
      );
      return res;
    },
  });

  const handleGenerateReport = async () => {
    setCreatingReport(true);
    setActionErr(null);
    try {
      const rep = await apiFetch<{ id: string }>(`/api/v1/orgs/${orgId}/reports`, {
        method: "POST",
        body: JSON.stringify({ simulation_id: simId, title: `Report — ${sim?.title ?? simId}` }),
      });
      router.push(`/workspace/${orgId}/reports/${rep.id}`);
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Failed to create report");
    } finally {
      setCreatingReport(false);
    }
  };

  const handleRerunOnLatest = async () => {
    setRerunning(true);
    setActionErr(null);
    try {
      const res = await apiFetch<{ simulation: { id: string } }>(
        `/api/v1/orgs/${orgId}/simulations/${simId}/rerun`,
        { method: "POST" }
      );
      router.push(`/workspace/${orgId}/simulations/${res.simulation.id}`);
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Failed to rerun on latest model");
    } finally {
      setRerunning(false);
    }
  };

  const handleCompare = async () => {
    if (!sim) return;
    setActionErr(null);
    try {
      const strategies = await apiFetch<Array<{ title: string; command: SimulationCommand }>>(
        `/api/v1/orgs/${orgId}/simulations/${simId}/strategies`,
        { method: "POST" }
      );
      const altQueueStrategy = strategies.find((s) => s.command.action_type === "queue_recovery");
      const alt = altQueueStrategy ?? strategies[0];
      const cmdB: SimulationCommand =
        sim.command.action_type === "queue_recovery" && sim.command.queue_policy
          ? altQueueStrategy
            ? altQueueStrategy.command
            : {
                ...sim.command,
                queue_policy: {
                  ...sim.command.queue_policy,
                  policy_id:
                    sim.command.queue_policy.policy_id === "shared_budget"
                      ? "priority_queue"
                      : "shared_budget",
                  policy_label:
                    sim.command.queue_policy.policy_id === "shared_budget"
                      ? "Policy B — Webhook Priority Window"
                      : "Policy A — Shared Equal Budget",
                  priority_system_id:
                    sim.command.queue_policy.policy_id === "shared_budget"
                      ? (sim.command.queue_policy.queues[0]?.system_id ?? "sys_gh_webhooks_q")
                      : null,
                  priority_share: sim.command.queue_policy.policy_id === "shared_budget" ? 0.95 : 0.5,
                  priority_duration_min: sim.command.queue_policy.policy_id === "shared_budget" ? 60 : 0,
                },
              }
          : alt
            ? alt.command
            : sim.command;

      const comp = await apiFetch<{ id: string }>(`/api/v1/orgs/${orgId}/compare`, {
        method: "POST",
        body: JSON.stringify({
          title: `Compare — ${sim.title}`,
          source_simulation_id: sim.id,
          scenario_a_title: sim.title,
          command_a: sim.command,
          scenario_b_title: alt ? alt.title : "Policy B — Webhook Priority Window",
          command_b: cmdB,
        }),
      });
      router.push(`/workspace/${orgId}/compare?comparisonId=${comp.id}`);
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Failed to open comparison");
    }
  };

  return (
    <WorkspaceShell organizationId={orgId}>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {isLoading ? (
          <LoadingState message="Loading historical simulation snapshot..." />
        ) : error || !sim ? (
          <ErrorState
            message={error instanceof Error ? error.message : "Failed to load simulation"}
            onRetry={() => refetch()}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 font-mono text-xs text-violet-300">
                  <History className="h-3.5 w-3.5" />
                  Run {sim.id} · Original Snapshot v{sim.model_version} · Engine v{sim.engine_version}
                </div>
                <h1 className="mt-1 text-2xl font-semibold text-white">{sim.title}</h1>
              </div>

              <div className="flex flex-wrap gap-2">
                {sim.is_stale_snapshot ? (
                  <button
                    type="button"
                    disabled={rerunning}
                    onClick={handleRerunOnLatest}
                    className="obsidian-pill-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-amber-200 hover:text-white"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${rerunning ? "animate-spin" : ""}`} />
                    {rerunning
                      ? "Rerunning..."
                      : `Rerun on latest model (v${sim.current_model_version})`}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={handleCompare}
                  className="obsidian-pill-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-200 hover:text-white"
                >
                  <GitCompare className="h-3.5 w-3.5 text-[#A78BFA]" />
                  Compare on Snapshot v{sim.model_version}
                </button>
                <button
                  type="button"
                  disabled={creatingReport}
                  onClick={handleGenerateReport}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] px-4 py-2 text-xs font-semibold text-white"
                >
                  <FileBarChart2 className="h-3.5 w-3.5" />
                  {creatingReport ? "Creating..." : "Create Interactive Report"}
                </button>
              </div>
            </div>

            {sim.is_stale_snapshot ? (
              <WarningBanner
                message={`Replaying historical snapshot v${sim.model_version}. Your live ecosystem has changed to v${sim.current_model_version}. The original run remains preserved; click "Rerun on latest model" to test the same decision on v${sim.current_model_version}.`}
              />
            ) : null}
            {actionErr ? <ErrorBanner message={actionErr} /> : null}

            {/* City strictly rendered from the simulation's ORIGINAL immutable snapshot */}
            {sim.snapshot ? (
              <div className="h-[380px] overflow-hidden rounded-2xl border border-white/[0.08]">
                <DigitalTwinCity
                  organizationId={sim.snapshot.organization_id}
                  departments={sim.snapshot.departments}
                  systems={sim.snapshot.systems}
                  dependencies={sim.snapshot.dependencies}
                  events={sim.result.events}
                  simTimeSec={simTime}
                  selectedSystemId={selectedSys}
                  onSelectSystem={setSelectedSys}
                />
              </div>
            ) : null}

            <ConsequenceTimeMachine
              simulation={sim.result}
              title={sim.title}
              simTimeSec={simTime}
              isPlaying={isPlaying}
              playbackSpeed={speed}
              onSetSimTime={setSimTime}
              onSetPlaying={setIsPlaying}
              onSetSpeed={setSpeed}
            />

            {/* Workflow Impact Over Time (shows earlier disruption even after recovery) */}
            <GlassPanel className="p-5 text-[13px]">
              <h2 className="text-sm font-semibold text-white">Workflow Impact Over Time</h2>
              <p className="mt-1 text-xs text-slate-400">{sim.result.cost_estimation_basis}</p>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                {sim.result.affected_workflows.map((wf) => (
                  <div
                    key={wf.workflow_id}
                    className="rounded-xl border border-white/[0.08] bg-[#13131E] p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">{wf.workflow_name}</span>
                      <StatusBadge status={wf.peak_status} />
                    </div>
                    <div className="mt-2 space-y-1 text-slate-300">
                      <div>
                        Peak Impact: <strong className="text-white">{wf.peak_status}</strong> · Final:{" "}
                        <strong className="text-white">{wf.final_status}</strong>
                      </div>
                      <div>
                        Disruption Duration:{" "}
                        <strong className="font-mono text-amber-300">
                          {(wf.disruption_duration_sec / 60).toFixed(1)} min
                        </strong>{" "}
                        ({wf.disruption_duration_sec}s)
                      </div>
                      <div>
                        Modeled Exposure:{" "}
                        <strong className="font-mono text-violet-300">
                          {wf.modeled_exposure !== null && wf.modeled_exposure !== undefined
                            ? `$${wf.modeled_exposure.toLocaleString()}`
                            : "Unavailable"}
                        </strong>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </GlassPanel>

            {/* Queue Metrics if queue_recovery */}
            {sim.result.queue_metrics.length > 0 ? (
              <GlassPanel className="p-5 text-[13px]">
                <h2 className="text-sm font-semibold text-white">Queue Drain &amp; Wait Metrics</h2>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  {sim.result.queue_metrics.map((q) => (
                    <div
                      key={q.system_id}
                      className="rounded-xl border border-white/[0.08] bg-[#13131E] p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white">{q.system_name}</span>
                        <span className="rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] uppercase text-amber-200">
                          {q.input_provenance}
                        </span>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-slate-300">
                        <div>Initial: {q.initial_backlog.toLocaleString()}</div>
                        <div>Peak: {q.peak_backlog.toLocaleString()}</div>
                        <div>
                          Drained:{" "}
                          <strong className={q.drained ? "text-teal-300" : "text-rose-300"}>
                            {q.drained ? `${q.time_to_drain_min?.toFixed(0)} min` : "Did not drain"}
                          </strong>
                        </div>
                        <div>
                          Avg / Max Wait: {q.avg_wait_min}m / {q.max_wait_min}m
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </GlassPanel>
            ) : null}

            <GlassPanel className="p-5 text-[13px]">
              <h2 className="text-sm font-semibold text-white">Affected Systems</h2>
              <div className="mt-3 space-y-2">
                {sim.result.system_impacts
                  .filter((i) => i.impact_scope !== "unaffected" || i.worst_state !== "healthy")
                  .map((i) => (
                    <div
                      key={i.system_id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#13131E] px-3.5 py-2.5"
                    >
                      <div>
                        <span className="font-semibold text-white">{i.system_name}</span>
                        <span className="ml-2 text-xs text-slate-400">
                          (worst: {i.worst_state} → final: {i.final_state})
                        </span>
                        <div className="mt-0.5 text-xs text-slate-400">{i.explanation}</div>
                      </div>
                      <StatusBadge status={i.final_state} />
                    </div>
                  ))}
              </div>
            </GlassPanel>
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
