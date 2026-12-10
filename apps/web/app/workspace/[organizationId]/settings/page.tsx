"use client";

import React from "react";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { apiFetch } from "@/lib/api-client";
import { useAppStore, type QualityPreset } from "@/stores/useAppStore";
import { GlassPanel } from "@consequenceos/ui";

export default function SettingsPage() {
  const params = useParams<{ organizationId: string }>();
  const orgId = params.organizationId;

  const { quality, setQuality, reducedMotion, setReducedMotion, cameraMode, setCameraMode, prefer2D, setPrefer2D } =
    useAppStore();

  const { data: logs } = useQuery({
    queryKey: ["audit-logs", orgId],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          actor_id: string;
          action: string;
          entity_type: string;
          entity_id: string;
          created_at: string;
        }>
      >(`/api/v1/orgs/${orgId}/audit-logs`),
  });

  return (
    <WorkspaceShell organizationId={orgId}>
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <h1 className="text-2xl font-semibold text-white">Workspace &amp; 3D Rendering Settings</h1>
        <p className="mt-1 text-xs text-slate-400">
          Tune WebGL graphics fidelity, accessibility preferences, and inspect organization audit logs.
        </p>

        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <GlassPanel className="space-y-4 p-5 text-xs lg:col-span-5">
            <h2 className="text-sm font-semibold text-white">3D Renderer Preferences</h2>
            <div>
              <label className="block text-slate-300">Graphics Quality Preset</label>
              <select
                value={quality}
                onChange={(e) => setQuality(e.target.value as QualityPreset)}
                className="mt-1 w-full rounded-lg border border-slate-800 bg-[#0F172A] px-3 py-2 text-white"
              >
                <option value="low">Low (Max Battery / No Shadows / No Particles)</option>
                <option value="medium">Medium (Balanced DPR &amp; Particles)</option>
                <option value="high">High (Full Shadows &amp; Retina DPR)</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-300">Default Camera Mode</label>
              <select
                value={cameraMode}
                onChange={(e) => setCameraMode(e.target.value as "isometric" | "free")}
                className="mt-1 w-full rounded-lg border border-slate-800 bg-[#0F172A] px-3 py-2 text-white"
              >
                <option value="isometric">Isometric Command View</option>
                <option value="free">Free Orbit Camera</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-slate-300">
              <input
                type="checkbox"
                checked={reducedMotion}
                onChange={(e) => setReducedMotion(e.target.checked)}
              />
              Reduced motion (disables pulses and particle motion)
            </label>
            <label className="flex items-center gap-2 text-slate-300">
              <input
                type="checkbox"
                checked={prefer2D}
                onChange={(e) => setPrefer2D(e.target.checked)}
              />
              Always use 2D dependency graph view
            </label>
          </GlassPanel>

          <GlassPanel className="p-5 text-xs lg:col-span-7">
            <h2 className="text-sm font-semibold text-white">Organization Audit Log</h2>
            <div className="mt-3 max-h-80 space-y-2 overflow-y-auto">
              {!logs || logs.length === 0 ? (
                <p className="text-slate-400">No audit entries recorded yet.</p>
              ) : (
                logs.map((l) => (
                  <div
                    key={l.id}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0F172A]/60 px-3 py-2"
                  >
                    <div>
                      <span className="font-mono text-cyan-300">{l.action}</span>
                      <span className="ml-2 text-slate-400">
                        {l.entity_type} ({l.entity_id})
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-slate-500">
                      {new Date(l.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </GlassPanel>
        </div>
      </div>
    </WorkspaceShell>
  );
}
