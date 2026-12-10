"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Bell,
  Box,
  Building2,
  ChevronDown,
  FileBarChart2,
  GitCompare,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  Play,
  Plug,
  Search,
  Settings,
  X,
} from "lucide-react";
import {
  apiFetch,
  clearAuthSession,
  ensureVisitorSession,
  getStoredUser,
  setAuthSession,
  type AuthUser,
  type OrganizationSummary,
} from "@/lib/api-client";
import { useAppStore } from "@/stores/useAppStore";

export function WorkspaceShell({
  organizationId,
  onOpenNewSimulation,
  children,
}: {
  organizationId?: string;
  onOpenNewSimulation?: () => void;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { searchQuery, setSearchQuery } = useAppStore();

  useEffect(() => {
    const stored = getStoredUser();
    if (stored) {
      setUser(stored);
    } else {
      void ensureVisitorSession().then(setUser).catch(() => {});
    }
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileMenuOpen]);

  const { data: orgs } = useQuery({
    queryKey: ["organizations"],
    queryFn: () => apiFetch<OrganizationSummary[]>("/api/v1/orgs"),
  });

  const activeOrg = orgs?.find((o) => o.id === organizationId);

  const handleDemoSession = async () => {
    const res = await apiFetch<{ access_token: string; user: AuthUser }>("/api/v1/auth/demo-session", {
      method: "POST",
    });
    setAuthSession(res.access_token, res.user);
    setUser(res.user);
  };

  const handleLogout = () => {
    clearAuthSession();
    setUser(null);
    router.push("/login");
  };

  const orgNav = organizationId
    ? [
        { href: `/workspace/${organizationId}/overview`, label: "Overview", icon: LayoutDashboard },
        { href: `/workspace/${organizationId}/city`, label: "3D City (Digital Twin)", icon: Box },
        { href: `/workspace/${organizationId}/ecosystem`, label: "Ecosystem Builder", icon: Network },
        { href: `/workspace/${organizationId}/simulations`, label: "Simulations", icon: Activity },
        { href: `/workspace/${organizationId}/compare`, label: "Compare Scenarios", icon: GitCompare },
        { href: `/workspace/${organizationId}/reports`, label: "Reports", icon: FileBarChart2 },
        { href: `/workspace/${organizationId}/integrations`, label: "Integrations", icon: Plug },
        { href: `/workspace/${organizationId}/settings`, label: "Settings", icon: Settings },
      ]
    : [];

  const userInitial = (user?.full_name?.[0] ?? "V").toUpperCase();

  const triggerNewSimulation = () => {
    setMobileMenuOpen(false);
    if (onOpenNewSimulation) {
      onOpenNewSimulation();
    } else if (organizationId) {
      router.push(`/workspace/${organizationId}/city?launch=1`);
    } else {
      router.push("/workspace/org_github_recovery/city?launch=1");
    }
  };

  const renderOrgSelector = () => (
    <div className="obsidian-card mb-4 rounded-2xl p-3">
      <div className="flex items-center gap-2.5">
        <div className="obsidian-well flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-violet-300">
          <Building2 className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          {orgs && orgs.length > 0 ? (
            <div className="relative flex items-center">
              <select
                aria-label="Switch organization"
                value={organizationId ?? ""}
                onChange={(e) => {
                  if (e.target.value) {
                    setMobileMenuOpen(false);
                    router.push(`/workspace/${e.target.value}/city`);
                  }
                }}
                className="w-full cursor-pointer appearance-none bg-transparent pr-4 text-[13.5px] font-semibold text-white outline-none"
              >
                <option value="" disabled className="bg-[#181823]">
                  Select organization
                </option>
                {orgs.map((o) => (
                  <option key={o.id} value={o.id} className="bg-[#181823] text-white">
                    {o.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-0 h-3.5 w-3.5 text-slate-400" />
            </div>
          ) : (
            <div className="text-[13.5px] font-semibold text-white">
              {activeOrg?.name ?? "Organizations"}
            </div>
          )}
          <div className="truncate text-[11.5px] text-slate-400">
            {activeOrg?.is_demo ? "Canonical Case Study / Demo" : activeOrg ? "Personal Workspace" : "Multi-Tenant Twins"}
          </div>
        </div>
      </div>
    </div>
  );

  const renderNavLinks = () => (
    <nav className="space-y-1" aria-label="Workspace navigation">
      {orgNav.length === 0 ? (
        <Link
          href="/workspace/organizations"
          className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition ${
            pathname === "/workspace/organizations"
              ? "bg-gradient-to-r from-[#2D2646] to-[#211E33] text-white border border-violet-400/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
              : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
          }`}
        >
          <Layers className="h-4 w-4" />
          Organizations
        </Link>
      ) : (
        orgNav.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition ${
                active
                  ? "border border-violet-400/35 bg-gradient-to-r from-[#2D2646] to-[#201D31] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_6px_16px_rgba(0,0,0,0.35)]"
                  : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${active ? "text-[#A78BFA]" : "text-slate-400"}`} />
              {item.label}
            </Link>
          );
        })
      )}
      <Link
        href="/workspace/organizations"
        className="mt-2 flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
      >
        <Layers className="h-4 w-4" />
        All Organizations
      </Link>
    </nav>
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#12121A] text-slate-100">
      {/* Obsidian Top Header */}
      <header className="flex h-15 shrink-0 items-center justify-between border-b border-white/[0.06] bg-[#161621]/95 px-4 py-2.5 backdrop-blur-md lg:px-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Open navigation menu"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen(true)}
            className="obsidian-pill-btn inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-200 lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>

          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#A78BFA] to-[#7C3AED] text-white shadow-[0_0_20px_rgba(167,139,250,0.4)]">
              <Box className="h-4 w-4" />
            </div>
            <span className="text-base font-semibold tracking-tight text-white">ConsequenceOS</span>
          </Link>
          <div className="hidden h-4 w-px bg-white/[0.1] md:block" />
          <span className="hidden text-[13px] font-normal tracking-wide text-slate-400 md:inline">
            Simulate Decisions. Visualize Consequences. Act Smarter.
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative hidden sm:block">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              aria-label="Search systems"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search systems, scenarios, or reports..."
              className="obsidian-well w-52 rounded-xl py-2 pl-9 pr-3 text-[13px] text-slate-200 placeholder:text-slate-500 outline-none transition focus:border-violet-400/60 md:w-72 lg:w-88"
            />
          </div>

          <button
            type="button"
            onClick={triggerNewSimulation}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] px-3 py-1.5 text-xs font-semibold text-white lg:hidden"
          >
            <Play className="h-3 w-3 fill-current" />
            New Simulation
          </button>

          <Link
            href={organizationId ? `/workspace/${organizationId}/settings` : "/workspace/organizations"}
            title="Audit logs & settings"
            className="obsidian-pill-btn relative hidden h-9 w-9 items-center justify-center rounded-full text-slate-300 transition hover:text-white sm:flex"
          >
            <Bell className="h-3.5 w-3.5" />
            <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-[#A78BFA] shadow-[0_0_8px_#A78BFA]" />
          </Link>

          {user ? (
            <div className="flex items-center gap-2">
              <div
                title={`${user.full_name} (${user.email})`}
                className="obsidian-pill-btn flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold text-violet-200"
              >
                {userInitial}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign out"
                className="hidden rounded-lg p-1.5 text-slate-500 hover:bg-white/[0.05] hover:text-slate-200 sm:inline-flex"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleDemoSession}
              className="obsidian-pill-btn flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold text-violet-200 hover:text-white"
              title="Start visitor session"
            >
              V
            </button>
          )}
        </div>
      </header>

      {/* Small-Screen / Split-Screen Slide-Over Drawer */}
      {mobileMenuOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Workspace navigation drawer"
        >
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 flex w-72 max-w-[85vw] flex-col justify-between border-r border-white/[0.1] bg-[#161621] p-4 shadow-2xl">
            <div className="overflow-y-auto">
              <div className="mb-4 flex items-center justify-between">
                <span className="text-sm font-semibold text-white">Navigation</span>
                <button
                  type="button"
                  aria-label="Close navigation menu"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.08] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {renderOrgSelector()}
              {renderNavLinks()}
            </div>
            <button
              type="button"
              onClick={triggerNewSimulation}
              className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] py-2.5 text-[13px] font-semibold text-white"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              New Simulation
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        {/* Desktop Left Navigation Sidebar */}
        <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-white/[0.06] bg-[#161621]/90 p-3.5 lg:flex">
          <div>
            {renderOrgSelector()}
            {renderNavLinks()}
          </div>

          <div className="obsidian-card rounded-2xl p-4 text-center">
            <div className="obsidian-well mx-auto flex h-10 w-10 items-center justify-center rounded-full text-[#A78BFA]">
              <Layers className="h-4 w-4" />
            </div>
            <div className="mt-2.5 text-[13.5px] font-semibold text-white">Run a Simulation</div>
            <p className="mt-1 text-[12px] leading-relaxed text-slate-400">
              Test a decision and view its impact across your ecosystem.
            </p>
            <button
              type="button"
              onClick={triggerNewSimulation}
              className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] py-2.5 text-[13px] font-semibold text-white shadow-[0_6px_20px_rgba(124,58,237,0.45)] transition hover:brightness-110"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              New Simulation
            </button>
          </div>
        </aside>

        {/* Main Workspace Body */}
        <main className="min-w-0 flex-1 overflow-x-hidden">{children}</main>
      </div>
    </div>
  );
}
