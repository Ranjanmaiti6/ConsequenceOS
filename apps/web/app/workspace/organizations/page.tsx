"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Building2, Plus } from "lucide-react";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import {
  apiFetch,
  getStoredUser,
  setAuthSession,
  type AuthUser,
  type OrganizationSummary,
} from "@/lib/api-client";
import {
  EmptyState,
  ErrorBanner,
  ErrorState,
  GlassPanel,
  LoadingState,
  ProvenanceBadge,
} from "@consequenceos/ui";

export default function OrganizationsPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const [description, setDescription] = useState("");
  const [deptName, setDeptName] = useState("Core Platform");
  const [formErr, setFormErr] = useState<string | null>(null);

  const { data: orgs, isLoading, error, refetch } = useQuery({
    queryKey: ["organizations"],
    queryFn: () => apiFetch<OrganizationSummary[]>("/api/v1/orgs"),
  });

  const createOrg = useMutation({
    mutationFn: async () => {
      // Ensure user has a session (auto-provision demo session if signed out so user can test smoothly, or require real auth)
      if (!getStoredUser()) {
        const sess = await apiFetch<{ access_token: string; user: AuthUser }>("/api/v1/auth/demo-session", {
          method: "POST",
        });
        setAuthSession(sess.access_token, sess.user);
      }
      return apiFetch<OrganizationSummary>("/api/v1/orgs", {
        method: "POST",
        body: JSON.stringify({
          name,
          industry,
          description,
          default_department_name: deptName,
        }),
      });
    },
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ["organizations"] });
      setName("");
      setIndustry("");
      setDescription("");
      router.push(`/workspace/${created.id}/ecosystem`);
    },
    onError: (err) => {
      setFormErr(err instanceof Error ? err.message : "Failed to create organization");
    },
  });

  return (
    <WorkspaceShell>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">Organizations</h1>
            <p className="mt-1 text-xs text-slate-400">
              Each organization maintains an isolated digital ecosystem, procedural 3D city, simulation history, and snapshot reports.
            </p>
          </div>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-12">
          {/* Org List */}
          <div className="space-y-4 lg:col-span-7">
            {isLoading ? (
              <LoadingState message="Loading organizations..." />
            ) : error ? (
              <ErrorState
                message={error instanceof Error ? error.message : "Failed to load organizations"}
                onRetry={() => refetch()}
              />
            ) : !orgs || orgs.length === 0 ? (
              <EmptyState
                title="No organizations available"
                description="Create your first organization on the right to start modeling a digital twin."
              />
            ) : (
              orgs.map((org) => (
                <GlassPanel key={org.id} className="p-5 transition hover:border-slate-700">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-cyan-400" />
                        <h2 className="text-base font-semibold text-white">{org.name}</h2>
                        <ProvenanceBadge provenance={org.provenance} />
                      </div>
                      <div className="mt-1 text-xs text-slate-400">
                        {org.industry || "Enterprise Ecosystem"} · Model{" "}
                        <span className="font-mono text-cyan-300">v{org.model_version}</span>
                      </div>
                      {org.description ? (
                        <p className="mt-2 text-xs leading-relaxed text-slate-400">{org.description}</p>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link
                      href={`/workspace/${org.id}/city`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/35 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25"
                    >
                      Open 3D City <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      href={`/workspace/${org.id}/ecosystem`}
                      className="rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
                    >
                      Edit Ecosystem
                    </Link>
                    <Link
                      href={`/workspace/${org.id}/overview`}
                      className="rounded-lg border border-slate-800 bg-[#0F172A]/60 px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-white"
                    >
                      Overview
                    </Link>
                  </div>
                </GlassPanel>
              ))
            )}
          </div>

          {/* Create Org Form */}
          <div className="lg:col-span-5">
            <GlassPanel className="p-6">
              <div className="flex items-center gap-2">
                <Plus className="h-4 w-4 text-cyan-400" />
                <h2 className="text-sm font-semibold text-white">Create New Organization</h2>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Creates an isolated tenant workspace with its own ecosystem model and 3D digital twin.
              </p>

              {formErr ? (
                <div className="mt-3">
                  <ErrorBanner message={formErr} />
                </div>
              ) : null}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setFormErr(null);
                  createOrg.mutate();
                }}
                className="mt-4 space-y-3.5"
              >
                <div>
                  <label className="block text-xs font-medium text-slate-300">Organization Name</label>
                  <input
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Meridian Health Systems"
                    className="mt-1 w-full rounded-lg border border-slate-800 bg-[#0F172A] px-3 py-2 text-xs text-white outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">Industry</label>
                  <input
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    placeholder="e.g. Healthcare / FinTech / Logistics"
                    className="mt-1 w-full rounded-lg border border-slate-800 bg-[#0F172A] px-3 py-2 text-xs text-white outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">Initial District / Department</label>
                  <input
                    required
                    value={deptName}
                    onChange={(e) => setDeptName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-800 bg-[#0F172A] px-3 py-2 text-xs text-white outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">Description</label>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Scope of systems and operational workflows..."
                    className="mt-1 w-full rounded-lg border border-slate-800 bg-[#0F172A] px-3 py-2 text-xs text-white outline-none focus:border-cyan-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={createOrg.isPending}
                  className="w-full rounded-lg bg-cyan-500 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
                >
                  {createOrg.isPending ? "Creating..." : "Create Organization"}
                </button>
              </form>
            </GlassPanel>
          </div>
        </div>
      </div>
    </WorkspaceShell>
  );
}
