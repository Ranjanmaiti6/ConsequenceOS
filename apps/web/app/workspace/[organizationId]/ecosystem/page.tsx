"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Boxes, Check, Copy, Plus, Trash2, Upload } from "lucide-react";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { apiFetch, ensureVisitorSession, type EcosystemResponse, type OrganizationSummary } from "@/lib/api-client";
import {
  ErrorBanner,
  ErrorState,
  GlassPanel,
  LoadingState,
  ProvenanceBadge,
  StatusBadge,
  SuccessBanner,
  WarningBanner,
} from "@consequenceos/ui";
import type { CriticalityLevel, DependencyType, SystemCategory } from "@consequenceos/shared-contracts";

const SAMPLE_JSON_IMPORT = JSON.stringify(
  {
    systems: [
      {
        name: "Fraud Scoring Engine",
        category: "api",
        criticality: "high",
        max_capacity: 5000,
        current_workload: 1400,
        monthly_cost: 2200,
      },
    ],
    dependencies: [],
  },
  null,
  2
);

export default function EcosystemBuilderPage() {
  const params = useParams<{ organizationId: string }>();
  const orgId = params.organizationId;
  const router = useRouter();
  const qc = useQueryClient();

  const [tab, setTab] = useState<"systems" | "dependencies" | "departments" | "workflows" | "import">("systems");
  const [banner, setBanner] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [forking, setForking] = useState(false);

  // System Form
  const [sysName, setSysName] = useState("");
  const [sysDept, setSysDept] = useState("");
  const [sysCat, setSysCat] = useState<SystemCategory>("application");
  const [sysCrit, setSysCrit] = useState<CriticalityLevel>("medium");
  const [sysCap, setSysCap] = useState(5000);
  const [sysLoad, setSysLoad] = useState(1200);
  const [sysCost, setSysCost] = useState(1500);

  // Dependency Form
  const [depSrc, setDepSrc] = useState("");
  const [depTgt, setDepTgt] = useState("");
  const [depType, setDepType] = useState<DependencyType>("synchronous_api");
  const [depReq, setDepReq] = useState(true);
  const [depStrength, setDepStrength] = useState(0.85);
  const [depDelay, setDepDelay] = useState(15);
  const [depFallback, setDepFallback] = useState("");
  const [depProvenance, setDepProvenance] = useState<"user_provided" | "ai_inferred">("user_provided");

  // Department Form
  const [deptName, setDeptName] = useState("");
  const [deptColor, setDeptColor] = useState("#A78BFA");

  // Workflow Form
  const [wfName, setWfName] = useState("");
  const [wfRev, setWfRev] = useState(10000);
  const [wfSteps, setWfSteps] = useState<string[]>([]);

  // Import state with strict invalidation when content or format changes
  const [importFmt, setImportFmt] = useState<"json" | "csv">("json");
  const [importText, setImportText] = useState(SAMPLE_JSON_IMPORT);
  const [previewStale, setPreviewStale] = useState(false);
  const [previewResult, setPreviewResult] = useState<{
    valid: boolean;
    systems_to_add: Array<{ name: string; category: string }>;
    dependencies_to_add: Array<unknown>;
    duplicates_skipped: string[];
    errors: Array<{ row: number; message: string }>;
  } | null>(null);

  const { data: eco, isLoading, error, refetch } = useQuery({
    queryKey: ["ecosystem", orgId],
    queryFn: () => apiFetch<EcosystemResponse>(`/api/v1/orgs/${orgId}/ecosystem`),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["ecosystem", orgId] });
    qc.invalidateQueries({ queryKey: ["organizations"] });
  };

  const handleForkPersonal = async () => {
    setForking(true);
    setErrMsg(null);
    try {
      await ensureVisitorSession();
      const forked = await apiFetch<OrganizationSummary>(`/api/v1/orgs/${orgId}/fork`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      router.push(`/workspace/${forked.id}/ecosystem`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Failed to create personal workspace");
    } finally {
      setForking(false);
    }
  };

  const addSystem = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/orgs/${orgId}/systems`, {
        method: "POST",
        body: JSON.stringify({
          department_id: sysDept || eco?.departments[0]?.id,
          name: sysName,
          category: sysCat,
          criticality: sysCrit,
          max_capacity: Number(sysCap),
          current_workload: Number(sysLoad),
          monthly_cost: Number(sysCost),
        }),
      }),
    onSuccess: () => {
      setSysName("");
      setErrMsg(null);
      setBanner("System added and 3D city layout updated.");
      invalidate();
    },
    onError: (e) => setErrMsg(e instanceof Error ? e.message : "Failed to add system"),
  });

  const deleteSystem = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/orgs/${orgId}/systems/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setBanner("System removed from ecosystem.");
      invalidate();
    },
    onError: (e) => setErrMsg(e instanceof Error ? e.message : "Failed to remove system"),
  });

  const addDependency = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/orgs/${orgId}/dependencies`, {
        method: "POST",
        body: JSON.stringify({
          source_system_id: depSrc || eco?.systems[0]?.id,
          target_system_id: depTgt || eco?.systems[1]?.id,
          dependency_type: depType,
          required: depReq,
          strength: Number(depStrength),
          propagation_delay_sec: Number(depDelay),
          fallback_system_id: depFallback || null,
          provenance: depProvenance,
        }),
      }),
    onSuccess: () => {
      setErrMsg(null);
      setBanner(
        depProvenance === "ai_inferred"
          ? "AI-inferred dependency staged. Confirm it below before it enters the active simulation model."
          : "Directed dependency added to ecosystem."
      );
      invalidate();
    },
    onError: (e) => setErrMsg(e instanceof Error ? e.message : "Failed to create dependency"),
  });

  const confirmDep = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/orgs/${orgId}/dependencies/${id}/confirm`, { method: "POST" }),
    onSuccess: () => {
      setBanner("Dependency confirmed and activated in the simulation model.");
      invalidate();
    },
  });

  const deleteDep = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/orgs/${orgId}/dependencies/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidate(),
  });

  const addDepartment = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/orgs/${orgId}/departments`, {
        method: "POST",
        body: JSON.stringify({ name: deptName, color_hex: deptColor }),
      }),
    onSuccess: () => {
      setDeptName("");
      setBanner("Department / city district created.");
      invalidate();
    },
    onError: (e) => setErrMsg(e instanceof Error ? e.message : "Failed to create department"),
  });

  const addWorkflow = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/orgs/${orgId}/workflows`, {
        method: "POST",
        body: JSON.stringify({
          name: wfName,
          criticality: "high",
          step_system_ids: wfSteps,
          revenue_impact_per_hour: Number(wfRev),
        }),
      }),
    onSuccess: () => {
      setWfName("");
      setWfSteps([]);
      setBanner("Workflow added to ecosystem.");
      invalidate();
    },
    onError: (e) => setErrMsg(e instanceof Error ? e.message : "Failed to add workflow"),
  });

  const handlePreviewImport = async () => {
    setErrMsg(null);
    try {
      const res = await apiFetch<typeof previewResult>(`/api/v1/orgs/${orgId}/import/preview`, {
        method: "POST",
        body: JSON.stringify({ format: importFmt, content: importText }),
      });
      setPreviewResult(res);
      setPreviewStale(false);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Preview failed");
    }
  };

  const handleCommitImport = async () => {
    if (!previewResult?.valid || previewStale) return;
    setErrMsg(null);
    try {
      const res = await apiFetch<{ imported_systems: number; imported_dependencies: number }>(
        `/api/v1/orgs/${orgId}/import/commit`,
        {
          method: "POST",
          body: JSON.stringify({ format: importFmt, content: importText }),
        }
      );
      setBanner(`Imported ${res.imported_systems} system(s) and ${res.imported_dependencies} dependency(ies).`);
      setPreviewResult(null);
      setPreviewStale(false);
      invalidate();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Import commit failed");
    }
  };

  const pendingSystems = eco?.systems.filter((s) => !s.confirmed) ?? [];
  const pendingDeps = eco?.dependencies.filter((d) => !d.confirmed) ?? [];

  return (
    <WorkspaceShell organizationId={orgId}>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {isLoading ? (
          <LoadingState message="Loading ecosystem builder..." />
        ) : error || !eco ? (
          <ErrorState
            message={error instanceof Error ? error.message : "Unable to load ecosystem"}
            onRetry={() => refetch()}
          />
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold text-white">Dynamic Ecosystem Builder</h1>
                <p className="mt-1 text-[13px] text-slate-400">
                  {eco.organization_name} · Model <span className="font-mono text-violet-300">v{eco.model_version}</span> ·
                  Changes dynamically regenerate the 3D city and simulation graph.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {eco.is_demo ? (
                  <button
                    type="button"
                    disabled={forking}
                    onClick={handleForkPersonal}
                    className="obsidian-pill-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-violet-200 hover:text-white"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {forking ? "Forking..." : "Create Personal Editable Copy"}
                  </button>
                ) : null}
                <Link
                  href={`/workspace/${orgId}/city`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] px-4 py-2 text-xs font-semibold text-white"
                >
                  <Boxes className="h-3.5 w-3.5" />
                  View Updated 3D City
                </Link>
              </div>
            </div>

            {eco.is_demo ? (
              <WarningBanner message="You are viewing a canonical read-only demonstration baseline. Click 'Create Personal Editable Copy' to modify systems, dependencies, or imports in your own isolated workspace." />
            ) : null}
            {banner ? <SuccessBanner message={banner} /> : null}
            {errMsg ? <ErrorBanner message={errMsg} /> : null}

            {/* Explicit Pending Approval List for AI-Inferred Systems & Connections */}
            {pendingSystems.length > 0 || pendingDeps.length > 0 ? (
              <GlassPanel className="border-amber-400/35 p-4 text-xs">
                <div className="font-semibold text-amber-200">
                  Awaiting Approval ({pendingSystems.length} system(s), {pendingDeps.length} connection(s))
                </div>
                <p className="mt-1 text-slate-400">
                  Unconfirmed AI-inferred items are excluded from the 3D city and simulation engine until explicitly approved.
                </p>
                <div className="mt-3 space-y-2">
                  {pendingSystems.map((ps) => (
                    <div key={ps.id} className="flex items-center justify-between rounded-lg bg-[#13131E] px-3 py-2">
                      <span>
                        System: <strong className="text-white">{ps.name}</strong> ({ps.category})
                      </span>
                      <ProvenanceBadge provenance={ps.provenance} />
                    </div>
                  ))}
                  {pendingDeps.map((pd) => {
                    const src = eco.systems.find((s) => s.id === pd.source_system_id)?.name ?? pd.source_system_id;
                    const tgt = eco.systems.find((s) => s.id === pd.target_system_id)?.name ?? pd.target_system_id;
                    return (
                      <div key={pd.id} className="flex items-center justify-between rounded-lg bg-[#13131E] px-3 py-2">
                        <span>
                          Connection: <strong className="text-white">{src} → {tgt}</strong> ({pd.dependency_type})
                        </span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => confirmDep.mutate(pd.id)}
                            className="inline-flex items-center gap-1 rounded bg-teal-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950"
                          >
                            <Check className="h-3 w-3" /> Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteDep.mutate(pd.id)}
                            className="rounded border border-rose-500/40 px-2.5 py-1 text-[11px] text-rose-300"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </GlassPanel>
            ) : null}

            {/* Tabs */}
            <div className="flex flex-wrap gap-2 border-b border-white/[0.08] pb-3">
              {[
                { id: "systems", label: `Systems (${eco.systems.length})` },
                { id: "dependencies", label: `Dependencies (${eco.dependencies.length})` },
                { id: "departments", label: `Districts (${eco.departments.length})` },
                { id: "workflows", label: `Workflows (${eco.workflows.length})` },
                { id: "import", label: "CSV / JSON Import" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id as typeof tab)}
                  className={`rounded-xl px-3.5 py-1.5 text-xs font-medium transition ${
                    tab === t.id
                      ? "bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] text-white"
                      : "text-slate-400 hover:bg-white/[0.05] hover:text-white"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* SYSTEMS TAB */}
            {tab === "systems" && (
              <div className="grid gap-6 lg:grid-cols-12">
                <GlassPanel className="p-5 lg:col-span-4">
                  <h2 className="flex items-center gap-1.5 text-sm font-semibold text-white">
                    <Plus className="h-4 w-4 text-[#A78BFA]" /> Add System / Building
                  </h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      addSystem.mutate();
                    }}
                    className="mt-4 space-y-3 text-xs"
                  >
                    <div>
                      <label className="text-slate-300">System Name</label>
                      <input
                        required
                        value={sysName}
                        onChange={(e) => setSysName(e.target.value)}
                        placeholder="e.g. Loyalty Engine"
                        className="obsidian-well mt-1 w-full rounded-xl px-3 py-2 text-white outline-none focus:border-violet-400"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-slate-300">District</label>
                        <select
                          value={sysDept || eco.departments[0]?.id || ""}
                          onChange={(e) => setSysDept(e.target.value)}
                          className="obsidian-well mt-1 w-full rounded-xl px-2.5 py-2 text-white outline-none"
                        >
                          {eco.departments.map((d) => (
                            <option key={d.id} value={d.id} className="bg-[#181823]">
                              {d.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-slate-300">Category</label>
                        <select
                          value={sysCat}
                          onChange={(e) => setSysCat(e.target.value as SystemCategory)}
                          className="obsidian-well mt-1 w-full rounded-xl px-2.5 py-2 text-white outline-none"
                        >
                          <option value="application" className="bg-[#181823]">Application</option>
                          <option value="api" className="bg-[#181823]">API</option>
                          <option value="database" className="bg-[#181823]">Database</option>
                          <option value="auth" className="bg-[#181823]">Auth</option>
                          <option value="infrastructure" className="bg-[#181823]">Infrastructure</option>
                          <option value="workflow" className="bg-[#181823]">Workflow</option>
                          <option value="external" className="bg-[#181823]">External</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="text-slate-300">Criticality</label>
                        <select
                          value={sysCrit}
                          onChange={(e) => setSysCrit(e.target.value as CriticalityLevel)}
                          className="obsidian-well mt-1 w-full rounded-xl px-2 py-2 text-white outline-none"
                        >
                          <option value="low" className="bg-[#181823]">Low</option>
                          <option value="medium" className="bg-[#181823]">Medium</option>
                          <option value="high" className="bg-[#181823]">High</option>
                          <option value="critical" className="bg-[#181823]">Critical</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-slate-300">Capacity</label>
                        <input
                          type="number"
                          min="1"
                          value={sysCap}
                          onChange={(e) => setSysCap(Number(e.target.value))}
                          className="obsidian-well mt-1 w-full rounded-xl px-2.5 py-2 text-white outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-slate-300">Workload</label>
                        <input
                          type="number"
                          min="0"
                          value={sysLoad}
                          onChange={(e) => setSysLoad(Number(e.target.value))}
                          className="obsidian-well mt-1 w-full rounded-xl px-2.5 py-2 text-white outline-none"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-slate-300">Monthly Cost ($)</label>
                      <input
                        type="number"
                        min="0"
                        value={sysCost}
                        onChange={(e) => setSysCost(Number(e.target.value))}
                        className="obsidian-well mt-1 w-full rounded-xl px-3 py-2 text-white outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={addSystem.isPending || eco.is_demo}
                      className="w-full rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] py-2 font-semibold text-white disabled:opacity-40"
                    >
                      {addSystem.isPending ? "Adding..." : "Add System"}
                    </button>
                  </form>
                </GlassPanel>

                <GlassPanel className="overflow-hidden p-5 lg:col-span-8">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-white/[0.08] text-[11px] uppercase text-slate-400">
                        <tr>
                          <th className="pb-2">System</th>
                          <th className="pb-2">Category</th>
                          <th className="pb-2">Load / Cap</th>
                          <th className="pb-2">Provenance</th>
                          <th className="pb-2">Status</th>
                          <th className="pb-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05]">
                        {eco.systems.map((s) => (
                          <tr key={s.id}>
                            <td className="py-2.5 font-medium text-slate-200">{s.name}</td>
                            <td className="py-2.5 capitalize text-slate-400">{s.category}</td>
                            <td className="py-2.5 font-mono text-slate-300">
                              {s.current_workload}/{s.max_capacity}
                            </td>
                            <td className="py-2.5">
                              <ProvenanceBadge provenance={s.provenance} />
                            </td>
                            <td className="py-2.5">
                              <StatusBadge status={s.operational_status} />
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                disabled={eco.is_demo}
                                onClick={() => deleteSystem.mutate(s.id)}
                                className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-30"
                                title="Delete system"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </GlassPanel>
              </div>
            )}

            {/* DEPENDENCIES TAB */}
            {tab === "dependencies" && (
              <div className="grid gap-6 lg:grid-cols-12">
                <GlassPanel className="p-5 lg:col-span-4">
                  <h2 className="text-sm font-semibold text-white">Connect Directed Dependency</h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Source → Target means Target depends on Source; failures propagate Source to Target.
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      addDependency.mutate();
                    }}
                    className="mt-4 space-y-3 text-xs"
                  >
                    <div>
                      <label className="text-slate-300">Source (Upstream Provider)</label>
                      <select
                        value={depSrc || eco.systems[0]?.id || ""}
                        onChange={(e) => setDepSrc(e.target.value)}
                        className="obsidian-well mt-1 w-full rounded-xl px-2.5 py-2 text-white"
                      >
                        {eco.systems.map((s) => (
                          <option key={s.id} value={s.id} className="bg-[#181823]">
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-slate-300">Target (Dependent Consumer)</label>
                      <select
                        value={depTgt || eco.systems[1]?.id || ""}
                        onChange={(e) => setDepTgt(e.target.value)}
                        className="obsidian-well mt-1 w-full rounded-xl px-2.5 py-2 text-white"
                      >
                        {eco.systems.map((s) => (
                          <option key={s.id} value={s.id} className="bg-[#181823]">
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-slate-300">Type</label>
                        <select
                          value={depType}
                          onChange={(e) => setDepType(e.target.value as DependencyType)}
                          className="obsidian-well mt-1 w-full rounded-xl px-2 py-2 text-white"
                        >
                          <option value="synchronous_api" className="bg-[#181823]">Synchronous API</option>
                          <option value="asynchronous_event" className="bg-[#181823]">Async Event</option>
                          <option value="data_replication" className="bg-[#181823]">Data Replication</option>
                          <option value="auth_gate" className="bg-[#181823]">Auth Gate</option>
                          <option value="traffic_routing" className="bg-[#181823]">Traffic Routing</option>
                          <option value="batch_sync" className="bg-[#181823]">Batch Sync</option>
                          <option value="payment_rail" className="bg-[#181823]">Payment Rail</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-slate-300">Delay (sec)</label>
                        <input
                          type="number"
                          min="0"
                          value={depDelay}
                          onChange={(e) => setDepDelay(Number(e.target.value))}
                          className="obsidian-well mt-1 w-full rounded-xl px-2.5 py-2 text-white"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-slate-300">Strength (0.1–1.0)</label>
                        <input
                          type="number"
                          step="0.05"
                          min="0.1"
                          max="1"
                          value={depStrength}
                          onChange={(e) => setDepStrength(Number(e.target.value))}
                          className="obsidian-well mt-1 w-full rounded-xl px-2.5 py-2 text-white"
                        />
                      </div>
                      <div>
                        <label className="text-slate-300">Provenance</label>
                        <select
                          value={depProvenance}
                          onChange={(e) => setDepProvenance(e.target.value as "user_provided" | "ai_inferred")}
                          className="obsidian-well mt-1 w-full rounded-xl px-2 py-2 text-white"
                        >
                          <option value="user_provided" className="bg-[#181823]">User Defined</option>
                          <option value="ai_inferred" className="bg-[#181823]">AI Inferred (Requires Confirm)</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="text-slate-300">Optional Fallback System</label>
                      <select
                        value={depFallback}
                        onChange={(e) => setDepFallback(e.target.value)}
                        className="obsidian-well mt-1 w-full rounded-xl px-2.5 py-2 text-white"
                      >
                        <option value="" className="bg-[#181823]">None</option>
                        {eco.systems.map((s) => (
                          <option key={s.id} value={s.id} className="bg-[#181823]">
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <label className="flex items-center gap-2 text-slate-300">
                      <input
                        type="checkbox"
                        checked={depReq}
                        onChange={(e) => setDepReq(e.target.checked)}
                      />
                      Required dependency (unchecked = optional)
                    </label>
                    <button
                      type="submit"
                      disabled={addDependency.isPending || eco.is_demo}
                      className="w-full rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] py-2 font-semibold text-white disabled:opacity-40"
                    >
                      Add Dependency
                    </button>
                  </form>
                </GlassPanel>

                <GlassPanel className="overflow-hidden p-5 lg:col-span-8">
                  <div className="space-y-2 text-xs">
                    {eco.dependencies.map((d) => {
                      const src = eco.systems.find((s) => s.id === d.source_system_id)?.name ?? d.source_system_id;
                      const tgt = eco.systems.find((s) => s.id === d.target_system_id)?.name ?? d.target_system_id;
                      return (
                        <div
                          key={d.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#13131E] px-3 py-2"
                        >
                          <div>
                            <span className="font-semibold text-white">{src}</span>
                            <span className="mx-2 text-violet-300">→</span>
                            <span className="font-semibold text-white">{tgt}</span>
                            <span className="ml-2 font-mono text-[11px] text-slate-400">
                              {d.dependency_type} · {d.required ? "REQUIRED" : "OPTIONAL"} · {d.propagation_delay_sec}s
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <ProvenanceBadge provenance={d.provenance} />
                            {!d.confirmed ? (
                              <button
                                type="button"
                                disabled={eco.is_demo}
                                onClick={() => confirmDep.mutate(d.id)}
                                className="inline-flex items-center gap-1 rounded bg-teal-500 px-2 py-1 text-[10px] font-semibold text-slate-950"
                              >
                                <Check className="h-3 w-3" /> Confirm
                              </button>
                            ) : null}
                            <button
                              type="button"
                              disabled={eco.is_demo}
                              onClick={() => deleteDep.mutate(d.id)}
                              className="rounded p-1 text-slate-500 hover:text-rose-400 disabled:opacity-30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </GlassPanel>
              </div>
            )}

            {/* DEPARTMENTS TAB */}
            {tab === "departments" && (
              <div className="grid gap-6 lg:grid-cols-12">
                <GlassPanel className="p-5 lg:col-span-4">
                  <h2 className="text-sm font-semibold text-white">Add Department / District</h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      addDepartment.mutate();
                    }}
                    className="mt-4 space-y-3 text-xs"
                  >
                    <input
                      required
                      value={deptName}
                      onChange={(e) => setDeptName(e.target.value)}
                      placeholder="District Name"
                      className="obsidian-well w-full rounded-xl px-3 py-2 text-white"
                    />
                    <div className="flex items-center gap-2">
                      <label className="text-slate-400">District Accent:</label>
                      <input type="color" value={deptColor} onChange={(e) => setDeptColor(e.target.value)} />
                    </div>
                    <button
                      type="submit"
                      disabled={eco.is_demo}
                      className="w-full rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] py-2 font-semibold text-white disabled:opacity-40"
                    >
                      Create District
                    </button>
                  </form>
                </GlassPanel>
                <GlassPanel className="p-5 lg:col-span-8">
                  <div className="grid gap-3 sm:grid-cols-2">
                    {eco.departments.map((d) => (
                      <div key={d.id} className="rounded-xl border border-white/[0.08] bg-[#13131E] p-3 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: d.color_hex }} />
                          <span className="font-semibold text-white">{d.name}</span>
                        </div>
                        <div className="mt-1 text-slate-400">
                          {eco.systems.filter((s) => s.department_id === d.id).length} systems
                        </div>
                      </div>
                    ))}
                  </div>
                </GlassPanel>
              </div>
            )}

            {/* WORKFLOWS TAB */}
            {tab === "workflows" && (
              <div className="grid gap-6 lg:grid-cols-12">
                <GlassPanel className="p-5 lg:col-span-5">
                  <h2 className="text-sm font-semibold text-white">Model Business Workflow</h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      addWorkflow.mutate();
                    }}
                    className="mt-4 space-y-3 text-xs"
                  >
                    <input
                      required
                      value={wfName}
                      onChange={(e) => setWfName(e.target.value)}
                      placeholder="Workflow Name"
                      className="obsidian-well w-full rounded-xl px-3 py-2 text-white"
                    />
                    <input
                      type="number"
                      min="0"
                      value={wfRev}
                      onChange={(e) => setWfRev(Number(e.target.value))}
                      placeholder="Hourly Cost Rate ($/hr, 0 if unavailable)"
                      className="obsidian-well w-full rounded-xl px-3 py-2 text-white"
                    />
                    <div className="obsidian-well max-h-40 space-y-1 overflow-y-auto rounded-xl p-2">
                      {eco.systems.map((s) => (
                        <label key={s.id} className="flex items-center gap-2 text-slate-300">
                          <input
                            type="checkbox"
                            checked={wfSteps.includes(s.id)}
                            onChange={(e) =>
                              setWfSteps((prev) =>
                                e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)
                              )
                            }
                          />
                          {s.name}
                        </label>
                      ))}
                    </div>
                    <button
                      type="submit"
                      disabled={wfSteps.length === 0 || eco.is_demo}
                      className="w-full rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] py-2 font-semibold text-white disabled:opacity-40"
                    >
                      Save Workflow
                    </button>
                  </form>
                </GlassPanel>
                <GlassPanel className="p-5 lg:col-span-7">
                  <div className="space-y-3 text-xs">
                    {eco.workflows.map((w) => (
                      <div key={w.id} className="rounded-xl border border-white/[0.08] bg-[#13131E] p-3">
                        <div className="flex justify-between">
                          <span className="font-semibold text-white">{w.name}</span>
                          <span className="font-mono text-violet-300">
                            {w.revenue_impact_per_hour > 0
                              ? `$${w.revenue_impact_per_hour.toLocaleString()}/hr`
                              : "Financial rate unavailable"}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-400">
                          Steps: {w.step_system_ids.map((id) => eco.systems.find((s) => s.id === id)?.name ?? id).join(" → ")}
                        </div>
                      </div>
                    ))}
                  </div>
                </GlassPanel>
              </div>
            )}

            {/* IMPORT TAB WITH STALE PREVIEW INVALIDATION */}
            {tab === "import" && (
              <GlassPanel className="p-6 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                      <Upload className="h-4 w-4 text-[#A78BFA]" /> Validated Ecosystem Import
                    </h2>
                    <p className="mt-1 text-slate-400">
                      Schema-validated CSV or JSON import. Changing content or format invalidates prior previews until re-validated.
                    </p>
                  </div>
                  <select
                    aria-label="Import format"
                    value={importFmt}
                    onChange={(e) => {
                      setImportFmt(e.target.value as "json" | "csv");
                      if (previewResult) setPreviewStale(true);
                      setPreviewResult(null);
                    }}
                    className="obsidian-well rounded-xl px-3 py-1.5 text-white"
                  >
                    <option value="json" className="bg-[#181823]">JSON Format</option>
                    <option value="csv" className="bg-[#181823]">CSV Format</option>
                  </select>
                </div>

                <textarea
                  aria-label="Import payload"
                  rows={10}
                  value={importText}
                  onChange={(e) => {
                    setImportText(e.target.value);
                    if (previewResult) setPreviewStale(true);
                    setPreviewResult(null);
                  }}
                  className="obsidian-well mt-4 w-full rounded-xl p-3 font-mono text-xs text-slate-200 outline-none focus:border-violet-400"
                />

                {previewStale ? (
                  <div className="mt-3">
                    <WarningBanner message="Import content or format changed after preview. Click 'Preview & Validate' again before committing." />
                  </div>
                ) : null}

                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={eco.is_demo}
                    onClick={handlePreviewImport}
                    className="obsidian-pill-btn rounded-xl px-4 py-2 font-medium text-white disabled:opacity-40"
                  >
                    Preview &amp; Validate
                  </button>
                  <button
                    type="button"
                    disabled={!previewResult?.valid || previewStale || eco.is_demo}
                    onClick={handleCommitImport}
                    className="rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] px-4 py-2 font-semibold text-white disabled:opacity-40"
                  >
                    Commit Validated Import
                  </button>
                </div>

                {previewResult ? (
                  <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#13131E] p-4">
                    <div className="font-semibold text-white">
                      Validation Status: {previewResult.valid ? "Passed" : "Errors Found"}
                    </div>
                    <div className="mt-1 text-slate-300">
                      Systems to add: {previewResult.systems_to_add.length} · Dependencies to add:{" "}
                      {previewResult.dependencies_to_add.length} · Duplicates skipped:{" "}
                      {previewResult.duplicates_skipped.length}
                    </div>
                    {previewResult.errors.length > 0 ? (
                      <ul className="mt-2 space-y-1 text-rose-300">
                        {previewResult.errors.map((e, idx) => (
                          <li key={idx}>
                            Row {e.row}: {e.message}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </GlassPanel>
            )}
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
