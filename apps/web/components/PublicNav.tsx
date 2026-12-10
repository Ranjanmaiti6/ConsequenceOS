"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Box, ChevronRight } from "lucide-react";

const LINKS = [
  { href: "/features", label: "Capabilities" },
  { href: "/how-it-works", label: "Architecture" },
  { href: "/demo", label: "Live Demo" },
  { href: "/workspace/organizations", label: "Workspace" },
];

export function PublicNav() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-[#12121A]/90 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#A78BFA] to-[#7C3AED] text-white shadow-[0_0_18px_rgba(167,139,250,0.4)]">
            <Box className="h-4 w-4" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-base font-semibold tracking-tight text-white">ConsequenceOS</span>
            <span className="hidden rounded-md border border-white/10 bg-[#1B1B26] px-2 py-0.5 font-mono text-[11px] text-violet-300 sm:inline">
              DIGITAL TWIN
            </span>
          </div>
        </Link>

        <nav className="hidden items-center gap-7 md:flex">
          {LINKS.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`text-[13.5px] font-medium transition ${
                  active ? "text-white" : "text-slate-400 hover:text-slate-100"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-3">
          <Link
            href="/login"
            className="rounded-xl px-3.5 py-2 text-[13px] font-medium text-slate-300 transition hover:bg-white/[0.05] hover:text-white"
          >
            Sign in
          </Link>
          <Link
            href="/workspace/org_novacommerce/city"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#7C3AED] px-4 py-2 text-[13px] font-semibold text-white shadow-[0_6px_18px_rgba(124,58,237,0.4)] transition hover:brightness-110"
          >
            Open Digital Twin
            <ChevronRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </header>
  );
}
