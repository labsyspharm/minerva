import {
  type PointerEvent as ReactPointerEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type WheelEvent,
} from "react";
import minervaTheme from "@/components/shared/minervaTheme.module.css";
import {
  formatMagnification,
  LENS_MAGNIFICATION_MAX,
  LENS_RADIUS_MAX_PX,
  LENS_RADIUS_MIN_PX,
} from "@/lib/waypoints/lensConfig";
import styles from "./ImageViewer.module.css";

// After Minerva 1.x's lens. In compass degrees (0° at noon, clockwise):
// opacity slides over the top from 310° to 50°, resize sits at 120°, and
// magnification slides under the bottom from 230° (1×) to 130° (20×), so both
// tracks grow left to right.
const CAP_PX = 45;
const CAP_GAP_PX = 3;
/** Centred baselines sit digits' ink ~0.09em high (DM Sans); drop it onto the centroid. */
const INK_DY = "0.09em";

type XY = [number, number];
/** Screen angles (y down); `upright` turns the label to read along the rim. */
type Arc = { start: number; sweep: number; upright: number };
const DEG = Math.PI / 180;
/** Compass degrees (0° at noon, clockwise) as a screen angle (0 at 3 o'clock, y down). */
const compass = (deg: number) => (deg - 90) * DEG;
const RESIZE_ANGLE = compass(120);
/** The angle at the centre of a circle of radius `r` that a chord spans. */
const chordAngle = (chord: number, r: number) =>
  2 * Math.asin(Math.min(1, chord / (2 * r)));

// Magnification's 20× end is 10° from the resize cap, which overlaps below
// ~280px, so it stops short there (at 148° on a 100px lens).
function tracks(radius: number): { opacity: Arc; magnify: Arc } {
  const needed = chordAngle(CAP_PX + CAP_GAP_PX, radius);
  const resizeShort = Math.max(0, needed - 10 * DEG);
  return {
    opacity: { start: compass(310), sweep: 100 * DEG, upright: 90 },
    magnify: {
      start: compass(230),
      sweep: -(100 * DEG - resizeShort),
      upright: -90,
    },
  };
}

type Drag = {
  id: number;
  kind: "move" | "resize" | "opacity" | "magnify";
  /** Where it was grabbed: offset (move), past the edge (resize), along the arc (sliders). */
  dx: number;
  dy: number;
};

/** The outside half of a disc centred on the rim at screen angle `t`. */
function rimCap(c: number, r: number, t: number): string {
  const h = CAP_PX / 2;
  const a = chordAngle(h, r);
  const at = (angle: number) =>
    `${c + r * Math.cos(angle)} ${c + r * Math.sin(angle)}`;
  return `M ${at(t - a)} A ${h} ${h} 0 1 1 ${at(t + a)} A ${r} ${r} 0 0 0 ${at(t - a)} Z`;
}

/** 0–1 along an arc for a pointer offset; past either end snaps to the nearer one. */
function arcPosition(arc: Arc, [dx, dy]: XY): number {
  const span = Math.abs(arc.sweep);
  const gap = 2 * Math.PI - span;
  let along = (Math.atan2(dy, dx) - arc.start) * Math.sign(arc.sweep);
  while (along < -gap / 2) along += 2 * Math.PI;
  while (along >= span + gap / 2) along -= 2 * Math.PI;
  return along / span;
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** Logarithmic, so each doubling takes the same drag. */
const magnificationAt = (t: number) => LENS_MAGNIFICATION_MAX ** t;
const magnificationPosition = (m: number) =>
  clamp01(Math.log(m) / Math.log(LENS_MAGNIFICATION_MAX));

export type LensSpinnerHandle = { setLoading: (loading: boolean) => void };

/** Set after each Deck frame; its own state keeps the viewer from re-rendering. */
function LensSpinner(props: { handle?: Ref<LensSpinnerHandle>; at: number }) {
  const [loading, setLoading] = useState(false);
  useImperativeHandle(props.handle, () => ({ setLoading }), []);
  return loading ? (
    <output
      className={styles.lensSpinner}
      style={{ left: props.at, top: props.at }}
      aria-label="Loading the lens"
    >
      <div className={minervaTheme.spinnerMd} aria-hidden="true" />
    </output>
  ) : null;
}

export function LensRing(props: {
  centre: XY;
  radius: number;
  opacity: number;
  onMove: (centre: XY) => void;
  onOpacity: (opacity: number) => void;
  onResize: (radius: number) => void;
  magnification: number;
  onMagnify: (magnification: number) => void;
  /** A resize or magnification drag ended. */
  onRelease: () => void;
  spinner?: Ref<LensSpinnerHandle>;
  onWheel: (event: WheelEvent<HTMLElement>) => void;
}) {
  const { centre, radius } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const half = radius + CAP_PX;
  const arcs = tracks(radius);
  const sliders = {
    opacity: { arc: arcs.opacity, t: props.opacity },
    magnify: {
      arc: arcs.magnify,
      t: magnificationPosition(props.magnification),
    },
  };

  /** Pointer offset from the lens centre. */
  const offset = (event: { clientX: number; clientY: number }): XY | null => {
    const box = rootRef.current?.getBoundingClientRect();
    return box
      ? [event.clientX - box.left - half, event.clientY - box.top - half]
      : null;
  };
  const start = (kind: Drag["kind"]) => (event: ReactPointerEvent<Element>) => {
    const p = event.button === 0 && offset(event);
    if (!p) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Capture only keeps the cursor; the window listeners run the drag.
    }
    let dx = p[0];
    if (kind === "resize") dx = Math.hypot(p[0], p[1]) - radius;
    else if (kind !== "move") {
      dx = arcPosition(sliders[kind].arc, p) - sliders[kind].t;
    }
    drag.current = { id: event.pointerId, kind, dx, dy: p[1] };
  };
  // Window listeners, so a drag continues wherever the pointer goes.
  const dragMove = useRef<(event: PointerEvent) => void>(() => {});
  const dragEnd = useRef<(event?: PointerEvent) => void>(() => {});
  dragEnd.current = (event) => {
    const d = drag.current;
    if (!d || (event && event.pointerId !== d.id)) return;
    drag.current = null;
    if (d.kind === "resize" || d.kind === "magnify") props.onRelease();
  };
  dragMove.current = (event) => {
    const d = drag.current;
    if (!d || event.pointerId !== d.id) return;
    // A release the page never heard (outside the window, trackpad drag lock).
    if (event.pointerType === "mouse" && (event.buttons & 1) === 0) {
      dragEnd.current(event);
      return;
    }
    const p = offset(event);
    if (!p) return;
    if (d.kind === "move") {
      props.onMove([centre[0] + p[0] - d.dx, centre[1] + p[1] - d.dy]);
    } else if (d.kind === "resize") {
      const next = Math.hypot(p[0], p[1]) - d.dx;
      props.onResize(
        Math.min(LENS_RADIUS_MAX_PX, Math.max(LENS_RADIUS_MIN_PX, next)),
      );
    } else {
      const t = clamp01(arcPosition(sliders[d.kind].arc, p) - d.dx);
      if (d.kind === "opacity") props.onOpacity(t);
      else props.onMagnify(magnificationAt(t));
    }
  };
  useEffect(() => {
    const move = (event: PointerEvent) => dragMove.current(event);
    const end = (event: PointerEvent) => dragEnd.current(event);
    const blur = () => dragEnd.current();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", blur);
    };
  }, []);

  // A half-disc's centroid is 4r/3π past its flat edge.
  const inCap = radius + (2 * CAP_PX) / (3 * Math.PI);
  const onCap = (angle: number) => ({
    x: half + inCap * Math.cos(angle),
    y: half + inCap * Math.sin(angle),
  });
  const sliderCap = (
    kind: "opacity" | "magnify",
    label: string,
    title: string,
  ) => {
    const { arc, t } = sliders[kind];
    const angle = arc.start + arc.sweep * t;
    const { x, y } = onCap(angle);
    const tilt = (angle * 180) / Math.PI + arc.upright;
    return (
      <>
        <path
          className={styles.lensCap}
          d={rimCap(half, radius, angle)}
          onPointerDown={start(kind)}
        >
          <title>{title}</title>
        </path>
        <text
          className={styles.lensLabel}
          x={x}
          y={y}
          dy={INK_DY}
          transform={`rotate(${tilt} ${x} ${y})`}
        >
          {label}
        </text>
      </>
    );
  };
  const percent = Math.round(props.opacity * 100);
  const times = formatMagnification(props.magnification);
  const grip = onCap(RESIZE_ANGLE);

  return (
    <div
      ref={rootRef}
      className={styles.lensRing}
      style={{
        left: centre[0] - half,
        top: centre[1] - half,
        width: half * 2,
        height: half * 2,
      }}
      onWheel={props.onWheel}
    >
      <div
        className={styles.lensBody}
        style={{
          left: CAP_PX,
          top: CAP_PX,
          width: radius * 2,
          height: radius * 2,
        }}
        onPointerDown={start("move")}
      />
      <LensSpinner handle={props.spinner} at={half} />
      <svg className={styles.lensRingSvg} width={half * 2} height={half * 2}>
        <title>Lens</title>
        <circle className={styles.lensEdge} cx={half} cy={half} r={radius} />
        <path
          className={`${styles.lensCap} ${styles.lensResizeCap}`}
          d={rimCap(half, radius, RESIZE_ANGLE)}
          onPointerDown={start("resize")}
        >
          <title>Resize lens</title>
        </path>
        {/* Diagonal ↖↘, as the nwse-resize cursor. */}
        <path
          className={styles.lensResizeArrow}
          transform={`translate(${grip.x} ${grip.y}) rotate(45)`}
          d="M -6 0 H 6 M -3 -3 L -6 0 L -3 3 M 3 -3 L 6 0 L 3 3"
        />
        {sliderCap("opacity", `${percent}%`, `Lens opacity ${percent}%`)}
        {sliderCap("magnify", times, `Magnification ${times}`)}
      </svg>
    </div>
  );
}
