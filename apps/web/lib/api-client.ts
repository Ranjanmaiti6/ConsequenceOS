"use client";

import type { GitHubCaseStudyEvidence } from "@consequenceos/demo-data";
import type {
  Department,
  DependencyEdge,
  SimulationCommand,
  SimulationEvent,
  SimulationResult,
  SystemEntity,
  Workflow,
} from "@consequenceos/shared-contracts";

export const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export interface AuthUser {
  user_id: string;
  email: string;
  full_name: string;
  is_demo_guest?: boolean;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  industry: string;
  description: string;
  is_demo: boolean;
  provenance: string;
  model_version: number;
}

export interface EcosystemResponse {
  organization_id: string;
  organization_name: string;
  industry: string;
  is_demo: boolean;
  model_version: number;
  departments: Department[];
  systems: SystemEntity[];
  dependencies: DependencyEdge[];
  workflows: Workflow[];
  demo_scenarios: Array<{
    id: string;
    title: string;
    description: string;
    command: SimulationCommand;
  }>;
  case_study?: GitHubCaseStudyEvidence | null;
}

export interface FeaturedRunResponse {
  organization: {
    id: string;
    name: string;
    industry: string;
    description: string;
    model_version: number;
  };
  simulation: {
    id: string;
    title: string;
    model_version: number;
    engine_version: string;
    ecosystem_version_id: string;
    default_timestamp_sec: number;
  };
  snapshot: {
    organization_id: string;
    model_version: number;
    departments: Department[];
    systems: SystemEntity[];
    dependencies: DependencyEdge[];
    workflows: Workflow[];
  };
  result: SimulationResult;
  case_study?: GitHubCaseStudyEvidence | null;
}

export interface InterpretationResponse {
  provider_used: string;
  interpreted_title: string;
  command: SimulationCommand;
  confidence: number;
  requires_confirmation: boolean;
  matched_system_names: string[];
  ambiguous_matches: string[];
  explanation: string;
}

export interface StrategyComparisonItem {
  strategy_id: string;
  title: string;
  rationale: string;
  command: SimulationCommand;
  result: SimulationResult;
  delta_unavailable: number;
  delta_degraded: number;
  delta_disrupted_workflows: number;
  comparison_summary: string;
  caveat: string;
}

export interface QueueComparisonDelta {
  system_id: string;
  system_name: string;
  downstream_system_name?: string | null;
  a_drained: boolean;
  b_drained: boolean;
  a_time_to_drain_min: number | null;
  b_time_to_drain_min: number | null;
  drain_delta_min: number | null;
  a_avg_wait_min: number;
  b_avg_wait_min: number;
  a_max_wait_min: number;
  b_max_wait_min: number;
  a_peak_backlog: number;
  b_peak_backlog: number;
}

export interface HealthStatusResponse {
  status: string;
  service: string;
  env: string;
  database_backend: string;
  database_connected: boolean;
  migrations_path: string;
  ai_provider: string;
  gemini_configured: boolean;
  auth_mode: string;
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("consequenceos_token");
}

export function setAuthSession(token: string, user: AuthUser) {
  if (typeof window === "undefined") return;
  localStorage.setItem("consequenceos_token", token);
  localStorage.setItem("consequenceos_user", JSON.stringify(user));
}

export function clearAuthSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("consequenceos_token");
  localStorage.removeItem("consequenceos_user");
}

export function getStoredUser(): AuthUser | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem("consequenceos_user");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export async function ensureVisitorSession(): Promise<AuthUser> {
  const existing = getStoredUser();
  const token = getToken();
  if (existing && token) return existing;
  const res = await apiFetch<{ access_token: string; user: AuthUser }>("/api/v1/auth/demo-session", {
    method: "POST",
  });
  setAuthSession(res.access_token, res.user);
  return res.user;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let msg = `API error ${res.status}`;
    try {
      const errBody = await res.json();
      msg = typeof errBody.detail === "string" ? errBody.detail : JSON.stringify(errBody.detail ?? errBody);
    } catch {
      // ignore parse errors
    }
    throw new Error(msg);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export async function apiFetchBlob(path: string): Promise<{ blob: Blob; filename: string }> {
  const token = getToken();
  const headers = new Headers();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(`${API_BASE}${path}`, { headers });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      const errBody = await res.json();
      msg = typeof errBody.detail === "string" ? errBody.detail : JSON.stringify(errBody.detail ?? errBody);
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const disp = res.headers.get("Content-Disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(disp);
  return {
    blob: await res.blob(),
    filename: match?.[1] ?? "consequenceos-export",
  };
}

export async function streamSimulation(
  orgId: string,
  payload: { title: string; natural_language_prompt?: string; command: SimulationCommand },
  callbacks: {
    onInit?: (meta: { simulation_id: string; total_events: number }) => void;
    onTransition?: (evt: SimulationEvent) => void;
    onComplete?: (data: { result: SimulationResult; strategies: StrategyComparisonItem[] }) => void;
  }
): Promise<void> {
  const token = getToken();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}/api/v1/orgs/${orgId}/simulations/stream`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok || !res.body) {
    throw new Error(`Simulation stream failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";
    for (const chunk of chunks) {
      let eventName = "message";
      let dataLine = "";
      for (const line of chunk.split("\n")) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      const parsed = JSON.parse(dataLine);
      if (eventName === "init") callbacks.onInit?.(parsed);
      else if (eventName === "transition") callbacks.onTransition?.(parsed);
      else if (eventName === "complete") callbacks.onComplete?.(parsed);
    }
  }
}
