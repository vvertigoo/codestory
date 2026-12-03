// Cubic Bézier geometry for arrow labels.

export type Pt = readonly [number, number];
export type Bezier = readonly [Pt, Pt, Pt, Pt];
export type Box = { x0: number; y0: number; x1: number; y1: number };

const coord = (b: Bezier, t: number, k: 0 | 1) => {
  const u = 1 - t;
  return u * u * u * b[0][k] + 3 * u * u * t * b[1][k] + 3 * u * t * t * b[2][k] + t * t * t * b[3][k];
};

export const bezAt = (b: Bezier, t: number): Pt => [coord(b, t, 0), coord(b, t, 1)];

/** Samples per half of the curve. */
const STEPS = 32;

/**
 * Offers the points of the curve that lie inside `box` to `take`, nearest the curve's middle (by parameter) first,
 * until `take` accepts one. Returns false when no point of the curve is inside the box.
 */
export function visibleSpots(b: Bezier, box: Box, take: (x: number, y: number) => boolean): boolean {
  // The curve stays inside the hull of its control points.
  if (Math.max(b[0][0], b[1][0], b[2][0], b[3][0]) < box.x0 || Math.min(b[0][0], b[1][0], b[2][0], b[3][0]) > box.x1) return false;
  if (Math.max(b[0][1], b[1][1], b[2][1], b[3][1]) < box.y0 || Math.min(b[0][1], b[1][1], b[2][1], b[3][1]) > box.y1) return false;
  const inside = (t: number) => {
    const x = coord(b, t, 0);
    if (x < box.x0 || x > box.x1) return false;
    const y = coord(b, t, 1);
    return y >= box.y0 && y <= box.y1;
  };
  const mid = inside(0.5);
  if (mid && take(coord(b, 0.5, 0), coord(b, 0.5, 1))) return true;
  let any = mid;
  // Whether the previous sample toward the start and toward the end was inside.
  let wasBack = mid, wasFwd = mid;
  const step = 0.5 / STEPS;
  for (let i = 1; i <= STEPS; i++) {
    for (let dir = -1; dir <= 1; dir += 2) {
      let hit = 0.5 + dir * i * step;
      const now = inside(hit);
      const was = dir < 0 ? wasBack : wasFwd;
      if (dir < 0) wasBack = now; else wasFwd = now;
      if (!now) continue;
      if (!was) {
        // The curve entered the box since the previous sample: close in on the edge it crossed.
        let miss = hit - dir * step;
        for (let k = 0; k < 10; k++) {
          const t = (hit + miss) / 2;
          if (inside(t)) hit = t; else miss = t;
        }
      }
      any = true;
      if (take(coord(b, hit, 0), coord(b, hit, 1))) return true;
    }
  }
  return any;
}
