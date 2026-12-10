import React from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, ShieldAlert, XCircle } from "lucide-react";

export function GlassPanel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-white/[0.075] bg-gradient-to-br from-[#222230]/95 to-[#171721]/95 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_14px_34px_rgba(0,0,0,0.52)] ${className}`}
    >
      {children}
    </div>
  );
}

export function RadialHealthGauge({
  percentage,
  label = "Healthy",
}: {
  percentage: number;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(percentage)));
  const r = 34;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;
  const strokeColor =
    clamped >= 80 ? "#A78BFA" : clamped >= 50 ? "#FBBF24" : "#FB7185";

  return (
    <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-full bg-[#111119] shadow-[inset_0_3px_10px_rgba(0,0,0,0.7),0_1px_0_rgba(255,255,255,0.07)]">
      {/* Subtle tick ring */}
      <svg className="absolute inset-0 h-24 w-24" viewBox="0 0 84 84">
        <circle
          cx="42"
          cy="42"
          r="39"
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="1"
          strokeDasharray="1.5 3.5"
        />
      </svg>
      <svg className="h-24 w-24 -rotate-90" viewBox="0 0 84 84">
        <defs>
          <linearGradient id="obsidianArcGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={clamped >= 80 ? "#C4B5FD" : strokeColor} />
            <stop offset="100%" stopColor={clamped >= 80 ? "#7C3AED" : strokeColor} />
          </linearGradient>
        </defs>
        <circle
          cx="42"
          cy="42"
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="6"
        />
        <circle
          cx="42"
          cy="42"
          r={r}
          fill="none"
          stroke="url(#obsidianArcGrad)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{
            transition: "stroke-dashoffset 0.4s ease",
            filter: `drop-shadow(0 0 6px ${strokeColor}88)`,
          }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-base font-semibold tracking-tight text-white">{clamped}%</span>
        <span className="text-[10px] text-slate-400">{label}</span>
      </div>
    </div>
  );
}

const STATUS_STYLE: Record<string, { bg: string; text: string; dot: string; label: string }> = {
  healthy: {
    bg: "bg-teal-500/10 border-teal-400/25",
    text: "text-teal-300",
    dot: "bg-teal-400",
    label: "Healthy",
  },
  restored: {
    bg: "bg-teal-500/10 border-teal-400/25",
    text: "text-teal-300",
    dot: "bg-teal-400",
    label: "Restored",
  },
  recovering: {
    bg: "bg-sky-500/10 border-sky-400/25",
    text: "text-sky-300",
    dot: "bg-sky-400",
    label: "Recovering",
  },
  warning: {
    bg: "bg-amber-500/10 border-amber-400/25",
    text: "text-amber-300",
    dot: "bg-amber-400",
    label: "Warning",
  },
  degraded: {
    bg: "bg-amber-500/15 border-amber-400/35",
    text: "text-amber-300",
    dot: "bg-amber-400",
    label: "Degraded",
  },
  unavailable: {
    bg: "bg-rose-500/15 border-rose-400/35",
    text: "text-rose-300",
    dot: "bg-rose-400",
    label: "Unavailable",
  },
  operational: {
    bg: "bg-teal-500/10 border-teal-400/25",
    text: "text-teal-300",
    dot: "bg-teal-400",
    label: "Operational",
  },
  disrupted: {
    bg: "bg-rose-500/15 border-rose-400/35",
    text: "text-rose-300",
    dot: "bg-rose-400",
    label: "Disrupted",
  },
};

export function StatusBadge({ status }: { status: string }) {
  const st = STATUS_STYLE[status] ?? STATUS_STYLE.healthy;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium tracking-wide ${st.bg} ${st.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />
      {st.label}
    </span>
  );
}

const PROVENANCE_LABEL: Record<string, { label: string; style: string }> = {
  user_provided: { label: "User Defined", style: "border-white/10 text-slate-300 bg-white/[0.04]" },
  imported: { label: "Imported", style: "border-sky-400/25 text-sky-300 bg-sky-500/10" },
  synthetic_demo: { label: "Synthetic Demo", style: "border-violet-400/25 text-violet-300 bg-violet-500/10" },
  ai_inferred: { label: "AI Inferred", style: "border-amber-400/25 text-amber-300 bg-amber-500/10" },
};

export function ProvenanceBadge({ provenance }: { provenance: string }) {
  const cfg = PROVENANCE_LABEL[provenance] ?? PROVENANCE_LABEL.user_provided;
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${cfg.style}`}>
      {cfg.label}
    </span>
  );
}

export function MetricTile({
  label,
  value,
  sublabel,
  tone = "neutral",
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  tone?: "neutral" | "cyan" | "emerald" | "amber" | "rose" | "violet";
}) {
  const toneClass: Record<string, string> = {
    neutral: "text-slate-100",
    cyan: "text-sky-300",
    emerald: "text-teal-300",
    amber: "text-amber-300",
    rose: "text-rose-400",
    violet: "text-violet-300",
  };
  return (
    <div className="rounded-2xl border border-white/[0.075] bg-gradient-to-br from-[#222230]/90 to-[#181823]/95 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_10px_24px_rgba(0,0,0,0.45)]">
      <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tracking-tight ${toneClass[tone]}`}>{value}</div>
      {sublabel ? <div className="mt-1 text-xs text-slate-400">{sublabel}</div> : null}
    </div>
  );
}

export function LoadingState({ message = "Loading workspace data..." }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/[0.075] bg-[#181822]/90 py-14 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
      <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
      <p className="text-sm text-slate-400">{message}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/[0.12] bg-[#171721]/75 px-6 py-12 text-center">
      <Info className="h-6 w-6 text-slate-500" />
      <div>
        <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
        <p className="mt-1 max-w-md text-xs text-slate-400">{description}</p>
      </div>
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-rose-500/30 bg-[#23151B]/85 px-6 py-10 text-center">
      <ShieldAlert className="h-6 w-6 text-rose-400" />
      <div>
        <h3 className="text-sm font-semibold text-rose-200">Unable to load data</h3>
        <p className="mt-1 max-w-md text-xs text-rose-300/80">{message}</p>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function SuccessBanner({ message }: { message: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-teal-500/30 bg-teal-500/10 px-3.5 py-2 text-xs text-teal-200">
      <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-400" />
      <span>{message}</span>
    </div>
  );
}

export function WarningBanner({ message }: { message: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
      <span>{message}</span>
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200">
      <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
      <span>{message}</span>
    </div>
  );
}
