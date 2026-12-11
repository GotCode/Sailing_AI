/**
 * Offline chart view (Sailing → Route Map, v3.1.4): zoom and North Up / Course Up.
 *
 * The chart is projected north-up into a square of `size` pixels. The view then:
 *  - zooms by `zoom` around `focus` (the selected waypoint when zoomed in, else the middle);
 *  - turns by the course for Course Up, so the direction of travel points up the screen.
 * Markers and labels are drawn at the transformed positions, so they keep their size and stay
 * upright; only the positions move.
 */
export interface ChartPoint {
  x: number;
  y: number;
}

export interface ChartViewOptions {
  size: number;
  zoom: number;
  /** The chart point kept in the middle of the view */
  focus: ChartPoint;
  /** Course up: the course (degrees true) that points up the screen; null for north up */
  courseUp: number | null;
}

/** Screen point for a north-up chart point */
export function chartTransform({ size, zoom, focus, courseUp }: ChartViewOptions): (p: ChartPoint) => ChartPoint {
  const c = size / 2;
  const t = ((courseUp ?? 0) * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  return (p) => {
    const dx = (p.x - focus.x) * zoom;
    const dy = (p.y - focus.y) * zoom;
    // Turn the chart anticlockwise by the course (screen y points down)
    return { x: c + dx * cos + dy * sin, y: c - dx * sin + dy * cos };
  };
}

/** The screen direction (degrees clockwise from up) of a true bearing */
export function screenBearing(trueBearing: number, courseUp: number | null): number {
  return (((trueBearing - (courseUp ?? 0)) % 360) + 360) % 360;
}

export const ZOOM_STEPS = [1, 1.5, 2.25, 3.4, 5, 7.6];

/** The next zoom step in or out */
export function nextZoom(zoom: number, direction: 'in' | 'out'): number {
  if (direction === 'in') return ZOOM_STEPS.find((z) => z > zoom + 1e-6) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  return [...ZOOM_STEPS].reverse().find((z) => z < zoom - 1e-6) ?? ZOOM_STEPS[0];
}

/** "comfort" → "Comfort" (the sailing mode in the title line) */
export function sailingModeLabel(mode?: string): string {
  if (!mode) return '';
  const m = mode.trim().toLowerCase();
  return m ? m.charAt(0).toUpperCase() + m.slice(1) : '';
}
