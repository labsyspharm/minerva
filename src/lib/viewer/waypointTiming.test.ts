import { afterEach, expect, it, vi } from "vitest";
import {
  readWaypointTiming,
  saveWaypointTiming,
  WAYPOINT_TIMINGS,
} from "./waypointTiming";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("uses fast by default and instant for reduced motion", () => {
  vi.stubGlobal("localStorage", { getItem: () => "invalid" });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  expect(readWaypointTiming()).toBe(500);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  expect(readWaypointTiming()).toBe(0);
});

it("remembers all presets, including zero and the original duration", () => {
  const storage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
  });
  expect(readWaypointTiming()).toBe(500);
  for (const [ms] of WAYPOINT_TIMINGS) {
    saveWaypointTiming(ms);
    expect(readWaypointTiming()).toBe(ms);
  }
});

it("tolerates blocked storage", () => {
  const deny = () => {
    throw new Error("blocked");
  };
  vi.stubGlobal("localStorage", { getItem: deny, setItem: deny });
  expect(() => saveWaypointTiming(0)).not.toThrow();
  expect(readWaypointTiming()).toBe(500);
});
