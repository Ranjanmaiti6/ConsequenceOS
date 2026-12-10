"use client";

import React, { useState } from "react";
import { BookOpen, ChevronDown, ChevronUp, Copy, ExternalLink, GitCompare, Play } from "lucide-react";
import type { GitHubCaseStudyEvidence } from "@consequenceos/demo-data";
import type { SimulationCommand, SystemEntity } from "@consequenceos/shared-contracts";

export function QueueRecoveryPanel({
  caseStudy,
  systems,
  isCanonicalDemo,
  onForkPersonal,
  forking,
  onRunPolicy,
  onComparePolicies,
  isRunning,
}: {
  caseStudy: GitHubCaseStudyEvidence;
  systems: SystemEntity[];
  isCanonicalDemo: boolean;
  onForkPersonal: () => Promise<void>;
  forking: boolean;
  onRunPolicy: (title: string, command: SimulationCommand) => Promise<void>;
  onComparePolicies: (
    titleA: string,
    cmdA: SimulationCommand,
    titleB: string,
    cmdB: SimulationCommand
  ) => Promise<void>;
  isRunning: boolean;
}) {
  const [showEvidence, setShowEvidence] = useState(false);
  const [showAssumptions, setShowAssumptions] = useState(false);

  const metaId =
    systems.find((s) => s.name.toLowerCase().includes("metadata"))?.id ?? "sys_gh_metadata";
  const whQId =
    systems.find((s) => s.name.toLowerCase().includes("webhook delivery queue"))?.id ??
    "sys_gh_webhooks_q";
  const whId = systems.find((s) => s.name === "Webhooks")?.id ?? "sys_gh_webhooks";
  const pgQId =
    systems.find((s) => s.name.toLowerCase().includes("pages build queue"))?.id ??
    "sys_gh_pages_q";
  const pgId = systems.find((s) => s.name === "GitHub Pages")?.id ?? "sys_gh_pages";

  // Editable assumptions before execution
  const [totalCapacity, setTotalCapacity] = useState(1200);
  const [pauseMin, setPauseMin] = useState(30);
  const [horizonMin, setHorizonMin] = useState(180);
  const [whBacklog, setWhBacklog] = useState(45000);
  const [whArrival, setWhArrival] = useState(300);
  const [pgBacklog, setPgBacklog] = useState(12000);
  const [pgArrival, setPgArrival] = useState(80);
  const [prioritySharePct, setPrioritySharePct] = useState(95);
  const [priorityMin, setPriorityMin] = useState(60);

  const buildCommand = (policyId: "shared_budget" | "priority_queue"): SimulationCommand => {
    const queues = [
      {
        system_id: whQId,
        downstream_system_id: whId,
        initial_backlog: whBacklog,
        arrival_rate_per_min: whArrival,
        input_provenance: "illustrative_assumption",
      },
      {
        system_id: pgQId,
        downstream_system_id: pgId,
        initial_backlog: pgBacklog,
        arrival_rate_per_min: pgArrival,
        input_provenance: "illustrative_assumption",
      },
    ];
    return {
      action_type: "queue_recovery",
      target_system_ids: [metaId],
      queue_policy: {
        policy_id: policyId,
        policy_label:
          policyId === "shared_budget"
            ? "Policy A — Shared Equal Budget"
            : "Policy B — Webhook Priority Window",
        horizon_min: horizonMin,
        pause_duration_min: pauseMin,
        total_capacity_per_min: totalCapacity,
        priority_system_id: policyId === "priority_queue" ? whQId : null,
        priority_share: policyId === "priority_queue" ? prioritySharePct / 100 : 0.5,
        priority_duration_min: policyId === "priority_queue" ? priorityMin : 0,
        queues,
      },
      assumptions: [
        `Observed (Oct 21 analysis): Metadata write isolation paused webhook delivery and Pages builds to protect integrity.`,
        `Illustrative assumption: Initial backlogs (${whBacklog.toLocaleString()} webhook units, ${pgBacklog.toLocaleString()} Pages units), arrivals (${whArrival}/min, ${pgArrival}/min), and shared budget ${totalCapacity}/min over ${horizonMin} min.`,
      ],
      missing_information: [
        "Internal GitHub queue worker capacity, per-minute traffic rates, and financial revenue metrics are not published.",
      ],
    };
  };

  const cmdA = buildCommand("shared_budget");
  const cmdB = buildCommand("priority_queue");

  return (
    <div className="obsidian-card space-y-3 rounded-2xl p-3.5 text-[13px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-white">{caseStudy.title}</span>
            <span className="rounded-full border border-violet-400/35 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-200">
              {caseStudy.classification}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">{caseStudy.disclaimer}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isCanonicalDemo ? (
            <button
              type="button"
              disabled={forking}
              onClick={onForkPersonal}
              className="obsidian-pill-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-violet-200 hover:text-white"
            >
              <Copy className="h-3.5 w-3.5" />
              {forking ? "Creating copy..." : "Customize in Personal Workspace"}
            </button>
          ) : (
            <span className="rounded-lg border border-teal-400/30 bg-teal-500/10 px-2.5 py-1 text-xs font-medium text-teal-200">
              Personal Isolated Workspace
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowEvidence((v) => !v)}
            className="obsidian-pill-btn inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs text-slate-200"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#38BDF8]" />
            Public Evidence {showEvidence ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setShowAssumptions((v) => !v)}
            className="obsidian-pill-btn inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs text-slate-200"
          >
            Edit Assumptions {showAssumptions ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => onRunPolicy("Policy A — Shared Equal Budget", cmdA)}
            className="obsidian-pill-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-white hover:border-violet-400/50 disabled:opacity-50"
          >
            <Play className="h-3 w-3 fill-current text-sky-300" />
            Run Policy A
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => onRunPolicy("Policy B — Webhook Priority", cmdB)}
            className="obsidian-pill-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-white hover:border-violet-400/50 disabled:opacity-50"
          >
            <Play className="h-3 w-3 fill-current text-[#A78BFA]" />
            Run Policy B
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={() =>
              onComparePolicies(
                "Policy A — Shared Budget",
                cmdA,
                `Policy B — ${prioritySharePct}% Webhook Priority (${priorityMin}m)`,
                cmdB
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] px-3.5 py-1.5 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(124,58,237,0.4)] hover:brightness-110 disabled:opacity-50"
          >
            <GitCompare className="h-3.5 w-3.5" />
            Compare A vs B
          </button>
        </div>
      </div>

      {/* Historical Observations vs Current Component Names */}
      {showEvidence ? (
        <div className="grid gap-3 rounded-xl border border-white/[0.08] bg-[#101018] p-3 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-7">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                2018 Historical Incident Evidence
              </span>
              <a
                href={caseStudy.historical_source_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-sky-300 hover:underline"
              >
                github.blog Oct 21 Analysis <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            {caseStudy.historical_observations.map((obs) => (
              <div key={obs.id} className="rounded-lg border border-white/[0.06] bg-[#171722] p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-violet-200">{obs.timestamp_utc}</span>
                  <span className="rounded bg-teal-500/10 px-2 py-0.5 text-[10.5px] uppercase text-teal-300">
                    {obs.provenance} · {obs.interval}
                  </span>
                </div>
                <p className="mt-1 text-slate-300">{obs.observation}</p>
              </div>
            ))}
          </div>

          <div className="space-y-3 lg:col-span-5">
            <div className="rounded-lg border border-sky-400/20 bg-[#151A24] p-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sky-300">Current Status Component Names</span>
                <a
                  href={caseStudy.current_status_components.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:underline"
                >
                  githubstatus.com <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                {caseStudy.current_status_components.note}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {caseStudy.current_status_components.components.map((c) => (
                  <span key={c} className="rounded-md border border-white/10 bg-[#101018] px-2 py-0.5 text-[11px] text-slate-200">
                    {c}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-white/[0.06] bg-[#171722] p-2.5 text-xs">
              <div className="font-semibold text-white">Input Provenance Ledger</div>
              <div className="mt-2 space-y-1.5">
                {caseStudy.input_ledger.map((item) => (
                  <div key={item.field} className="flex items-start justify-between gap-2 text-[11px]">
                    <span className="text-slate-300">{item.field}</span>
                    <span className="shrink-0 rounded border border-white/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-amber-200">
                      {item.provenance}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Editable Policy Assumptions */}
      {showAssumptions ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#101018] p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Editable Recovery Policy Assumptions (Illustrative Inputs)
            </span>
            <span className="text-[11px] text-amber-300">
              Identical backlog, arrival rates, total budget &amp; horizon applied to Policy A &amp; Policy B
            </span>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            <label className="text-xs text-slate-400">
              Total Budget (/min)
              <input
                type="number"
                min={100}
                step={50}
                value={totalCapacity}
                onChange={(e) => setTotalCapacity(Math.max(100, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#181824] px-2.5 py-1.5 font-mono text-xs text-white"
              />
            </label>
            <label className="text-xs text-slate-400">
              Operator Pause (min)
              <input
                type="number"
                min={0}
                max={240}
                value={pauseMin}
                onChange={(e) => setPauseMin(Math.max(0, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#181824] px-2.5 py-1.5 font-mono text-xs text-white"
              />
            </label>
            <label className="text-xs text-slate-400">
              Horizon (min)
              <input
                type="number"
                min={30}
                max={720}
                value={horizonMin}
                onChange={(e) => setHorizonMin(Math.max(30, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#181824] px-2.5 py-1.5 font-mono text-xs text-white"
              />
            </label>
            <label className="text-xs text-slate-400">
              Webhooks Backlog / Arrival
              <div className="mt-1 flex gap-1">
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={whBacklog}
                  onChange={(e) => setWhBacklog(Math.max(0, Number(e.target.value)))}
                  className="w-2/3 rounded-lg border border-white/10 bg-[#181824] px-2 py-1.5 font-mono text-xs text-white"
                />
                <input
                  type="number"
                  min={0}
                  value={whArrival}
                  onChange={(e) => setWhArrival(Math.max(0, Number(e.target.value)))}
                  className="w-1/3 rounded-lg border border-white/10 bg-[#181824] px-2 py-1.5 font-mono text-xs text-white"
                />
              </div>
            </label>
            <label className="text-xs text-slate-400">
              Pages Backlog / Arrival
              <div className="mt-1 flex gap-1">
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={pgBacklog}
                  onChange={(e) => setPgBacklog(Math.max(0, Number(e.target.value)))}
                  className="w-2/3 rounded-lg border border-white/10 bg-[#181824] px-2 py-1.5 font-mono text-xs text-white"
                />
                <input
                  type="number"
                  min={0}
                  value={pgArrival}
                  onChange={(e) => setPgArrival(Math.max(0, Number(e.target.value)))}
                  className="w-1/3 rounded-lg border border-white/10 bg-[#181824] px-2 py-1.5 font-mono text-xs text-white"
                />
              </div>
            </label>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <span>Policy B Priority:</span>
              <label className="flex items-center gap-1.5">
                Webhook Share %
                <input
                  type="number"
                  min={55}
                  max={98}
                  value={prioritySharePct}
                  onChange={(e) => setPrioritySharePct(Math.min(98, Math.max(55, Number(e.target.value))))}
                  className="w-16 rounded-lg border border-white/10 bg-[#181824] px-2 py-1 font-mono text-xs text-white"
                />
              </label>
              <label className="flex items-center gap-1.5">
                Priority Window (min)
                <input
                  type="number"
                  min={10}
                  max={360}
                  value={priorityMin}
                  onChange={(e) => setPriorityMin(Math.max(10, Number(e.target.value)))}
                  className="w-16 rounded-lg border border-white/10 bg-[#181824] px-2 py-1 font-mono text-xs text-white"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onRunPolicy("Policy A — Shared Equal Budget", cmdA)}
                className="obsidian-pill-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white hover:border-violet-400/50 disabled:opacity-50"
              >
                <Play className="h-3 w-3 fill-current text-sky-300" />
                Run Policy A (Shared)
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onRunPolicy("Policy B — Webhook Priority", cmdB)}
                className="obsidian-pill-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white hover:border-violet-400/50 disabled:opacity-50"
              >
                <Play className="h-3 w-3 fill-current text-[#A78BFA]" />
                Run Policy B (Webhook Priority)
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() =>
                  onComparePolicies(
                    "Policy A — Shared Budget",
                    cmdA,
                    `Policy B — ${prioritySharePct}% Webhook Priority (${priorityMin}m)`,
                    cmdB
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(124,58,237,0.4)] hover:brightness-110 disabled:opacity-50"
              >
                <GitCompare className="h-3.5 w-3.5" />
                Compare A vs B in Parallel Futures
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
