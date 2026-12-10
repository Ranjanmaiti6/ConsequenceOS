import React from "react";
import Link from "next/link";
import { PublicNav } from "@/components/PublicNav";
import { GlassPanel } from "@consequenceos/ui";

const STEPS = [
  {
    step: "01",
    title: "Model or Import Your Digital Ecosystem",
    detail:
      "Define departments, applications, APIs, databases, auth gates, infrastructure, and directional dependencies (A -> B means B depends on A), or import via validated CSV/JSON.",
  },
  {
    step: "02",
    title: "Procedural 3D Digital Twin Generation",
    detail:
      "Our deterministic layout engine clusters buildings into department districts, prevents collisions, scales height by criticality, and routes capacity-weighted dependency conduits.",
  },
  {
    step: "03",
    title: "Propose & Confirm a Decision Command",
    detail:
      "Ask in plain English ('What happens if we discontinue CRM?') or configure one of 8 simulation actions. Every command is validated against your live graph and confirmed before running.",
  },
  {
    step: "04",
    title: "Discrete-Event Graph Propagation",
    detail:
      "The Python/NetworkX engine snapshots your ecosystem version and processes timestamped state transitions via a priority queue, respecting required/optional links, fallbacks, capacity caps, and cycles.",
  },
  {
    step: "05",
    title: "Replay, Compare Futures & Export Reports",
    detail:
      "Scrub through simulated time in the Consequence Time Machine, compare mitigated strategies side-by-side in Parallel Futures, and export snapshot-backed JSON, CSV, and PDF reports.",
  },
];

export default function HowItWorksPage() {
  return (
    <div className="min-h-screen bg-[#050811]">
      <PublicNav />
      <main className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
        <div className="font-mono text-xs uppercase tracking-wider text-cyan-400">System Architecture</div>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">
          How ConsequenceOS Computes &amp; Visualizes Impact
        </h1>
        <p className="mt-3 max-w-2xl text-sm text-slate-400">
          Every visual element in the 3D city is computed directly from the underlying dependency graph and simulation output—never pre-scripted.
        </p>

        <div className="mt-10 space-y-4">
          {STEPS.map((s) => (
            <GlassPanel key={s.step} className="flex flex-col gap-3 p-6 sm:flex-row sm:items-start sm:gap-6">
              <div className="font-mono text-2xl font-bold text-cyan-400">{s.step}</div>
              <div>
                <h2 className="text-base font-semibold text-white">{s.title}</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{s.detail}</p>
              </div>
            </GlassPanel>
          ))}
        </div>

        <div className="mt-10">
          <Link
            href="/workspace/org_novacommerce/city"
            className="inline-flex rounded-lg bg-cyan-500 px-5 py-2.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            Launch NovaCommerce Digital Twin
          </Link>
        </div>
      </main>
    </div>
  );
}
