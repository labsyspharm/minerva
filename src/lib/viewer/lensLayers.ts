import type { Deck, Layer, LayerManager } from "@deck.gl/core";
import { MaskExtension } from "@deck.gl/extensions";
import { SolidPolygonLayer } from "@deck.gl/layers";
import { Matrix4 } from "@math.gl/core";
import { makeCircle } from "@/lib/shapes/brushStroke";

// The lens group's image layers draw over the base, clipped by a mask circle.
// The ring and its caps are DOM (LensRing).

export const LENS_LAYER_ID_PREFIX = "lens:";
const LENS_MASK_LAYER_ID = `${LENS_LAYER_ID_PREFIX}mask`;
const LENS_MASK = new MaskExtension();

/** Smooth at the largest lens (600px). */
const CIRCLE_SEGMENTS = 128;

type XY = [number, number];

/** Deck keeps its layer manager protected; the lens needs it within a frame. */
const layerManagerOf = (deck: Deck) =>
  (deck as unknown as { layerManager: LayerManager | null }).layerManager;

function isLensLayer(layer: Layer): boolean {
  const root = (layer as Layer & { root?: Layer }).root ?? layer;
  return root.id.startsWith(LENS_LAYER_ID_PREFIX);
}

/**
 * Draw one frame without the lens, for a canvas read (waypoint thumbnails).
 * Call `deck.redraw(reason)` afterwards to put it back.
 */
export function drawDeckWithoutLens(deck: Deck): void {
  const layers = layerManagerOf(deck)?.getLayers();
  if (!layers) return;
  deck._drawLayers("thumbnail-without-lens", {
    layers: layers.filter((layer) => !isLensLayer(layer)),
  });
}

/**
 * Apply layers now, without a React render. The clip circle is in world
 * coordinates, and @deck.gl/react can draw the new camera before Deck's next
 * frame would apply queued layers.
 */
export function setDeckLayersNow(deck: Deck, layers: unknown[]): void {
  const manager = layerManagerOf(deck);
  manager?.setProps({ layers });
  manager?.updateLayers();
}

type TileBox = { left: number; top: number; right: number; bottom: number };
type TilesetLayer = Layer & {
  state: {
    tileset?: {
      selectedTiles?: { isLoaded: boolean; bbox: TileBox | object }[] | null;
    };
  };
};

/**
 * Whether a tile under the circle is still loading. The lens layers fetch for
 * the whole view, so the circle's box is taken into each tile layer's own
 * coordinates (image placement and magnification) and checked against its tiles.
 */
export function lensTilesLoading(deck: Deck): boolean {
  const layers = layerManagerOf(deck)?.getLayers() ?? [];
  const circle = (
    layers.find((layer) => layer.id === LENS_MASK_LAYER_ID)?.props.data as
      | { polygon: XY[] }[]
      | undefined
  )?.[0]?.polygon;
  if (!circle) return false;
  const xs = circle.map((p) => p[0]);
  const ys = circle.map((p) => p[1]);
  const corners: XY[] = [
    [Math.min(...xs), Math.min(...ys)],
    [Math.max(...xs), Math.min(...ys)],
    [Math.min(...xs), Math.max(...ys)],
    [Math.max(...xs), Math.max(...ys)],
  ];
  return layers.some((layer) => {
    const tiles = (layer as TilesetLayer).state?.tileset?.selectedTiles;
    if (!tiles || !layer.props.visible || !isLensLayer(layer)) return false;
    const own = layer.props.modelMatrix as number[] | null | undefined;
    const toLayer = own ? new Matrix4(own).invert() : null;
    const local = corners.map((c) =>
      toLayer ? toLayer.transformAsPoint([c[0], c[1], 0]) : c,
    );
    const lx = local.map((p) => p[0]);
    const ly = local.map((p) => p[1]);
    const [x0, x1, y0, y1] = [
      Math.min(...lx),
      Math.max(...lx),
      Math.min(...ly),
      Math.max(...ly),
    ];
    return tiles.some((tile) => {
      if (tile.isLoaded || !("left" in tile.bbox)) return false;
      const b = tile.bbox;
      return b.left < x1 && b.right > x0 && b.top < y1 && b.bottom > y0;
    });
  });
}

/**
 * Clip the lens group's image layers to the circle. Hidden, they stay mounted
 * so their tiles keep loading. Magnification scales about the world point under
 * the lens centre; Viv reads the scale and fetches finer tiles.
 */
export function clipLensImageLayers(
  layers: Layer[],
  visible: boolean,
  magnify?: { centre: XY; factor: number },
): Layer[] {
  const zoom =
    magnify && magnify.factor !== 1
      ? new Matrix4()
          .translate([magnify.centre[0], magnify.centre[1], 0])
          .scale([magnify.factor, magnify.factor, 1])
          .translate([-magnify.centre[0], -magnify.centre[1], 0])
      : null;
  return layers.map((layer) => {
    const own = layer.props.modelMatrix as Matrix4 | null | undefined;
    return layer.clone({
      // Keep Viv's own extensions (its colour palette).
      extensions: [...(layer.props.extensions ?? []), LENS_MASK],
      maskId: LENS_MASK_LAYER_ID,
      visible,
      ...(zoom
        ? { modelMatrix: own ? zoom.clone().multiplyRight(own) : zoom }
        : {}),
    } as Parameters<typeof layer.clone>[0]);
  });
}

/**
 * The mask circle, in world coordinates: a mask's texture is sized from its
 * layer's bounds, so a pixel-radius point cannot mask. At full opacity a black
 * disc goes under the lens images so the base group does not show through.
 */
export function createLensOverlayLayers(opts: {
  center: XY;
  radiusWorld: number;
  backing: boolean;
}): Layer[] {
  const data = [
    {
      polygon: makeCircle(
        opts.center[0],
        opts.center[1],
        opts.radiusWorld,
        CIRCLE_SEGMENTS,
      ),
    },
  ];
  const getPolygon = (d: { polygon: XY[] }) => d.polygon;
  const mask = new SolidPolygonLayer({
    id: LENS_MASK_LAYER_ID,
    operation: "mask",
    data,
    getPolygon,
    pickable: false,
  });
  if (!opts.backing) return [mask];
  return [
    new SolidPolygonLayer({
      id: `${LENS_LAYER_ID_PREFIX}backing`,
      data,
      getPolygon,
      getFillColor: [0, 0, 0, 255],
      pickable: false,
    }),
    mask,
  ];
}
