"use client";

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { FileBarChart2, GitCompare, Link2, Play } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { apiFetch, type EcosystemResponse, type QueueComparisonDelta } from "@/lib/api-client";
import { ErrorBanner, ErrorState, GlassPanel, LoadingState } from "@consequenceos/ui";
import type { SimulationActionType, SimulationCommand, SimulationResult } from "@consequenceos/shared-contracts";
import { ConsequenceTimeMachine } from "@/features/simulation/ConsequenceTimeMachine";

const DigitalTwinCity = dynamic(
  () => import("@/features/city/DigitalTwinCity").then((m) => m.DigitalTwinCity),
  { ssr: false }
);

interface CompareResponse {
  id: string;
  title: string;
  baseline_model_version: number;
  source_simulation_id?: string | null;
  scenario_a: { title: string; command?: SimulationCommand; result: SimulationResult };
  scenario_b: { title: string; command?: SimulationCommand; result: SimulationResult };
  deltas: {
    unavailable_systems: number;
    degraded_systems: number;
    disrupted_workflows: number;
    estimated_cost_diff: number | null;
  };
  system_differences: Array<{
    system_id: string;
    system_name: string;
    scenario_a_state: string;
    scenario_b_state: string;
  }>;
  queue_comparisons?: QueueComparisonDelta[];
  tradeoff_explanation: string;
}

export default function ParallelFuturesPage() {
  const params = useParams<{ organizationId: string }>();
  const orgId = params.organizationId;
  const searchParams = useSearchParams();
  const router = useRouter();
  const comparisonId = searchParams.get("comparisonId");

  const { data: eco, isLoading, error, refetch } = useQuery({
    queryKey: ["ecosystem", orgId],
    queryFn: () => apiFetch<EcosystemResponse>(`/api/v1/orgs/${orgId}/ecosystem`),
  });

  const [targetId, setTargetId] = useState("");
  const [replacementId, setReplacementId] = useState("");
  const [actionA, setActionA] = useState<SimulationActionType>("remove_service");
  const [actionB, setActionB] = useState<SimulationActionType>("phased_migration");
  const [comparison, setComparison] = useState<CompareResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [creatingReport, setCreatingReport] = useState(false);

  // Editable GitHub Queue Assumptions for direct sensitivity exploration
  const [totalCapPerMin, setTotalCapPerMin] = useState(1200);
  const [prioritySharePct, setPrioritySharePct] = useState(95);
  const [priorityDurationMin, setPriorityDurationMin] = useState(60);

  const [simTime, setSimTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [syncCameras, setSyncCameras] = useState(true);
  const [cameraPose, setCameraPose] = useState<{ pos: [number, number, number]; target: [number, number, number] } | null>(null);

  const isQueueCase = Boolean(
    eco?.case_study ||
      eco?.demo_scenarios.some((s) => s.command.action_type === "queue_recovery") ||
      comparison?.scenario_a.result.queue_metrics?.length
  );

  // Restore saved comparison across page refresh
  useEffect(() => {
    if (!comparisonId) return;
    let active = true;
    apiFetch<CompareResponse>(`/api/v1/orgs/${orgId}/compare/${comparisonId}`)
      .then((res) => {
        if (!active) return;
        setComparison(res);
        const qp = res.scenario_b.command?.queue_policy ?? res.scenario_a.command?.queue_policy;
        if (qp) {
          setTotalCapPerMin(qp.total_capacity_per_min);
          if (qp.priority_share) setPrioritySharePct(Math.round(qp.priority_share * 100));
          if (qp.priority_duration_min) setPriorityDurationMin(qp.priority_duration_min);
        }
        setSimTime(
          Math.max(res.scenario_a.result.total_duration_sec, res.scenario_b.result.total_duration_sec)
        );
      })
      .catch((e) => {
        if (active) setErrMsg(e instanceof Error ? e.message : "Failed to load saved comparison");
      });
    return () => {
      active = false;
    };
  }, [orgId, comparisonId]);

  useEffect(() => {
    if (!eco) return;
    const crm = eco.systems.find((s) => s.id === "sys_nc_crm") ?? eco.systems[0];
    const rep = eco.systems.find((s) => s.id === "sys_nc_crm_next") ?? eco.systems[1] ?? eco.systems[0];
    if (crm && !targetId) setTargetId(crm.id);
    if (rep && !replacementId) setReplacementId(rep.id);
  }, [eco, targetId, replacementId]);

  const runQueueComparison = async (cap = totalCapPerMin, priPct = prioritySharePct, priMin = priorityDurationMin) => {
    if (!eco) return;
    const scA = eco.demo_scenarios[0];
    const scB = eco.demo_scenarios[1] ?? eco.demo_scenarios[0];
    if (!scA || !scB) return;

    setRunning(true);
    setErrMsg(null);
    try {
      const cmdA: SimulationCommand = {
        ...scA.command,
        queue_policy: scA.command.queue_policy
          ? { ...scA.command.queue_policy, total_capacity_per_min: cap }
          : undefined,
      };
      const cmdB: SimulationCommand = {
        ...scB.command,
        queue_policy: scB.command.queue_policy
          ? {
              ...scB.command.queue_policy,
              total_capacity_per_min: cap,
              priority_share: priPct / 100,
              priority_duration_min: priMin,
            }
          : undefined,
      };
      const res = await apiFetch<CompareResponse>(`/api/v1/orgs/${orgId}/compare`, {
        method: "POST",
        body: JSON.stringify({
          title: `Recovery Policies at ${cap}/min`,
          source_simulation_id: comparison?.source_simulation_id ?? null,
          scenario_a_title: "Policy A — Shared Budget",
          command_a: cmdA,
          scenario_b_title: `Policy B — ${priPct}% Webhook Priority (${priMin}m)`,
          command_b: cmdB,
        }),
      });
      setComparison(res);
      setSimTime(Math.max(res.scenario_a.result.total_duration_sec, res.scenario_b.result.total_duration_sec));
      router.replace(`/workspace/${orgId}/compare?comparisonId=${res.id}`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Queue comparison failed");
    } finally {
      setRunning(false);
    }
  };

  const runStandardComparison = async () => {
    if (!targetId) return;
    setRunning(true);
    setErrMsg(null);
    try {
      const cmdA: SimulationCommand = {
        action_type: actionA,
        target_system_ids: [targetId],
        workload_multiplier: actionA === "increase_workload" ? 4.0 : undefined,
        assumptions: [],
        missing_information: [],
      };
      const cmdB: SimulationCommand = {
        action_type: actionB,
        target_system_ids: [targetId],
        replacement_system_id: actionB === "phased_migration" || actionB === "replace_service" ? replacementId : null,
        fallback_system_id: actionB === "introduce_fallback" ? replacementId : null,
        workload_multiplier: actionB === "increase_workload" ? 2.2 : undefined,
        recovery_window_sec: actionB === "disable_service" ? 45 : undefined,
        migration_phase_sec: actionB === "phased_migration" ? 45 : undefined,
        assumptions: [],
        missing_information: [],
      };
      const res = await apiFetch<CompareResponse>(`/api/v1/orgs/${orgId}/compare`, {
        method: "POST",
        body: JSON.stringify({
          title: `Parallel Futures: ${actionA} vs ${actionB}`,
          source_simulation_id: comparison?.source_simulation_id ?? null,
          scenario_a_title: `Scenario A (${actionA.replace("_", " ")})`,
          command_a: cmdA,
          scenario_b_title: `Scenario B (${actionB.replace("_", " ")})`,
          command_b: cmdB,
        }),
      });
      setComparison(res);
      setSimTime(Math.max(res.scenario_a.result.total_duration_sec, res.scenario_b.result.total_duration_sec));
      router.replace(`/workspace/${orgId}/compare?comparisonId=${res.id}`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Comparison failed");
    } finally {
      setRunning(false);
    }
  };

  // Auto-run presets from URL (?preset=demo_c or ?preset=github_policies) when no saved comparisonId
  useEffect(() => {
    if (comparisonId || !eco || comparison || running) return;
    const preset = searchParams.get("preset");
    if (preset === "github_policies" && isQueueCase) {
      void runQueueComparison();
    } else if (preset === "demo_c" && targetId && replacementId) {
      void runStandardComparison();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eco, targetId, replacementId, searchParams, comparisonId, isQueueCase]);

  const queueChartData = useMemo(() => {
    if (!comparison) return [];
    const qa = comparison.scenario_a.result.queue_metrics ?? [];
    const qb = comparison.scenario_b.result.queue_metrics ?? [];
    if (qa.length === 0 || qb.length === 0) return [];
    const whA = qa.find((q) => q.system_id.includes("webhook")) ?? qa[0];
    const pgA = qa.find((q) => q.system_id.includes("pages")) ?? qa[1];
    const whB = qb.find((q) => q.system_id.includes("webhook")) ?? qb[0];
    const pgB = qb.find((q) => q.system_id.includes("pages")) ?? qb[1];
    return whA.time_series.map((pt, idx) => ({
      t_min: `${pt.t_min}m`,
      wh_a: pt.depth,
      wh_b: whB?.time_series[idx]?.depth ?? 0,
      pg_a: pgA?.time_series[idx]?.depth ?? 0,
      pg_b: pgB?.time_series[idx]?.depth ?? 0,
    }));
  }, [comparison]);

  const handleExportComparisonReport = async () => {
    if (!comparison) return;
    setCreatingReport(true);
    try {
      const rep = await apiFetch<{ id: string }>(`/api/v1/orgs/${orgId}/reports`, {
        method: "POST",
        body: JSON.stringify({
          simulation_id: comparison.scenario_b.result.simulation_id,
          comparison_id: comparison.id,
          title: comparison.title,
        }),
      });
      router.push(`/workspace/${orgId}/reports/${rep.id}`);
    } finally {
      setCreatingReport(false);
    }
  };

  return (
    <WorkspaceShell organizationId={orgId}>
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {isLoading ? (
          <LoadingState message="Loading Parallel Futures studio..." />
        ) : error || !eco ? (
          <ErrorState message={error instanceof Error ? error.message : "Failed to load"} onRetry={() => refetch()} />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="flex items-center gap-2 text-2xl font-semibold text-white">
                  <GitCompare className="h-5 w-5 text-[#A78BFA]" />
                  Parallel Futures — Counterfactual Comparison
                </h1>
                <p className="mt-1 text-[13px] text-slate-400">
                  Both strategies run independently against baseline Model v
                  {comparison?.baseline_model_version ?? eco.model_version}. Comparison state persists across page refresh.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {comparison ? (
                  <button
                    type="button"
                    disabled={creatingReport}
                    onClick={handleExportComparisonReport}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] px-4 py-2 text-xs font-semibold text-white"
                  >
                    <FileBarChart2 className="h-3.5 w-3.5" />
                    {creatingReport ? "Creating..." : "Create Report from Comparison"}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setSyncCameras((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${
                    syncCameras
                      ? "border-violet-400/40 bg-violet-500/15 text-violet-200"
                      : "obsidian-pill-btn text-slate-300"
                  }`}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  {syncCameras ? "Synchronized Cameras: ON" : "Synchronized Cameras: OFF"}
                </button>
              </div>
            </div>

            {/* Policy Configuration Bar */}
            {isQueueCase ? (
              <GlassPanel className="grid gap-3 p-4 sm:grid-cols-4">
                <div>
                  <label className="block text-xs text-slate-400">
                    Total Processing Capacity (units/min)
                  </label>
                  <input
                    type="number"
                    min={200}
                    step={50}
                    value={totalCapPerMin}
                    onChange={(e) => setTotalCapPerMin(Math.max(200, Number(e.target.value)))}
                    className="obsidian-well mt-1 w-full rounded-xl px-3 py-2 font-mono text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400">Policy B Webhook Share (%)</label>
                  <input
                    type="number"
                    min={55}
                    max={98}
                    value={prioritySharePct}
                    onChange={(e) => setPrioritySharePct(Math.min(98, Math.max(55, Number(e.target.value))))}
                    className="obsidian-well mt-1 w-full rounded-xl px-3 py-2 font-mono text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400">Priority Window (min)</label>
                  <input
                    type="number"
                    min={10}
                    max={180}
                    value={priorityDurationMin}
                    onChange={(e) => setPriorityDurationMin(Math.max(10, Number(e.target.value)))}
                    className="obsidian-well mt-1 w-full rounded-xl px-3 py-2 font-mono text-xs text-white"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => runQueueComparison()}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    {running ? "Simulating Both..." : "Compare Policy A vs Policy B"}
                  </button>
                </div>
              </GlassPanel>
            ) : (
              <GlassPanel className="grid gap-3 p-4 sm:grid-cols-5">
                <div>
                  <label className="block text-xs text-slate-400">Target System</label>
                  <select
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    className="obsidian-well mt-1 w-full rounded-xl px-2.5 py-2 text-xs text-white"
                  >
                    {eco.systems.map((s) => (
                      <option key={s.id} value={s.id} className="bg-[#181823]">
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400">Scenario A Strategy</label>
                  <select
                    value={actionA}
                    onChange={(e) => setActionA(e.target.value as SimulationActionType)}
                    className="obsidian-well mt-1 w-full rounded-xl px-2.5 py-2 text-xs text-white"
                  >
                    <option value="remove_service" className="bg-[#181823]">Immediate Removal</option>
                    <option value="disable_service" className="bg-[#181823]">Unmitigated Disable</option>
                    <option value="increase_workload" className="bg-[#181823]">4.0x Traffic Surge</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400">Scenario B Strategy</label>
                  <select
                    value={actionB}
                    onChange={(e) => setActionB(e.target.value as SimulationActionType)}
                    className="obsidian-well mt-1 w-full rounded-xl px-2.5 py-2 text-xs text-white"
                  >
                    <option value="phased_migration" className="bg-[#181823]">Phased Migration</option>
                    <option value="introduce_fallback" className="bg-[#181823]">Introduce Fallback</option>
                    <option value="disable_service" className="bg-[#181823]">45s Rapid Recovery</option>
                    <option value="increase_workload" className="bg-[#181823]">Rate-Limited 2.2x Surge</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400">Replacement / Fallback</label>
                  <select
                    value={replacementId}
                    onChange={(e) => setReplacementId(e.target.value)}
                    className="obsidian-well mt-1 w-full rounded-xl px-2.5 py-2 text-xs text-white"
                  >
                    {eco.systems
                      .filter((s) => s.id !== targetId)
                      .map((s) => (
                        <option key={s.id} value={s.id} className="bg-[#181823]">
                          {s.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={running}
                    onClick={runStandardComparison}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    {running ? "Simulating Both..." : "Compare Futures"}
                  </button>
                </div>
              </GlassPanel>
            )}

            {errMsg ? <ErrorBanner message={errMsg} /> : null}

            {/* Dual Synchronized 3D Viewports */}
            <div className="grid gap-4 lg:grid-cols-2">
              <GlassPanel className="p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-sky-300">
                    {comparison?.scenario_a.title ?? "Scenario A"}
                  </span>
                  {comparison ? (
                    <span className="font-mono text-slate-300">
                      {comparison.scenario_a.result.unavailable_system_ids.length} unavailable ·{" "}
                      {comparison.scenario_a.result.degraded_system_ids.length} degraded
                    </span>
                  ) : null}
                </div>
                <div className="h-[320px] overflow-hidden rounded-xl border border-white/[0.06]">
                  <DigitalTwinCity
                    organizationId={eco.organization_id}
                    departments={eco.departments}
                    systems={eco.systems}
                    dependencies={eco.dependencies}
                    events={comparison?.scenario_a.result.events ?? []}
                    simTimeSec={simTime}
                    selectedSystemId={null}
                    onSelectSystem={() => {}}
                    quality="low"
                    onCameraMove={(pos, target) => {
                      if (syncCameras) setCameraPose({ pos, target });
                    }}
                  />
                </div>
              </GlassPanel>

              <GlassPanel className="p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#A78BFA]">
                    {comparison?.scenario_b.title ?? "Scenario B"}
                  </span>
                  {comparison ? (
                    <span className="font-mono text-slate-300">
                      {comparison.scenario_b.result.unavailable_system_ids.length} unavailable ·{" "}
                      {comparison.scenario_b.result.degraded_system_ids.length} degraded
                    </span>
                  ) : null}
                </div>
                <div className="h-[320px] overflow-hidden rounded-xl border border-white/[0.06]">
                  <DigitalTwinCity
                    organizationId={eco.organization_id}
                    departments={eco.departments}
                    systems={eco.systems}
                    dependencies={eco.dependencies}
                    events={comparison?.scenario_b.result.events ?? []}
                    simTimeSec={simTime}
                    selectedSystemId={null}
                    onSelectSystem={() => {}}
                    quality="low"
                    externalCameraSync={syncCameras ? cameraPose : null}
                  />
                </div>
              </GlassPanel>
            </div>

            {comparison ? (
              <>
                <ConsequenceTimeMachine
                  simulation={{
                    ...comparison.scenario_a.result,
                    total_duration_sec: Math.max(
                      comparison.scenario_a.result.total_duration_sec,
                      comparison.scenario_b.result.total_duration_sec,
                      30
                    ),
                    events: [
                      ...comparison.scenario_a.result.events.map((e) => ({
                        ...e,
                        event_id: `A_${e.event_id}`,
                      })),
                      ...comparison.scenario_b.result.events.map((e) => ({
                        ...e,
                        event_id: `B_${e.event_id}`,
                      })),
                    ].sort((a, b) => a.sim_time_sec - b.sim_time_sec),
                  }}
                  title={comparison.title}
                  simTimeSec={simTime}
                  isPlaying={isPlaying}
                  playbackSpeed={speed}
                  onSetSimTime={setSimTime}
                  onSetPlaying={setIsPlaying}
                  onSetSpeed={setSpeed}
                />

                {/* Queue Comparison Table & Backlog Curves */}
                {comparison.queue_comparisons && comparison.queue_comparisons.length > 0 ? (
                  <div className="grid gap-4 lg:grid-cols-12">
                    <GlassPanel className="p-5 text-xs lg:col-span-5">
                      <h2 className="text-sm font-semibold text-white">Queue Drain Trade-Offs</h2>
                      <p className="mt-1 text-slate-400">{comparison.tradeoff_explanation}</p>
                      <div className="mt-4 space-y-3">
                        {comparison.queue_comparisons.map((qc) => (
                          <div key={qc.system_id} className="rounded-xl border border-white/[0.08] bg-[#13131E] p-3">
                            <div className="font-semibold text-white">{qc.system_name}</div>
                            <div className="mt-2 grid grid-cols-2 gap-2">
                              <div>
                                <div className="text-sky-300">Policy A (Shared)</div>
                                <div>
                                  Drain:{" "}
                                  <strong>
                                    {qc.a_drained ? `${qc.a_time_to_drain_min} min` : "Did not drain"}
                                  </strong>
                                </div>
                                <div>Avg wait: {qc.a_avg_wait_min} min</div>
                              </div>
                              <div>
                                <div className="text-[#A78BFA]">Policy B (Priority)</div>
                                <div>
                                  Drain:{" "}
                                  <strong>
                                    {qc.b_drained ? `${qc.b_time_to_drain_min} min` : "Did not drain"}
                                  </strong>
                                </div>
                                <div>Avg wait: {qc.b_avg_wait_min} min</div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </GlassPanel>

                    <GlassPanel className="p-5 lg:col-span-7">
                      <h2 className="text-sm font-semibold text-white">
                        Backlog Depth Over Time (Webhooks vs Pages)
                      </h2>
                      <div className="mt-3 h-64 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={queueChartData}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#252536" />
                            <XAxis dataKey="t_min" stroke="#94A3B8" fontSize={11} />
                            <YAxis stroke="#94A3B8" fontSize={11} />
                            <Tooltip
                              contentStyle={{ backgroundColor: "#14141F", borderColor: "#2E2E42", fontSize: 12 }}
                            />
                            <Legend />
                            <Line type="monotone" dataKey="wh_a" stroke="#38BDF8" strokeDasharray="4 4" name="Webhooks (Policy A)" dot={false} />
                            <Line type="monotone" dataKey="wh_b" stroke="#A78BFA" strokeWidth={2} name="Webhooks (Policy B)" dot={false} />
                            <Line type="monotone" dataKey="pg_a" stroke="#2DD4BF" strokeDasharray="4 4" name="Pages (Policy A)" dot={false} />
                            <Line type="monotone" dataKey="pg_b" stroke="#F59E0B" strokeWidth={2} name="Pages (Policy B)" dot={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </GlassPanel>
                  </div>
                ) : null}

                {/* General Trade-off Summary */}
                <GlassPanel className="p-5 text-[13px]">
                  <h2 className="text-sm font-semibold text-white">Trade-Off Analysis (Model v{comparison.baseline_model_version})</h2>
                  <p className="mt-1.5 leading-relaxed text-slate-300">{comparison.tradeoff_explanation}</p>

                  <div className="mt-4 grid gap-3 sm:grid-cols-4 text-xs">
                    <div className="rounded-xl border border-white/[0.08] bg-[#13131E] p-3">
                      <div className="text-slate-400">Unavailable Delta (B vs A)</div>
                      <div className="mt-1 font-mono text-lg font-semibold text-sky-300">
                        {comparison.deltas.unavailable_systems >= 0 ? "+" : ""}
                        {comparison.deltas.unavailable_systems}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/[0.08] bg-[#13131E] p-3">
                      <div className="text-slate-400">Degraded Delta (B vs A)</div>
                      <div className="mt-1 font-mono text-lg font-semibold text-amber-300">
                        {comparison.deltas.degraded_systems >= 0 ? "+" : ""}
                        {comparison.deltas.degraded_systems}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/[0.08] bg-[#13131E] p-3">
                      <div className="text-slate-400">Disrupted Workflows Delta</div>
                      <div className="mt-1 font-mono text-lg font-semibold text-teal-300">
                        {comparison.deltas.disrupted_workflows >= 0 ? "+" : ""}
                        {comparison.deltas.disrupted_workflows}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/[0.08] bg-[#13131E] p-3">
                      <div className="text-slate-400">Modeled Exposure Delta</div>
                      <div className="mt-1 font-mono text-lg font-semibold text-white">
                        {comparison.deltas.estimated_cost_diff !== null
                          ? `${comparison.deltas.estimated_cost_diff >= 0 ? "+" : ""}$${comparison.deltas.estimated_cost_diff.toLocaleString()}`
                          : "Unavailable"}
                      </div>
                    </div>
                  </div>
                </GlassPanel>
              </>
            ) : null}
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
