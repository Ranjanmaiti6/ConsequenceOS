"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Box,
  ChevronRight,
  Clock,
  DollarSign,
  FileBarChart2,
  GitCompare,
  Layers,
  Maximize2,
  MousePointer2,
  Move,
  Network,
  RotateCw,
  Server,
  ShieldAlert,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import {
  apiFetch,
  ensureVisitorSession,
  streamSimulation,
  type EcosystemResponse,
  type InterpretationResponse,
  type OrganizationSummary,
  type StrategyComparisonItem,
} from "@/lib/api-client";
import { useAppStore } from "@/stores/useAppStore";
import { ErrorState, GlassPanel, LoadingState, RadialHealthGauge, StatusBadge } from "@consequenceos/ui";
import type { SimulationCommand, SimulationEvent, SimulationResult } from "@consequenceos/shared-contracts";
import type { DigitalTwinCityHandle } from "@/features/city/DigitalTwinCity";
import type { CityViewMode } from "@/features/city/CityBuilding";
import { computeStateAtTime } from "@/features/city/cityStateUtils";
import { ConsequenceTimeMachine } from "@/features/simulation/ConsequenceTimeMachine";
import { SystemDetailDrawer } from "@/features/simulation/SystemDetailDrawer";
import { SimulationCommandBar } from "@/features/simulation/SimulationCommandBar";
import { QueueRecoveryPanel } from "@/features/simulation/QueueRecoveryPanel";

const DigitalTwinCity = dynamic(
  () => import("@/features/city/DigitalTwinCity").then((m) => m.DigitalTwinCity),
  { ssr: false }
);

export default function OrganizationCityPage() {
  const params = useParams<{ organizationId: string }>();
  const orgId = params.organizationId;
  const searchParams = useSearchParams();
  const router = useRouter();
  const cityRef = useRef<DigitalTwinCityHandle>(null);

  const {
    selectedSystemId,
    setSelectedSystemId,
    hoveredDependencyId,
    setHoveredDependencyId,
    searchQuery,
    departmentFilter,
    setDepartmentFilter,
    isolateAffected,
    highlightMode,
    cameraMode,
    setCameraMode,
    quality,
    reducedMotion,
    prefer2D,
    setPrefer2D,
    activeSimulation,
    activeStrategies,
    simTimeSec,
    isPlaying,
    playbackSpeed,
    setActiveSimulation,
    setSimTimeSec,
    setIsPlaying,
    setPlaybackSpeed,
    resetSimulation,
  } = useAppStore();

  const [viewMode, setViewMode] = useState<CityViewMode>("live");
  const [interactionTool, setInteractionTool] = useState<"orbit" | "pan">("orbit");
  const [showLauncher, setShowLauncher] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "operational" | "affected">("all");
  const [isStreaming, setIsStreaming] = useState(false);
  const [liveStreamEvents, setLiveStreamEvents] = useState<SimulationEvent[]>([]);
  const [fps, setFps] = useState<number | null>(null);
  const [creatingReport, setCreatingReport] = useState(false);
  const [forking, setForking] = useState(false);
  const [activeTitle, setActiveTitle] = useState<string>("Decision Simulation");
  const presetTriggeredRef = useRef<string | null>(null);

  const handleForkPersonal = async () => {
    setForking(true);
    try {
      await ensureVisitorSession();
      const forked = await apiFetch<OrganizationSummary>(`/api/v1/orgs/${orgId}/fork`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      router.push(`/workspace/${forked.id}/city`);
    } finally {
      setForking(false);
    }
  };

  const handleCompareToParallelFutures = async (
    titleA: string,
    cmdA: SimulationCommand,
    titleB: string,
    cmdB: SimulationCommand,
    sourceSimId?: string
  ) => {
    const comp = await apiFetch<{ id: string }>(`/api/v1/orgs/${orgId}/compare`, {
      method: "POST",
      body: JSON.stringify({
        title: `${titleA} vs ${titleB}`,
        source_simulation_id: sourceSimId ?? activeSimulation?.simulation_id ?? null,
        scenario_a_title: titleA,
        command_a: cmdA,
        scenario_b_title: titleB,
        command_b: cmdB,
      }),
    });
    router.push(`/workspace/${orgId}/compare?comparisonId=${comp.id}`);
  };

  const { data: eco, isLoading, error, refetch } = useQuery({
    queryKey: ["ecosystem", orgId],
    queryFn: () => apiFetch<EcosystemResponse>(`/api/v1/orgs/${orgId}/ecosystem`),
  });

  const { data: recentSims, refetch: refetchSims } = useQuery({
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

  const executeSimulation = async (title: string, command: SimulationCommand, promptText?: string) => {
    setIsStreaming(true);
    setActiveTitle(title);
    setLiveStreamEvents([]);
    setSelectedSystemId(null);
    setShowLauncher(false);
    try {
      await streamSimulation(
        orgId,
        { title, natural_language_prompt: promptText, command },
        {
          onTransition: (evt) => {
            setLiveStreamEvents((prev) => [...prev, evt]);
            setSimTimeSec(evt.sim_time_sec);
          },
          onComplete: ({ result, strategies }) => {
            setActiveSimulation(result, strategies);
            setIsStreaming(false);
            void refetchSims();
          },
        }
      );
    } catch {
      const resp = await apiFetch<{ result: SimulationResult; strategies: StrategyComparisonItem[] }>(
        `/api/v1/orgs/${orgId}/simulations/run`,
        {
          method: "POST",
          body: JSON.stringify({ title, natural_language_prompt: promptText, command }),
        }
      );
      setActiveSimulation(resp.result, resp.strategies);
      setIsStreaming(false);
      void refetchSims();
    }
  };

  useEffect(() => {
    if (searchParams.get("launch") === "1") {
      setShowLauncher(true);
    }
    const preset = searchParams.get("preset");
    if (!eco || !preset || presetTriggeredRef.current === preset) return;
    const found = eco.demo_scenarios.find((s) => s.id === preset);
    if (found) {
      presetTriggeredRef.current = preset;
      void executeSimulation(found.title, found.command);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eco, searchParams]);

  const eventsToRender = isStreaming ? liveStreamEvents : (activeSimulation?.events ?? []);

  const baselineStates = useMemo(() => {
    const m: Record<
      string,
      NonNullable<typeof eco>["systems"][number]["operational_status"]
    > = {};
    eco?.systems.forEach((s) => {
      m[s.id] = s.operational_status;
    });
    return m;
  }, [eco]);

  const { states: liveStates, recentEvents } = useMemo(
    () => computeStateAtTime(baselineStates, eventsToRender, simTimeSec),
    [baselineStates, eventsToRender, simTimeSec]
  );

  // Live Health Breakdown calculated from current simulation timestamp
  const healthCounts = useMemo(() => {
    const total = eco?.systems.length ?? 0;
    let healthy = 0;
    let degraded = 0;
    let critical = 0;
    eco?.systems.forEach((s) => {
      const st = liveStates[s.id] ?? s.operational_status;
      if (st === "unavailable") critical += 1;
      else if (st === "degraded" || st === "warning") degraded += 1;
      else healthy += 1;
    });
    const pct = total > 0 ? Math.round((healthy / total) * 100) : 100;
    return { total, healthy, degraded, critical, pct };
  }, [eco, liveStates]);

  const impactedDeptCount = useMemo(() => {
    if (!activeSimulation || !eco) return 0;
    const depts = new Set<string>();
    activeSimulation.system_impacts.forEach((imp) => {
      if (imp.impact_scope !== "unaffected") depts.add(imp.department_id);
    });
    return depts.size;
  }, [activeSimulation, eco]);

  const selectedSystem = useMemo(
    () => eco?.systems.find((s) => s.id === selectedSystemId) ?? null,
    [eco, selectedSystemId]
  );

  const hoveredDep = useMemo(
    () => eco?.dependencies.find((d) => d.id === hoveredDependencyId) ?? null,
    [eco, hoveredDependencyId]
  );

  const handleGenerateReport = async () => {
    if (!activeSimulation) return;
    setCreatingReport(true);
    try {
      const rep = await apiFetch<{ id: string }>(`/api/v1/orgs/${orgId}/reports`, {
        method: "POST",
        body: JSON.stringify({
          simulation_id: activeSimulation.simulation_id,
          title: `Impact Report — ${activeTitle}`,
        }),
      });
      router.push(`/workspace/${orgId}/reports/${rep.id}`);
    } finally {
      setCreatingReport(false);
    }
  };

  return (
    <WorkspaceShell
      organizationId={orgId}
      onOpenNewSimulation={() => setShowLauncher((v) => !v)}
    >
      <div className="flex min-h-[calc(100vh-3.5rem)] flex-col p-3.5">
        {isLoading ? (
          <LoadingState message="Synthesizing 3D digital twin..." />
        ) : error || !eco ? (
          <ErrorState
            message={error instanceof Error ? error.message : "Unable to load ecosystem"}
            onRetry={() => refetch()}
          />
        ) : (
          <div className="flex h-full min-h-0 flex-col gap-3">
            {/* Main Grid: Center 3D Stage + Right Telemetry Rail */}
            <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-12">
              {/* Center Digital Twin Stage */}
              <div className="obsidian-card flex min-h-0 flex-col rounded-2xl p-2.5 lg:col-span-8 xl:col-span-9">
                {/* Top Sub-Navigation Tabs */}
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
                  <div className="obsidian-well flex flex-wrap items-center gap-1 rounded-xl p-1">
                    {[
                      { id: "live", label: "Live City", icon: Box },
                      { id: "dependencies", label: "Dependencies", icon: Network },
                      { id: "impact", label: "Impact View", icon: ShieldAlert },
                      { id: "capacity", label: "Load & Capacity", icon: BarChart3 },
                    ].map((tab) => {
                      const Icon = tab.icon;
                      const active = viewMode === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setViewMode(tab.id as CityViewMode)}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition ${
                            active
                              ? "bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] text-white shadow-[0_4px_14px_rgba(124,58,237,0.4)]"
                              : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                          }`}
                        >
                          <Icon className={`h-3.5 w-3.5 ${active ? "text-white" : ""}`} />
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowLauncher((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-[13px] font-medium transition ${
                        showLauncher
                          ? "border-violet-400/60 bg-violet-500/20 text-white"
                          : "obsidian-pill-btn text-violet-200 hover:text-white"
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[#A78BFA]" />
                      {showLauncher ? "Hide Command Bar" : "Simulate Decision"}
                    </button>

                    <select
                      aria-label="Filter department"
                      value={departmentFilter ?? ""}
                      onChange={(e) => setDepartmentFilter(e.target.value || null)}
                      className="obsidian-well rounded-xl px-3 py-1.5 text-[13px] text-slate-200 outline-none"
                    >
                      <option value="" className="bg-[#181823]">Districts: All ({eco.departments.length})</option>
                      {eco.departments.map((d) => (
                        <option key={d.id} value={d.id} className="bg-[#181823]">
                          {d.name}
                        </option>
                      ))}
                    </select>

                    <div className="obsidian-well flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] text-slate-300">
                      <span className="text-slate-500">View:</span>
                      <span
                        className={`h-2 w-2 rounded-full ${
                          healthCounts.critical > 0
                            ? "bg-rose-400"
                            : healthCounts.degraded > 0
                              ? "bg-amber-400"
                              : "bg-teal-400"
                        }`}
                      />
                      <select
                        aria-label="Filter status view"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                        className="bg-transparent text-[13px] text-slate-100 outline-none"
                      >
                        <option value="all" className="bg-[#181823]">Operational</option>
                        <option value="affected" className="bg-[#181823]">Affected Only</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Case Study Studio when viewing GitHub Service Recovery */}
                {eco.case_study ? (
                  <div className="mb-2.5">
                    <QueueRecoveryPanel
                      caseStudy={eco.case_study}
                      systems={eco.systems}
                      isCanonicalDemo={eco.is_demo}
                      onForkPersonal={handleForkPersonal}
                      forking={forking}
                      onRunPolicy={(t, cmd) => executeSimulation(t, cmd)}
                      onComparePolicies={(tA, cA, tB, cB) =>
                        handleCompareToParallelFutures(tA, cA, tB, cB)
                      }
                      isRunning={isStreaming}
                    />
                  </div>
                ) : null}

                {/* Expandable Natural Language & 8-Action Command Bar */}
                {showLauncher ? (
                  <div className="mb-2.5">
                    <SimulationCommandBar
                      systems={eco.systems}
                      dependencies={eco.dependencies}
                      demoScenarios={eco.demo_scenarios}
                      isRunning={isStreaming}
                      onInterpret={(p) =>
                        apiFetch<InterpretationResponse>(`/api/v1/orgs/${orgId}/simulations/interpret`, {
                          method: "POST",
                          body: JSON.stringify({ prompt: p }),
                        })
                      }
                      onExecute={executeSimulation}
                    />
                  </div>
                ) : null}

                {/* 3D Viewport Container */}
                <div className="obsidian-well relative h-[430px] flex-1 overflow-hidden rounded-2xl lg:min-h-[460px]">
                  <DigitalTwinCity
                    ref={cityRef}
                    organizationId={eco.organization_id}
                    departments={eco.departments}
                    systems={eco.systems}
                    dependencies={eco.dependencies}
                    events={eventsToRender}
                    simTimeSec={simTimeSec}
                    viewMode={viewMode}
                    interactionTool={interactionTool}
                    selectedSystemId={selectedSystemId}
                    onSelectSystem={setSelectedSystemId}
                    hoveredDependencyId={hoveredDependencyId}
                    onHoverDependency={setHoveredDependencyId}
                    departmentFilter={departmentFilter}
                    searchQuery={searchQuery}
                    isolateAffected={isolateAffected || statusFilter === "affected"}
                    highlightMode={highlightMode}
                    cameraMode={cameraMode}
                    quality={quality}
                    reducedMotion={reducedMotion}
                    prefer2D={prefer2D}
                    onFps={setFps}
                  />

                  {/* Top-Left Organization Digital Twin Overlay */}
                  <div className="obsidian-card pointer-events-none absolute left-3.5 top-3.5 z-10 rounded-2xl px-4 py-2.5 backdrop-blur-md">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#38BDF8] shadow-[0_0_8px_#38BDF8]" />
                      <span className="text-[13.5px] font-semibold tracking-tight text-white">
                        {eco.organization_name} • Digital Twin
                      </span>
                    </div>
                    <div className="mt-0.5 text-[12px] text-slate-400">
                      {eco.systems.length} Systems &nbsp;|&nbsp; {eco.departments.length} Departments &nbsp;|&nbsp;{" "}
                      {eco.dependencies.filter((d) => d.confirmed).length} Dependencies
                      {fps !== null && !prefer2D ? (
                        <span className="ml-2 font-mono text-[11px] text-teal-300">· {fps} FPS</span>
                      ) : null}
                    </div>
                  </div>

                  {/* Top-Right Quick Demo Trigger Chips when Idle */}
                  {!activeSimulation && eco.demo_scenarios.length > 0 ? (
                    <div className="absolute right-3.5 top-3.5 z-10 hidden flex-wrap gap-2 xl:flex">
                      {eco.demo_scenarios.slice(0, 2).map((sc) => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => executeSimulation(sc.title, sc.command)}
                          className="obsidian-pill-btn rounded-xl px-3.5 py-2 text-[12.5px] font-medium text-slate-200 backdrop-blur-md transition hover:border-violet-400/60 hover:text-white"
                        >
                          ▶ {sc.title}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {/* Left Floating Camera & Tool Rail */}
                  <div className="obsidian-card absolute left-3.5 top-[102px] z-10 flex flex-col gap-1 rounded-2xl p-1.5 backdrop-blur-md">
                    <button
                      type="button"
                      title="Select & Orbit"
                      onClick={() => setInteractionTool("orbit")}
                      className={`rounded-xl p-2 transition ${
                        interactionTool === "orbit"
                          ? "bg-gradient-to-br from-[#A78BFA]/30 to-[#7C3AED]/30 text-white border border-violet-400/40"
                          : "text-slate-400 hover:bg-white/[0.06] hover:text-white"
                      }`}
                    >
                      <MousePointer2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Pan Camera"
                      onClick={() => setInteractionTool("pan")}
                      className={`rounded-xl p-2 transition ${
                        interactionTool === "pan"
                          ? "bg-gradient-to-br from-[#A78BFA]/30 to-[#7C3AED]/30 text-white border border-violet-400/40"
                          : "text-slate-400 hover:bg-white/[0.06] hover:text-white"
                      }`}
                    >
                      <Move className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title={`Switch camera (${cameraMode === "isometric" ? "Free" : "Isometric"})`}
                      onClick={() => setCameraMode(cameraMode === "isometric" ? "free" : "isometric")}
                      className="rounded-xl p-2 text-slate-400 hover:bg-white/[0.06] hover:text-white"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                    <div className="my-0.5 h-px bg-white/[0.08]" />
                    <button
                      type="button"
                      title="Zoom In"
                      onClick={() => cityRef.current?.zoomBy(0.8)}
                      className="rounded-xl p-2 text-slate-400 hover:bg-white/[0.06] hover:text-white"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Zoom Out"
                      onClick={() => cityRef.current?.zoomBy(1.25)}
                      className="rounded-xl p-2 text-slate-400 hover:bg-white/[0.06] hover:text-white"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Reset Full City View"
                      onClick={() => {
                        cityRef.current?.resetCamera();
                        resetSimulation();
                      }}
                      className="rounded-xl p-2 text-slate-400 hover:bg-white/[0.06] hover:text-white"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Bottom-Left 3D City / Graph Switcher Pill */}
                  <div className="obsidian-card absolute bottom-3.5 left-3.5 z-10 flex items-center gap-1 rounded-2xl p-1 backdrop-blur-md">
                    <button
                      type="button"
                      onClick={() => setPrefer2D(false)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[13px] font-medium transition ${
                        !prefer2D
                          ? "bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] text-white shadow-[0_4px_12px_rgba(124,58,237,0.4)]"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      <Box className="h-4 w-4" />
                      3D City
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrefer2D(true)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[13px] font-medium transition ${
                        prefer2D
                          ? "bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] text-white shadow-[0_4px_12px_rgba(124,58,237,0.4)]"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      <Network className="h-4 w-4" />
                      Graph
                    </button>
                  </div>

                  {/* Bottom-Right Live Status Summary Pill */}
                  <div className="obsidian-card pointer-events-none absolute bottom-3.5 right-3.5 z-10 flex items-center gap-4 rounded-2xl px-4 py-2 text-[12.5px] font-medium backdrop-blur-md">
                    <span className="flex items-center gap-1.5 text-slate-200">
                      <span className="h-2.5 w-2.5 rounded-full bg-teal-400" />
                      Healthy ({healthCounts.healthy})
                    </span>
                    <span className="flex items-center gap-1.5 text-slate-200">
                      <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                      Degraded ({healthCounts.degraded})
                    </span>
                    <span className="flex items-center gap-1.5 text-slate-200">
                      <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                      Critical ({healthCounts.critical})
                    </span>
                  </div>

                  {/* Hovered Road Analytical Tooltip */}
                  {hoveredDep ? (
                    <div className="pointer-events-none absolute bottom-14 left-3.5 z-20 rounded-lg border border-indigo-400/40 bg-[#0B101E]/95 px-3 py-2 text-[11px] shadow-2xl backdrop-blur-md">
                      <div className="font-semibold text-indigo-200">
                        {eco.systems.find((s) => s.id === hoveredDep.source_system_id)?.name} →{" "}
                        {eco.systems.find((s) => s.id === hoveredDep.target_system_id)?.name}
                      </div>
                      <div className="mt-0.5 text-slate-400">
                        {hoveredDep.dependency_type} · {hoveredDep.required ? "Required" : "Optional"} ·
                        Strength {hoveredDep.strength} · Delay {hoveredDep.propagation_delay_sec}s
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Right Telemetry & Inspector Rail */}
              <div className="flex min-h-0 flex-col gap-3 overflow-y-auto lg:col-span-4 xl:col-span-3">
                {selectedSystem ? (
                  <GlassPanel className="flex min-h-0 flex-1 flex-col overflow-hidden">
                    <div className="border-b border-white/[0.06] px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => setSelectedSystemId(null)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-300 hover:text-indigo-200"
                      >
                        <ArrowLeft className="h-3 w-3" /> Back to Telemetry
                      </button>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto">
                      <SystemDetailDrawer
                        system={selectedSystem}
                        department={eco.departments.find((d) => d.id === selectedSystem.department_id)}
                        systems={eco.systems}
                        dependencies={eco.dependencies}
                        workflows={eco.workflows}
                        liveState={liveStates[selectedSystem.id] ?? selectedSystem.operational_status}
                        simulation={activeSimulation}
                        onSelectSystem={setSelectedSystemId}
                        onClose={() => setSelectedSystemId(null)}
                      />
                    </div>
                  </GlassPanel>
                ) : (
                  <>
                    {/* Ecosystem Health Card */}
                    <GlassPanel className="p-4">
                      <div className="flex items-center gap-2 text-[14px] font-semibold text-white">
                        <Activity className="h-4 w-4 text-[#A78BFA]" />
                        Ecosystem Health
                      </div>
                      <div className="mt-4 flex items-center gap-5">
                        <RadialHealthGauge percentage={healthCounts.pct} />
                        <div className="flex-1 space-y-2.5 text-[13px]">
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-2 text-slate-300">
                              <span className="h-2 w-2 rounded-full bg-emerald-400" />
                              Operational
                            </span>
                            <span className="font-mono text-sm font-semibold text-emerald-300">
                              {healthCounts.healthy}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-2 text-slate-300">
                              <span className="h-2 w-2 rounded-full bg-amber-400" />
                              Degraded
                            </span>
                            <span className="font-mono text-sm font-semibold text-amber-300">
                              {healthCounts.degraded}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-2 text-slate-300">
                              <span className="h-2 w-2 rounded-full bg-rose-500" />
                              Unavailable
                            </span>
                            <span className="font-mono text-sm font-semibold text-rose-400">
                              {healthCounts.critical}
                            </span>
                          </div>
                        </div>
                      </div>
                    </GlassPanel>

                    {/* Recent / Active Simulation Card */}
                    <GlassPanel className="p-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-[14px] font-semibold text-white">
                          <Sparkles className="h-4 w-4 text-[#A78BFA]" />
                          {activeSimulation ? "Active Simulation" : "Recent Simulation"}
                        </div>
                        {activeSimulation ? (
                          <button
                            type="button"
                            disabled={creatingReport}
                            onClick={handleGenerateReport}
                            className="inline-flex items-center gap-1 rounded-lg bg-violet-500/20 px-2.5 py-1 text-xs font-semibold text-violet-200 hover:bg-violet-500/30"
                          >
                            <FileBarChart2 className="h-3.5 w-3.5" />
                            {creatingReport ? "Saving..." : "Report"}
                          </button>
                        ) : null}
                      </div>

                      {activeSimulation ? (
                        <div className="mt-3 rounded-xl border border-white/[0.06] bg-[#14141F]/90 p-3">
                          <div className="text-[13px] font-medium text-white">{activeTitle}</div>
                          <div className="mt-1 flex items-center gap-1.5 text-xs text-teal-300">
                            <span className="h-2 w-2 rounded-full bg-teal-400" />
                            Completed • {activeSimulation.events.length} transitions
                          </div>
                        </div>
                      ) : recentSims && recentSims.length > 0 ? (
                        <Link
                          href={`/workspace/${orgId}/simulations/${recentSims[0].id}`}
                          className="mt-3 flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#14141F]/90 p-3 hover:border-violet-400/40"
                        >
                          <div>
                            <div className="text-[13px] font-medium text-white">{recentSims[0].title}</div>
                            <div className="mt-0.5 text-xs text-teal-300">
                              ● Completed • {recentSims[0].unavailable_count} critical
                            </div>
                          </div>
                          <ChevronRight className="h-4 w-4 text-slate-400" />
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowLauncher(true)}
                          className="mt-3 flex w-full items-center justify-between rounded-xl border border-dashed border-white/[0.12] bg-[#14141F]/60 p-3 text-left text-[13px] text-slate-400 hover:border-violet-400/40 hover:text-white"
                        >
                          <span>Run a scenario to model impact</span>
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      )}
                    </GlassPanel>

                    {/* Estimated Impact Card */}
                    <GlassPanel className="flex-1 p-4">
                      <div className="flex items-center gap-2 text-[14px] font-semibold text-white">
                        <BarChart3 className="h-4 w-4 text-[#A78BFA]" />
                        Estimated Impact
                      </div>
                      <div className="mt-3.5 space-y-3 text-[13px]">
                        <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                          <span className="flex items-center gap-2 text-slate-400">
                            <Server className="h-4 w-4" /> Systems Affected
                          </span>
                          <span className="font-mono text-sm font-semibold text-rose-400">
                            {activeSimulation
                              ? activeSimulation.unavailable_system_ids.length +
                                activeSimulation.degraded_system_ids.length +
                                activeSimulation.warning_system_ids.length
                              : "—"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                          <span className="flex items-center gap-2 text-slate-400">
                            <Activity className="h-4 w-4" /> Critical Workflows
                          </span>
                          <span className="font-mono text-sm font-semibold text-rose-400">
                            {activeSimulation
                              ? activeSimulation.affected_workflows.filter((w) => w.status !== "operational").length
                              : "—"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                          <span className="flex items-center gap-2 text-slate-400">
                            <Layers className="h-4 w-4" /> Departments
                          </span>
                          <span className="font-mono text-sm font-semibold text-amber-300">
                            {activeSimulation ? impactedDeptCount : "—"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                          <span className="flex items-center gap-2 text-slate-400">
                            <Clock className="h-4 w-4" /> Propagation Window
                          </span>
                          <span className="font-mono text-sm font-semibold text-slate-200">
                            {activeSimulation ? `${activeSimulation.total_duration_sec}s` : "—"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-2 text-slate-400">
                            <DollarSign className="h-4 w-4" /> Modeled Exposure
                          </span>
                          <span className="font-mono text-sm font-semibold text-amber-300">
                            {activeSimulation
                              ? activeSimulation.estimated_downtime_cost !== null
                                ? `$${activeSimulation.estimated_downtime_cost.toLocaleString()}`
                                : "Unavailable"
                              : "—"}
                          </span>
                        </div>
                      </div>

                      {/* Workflow Impact Over Time (separate Webhook vs Pages & recovery preservation) */}
                      {activeSimulation && activeSimulation.affected_workflows.length > 0 ? (
                        <div className="mt-4 space-y-2 border-t border-white/[0.06] pt-3">
                          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                            Workflow Impact Over Time
                          </div>
                          {activeSimulation.affected_workflows.map((wf) => (
                            <div
                              key={wf.workflow_id}
                              className="rounded-xl border border-white/[0.06] bg-[#14141F]/80 p-2.5 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-white">{wf.workflow_name}</span>
                                <StatusBadge status={wf.peak_status} />
                              </div>
                              <div className="mt-1 flex flex-wrap justify-between gap-1 text-[11px] text-slate-400">
                                <span>Disrupted: {(wf.disruption_duration_sec / 60).toFixed(1)}m</span>
                                <span>Final: {wf.final_status}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {/* Queue Drain Summary (when queue_recovery is active) */}
                      {activeSimulation && activeSimulation.queue_metrics.length > 0 ? (
                        <div className="mt-4 space-y-2 border-t border-white/[0.06] pt-3">
                          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-violet-300">
                            Queue Drain &amp; Wait Times
                          </div>
                          {activeSimulation.queue_metrics.map((q) => (
                            <div
                              key={q.system_id}
                              className="rounded-xl border border-violet-400/20 bg-violet-500/5 p-2.5 text-xs"
                            >
                              <div className="font-medium text-white">{q.system_name}</div>
                              <div className="mt-1 text-[11px] text-slate-300">
                                {q.drained
                                  ? `Drained at ${q.time_to_drain_min?.toFixed(0)} min · Avg wait ${q.avg_wait_min} min`
                                  : `Did NOT drain within horizon (final backlog ${q.final_backlog.toLocaleString()})`}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {/* Validated Alternative Strategies & Event Feed */}
                      {activeSimulation ? (
                        <div className="mt-4 space-y-2 border-t border-white/[0.06] pt-3">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Recent Transitions ({recentEvents.length})
                          </div>
                          <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                            {[...recentEvents].reverse().slice(0, 5).map((evt) => (
                              <button
                                key={evt.event_id}
                                type="button"
                                onClick={() => setSelectedSystemId(evt.system_id)}
                                className="flex w-full items-center justify-between rounded-lg border border-white/[0.06] bg-[#121728]/70 px-2.5 py-1.5 text-left text-[11px] hover:border-indigo-400/40"
                              >
                                <span className="truncate font-medium text-slate-200">
                                  <span className="mr-1.5 font-mono text-[10px] text-indigo-300">
                                    t={evt.sim_time_sec}s
                                  </span>
                                  {evt.system_name}
                                </span>
                                <StatusBadge status={evt.new_state} />
                              </button>
                            ))}
                          </div>

                          {activeStrategies.length > 0 ? (
                            <div className="pt-2">
                              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                                Validated Alternatives
                              </div>
                              {activeStrategies.slice(0, 2).map((st) => (
                                <div
                                  key={st.strategy_id}
                                  className="mb-1.5 rounded-lg border border-indigo-500/25 bg-indigo-500/10 p-2 text-[11px]"
                                >
                                  <div className="font-medium text-white">{st.title}</div>
                                  <div className="mt-0.5 text-[10px] text-slate-300">{st.comparison_summary}</div>
                                  <div className="mt-1.5 flex gap-2">
                                    <button
                                      type="button"
                                      onClick={() => executeSimulation(st.title, st.command)}
                                      className="rounded bg-indigo-500 px-2 py-0.5 text-[10px] font-semibold text-white"
                                    >
                                      Run
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleCompareToParallelFutures(
                                          activeTitle,
                                          activeSimulation.command,
                                          st.title,
                                          st.command,
                                          activeSimulation.simulation_id
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded border border-white/15 px-2 py-0.5 text-[10px] text-slate-200 hover:border-violet-400"
                                    >
                                      <GitCompare className="h-2.5 w-2.5" /> Compare
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </GlassPanel>
                  </>
                )}
              </div>
            </div>

            {/* Bottom Simulation Timeline Bar */}
            {activeSimulation ? (
              <ConsequenceTimeMachine
                simulation={activeSimulation}
                title={activeTitle}
                simTimeSec={simTimeSec}
                isPlaying={isPlaying}
                playbackSpeed={playbackSpeed}
                onSetSimTime={setSimTimeSec}
                onSetPlaying={setIsPlaying}
                onSetSpeed={setPlaybackSpeed}
              />
            ) : null}
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
