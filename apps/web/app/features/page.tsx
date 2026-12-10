import React from "react";
import Link from "next/link";
import { PublicNav } from "@/components/PublicNav";
import { GlassPanel } from "@consequenceos/ui";
import { Activity, Boxes, Cpu, Database, FileSpreadsheet, GitCompare, Shield, Sparkles } from "lucide-react";

const FEATURES = [
  {
    icon: Boxes,
    title: "Dynamic 3D City Digital Twin",
    desc: "Systems become architectural buildings clustered into department districts. Criticality drives height; dependencies form directed analytical roads with live data flow particles.",
  },
  {
    icon: Cpu,
    title: "Discrete-Event Simulation Engine",
    desc: "NetworkX directed-graph analysis combined with a priority-queue event scheduler handles required vs optional links, capacity bottlenecks, fallback failover, and cyclic topologies.",
  },
  {
    icon: Activity,
    title: "Consequence Time Machine",
    desc: "Play, pause, step forward/backward, adjust playback speed, or jump straight to critical outage timestamps with synchronized 3D state changes.",
  },
  {
    icon: GitCompare,
    title: "Parallel Futures Comparison",
    desc: "Execute two strategies independently against the same baseline snapshot and inspect side-by-side synchronized 3D cities, workflow differences, and trade-offs.",
  },
  {
    icon: Sparkles,
    title: "AI Decision Interpreter + Safe Fallback",
    desc: "Converts natural-language prompts into validated SimulationCommand schemas with human confirmation. Works deterministically without any paid AI API key.",
  },
  {
    icon: FileSpreadsheet,
    title: "Interactive Snapshot Reports & Exports",
    desc: "Every report embeds a live interactive 3D city tied to an immutable baseline snapshot, plus Recharts breakdowns and JSON, CSV, and PDF exports.",
  },
  {
    icon: Database,
    title: "Dynamic Ecosystem Builder",
    desc: "Add, edit, or import systems and dependencies via CSV/JSON with preview, duplicate detection, and strict separation of user, imported, demo, and AI-inferred data.",
  },
  {
    icon: Shield,
    title: "Multi-Tenant Security & RLS",
    desc: "Organization-level isolation across backend APIs and Supabase Row Level Security policies with audit logs for every mutation and simulation run.",
  },
];

export default function FeaturesPage() {
  return (
    <div className="min-h-screen bg-[#050811]">
      <PublicNav />
      <main className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="max-w-2xl">
          <div className="font-mono text-xs uppercase tracking-wider text-cyan-400">Platform Capabilities</div>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            Engineered for Pre-Execution Decision Intelligence
          </h1>
          <p className="mt-3 text-sm text-slate-400">
            Traditional observability tells you what already broke. ConsequenceOS models what happens next before you execute the change.
          </p>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-2">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <GlassPanel key={f.title} className="p-6">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h2 className="text-base font-semibold text-white">{f.title}</h2>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-400">{f.desc}</p>
              </GlassPanel>
            );
          })}
        </div>

        <div className="mt-10 flex gap-3">
          <Link
            href="/demo"
            className="rounded-lg bg-cyan-500 px-5 py-2.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            Try Guided Demos
          </Link>
          <Link
            href="/workspace/org_novacommerce/city"
            className="rounded-lg border border-slate-700 bg-[#0B1120] px-5 py-2.5 text-xs font-semibold text-slate-200 hover:border-slate-500"
          >
            Open 3D Workspace
          </Link>
        </div>
      </main>
    </div>
  );
}
