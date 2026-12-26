import { afterEach, expect, it, vi } from "vitest";
import type { OmeLoaderEntry } from "./loaderEntries";
import { cacheOmeViewerTiles } from "./omeViewerCache";

vi.mock("@hms-dbmi/viv", () => ({ SIGNAL_ABORTED: "aborted" }));
afterEach(() => {
  vi.unstubAllGlobals();
});

const request = { x: 0, y: 1, selection: { c: 0, z: 0, t: 0 } };
function fixture() {
  const read = vi.fn(async () => ({
    data: new Uint16Array(2),
    width: 2,
    height: 1,
  }));
  function entry(sourceImageId: string) {
    return {
      sourceImageId,
      loader: { data: [{ getTile: read }, { getTile: read }] },
    } as unknown as OmeLoaderEntry;
  }
  return { read, entries: [entry("HE"), entry("IF"), entry("third")] };
}

it("reuses H&E after IF and drops the least recently used source", async () => {
  const { read, entries } = fixture();
  const [he, fluorescence, third] = cacheOmeViewerTiles(entries, 8).map(
    (e) => e.loader.data[0],
  );
  const original = await he.getTile(request);
  expect(await fluorescence.getTile(request)).not.toBe(original);
  expect(await he.getTile(request)).toBe(original);
  expect(read).toHaveBeenCalledTimes(2);
  await third.getTile(request);
  expect(await he.getTile(request)).toBe(original);
  await fluorescence.getTile(request);
  expect(read).toHaveBeenCalledTimes(4);
  // Reopening a document and reading through export loaders bypass old tiles.
  await cacheOmeViewerTiles(entries, 8)[0].loader.data[0].getTile(request);
  await entries[0].loader.data[0].getTile(request);
  expect(read).toHaveBeenCalledTimes(6);
});

it("separates pyramid levels, coordinates and all selection axes", async () => {
  const { read, entries } = fixture();
  const [a, b] = cacheOmeViewerTiles(entries, 64)[0].loader.data;
  await a.getTile(request);
  await b.getTile(request);
  await a.getTile({ ...request, x: 1 });
  await a.getTile({ ...request, y: 0 });
  for (const axis of ["t", "z", "c"]) {
    await a.getTile({
      ...request,
      selection: { ...request.selection, [axis]: 1 },
    });
  }
  await a.getTile(request);
  expect(read).toHaveBeenCalledTimes(7);
});

it("evicts by backing buffer bytes and skips oversized tiles", async () => {
  const { read, entries } = fixture();
  const a = cacheOmeViewerTiles(entries, 8)[0].loader.data[0];
  for (const x of [0, 1, 0, 2, 0, 1]) await a.getTile({ ...request, x });
  expect(read).toHaveBeenCalledTimes(4);
  read.mockResolvedValueOnce({
    data: new Uint16Array(32).subarray(0, 2),
    width: 2,
    height: 1,
  });
  await a.getTile({ ...request, x: 3 });
  await a.getTile({ ...request, x: 3 });
  expect(read).toHaveBeenCalledTimes(6);
});

it("does not share failed or cancelled requests", async () => {
  const { read, entries } = fixture();
  const a = cacheOmeViewerTiles(entries, 8)[0].loader.data[0];
  read.mockRejectedValueOnce(new Error("retry"));
  await expect(a.getTile(request)).rejects.toThrow("retry");
  const controller = new AbortController();
  const args = { ...request, signal: controller.signal };
  const pending = a.getTile(args);
  controller.abort();
  await expect(pending).rejects.toBe("aborted");
  await a.getTile(request);
  await expect(a.getTile(args)).rejects.toBe("aborted");
  expect(read).toHaveBeenCalledTimes(3);
});

it("bypasses caching on memory-constrained devices", () => {
  const { entries } = fixture();
  vi.stubGlobal("navigator", { deviceMemory: 4, userAgent: "" });
  expect(cacheOmeViewerTiles(entries)).toBe(entries);
  vi.stubGlobal("navigator", {
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
  });
  expect(cacheOmeViewerTiles(entries)).toBe(entries);
});
