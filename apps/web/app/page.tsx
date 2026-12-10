"use client";

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Box, Clock, ExternalLink, GitCompare, ShieldCheck, Timer } from "lucide-react";
import { PublicNav } from "@/components/PublicNav";
import { apiFetch, type FeaturedRunResponse } from "@/lib/api-client";
import { ErrorState, GlassPanel, LoadingState, StatusBadge } from "@consequenceos/ui";
import { computeStateAtTime } from "@/features/city/cityStateUtils";

const DigitalTwinCity = dynamic(
  () => import("@/features/city/DigitalTwinCity").then((m) => m.DigitalTwinCity),
  { ssr: false }
);

export default function LandingPage() {
  const { data: featured, isLoading, error, refetch } = useQuery({
    queryKey: ["featured-run", "org_github_recovery"],
    queryFn: () =>
      apiFetch<FeaturedRunResponse>("/api/v1/orgs/public/featured-run?org_id=org_github_recovery"),
  });

  const [selectedId, setSelectedId] = useState<string | null>("sys_gh_webhooks_q");
  const [simTimeSec, setSimTimeSec] = useState<number>(1800);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>("wf_gh_webhooks");

  useEffect(() => {
    if (featured?.simulation.default_timestamp_sec !== undefined) {
      setSimTimeSec(featured.simulation.default_timestamp_sec);
    }
  }, [featured]);

  const baselineStates = useMemo(() => {
    const map: Record<string, "healthy" | "warning" | "degraded" | "unavailable" | "recovering" | "restored"> = {};
    featured?.snapshot.systems.forEach((s) => {
      map[s.id] = s.operational_status;
    });
    return map;
  }, [featured]);

  const { states: liveStates } = useMemo(
    () => computeStateAtTime(baselineStates, featured?.result.events ?? [], simTimeSec),
    [baselineStates, featured, simTimeSec]
  );

  const selectedSys = useMemo(
    () =>
      featured?.snapshot.systems.find((s) => s.id === selectedId) ??
      featured?.snapshot.systems[0] ??
      null,
    [featured, selectedId]
  );

  const selectedWorkflow = useMemo(
    () =>
      featured?.result.affected_workflows.find((w) => w.workflow_id === selectedWorkflowId) ??
      featured?.result.affected_workflows[0] ??
      null,
    [featured, selectedWorkflowId]
  );

  const exploreHref = featured
    ? `/workspace/${featured.organization.id}/simulations/${featured.simulation.id}?t=${simTimeSec}`
    : "/workspace/org_github_recovery/city";

  return (
    <div className="min-h-screen bg-[#12121A]">
      <PublicNav />

      {/* Enterprise Hero Section */}
      <section className="mx-auto max-w-7xl px-4 pb-14 pt-10 sm:px-6 lg:pt-14">
        <div className="grid items-start gap-10 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <div className="obsidian-pill-btn inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium text-violet-200">
              <span className="h-2 w-2 rounded-full bg-[#A78BFA] shadow-[0_0_8px_#A78BFA]" />
              Independent Educational Case Study · Public Data Model
            </div>
            <h1 className="mt-5 text-3xl font-semibold tracking-tight text-white sm:text-5xl lg:leading-[1.08]">
              GitHub Service Recovery
              <span className="block text-[#A78BFA]">October 2018 case study</span>
            </h1>
            <p className="mt-4 text-[15px] leading-relaxed text-slate-300">
              Explore an engine-generated, versioned recovery simulation grounded in GitHub&apos;s
              published October 21–22, 2018 post-incident analysis. Inspect why paused queues delayed
              webhooks and GitHub Pages, and compare recovery priority policies on the same baseline.
            </p>

            {/* Interactive Delayed Workflow Explorer right on homepage */}
            {featured ? (
              <div className="mt-5 space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Click a workflow to trace its cause at T+{(simTimeSec / 60).toFixed(0)} min
                </div>
                <div className="space-y-2">
                  {featured.result.affected_workflows.map((wf) => {
                    const active = selectedWorkflow?.workflow_id === wf.workflow_id;
                    const qMetric = featured.result.queue_metrics.find(
                      (q) =>
                        (wf.workflow_id.includes("webhook") && q.system_id.includes("webhook")) ||
                        (wf.workflow_id.includes("pages") && q.system_id.includes("pages"))
                    );
                    return (
                      <button
                        key={wf.workflow_id}
                        type="button"
                        onClick={() => {
                          setSelectedWorkflowId(wf.workflow_id);
                          if (qMetric) setSelectedId(qMetric.system_id);
                          else setSelectedId("sys_gh_git_ops");
                        }}
                        className={`w-full rounded-xl border p-3 text-left transition ${
                          active
                            ? "border-violet-400/50 bg-[#1E1A33]"
                            : "border-white/[0.08] bg-[#181824] hover:border-white/20"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13.5px] font-semibold text-white">
                            {wf.workflow_name}
                          </span>
                          <StatusBadge status={wf.peak_status} />
                        </div>
                        <div className="mt-1 flex flex-wrap gap-3 text-xs text-slate-400">
                          <span>
                            Disrupted: {(wf.disruption_duration_sec / 60).toFixed(0)} min
                          </span>
                          <span>
                            Final: <strong className="text-slate-200">{wf.final_status}</strong>
                          </span>
                          {qMetric ? (
                            <span className="text-violet-300">
                              Drains at {qMetric.time_to_drain_min?.toFixed(0) ?? "N/A"} min (avg wait{" "}
                              {qMetric.avg_wait_min} min)
                            </span>
                          ) : (
                            <span className="text-teal-300">Unaffected by metadata pause</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                href={exploreHref}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] px-5 py-3 text-[13.5px] font-semibold text-white shadow-[0_6px_22px_rgba(124,58,237,0.45)] transition hover:brightness-110"
              >
                Explore this run
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/workspace/org_github_recovery/compare?preset=github_policies"
                className="obsidian-pill-btn inline-flex items-center gap-2 rounded-xl px-5 py-3 text-[13.5px] font-semibold text-slate-200 transition hover:text-white"
              >
                Compare Policies A vs B
              </Link>
              <Link
                href="/demo"
                className="rounded-xl px-3 py-2 text-[13px] font-medium text-slate-400 hover:text-white"
              >
                All Case Studies &amp; Demos →
              </Link>
            </div>
          </div>

          {/* Live Engine-Generated 3D Digital Twin Preview */}
          <div className="lg:col-span-7">
            <GlassPanel className="overflow-hidden p-3.5">
              {isLoading ? (
                <LoadingState message="Loading versioned engine simulation run..." />
              ) : error || !featured ? (
                <ErrorState
                  message={
                    error instanceof Error ? error.message : "Could not load featured engine run"
                  }
                  onRetry={() => refetch()}
                />
              ) : (
                <>
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 px-1">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-[#38BDF8]" />
                      <span className="text-[13px] font-semibold text-white">
                        {featured.simulation.title}
                      </span>
                      <span className="rounded border border-white/10 bg-[#12121A] px-2 py-0.5 font-mono text-[11px] text-violet-300">
                        Run {featured.simulation.id} · Model v{featured.simulation.model_version}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-violet-300">
                      T+{(simTimeSec / 60).toFixed(0)} min ({simTimeSec}s)
                    </span>
                  </div>

                  <div className="h-[390px] w-full overflow-hidden rounded-xl border border-white/[0.06]">
                    <DigitalTwinCity
                      organizationId={featured.organization.id}
                      departments={featured.snapshot.departments}
                      systems={featured.snapshot.systems}
                      dependencies={featured.snapshot.dependencies}
                      events={featured.result.events}
                      simTimeSec={simTimeSec}
                      selectedSystemId={selectedId}
                      onSelectSystem={setSelectedId}
                      quality="medium"
                    />
                  </div>

                  {/* Interactive Timestamp Selector over the real engine events */}
                  <div className="mt-3 rounded-xl border border-white/[0.06] bg-[#12121A] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 font-medium text-slate-300">
                        <Clock className="h-3.5 w-3.5 text-[#A78BFA]" />
                        Scrub engine-generated recovery timeline:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: "T+0m (Pause)", sec: 0 },
                          { label: "T+30m (Resume)", sec: 1800 },
                          { label: "T+60m (Pages Clears)", sec: 3600 },
                          { label: "T+180m (End)", sec: featured.result.total_duration_sec },
                        ].map((pt) => (
                          <button
                            key={pt.label}
                            type="button"
                            onClick={() => setSimTimeSec(pt.sec)}
                            className={`rounded-lg px-2.5 py-1 font-mono text-[11px] transition ${
                              Math.abs(simTimeSec - pt.sec) < 30
                                ? "bg-violet-500 text-white"
                                : "bg-[#1C1C28] text-slate-300 hover:text-white"
                            }`}
                          >
                            {pt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-400">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-500">Inspected Node:</span>
                      <span className="font-semibold text-white">
                        {selectedSys?.name ?? "None"}
                      </span>
                      {selectedSys ? (
                        <StatusBadge
                          status={liveStates[selectedSys.id] ?? selectedSys.operational_status}
                        />
                      ) : null}
                    </div>
                    <a
                      href={featured.case_study?.historical_source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-violet-300 hover:underline"
                    >
                      Source: Oct 21 Incident Analysis <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </>
              )}
            </GlassPanel>
          </div>
        </div>
      </section>

      {/* Capabilities & Other Organizations Band */}
      <section className="border-t border-white/[0.07] bg-[#161621]/75 py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-semibold tracking-tight text-white">
                The Graph Is the Engine. The City Is the Interface.
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                Inspect the GitHub October 2018 educational case study alongside our synthetic
                NovaCommerce (16 systems) and AeroGrid Logistics (8 systems) enterprise twins.
              </p>
            </div>
            <Link
              href="/workspace/organizations"
              className="obsidian-pill-btn rounded-xl px-4 py-2 text-[13px] font-medium text-white"
            >
              View All Workspaces →
            </Link>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: Box,
                title: "Architectural 3D Twin",
                desc: "Department island districts, category-specific towers, and curved capacity-weighted dependency boulevards generated deterministically.",
              },
              {
                icon: Timer,
                title: "Queue & Time Simulation",
                desc: "Model operator pauses, backlog accumulation, time-to-drain, and workflow impact duration over the simulation horizon.",
              },
              {
                icon: GitCompare,
                title: "Parallel Futures",
                desc: "Compare shared processing budgets against webhook priority windows in synchronized side-by-side 3D cities.",
              },
              {
                icon: ShieldCheck,
                title: "Evidence & Provenance",
                desc: "Separates observed 2018 facts, current GitHub Status component names, and editable illustrative queue assumptions.",
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <GlassPanel key={card.title} className="p-5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-400/25 bg-violet-500/10 text-[#A78BFA]">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h3 className="mt-4 text-sm font-semibold text-white">{card.title}</h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-slate-400">{card.desc}</p>
                </GlassPanel>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
