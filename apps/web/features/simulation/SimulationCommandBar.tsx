"use client";

import React, { useState } from "react";
import { Check, Play, SlidersHorizontal, Sparkles } from "lucide-react";
import type {
  DependencyEdge,
  SimulationActionType,
  SimulationCommand,
  SystemEntity,
} from "@consequenceos/shared-contracts";
import type { InterpretationResponse } from "@/lib/api-client";

const ACTION_OPTIONS: Array<{ value: SimulationActionType; label: string }> = [
  { value: "remove_service", label: "Remove Service" },
  { value: "disable_service", label: "Disable Service (Temporary / Permanent)" },
  { value: "increase_workload", label: "Increase System Workload" },
  { value: "reduce_capacity", label: "Reduce Processing Capacity" },
  { value: "change_dependency", label: "Change Dependency Rule" },
  { value: "replace_service", label: "Replace Service" },
  { value: "introduce_fallback", label: "Introduce Fallback Service" },
  { value: "phased_migration", label: "Perform Phased Migration" },
];

export function SimulationCommandBar({
  systems,
  dependencies,
  demoScenarios,
  onInterpret,
  onExecute,
  isRunning,
}: {
  systems: SystemEntity[];
  dependencies: DependencyEdge[];
  demoScenarios: Array<{ id: string; title: string; description: string; command: SimulationCommand }>;
  onInterpret: (prompt: string) => Promise<InterpretationResponse>;
  onExecute: (title: string, command: SimulationCommand, prompt?: string) => Promise<void>;
  isRunning: boolean;
}) {
  const [prompt, setPrompt] = useState("");
  const [mode, setMode] = useState<"nl" | "structured">("nl");
  const [proposed, setProposed] = useState<InterpretationResponse | null>(null);
  const [interpreting, setInterpreting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Structured builder state
  const [actionType, setActionType] = useState<SimulationActionType>("remove_service");
  const [targetId, setTargetId] = useState<string>(systems[0]?.id ?? "");
  const [secondaryId, setSecondaryId] = useState<string>(systems[1]?.id ?? "");
  const [depId, setDepId] = useState<string>(dependencies[0]?.id ?? "");
  const [workloadMult, setWorkloadMult] = useState(4.0);
  const [capFactor, setCapFactor] = useState(0.4);
  const [recoverySec, setRecoverySec] = useState(90);

  const handleInterpret = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setError(null);
    setInterpreting(true);
    try {
      const resp = await onInterpret(prompt.trim());
      setProposed(resp);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Interpretation failed");
    } finally {
      setInterpreting(false);
    }
  };

  const handleStructuredSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId) return;
    setError(null);
    const cmd: SimulationCommand = {
      action_type: actionType,
      target_system_ids: [targetId],
      replacement_system_id:
        actionType === "replace_service" || actionType === "phased_migration" ? secondaryId || null : null,
      fallback_system_id: actionType === "introduce_fallback" ? secondaryId || null : null,
      dependency_id: actionType === "change_dependency" ? depId || null : null,
      workload_multiplier: actionType === "increase_workload" ? workloadMult : undefined,
      capacity_factor: actionType === "reduce_capacity" ? capFactor : undefined,
      recovery_window_sec: actionType === "disable_service" && recoverySec > 0 ? recoverySec : undefined,
      custom_dependency_patch:
        actionType === "change_dependency" ? { required: false, strength: 0.45 } : undefined,
      assumptions: [],
      missing_information: [],
    };
    const tgtName = systems.find((s) => s.id === targetId)?.name ?? targetId;
    await onExecute(`${actionType.replace("_", " ")}: ${tgtName}`, cmd);
  };

  return (
    <div className="space-y-2.5">
      <div className="obsidian-card rounded-2xl p-3 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMode("nl")}
              className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-medium ${
                mode === "nl" ? "bg-violet-500/20 text-violet-200 border border-violet-400/35" : "text-slate-400 hover:text-white"
              }`}
            >
              <Sparkles className="h-3 w-3" /> Natural Language
            </button>
            <button
              type="button"
              onClick={() => setMode("structured")}
              className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-medium ${
                mode === "structured"
                  ? "bg-violet-500/20 text-violet-200 border border-violet-400/35"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" /> Structured Builder
            </button>
          </div>

          {demoScenarios.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {demoScenarios.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  disabled={isRunning}
                  onClick={() => onExecute(sc.title, sc.command)}
                  className="obsidian-pill-btn rounded-xl px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-violet-400/50 hover:text-white disabled:opacity-50"
                >
                  ▶ {sc.title}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {mode === "nl" ? (
          <form onSubmit={handleInterpret} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder='Ask e.g. "What happens if we discontinue our CRM service?" or "Simulate a 300% surge on Storefront"'
              className="obsidian-well flex-1 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-violet-400/60"
            />
            <button
              type="submit"
              disabled={interpreting || isRunning || !prompt.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_16px_rgba(124,58,237,0.4)] transition hover:brightness-110 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {interpreting ? "Interpreting..." : "Interpret Decision"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleStructuredSubmit} className="grid gap-2 sm:grid-cols-4">
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value as SimulationActionType)}
              className="rounded-lg border border-slate-800 bg-[#0F172A] px-2.5 py-2 text-xs text-white outline-none"
            >
              {ACTION_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>

            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="rounded-lg border border-slate-800 bg-[#0F172A] px-2.5 py-2 text-xs text-white outline-none"
            >
              {systems
                .filter((s) => s.confirmed)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    Target: {s.name}
                  </option>
                ))}
            </select>

            {actionType === "increase_workload" ? (
              <input
                type="number"
                step="0.5"
                min="1"
                max="20"
                value={workloadMult}
                onChange={(e) => setWorkloadMult(Number(e.target.value))}
                className="rounded-lg border border-slate-800 bg-[#0F172A] px-2.5 py-2 text-xs text-white outline-none"
                title="Workload Multiplier"
              />
            ) : actionType === "reduce_capacity" ? (
              <input
                type="number"
                step="0.05"
                min="0.05"
                max="1"
                value={capFactor}
                onChange={(e) => setCapFactor(Number(e.target.value))}
                className="rounded-lg border border-slate-800 bg-[#0F172A] px-2.5 py-2 text-xs text-white outline-none"
                title="Capacity Factor (0.1 - 1.0)"
              />
            ) : actionType === "disable_service" ? (
              <input
                type="number"
                min="0"
                step="15"
                value={recoverySec}
                onChange={(e) => setRecoverySec(Number(e.target.value))}
                placeholder="Recovery sec (0=none)"
                className="rounded-lg border border-slate-800 bg-[#0F172A] px-2.5 py-2 text-xs text-white outline-none"
              />
            ) : actionType === "change_dependency" ? (
              <select
                value={depId}
                onChange={(e) => setDepId(e.target.value)}
                className="rounded-lg border border-slate-800 bg-[#0F172A] px-2.5 py-2 text-xs text-white outline-none"
              >
                {dependencies.map((d) => (
                  <option key={d.id} value={d.id}>
                    Edge {d.source_system_id} → {d.target_system_id}
                  </option>
                ))}
              </select>
            ) : (
              <select
                value={secondaryId}
                onChange={(e) => setSecondaryId(e.target.value)}
                className="rounded-lg border border-slate-800 bg-[#0F172A] px-2.5 py-2 text-xs text-white outline-none"
              >
                {systems
                  .filter((s) => s.id !== targetId && s.confirmed)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      Alt/Fallback: {s.name}
                    </option>
                  ))}
              </select>
            )}

            <button
              type="submit"
              disabled={isRunning}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {isRunning ? "Simulating..." : "Run Simulation"}
            </button>
          </form>
        )}

        {error ? <div className="mt-2 text-xs text-rose-400">{error}</div> : null}
      </div>

      {/* Confirmation Gate for Interpreted Natural Language Command */}
      {proposed ? (
        <div className="rounded-xl border border-cyan-500/40 bg-[#0B1120]/95 p-3.5 text-xs shadow-xl">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-cyan-300">Confirm Proposed Simulation Command</span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                  {proposed.provider_used} · {(proposed.confidence * 100).toFixed(0)}% match
                </span>
              </div>
              <p className="mt-1 text-slate-300">{proposed.explanation}</p>
              <div className="mt-2 flex flex-wrap gap-2 font-mono text-[11px] text-slate-200">
                <span className="rounded border border-slate-700 bg-[#0F172A] px-2 py-0.5">
                  Action: {proposed.command.action_type}
                </span>
                <span className="rounded border border-slate-700 bg-[#0F172A] px-2 py-0.5">
                  Target: {proposed.matched_system_names.join(", ")}
                </span>
                {proposed.command.workload_multiplier ? (
                  <span className="rounded border border-slate-700 bg-[#0F172A] px-2 py-0.5">
                    Load: {proposed.command.workload_multiplier}x
                  </span>
                ) : null}
              </div>
              {proposed.command.missing_information.length > 0 ? (
                <div className="mt-2 text-[11px] text-amber-300">
                  Note: {proposed.command.missing_information.join(" ")}
                </div>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setProposed(null)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={async () => {
                  const p = proposed;
                  setProposed(null);
                  await onExecute(p.interpreted_title, p.command, prompt);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                <Check className="h-3.5 w-3.5" />
                Confirm &amp; Execute
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
