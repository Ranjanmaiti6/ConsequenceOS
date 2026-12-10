import type { OperationalState, SimulationEvent } from "@consequenceos/shared-contracts";

export function isWebGLAvailable(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

/**
 * Compute every system's live operational state & active fallback edges at `simTimeSec`
 * directly from the simulation event log.
 */
export function computeStateAtTime(
  baselineStates: Record<string, OperationalState>,
  events: SimulationEvent[],
  simTimeSec: number
): {
  states: Record<string, OperationalState>;
  activeFallbackDeps: Set<string>;
  pulsingSystems: Set<string>;
  recentEvents: SimulationEvent[];
} {
  const states: Record<string, OperationalState> = { ...baselineStates };
  const activeFallbackDeps = new Set<string>();
  const pulsingSystems = new Set<string>();
  const recentEvents: SimulationEvent[] = [];

  for (const evt of events) {
    if (evt.sim_time_sec <= simTimeSec + 0.0001) {
      states[evt.system_id] = evt.new_state;
      if (evt.used_fallback_id && evt.cause_dependency_id) {
        activeFallbackDeps.add(evt.cause_dependency_id);
      }
      if (Math.abs(simTimeSec - evt.sim_time_sec) <= 12 || evt.new_state === "unavailable") {
        if (evt.new_state === "unavailable" || evt.new_state === "degraded") {
          pulsingSystems.add(evt.system_id);
        }
      }
      recentEvents.push(evt);
    }
  }
  return { states, activeFallbackDeps, pulsingSystems, recentEvents };
}
