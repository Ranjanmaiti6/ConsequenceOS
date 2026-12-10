"use client";

import React, { useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Download, ExternalLink, Eye, Layers } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { apiFetch, apiFetchBlob, ensureVisitorSession, type QueueComparisonDelta, type StrategyComparisonItem } from "@/lib/api-client";
import { ErrorBanner, ErrorState, GlassPanel, LoadingState, MetricTile, StatusBadge } from "@consequenceos/ui";
import type { GitHubCaseStudyEvidence } from "@consequenceos/demo-data";
import type {
  Department,
  DependencyEdge,
  SimulationResult,
  SystemEntity,
} from "@consequenceos/shared-contracts";
import type { DigitalTwinCityHandle } from "@/features/city/DigitalTwinCity";
import { ConsequenceTimeMachine } from "@/features/simulation/ConsequenceTimeMachine";

const DigitalTwinCity = dynamic(
  () => import("@/features/city/DigitalTwinCity").then((m) => m.DigitalTwinCity),
  { ssr: false }
);

interface ReportDetailResponse {
  id: string;
  run_id?: string;
  baseline_model_version?: number;
  organization_id: string;
  simulation_id: string;
  title: string;
  organization_name: string;
  simulation_title: string;
  executive_summary: string;
  created_at: string;
  baseline_snapshot: {
    model_version: number;
    departments: Department[];
    systems: SystemEntity[];
    dependencies: DependencyEdge[];
  };
  simulation_result: SimulationResult;
  department_breakdown: Array<{
    department_id: string;
    department_name: string;
    unavailable: number;
    degraded: number;
    warning: number;
    healthy: number;
  }>;
  alternative_strategies: StrategyComparisonItem[];
  case_study?: GitHubCaseStudyEvidence | null;
  comparison?: {
    id: string;
    title: string;
    queue_comparisons?: QueueComparisonDelta[];
    scenario_a: { title: string; result: SimulationResult };
    scenario_b: { title: string; result: SimulationResult };
    tradeoff_explanation: string;
  } | null;
  evidence_sources?: Array<{ label: string; url: string; scope: string }>;
  recommended_next_steps: string[];
}

export default function InteractiveReportPage() {
  const params = useParams<{ organizationId: string; reportId: string }>();
  const { organizationId: orgId, reportId } = params;
  const cityRef = useRef<DigitalTwinCityHandle>(null);

  const [viewMode, setViewMode] = useState<"outcome" | "baseline">("outcome");
  const [affectedOnly, setAffectedOnly] = useState(false);
  const [selectedSysId, setSelectedSysId] = useState<string | null>(null);
  const [simTime, setSimTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [downloadErr, setDownloadErr] = useState<string | null>(null);

  const { data: report, isLoading, error, refetch } = useQuery({
    queryKey: ["report", orgId, reportId],
    queryFn: async () => {
      const r = await apiFetch<ReportDetailResponse>(`/api/v1/orgs/${orgId}/reports/${reportId}`);
      setSimTime(r.simulation_result.total_duration_sec);
      return r;
    },
  });

  const downloadExport = async (fmt: "json" | "csv" | "pdf") => {
    setDownloadErr(null);
    setDownloading(fmt);
    try {
      await ensureVisitorSession();
      const { blob, filename } = await apiFetchBlob(
        `/api/v1/orgs/${orgId}/reports/${reportId}/export?format=${fmt}`
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setDownloadErr(e instanceof Error ? e.message : `Failed to export ${fmt.toUpperCase()}`);
    } finally {
      setDownloading(null);
    }
  };

  const queueChartData = useMemo(() => {
    const qm = report?.simulation_result.queue_metrics ?? [];
    if (qm.length === 0) return [];
    const comp = report?.comparison;
    if (comp?.scenario_a.result.queue_metrics?.length && comp?.scenario_b.result.queue_metrics?.length) {
      const whA = comp.scenario_a.result.queue_metrics.find((q) => q.system_id.includes("webhook")) ?? comp.scenario_a.result.queue_metrics[0];
      const pgA = comp.scenario_a.result.queue_metrics.find((q) => q.system_id.includes("pages")) ?? comp.scenario_a.result.queue_metrics[1];
      const whB = comp.scenario_b.result.queue_metrics.find((q) => q.system_id.includes("webhook")) ?? comp.scenario_b.result.queue_metrics[0];
      const pgB = comp.scenario_b.result.queue_metrics.find((q) => q.system_id.includes("pages")) ?? comp.scenario_b.result.queue_metrics[1];
      return whA.time_series.map((pt, i) => ({
        t_min: `${pt.t_min}m`,
        wh_a: pt.depth,
        wh_b: whB?.time_series[i]?.depth ?? 0,
        pg_a: pgA?.time_series[i]?.depth ?? 0,
        pg_b: pgB?.time_series[i]?.depth ?? 0,
      }));
    }
    const q0 = qm[0];
    const q1 = qm[1];
    return q0.time_series.map((pt, i) => ({
      t_min: `${pt.t_min}m`,
      wh_a: pt.depth,
      pg_a: q1?.time_series[i]?.depth ?? 0,
    }));
  }, [report]);

  return (
    <WorkspaceShell organizationId={orgId}>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {isLoading ? (
          <LoadingState message="Loading interactive 3D snapshot report..." />
        ) : error || !report ? (
          <ErrorState message={error instanceof Error ? error.message : "Failed to load report"} onRetry={() => refetch()} />
        ) : (
          <div className="space-y-6">
            {/* Header & Authenticated Exports */}
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="font-mono text-xs uppercase tracking-wider text-violet-300">
                  Run {report.run_id ?? report.simulation_id} · Baseline Model v
                  {report.baseline_model_version ?? report.baseline_snapshot.model_version} · Engine v
                  {report.simulation_result.engine_version}
                </div>
                <h1 className="mt-1 text-2xl font-semibold text-white">{report.title}</h1>
                <p className="mt-2 max-w-3xl text-[13.5px] leading-relaxed text-slate-300">
                  {report.executive_summary}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={downloading !== null}
                  onClick={() => downloadExport("pdf")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" /> {downloading === "pdf" ? "Exporting..." : "Export PDF (Static)"}
                </button>
                <button
                  type="button"
                  disabled={downloading !== null}
                  onClick={() => downloadExport("csv")}
                  className="obsidian-pill-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" /> {downloading === "csv" ? "..." : "CSV"}
                </button>
                <button
                  type="button"
                  disabled={downloading !== null}
                  onClick={() => downloadExport("json")}
                  className="obsidian-pill-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" /> {downloading === "json" ? "..." : "JSON"}
                </button>
              </div>
            </div>

            {downloadErr ? <ErrorBanner message={downloadErr} /> : null}

            {/* Key Metrics */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricTile
                label="Unavailable Systems (End)"
                value={report.simulation_result.unavailable_system_ids.length}
                tone="rose"
              />
              <MetricTile
                label="Degraded Systems (End)"
                value={report.simulation_result.degraded_system_ids.length}
                tone="amber"
              />
              <MetricTile
                label="Disrupted Workflows (Peak)"
                value={report.simulation_result.affected_workflows.filter((w) => w.peak_status === "disrupted").length}
                tone="cyan"
              />
              <MetricTile
                label="Modeled Financial Exposure"
                value={
                  report.simulation_result.estimated_downtime_cost !== null
                    ? `$${report.simulation_result.estimated_downtime_cost.toLocaleString()}`
                    : "Unavailable"
                }
                sublabel={report.simulation_result.cost_estimation_basis}
                tone="violet"
              />
            </div>

            {/* Policy Comparison Answers when Comparison is Attached */}
            {report.comparison?.queue_comparisons && report.comparison.queue_comparisons.length > 0 ? (
              <GlassPanel className="p-5 text-[13px]">
                <h2 className="text-sm font-semibold text-white">
                  Policy Trade-Off Breakdown ({report.comparison.title})
                </h2>
                <p className="mt-1 text-slate-300">{report.comparison.tradeoff_explanation}</p>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  {report.comparison.queue_comparisons.map((qc) => (
                    <div key={qc.system_id} className="rounded-xl border border-white/[0.08] bg-[#13131E] p-3.5 text-xs">
                      <div className="font-semibold text-white">{qc.system_name}</div>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-slate-300">
                        <div>
                          <span className="text-sky-300">Policy A:</span>{" "}
                          {qc.a_drained ? `Cleared in ${qc.a_time_to_drain_min} min` : "Did not drain"} (avg wait{" "}
                          {qc.a_avg_wait_min}m)
                        </div>
                        <div>
                          <span className="text-[#A78BFA]">Policy B:</span>{" "}
                          {qc.b_drained ? `Cleared in ${qc.b_time_to_drain_min} min` : "Did not drain"} (avg wait{" "}
                          {qc.b_avg_wait_min}m)
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </GlassPanel>
            ) : null}

            {/* Embedded Interactive 3D Report City */}
            <GlassPanel className="p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Live Interactive 3D Snapshot City
                  </h2>
                  <p className="text-xs text-slate-400">
                    Reconstructed from historical snapshot v{report.baseline_snapshot.model_version}. Orbit, click buildings, or scrub simulated time.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setViewMode(viewMode === "outcome" ? "baseline" : "outcome")}
                    className="obsidian-pill-btn inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium text-violet-200"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Showing: {viewMode === "outcome" ? "Simulated Outcome" : "Healthy Baseline"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAffectedOnly((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium ${
                      affectedOnly
                        ? "border-rose-500/40 bg-rose-500/15 text-rose-200"
                        : "obsidian-pill-btn text-slate-300"
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Affected Only
                  </button>
                </div>
              </div>

              <div className="h-[380px] overflow-hidden rounded-xl border border-white/[0.06]">
                <DigitalTwinCity
                  ref={cityRef}
                  organizationId={report.organization_id}
                  departments={report.baseline_snapshot.departments}
                  systems={report.baseline_snapshot.systems}
                  dependencies={report.baseline_snapshot.dependencies}
                  events={viewMode === "outcome" ? report.simulation_result.events : []}
                  simTimeSec={viewMode === "outcome" ? simTime : 0}
                  selectedSystemId={selectedSysId}
                  onSelectSystem={setSelectedSysId}
                  isolateAffected={affectedOnly && viewMode === "outcome"}
                />
              </div>

              {viewMode === "outcome" ? (
                <div className="mt-3">
                  <ConsequenceTimeMachine
                    simulation={report.simulation_result}
                    title={report.simulation_title}
                    simTimeSec={simTime}
                    isPlaying={isPlaying}
                    playbackSpeed={speed}
                    onSetSimTime={setSimTime}
                    onSetPlaying={setIsPlaying}
                    onSetSpeed={setSpeed}
                  />
                </div>
              ) : null}
            </GlassPanel>

            {/* Charts: Queue Drain Curves OR Department Impact + Workflow Impact Over Time */}
            <div className="grid gap-6 lg:grid-cols-12">
              <GlassPanel className="p-5 lg:col-span-6">
                <h2 className="text-sm font-semibold text-white">
                  {queueChartData.length > 0 ? "Queue Depth Over Time" : "Department-Level Impact Breakdown"}
                </h2>
                <div className="mt-4 h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    {queueChartData.length > 0 ? (
                      <LineChart data={queueChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#252536" />
                        <XAxis dataKey="t_min" stroke="#94A3B8" fontSize={11} />
                        <YAxis stroke="#94A3B8" fontSize={11} />
                        <Tooltip contentStyle={{ backgroundColor: "#14141F", borderColor: "#2E2E42", fontSize: 12 }} />
                        <Legend />
                        <Line type="monotone" dataKey="wh_a" stroke="#38BDF8" name="Webhooks (Run / A)" dot={false} />
                        {report.comparison ? (
                          <Line type="monotone" dataKey="wh_b" stroke="#A78BFA" name="Webhooks (Policy B)" dot={false} />
                        ) : null}
                        <Line type="monotone" dataKey="pg_a" stroke="#2DD4BF" name="Pages (Run / A)" dot={false} />
                        {report.comparison ? (
                          <Line type="monotone" dataKey="pg_b" stroke="#F59E0B" name="Pages (Policy B)" dot={false} />
                        ) : null}
                      </LineChart>
                    ) : (
                      <BarChart data={report.department_breakdown}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#252536" />
                        <XAxis dataKey="department_name" stroke="#94A3B8" fontSize={10} />
                        <YAxis stroke="#94A3B8" fontSize={10} allowDecimals={false} />
                        <Tooltip contentStyle={{ backgroundColor: "#14141F", borderColor: "#2E2E42", fontSize: 12 }} />
                        <Bar dataKey="unavailable" stackId="a" fill="#EF4444" name="Unavailable" />
                        <Bar dataKey="degraded" stackId="a" fill="#F97316" name="Degraded" />
                        <Bar dataKey="warning" stackId="a" fill="#F59E0B" name="Warning" />
                        <Bar dataKey="healthy" stackId="a" fill="#10B981" name="Healthy" />
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </GlassPanel>

              <GlassPanel className="p-5 text-xs lg:col-span-6">
                <h2 className="text-sm font-semibold text-white">Workflow Impact Over Time</h2>
                <div className="mt-4 space-y-2.5">
                  {report.simulation_result.affected_workflows.length === 0 ? (
                    <p className="text-slate-400">No modeled workflows in this organization.</p>
                  ) : (
                    report.simulation_result.affected_workflows.map((wf) => (
                      <div key={wf.workflow_id} className="rounded-xl border border-white/[0.08] bg-[#13131E] p-3">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-white">{wf.workflow_name}</span>
                          <StatusBadge status={wf.peak_status} />
                        </div>
                        <div className="mt-1.5 text-slate-300">
                          Peak: <strong>{wf.peak_status}</strong> · Final: <strong>{wf.final_status}</strong> ·
                          Disrupted: <strong>{(wf.disruption_duration_sec / 60).toFixed(1)} min</strong> ·
                          Degraded: <strong>{(wf.degraded_duration_sec / 60).toFixed(1)} min</strong>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400">
                          Exposure:{" "}
                          {wf.modeled_exposure !== null && wf.modeled_exposure !== undefined
                            ? `$${wf.modeled_exposure.toLocaleString()} (${wf.exposure_formula})`
                            : wf.exposure_formula}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </GlassPanel>
            </div>

            {/* Assumptions, Missing Information & Source Evidence */}
            <div className="grid gap-6 lg:grid-cols-12">
              <GlassPanel className="p-5 text-xs lg:col-span-6">
                <h2 className="text-sm font-semibold text-white">Assumptions &amp; Limitations</h2>
                <ul className="mt-3 list-disc space-y-1.5 pl-4 text-slate-300">
                  {report.simulation_result.assumptions.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                  {report.simulation_result.missing_information.map((m, i) => (
                    <li key={`miss-${i}`} className="text-amber-300">
                      Missing / Unpublished: {m}
                    </li>
                  ))}
                  {report.simulation_result.model_limitations.map((l, i) => (
                    <li key={`lim-${i}`} className="text-slate-400">
                      {l}
                    </li>
                  ))}
                </ul>
              </GlassPanel>

              <GlassPanel className="p-5 text-xs lg:col-span-6">
                <h2 className="text-sm font-semibold text-white">Public Evidence &amp; Next Steps</h2>
                {report.evidence_sources && report.evidence_sources.length > 0 ? (
                  <div className="mt-3 space-y-2">
                    {report.evidence_sources.map((src) => (
                      <div key={src.url} className="rounded-xl border border-white/[0.08] bg-[#13131E] p-2.5">
                        <div className="font-semibold text-violet-200">{src.label}</div>
                        <div className="text-[11px] text-slate-400">{src.scope}</div>
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-[11px] text-sky-300 hover:underline"
                        >
                          {src.url} <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    ))}
                  </div>
                ) : null}
                <ul className="mt-3 list-disc space-y-1 pl-4 text-slate-300">
                  {report.recommended_next_steps.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </GlassPanel>
            </div>
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
