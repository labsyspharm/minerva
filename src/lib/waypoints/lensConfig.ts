import type { WaypointLens } from "@/lib/stores/documentSchema";

/** Minerva 1.x's default `Rad`; it resized from 60 to 600 px. */
export const LENS_DEFAULT_RADIUS_PX = 100;
/** Smallest radius at which the ring's caps clear each other. */
export const LENS_RADIUS_MIN_PX = 65;
export const LENS_RADIUS_MAX_PX = 600;
export const LENS_MAGNIFICATION_MAX = 20;

/** Tenths below 10×, whole numbers above, so the label fits its cap. */
export const formatMagnification = (m: number) =>
  `${m < 9.95 ? Math.round(m * 10) / 10 : Math.round(m)}×`;

/** As stories keep it: whole pixels, magnification to hundredths and left out at 1×. */
export function patchLens(
  lens: WaypointLens,
  patch: Partial<WaypointLens>,
): WaypointLens {
  const {
    groupId = lens.groupId,
    radius = lens.radius,
    magnification = lens.magnification ?? 1,
  } = patch;
  const times = Math.round(magnification * 100) / 100;
  return {
    groupId,
    radius: Math.round(radius),
    ...(times > 1 ? { magnification: times } : {}),
  };
}

/** Minerva 1.x's `"Lensing": {"Group": <name>, "Rad": <px>}`. */
export function lensFromMinerva(
  lensing: unknown,
  toGroupId: (group: string) => string = (group) => group,
): WaypointLens | undefined {
  if (lensing === null || typeof lensing !== "object") return undefined;
  const { Group, Rad } = lensing as { Group?: unknown; Rad?: unknown };
  if (typeof Group !== "string" || Group === "") return undefined;
  const radius = Number(Rad);
  return {
    groupId: toGroupId(Group),
    radius:
      Number.isFinite(radius) && radius > 0
        ? Math.round(radius)
        : LENS_DEFAULT_RADIUS_PX,
  };
}
