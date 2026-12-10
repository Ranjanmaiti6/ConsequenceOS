"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PublicNav } from "@/components/PublicNav";
import { apiFetch, setAuthSession, type AuthUser } from "@/lib/api-client";
import { ErrorBanner, GlassPanel } from "@consequenceos/ui";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ access_token: string; user: AuthUser }>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setAuthSession(res.access_token, res.user);
      router.push("/workspace/organizations");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ access_token: string; user: AuthUser }>("/api/v1/auth/demo-session", {
        method: "POST",
      });
      setAuthSession(res.access_token, res.user);
      router.push("/workspace/org_novacommerce/city");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start demo session");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050811]">
      <PublicNav />
      <main className="mx-auto flex max-w-md flex-col justify-center px-4 py-16">
        <GlassPanel className="p-7">
          <h1 className="text-xl font-semibold text-white">Sign in to ConsequenceOS</h1>
          <p className="mt-1 text-xs text-slate-400">
            Access your private enterprise digital twins or launch a demo session.
          </p>

          {error ? (
            <div className="mt-4">
              <ErrorBanner message={error} />
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300">Work Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="architect@company.com"
                className="mt-1 w-full rounded-lg border border-slate-800 bg-[#0F172A] px-3 py-2 text-xs text-white outline-none focus:border-cyan-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="mt-1 w-full rounded-lg border border-slate-800 bg-[#0F172A] px-3 py-2 text-xs text-white outline-none focus:border-cyan-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-cyan-500 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
            >
              {loading ? "Signing in..." : "Sign In"}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3 text-[11px] text-slate-500">
            <div className="h-px flex-1 bg-slate-800" />
            OR
            <div className="h-px flex-1 bg-slate-800" />
          </div>

          <button
            type="button"
            onClick={handleDemo}
            disabled={loading}
            className="w-full rounded-lg border border-slate-700 bg-[#0F172A] py-2 text-xs font-medium text-cyan-200 hover:border-cyan-500/50"
          >
            Continue with Demo Architect Session
          </button>

          <p className="mt-5 text-center text-xs text-slate-400">
            Need a dedicated tenant workspace?{" "}
            <Link href="/signup" className="text-cyan-400 hover:underline">
              Create account
            </Link>
          </p>
        </GlassPanel>
      </main>
    </div>
  );
}
