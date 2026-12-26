export const WAYPOINT_TIMINGS = [
  [0, "Instant"],
  [250, "Quick (0.25 s)"],
  [500, "Fast (0.5 s)"],
  [1000, "Smooth (1 s)"],
  [1400, "Original (1.4 s)"],
  [2000, "Slow (2 s)"],
] as const;

const key = "minerva.waypointDurationMs";

export function readWaypointTiming(): number {
  try {
    const saved = localStorage.getItem(key);
    const preset = WAYPOINT_TIMINGS.find(([ms]) => String(ms) === saved);
    if (preset) return preset[0];
  } catch {
    // Embedded players may not have access to storage.
  }
  return typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
    ? 0
    : 500;
}

export function saveWaypointTiming(ms: number) {
  try {
    localStorage.setItem(key, String(ms));
  } catch {
    // The mounted viewer still keeps the choice in React state.
  }
}
