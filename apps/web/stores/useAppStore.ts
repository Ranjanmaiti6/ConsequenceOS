"use client";

import { create } from "zustand";
import type { SimulationResult } from "@consequenceos/shared-contracts";
import type { StrategyComparisonItem } from "@/lib/api-client";

export type QualityPreset = "low" | "medium" | "high";
export type CameraMode = "isometric" | "free";

interface AppState {
  selectedSystemId: string | null;
  hoveredDependencyId: string | null;
  searchQuery: string;
  departmentFilter: string | null;
  isolateAffected: boolean;
  highlightMode: "none" | "direct" | "indirect";
  cameraMode: CameraMode;
  quality: QualityPreset;
  reducedMotion: boolean;
  prefer2D: boolean;

  // Active simulation & Consequence Time Machine state
  activeSimulation: SimulationResult | null;
  activeStrategies: StrategyComparisonItem[];
  simTimeSec: number;
  isPlaying: boolean;
  playbackSpeed: number;

  setSelectedSystemId: (id: string | null) => void;
  setHoveredDependencyId: (id: string | null) => void;
  setSearchQuery: (q: string) => void;
  setDepartmentFilter: (deptId: string | null) => void;
  setIsolateAffected: (v: boolean) => void;
  setHighlightMode: (m: "none" | "direct" | "indirect") => void;
  setCameraMode: (m: CameraMode) => void;
  setQuality: (q: QualityPreset) => void;
  setReducedMotion: (v: boolean) => void;
  setPrefer2D: (v: boolean) => void;

  setActiveSimulation: (res: SimulationResult | null, strategies?: StrategyComparisonItem[]) => void;
  setSimTimeSec: (t: number) => void;
  setIsPlaying: (p: boolean) => void;
  setPlaybackSpeed: (s: number) => void;
  resetSimulation: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  selectedSystemId: null,
  hoveredDependencyId: null,
  searchQuery: "",
  departmentFilter: null,
  isolateAffected: false,
  highlightMode: "direct",
  cameraMode: "isometric",
  quality: "medium",
  reducedMotion: false,
  prefer2D: false,

  activeSimulation: null,
  activeStrategies: [],
  simTimeSec: 0,
  isPlaying: false,
  playbackSpeed: 1,

  setSelectedSystemId: (id) => set({ selectedSystemId: id }),
  setHoveredDependencyId: (id) => set({ hoveredDependencyId: id }),
  setSearchQuery: (q) => set({ searchQuery: q }),
  setDepartmentFilter: (deptId) => set({ departmentFilter: deptId }),
  setIsolateAffected: (v) => set({ isolateAffected: v }),
  setHighlightMode: (m) => set({ highlightMode: m }),
  setCameraMode: (m) => set({ cameraMode: m }),
  setQuality: (q) => set({ quality: q }),
  setReducedMotion: (v) => set({ reducedMotion: v }),
  setPrefer2D: (v) => set({ prefer2D: v }),

  setActiveSimulation: (res, strategies = []) =>
    set({
      activeSimulation: res,
      activeStrategies: strategies,
      simTimeSec: res ? res.total_duration_sec : 0,
      isPlaying: false,
    }),
  setSimTimeSec: (t) => set({ simTimeSec: t }),
  setIsPlaying: (p) => set({ isPlaying: p }),
  setPlaybackSpeed: (s) => set({ playbackSpeed: s }),
  resetSimulation: () =>
    set({
      activeSimulation: null,
      activeStrategies: [],
      simTimeSec: 0,
      isPlaying: false,
      isolateAffected: false,
    }),
}));
