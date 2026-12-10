"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, Clock, Flame, GitCompare, ShieldAlert } from "lucide-react";
import { DEMO_ORGANIZATIONS, GITHUB_CASE_STUDY } from "@consequenceos/demo-data";
import { PublicNav } from "@/components/PublicNav";
import { GlassPanel, ProvenanceBadge } from "@consequenceos/ui";

export default function DemoHubPage() {
  const nova = DEMO_ORGANIZATIONS.find((o) => o.id === "org_novacommerce") ?? DEMO_ORGANIZATIONS[0];
  const aero = DEMO_ORGANIZATIONS.find((o) => o.id === "org_aerogrid") ?? DEMO_ORGANIZATIONS[1];

  return (
    <div className="min-h-screen bg-[#12121A]">
      <PublicNav />
      <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs uppercase tracking-wider text-violet-300">
                Public Case Study &amp; Synthetic Twins
              </span>
              <ProvenanceBadge provenance="synthetic_demo" />
            </div>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">
              Interactive Scenarios &amp; Case Studies
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-400">
              Explore the GitHub October 2018 Service Recovery educational model alongside synthetic
              NovaCommerce and AeroGrid Logistics enterprise twins.
            </p>
          </div>
        </div>

        {/* Featured GitHub Case Study Card */}
        <GlassPanel className="mt-8 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/10 px-3 py-1 text-xs font-medium text-violet-200">
                <Clock className="h-3.5 w-3.5" />
                {GITHUB_CASE_STUDY.classification}
              </div>
              <h2 className="mt-3 text-xl font-semibold text-white">{GITHUB_CASE_STUDY.title}</h2>
              <p className="mt-2 text-[13.5px] leading-relaxed text-slate-300">
                {GITHUB_CASE_STUDY.disclaimer}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/workspace/org_github_recovery/city"
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] px-4 py-2.5 text-[13px] font-semibold text-white"
              >
                Open Case Study Twin <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/workspace/org_github_recovery/compare?preset=github_policies"
                className="obsidian-pill-btn inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold text-slate-200"
              >
                Compare Policies A vs B
              </Link>
            </div>
          </div>
        </GlassPanel>

        {/* NovaCommerce Scenarios */}
        <h2 className="mt-10 text-lg font-semibold text-white">
          {nova.name} ({nova.systems.length} systems · {nova.departments.length} districts)
        </h2>
        <div className="mt-4 grid gap-5 md:grid-cols-3">
          <GlassPanel className="flex flex-col justify-between p-6">
            <div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400">
                <ShieldAlert className="h-4 w-4" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-white">Demo A — CRM Removal</h3>
              <p className="mt-2 text-[13px] leading-relaxed text-slate-400">
                Simulate immediate removal of Legacy CRM in NovaCommerce. Observe Customer Support and
                Marketing Automation go unavailable while Storefront degrades gracefully.
              </p>
            </div>
            <Link
              href="/workspace/org_novacommerce/city?preset=demo_a_crm_removal"
              className="mt-6 inline-flex items-center gap-1.5 text-[13px] font-semibold text-violet-300 hover:text-violet-200"
            >
              Run Demo A in 3D City <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </GlassPanel>

          <GlassPanel className="flex flex-col justify-between p-6">
            <div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400">
                <Flame className="h-4 w-4" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-white">Demo B — 300% Demand Surge</h3>
              <p className="mt-2 text-[13px] leading-relaxed text-slate-400">
                Inject 4.0x traffic into Storefront and trace synchronous capacity saturation across
                Order Management and Warehouse Management.
              </p>
            </div>
            <Link
              href="/workspace/org_novacommerce/city?preset=demo_b_demand_surge"
              className="mt-6 inline-flex items-center gap-1.5 text-[13px] font-semibold text-violet-300 hover:text-violet-200"
            >
              Run Demo B in 3D City <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </GlassPanel>

          <GlassPanel className="flex flex-col justify-between p-6">
            <div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-violet-500/30 bg-violet-500/10 text-violet-300">
                <GitCompare className="h-4 w-4" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-white">Demo C — Intelligent Migration</h3>
              <p className="mt-2 text-[13px] leading-relaxed text-slate-400">
                Compare immediate CRM removal against phased migration to CRM Cloud Replacement in
                synchronized side-by-side 3D cities.
              </p>
            </div>
            <Link
              href="/workspace/org_novacommerce/compare?preset=demo_c"
              className="mt-6 inline-flex items-center gap-1.5 text-[13px] font-semibold text-violet-300 hover:text-violet-200"
            >
              Open Parallel Futures <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </GlassPanel>
        </div>

        {/* AeroGrid Logistics */}
        <GlassPanel className="mt-8 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-teal-300">
                Multi-Tenant Demonstration
              </div>
              <h3 className="mt-1 text-lg font-semibold text-white">
                {aero.name} ({aero.systems.length} systems · {aero.departments.length} districts)
              </h3>
              <p className="mt-1 text-[13px] text-slate-400">{aero.description}</p>
            </div>
            <Link
              href={`/workspace/${aero.id}/city`}
              className="inline-flex items-center gap-2 rounded-xl border border-teal-400/35 bg-teal-500/10 px-4 py-2 text-[13px] font-semibold text-teal-200 hover:bg-teal-500/20"
            >
              Explore AeroGrid 3D City <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </GlassPanel>
      </main>
    </div>
  );
}
