"use client";

import React, { useEffect } from "react";
import { ChevronDown, Pause, Play, RotateCcw, SkipBack, SkipForward, Zap } from "lucide-react";
import type { SimulationResult } from "@consequenceos/shared-contracts";

export function ConsequenceTimeMachine({
  simulation,
  title,
  simTimeSec,
  isPlaying,
  playbackSpeed,
  onSetSimTime,
  onSetPlaying,
  onSetSpeed,
}: {
  simulation: SimulationResult;
  title?: string;
  simTimeSec: number;
  isPlaying: boolean;
  playbackSpeed: number;
  onSetSimTime: (t: number) => void;
  onSetPlaying: (p: boolean) => void;
  onSetSpeed: (s: number) => void;
}) {
  const maxDur = Math.max(10, simulation.total_duration_sec || 30);
  const events = simulation.events;

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dtSec = (now - last) / 1000;
      last = now;
      const next = simTimeSec + dtSec * 10 * playbackSpeed;
      if (next >= maxDur) {
        onSetSimTime(maxDur);
        onSetPlaying(false);
        return;
      }
      onSetSimTime(Number(next.toFixed(2)));
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playbackSpeed, simTimeSec, maxDur, onSetSimTime, onSetPlaying]);

  const stepBackward = () => {
    onSetPlaying(false);
    const prev = [...events].reverse().find((e) => e.sim_time_sec < simTimeSec - 0.1);
    onSetSimTime(prev ? prev.sim_time_sec : 0);
  };

  const stepForward = () => {
    onSetPlaying(false);
    const next = events.find((e) => e.sim_time_sec > simTimeSec + 0.1);
    onSetSimTime(next ? next.sim_time_sec : maxDur);
  };

  const jumpToCritical = () => {
    onSetPlaying(false);
    const crit = events.find((e) => e.new_state === "unavailable" && e.sim_time_sec > 0) ?? events[0];
    if (crit) onSetSimTime(crit.sim_time_sec);
  };

  const progressPct = Math.min(100, Math.max(0, (simTimeSec / maxDur) * 100));

  // Pick up to 5 evenly spaced milestone events for crisp timeline labels
  const milestones = events.slice(0, 5);

  return (
    <div className="obsidian-card rounded-2xl px-4 py-3 backdrop-blur-md">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-5">
        {/* Left Title & Playback Controls */}
        <div className="flex shrink-0 items-center gap-3">
          <div>
            <div className="text-[13.5px] font-semibold text-white">Simulation Timeline</div>
            <div className="text-[12px] text-slate-400">
              {title ?? simulation.command.action_type.replace("_", " ")} • {events.length} Events
            </div>
          </div>

          <button
            type="button"
            title={isPlaying ? "Pause" : "Play"}
            onClick={() => {
              if (!isPlaying && simTimeSec >= maxDur) onSetSimTime(0);
              onSetPlaying(!isPlaying);
            }}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#A78BFA] to-[#7C3AED] text-white shadow-[0_0_20px_rgba(167,139,250,0.5)] transition hover:brightness-110"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
          </button>

          <div className="relative flex items-center">
            <select
              aria-label="Playback speed"
              value={playbackSpeed}
              onChange={(e) => onSetSpeed(Number(e.target.value))}
              className="obsidian-well appearance-none rounded-xl py-1 pl-2.5 pr-6 font-mono text-[11px] text-slate-200 outline-none"
            >
              <option value={0.5} className="bg-[#181823]">0.5x</option>
              <option value={1} className="bg-[#181823]">1.0x</option>
              <option value={2} className="bg-[#181823]">2.0x</option>
              <option value={4} className="bg-[#181823]">4.0x</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-1.5 h-3 w-3 text-slate-400" />
          </div>

          <div className="hidden items-center gap-1 sm:flex">
            <button
              type="button"
              title="Restart"
              onClick={() => {
                onSetPlaying(false);
                onSetSimTime(0);
              }}
              className="obsidian-pill-btn rounded-lg p-1.5 text-slate-400 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Step backward"
              onClick={stepBackward}
              className="obsidian-pill-btn rounded-lg p-1.5 text-slate-400 hover:text-white"
            >
              <SkipBack className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Step forward"
              onClick={stepForward}
              className="obsidian-pill-btn rounded-lg p-1.5 text-slate-400 hover:text-white"
            >
              <SkipForward className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Jump to critical event"
              onClick={jumpToCritical}
              className="ml-1 inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-[10px] font-medium text-rose-300 hover:bg-rose-500/20"
            >
              <Zap className="h-3 w-3" />
              Critical
            </button>
          </div>
        </div>

        {/* Right Glowing Milestone Track */}
        <div className="flex-1">
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[11.5px]">
            <div className="hidden flex-1 justify-between gap-2 sm:flex">
              {milestones.map((evt) => (
                <button
                  key={evt.event_id}
                  type="button"
                  onClick={() => {
                    onSetPlaying(false);
                    onSetSimTime(evt.sim_time_sec);
                  }}
                  className="text-left transition hover:text-violet-300"
                >
                  <div className="font-mono font-semibold text-slate-200">t = {evt.sim_time_sec}s</div>
                  <div className="max-w-[130px] truncate text-slate-400">
                    {evt.system_name} → {evt.new_state}
                  </div>
                </button>
              ))}
            </div>
            <div className="font-mono text-[12.5px] font-medium text-violet-300">
              T+{simTimeSec.toFixed(1)}s / {maxDur.toFixed(1)}s
            </div>
          </div>

          <div className="relative flex h-4 items-center">
            <div className="obsidian-well h-1.5 w-full rounded-full">
              <div
                className="h-1.5 rounded-full bg-gradient-to-r from-[#7C3AED] via-[#A78BFA] to-[#C4B5FD] shadow-[0_0_12px_rgba(167,139,250,0.65)]"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {events.map((evt) => {
              const pct = Math.min(99, Math.max(1, (evt.sim_time_sec / maxDur) * 100));
              const passed = simTimeSec >= evt.sim_time_sec - 0.05;
              return (
                <button
                  key={evt.event_id}
                  type="button"
                  title={`t=${evt.sim_time_sec}s: ${evt.system_name} -> ${evt.new_state}`}
                  onClick={() => {
                    onSetPlaying(false);
                    onSetSimTime(evt.sim_time_sec);
                  }}
                  style={{ left: `${pct}%` }}
                  className={`absolute h-3 w-3 -translate-x-1/2 rounded-full border-2 transition ${
                    evt.new_state === "unavailable"
                      ? passed
                        ? "border-rose-300 bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]"
                        : "border-rose-500/50 bg-[#14141D]"
                      : passed
                        ? "border-white bg-[#A78BFA] shadow-[0_0_10px_rgba(167,139,250,0.9)]"
                        : "border-slate-600 bg-[#14141D]"
                  }`}
                />
              );
            })}

            <input
              type="range"
              aria-label="Simulation timeline scrubber"
              min={0}
              max={maxDur}
              step={0.5}
              value={Math.min(simTimeSec, maxDur)}
              onChange={(e) => {
                onSetPlaying(false);
                onSetSimTime(parseFloat(e.target.value));
              }}
              className="absolute inset-0 h-4 w-full cursor-pointer opacity-0"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
