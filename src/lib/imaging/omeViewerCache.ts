import { SIGNAL_ABORTED } from "@hms-dbmi/viv";
import { isMobileDevice } from "@/lib/viewer/isMobileDevice";
import type { OmeLoaderEntry } from "./loaderEntries";
import type { HasTile, LoaderPlane } from "./loaderTypes";

type Source = { bytes: number; tiles: Map<string, HasTile> };

function sourceBudget() {
  const memory = (globalThis.navigator as { deviceMemory?: number } | undefined)
    ?.deviceMemory;
  return isMobileDevice() || (memory != null && memory <= 4)
    ? 0
    : 32 * 1024 * 1024;
}

/**
 * Deck drops a source layer when its last channel is hidden. Keep decoded
 * pixels for the last two OME sources across that gap. Only the viewer reads
 * these wrappers. No hidden layers, extra GPU textures or speculative reads.
 */
export function cacheOmeViewerTiles(
  entries: OmeLoaderEntry[],
  budget = sourceBudget(),
): OmeLoaderEntry[] {
  if (budget <= 0) return entries;
  const recent = new Map<OmeLoaderEntry, Source>();

  function wrap(entry: OmeLoaderEntry, plane: LoaderPlane, level: number) {
    const getTile: LoaderPlane["getTile"] = async (args) => {
      const {
        x,
        y,
        selection: { t, z, c },
        signal,
      } = args;
      if (signal?.aborted) throw SIGNAL_ABORTED;
      const source = recent.get(entry) ?? {
        bytes: 0,
        tiles: new Map<string, HasTile>(),
      };
      recent.delete(entry);
      recent.set(entry, source);
      if (recent.size > 2) recent.delete(recent.keys().next().value);

      const key = [level, x, y, t, z, c].join("/");
      const { tiles } = source;
      const hit = tiles.get(key);
      if (hit) {
        tiles.delete(key);
        tiles.set(key, hit);
        return hit;
      }

      // Requests have independent abort signals. Cache completed reads only.
      const tile = await plane.getTile(args);
      if (signal?.aborted) throw SIGNAL_ABORTED;
      const bytes = tile.data.buffer.byteLength;
      if (
        !bytes ||
        bytes > budget ||
        recent.get(entry) !== source ||
        tiles.has(key)
      ) {
        return tile;
      }
      while (source.bytes + bytes > budget) {
        const [oldest, evicted] = tiles.entries().next().value;
        source.bytes -= evicted.data.buffer.byteLength;
        tiles.delete(oldest);
      }
      tiles.set(key, tile);
      source.bytes += bytes;
      return tile;
    };
    // Viv planes have prototype methods and getters. Keep them intact.
    return Object.create(plane, { getTile: { value: getTile } }) as LoaderPlane;
  }

  return entries.map((entry) => ({
    ...entry,
    loader: {
      ...entry.loader,
      data: entry.loader.data.map((plane, i) => wrap(entry, plane, i)),
    },
  }));
}
