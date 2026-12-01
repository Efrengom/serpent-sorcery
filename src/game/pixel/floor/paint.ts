/** Drawing helpers for the pixel floor: its scale, lines, circles, noise and the flagstone grid. */

import { PIXEL_ART } from '../../config';
import { hash2 } from '../../hash';
import { bayer } from '../bake';

export const P = PIXEL_ART.worldPerPixel;
export const CHUNK = PIXEL_ART.chunk;
/** Flagstone size in art pixels. */
export const T = 16;

/** Sets one art pixel of the chunk being painted (grout: a crack moss can grow in). */
export type Plot = (x: number, y: number, hex: string, grout?: boolean) => void;

/** 0..1 lighting across a dome (dx, dy from its middle in radii): brightest a little up-left of the crown, dithered. */
export function dome(dx: number, dy: number, X: number, Y: number): number {
  return 0.55 - 0.32 * (dx + dy) - 0.35 * (dx * dx + dy * dy) + (bayer(X, Y) - 0.5) * 0.18;
}

/** Smooth value noise in [0, 1) on a `cell`-pixel lattice. */
export function valueNoise(X: number, Y: number, cell: number, salt: number): number {
  const gx = X / cell;
  const gy = Y / cell;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  let fx = gx - ix;
  let fy = gy - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, salt);
  const b = hash2(ix + 1, iy, salt);
  const c = hash2(ix, iy + 1, salt);
  const d = hash2(ix + 1, iy + 1, salt);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** The nearest and second-nearest cell centres of a cell pattern: their distances (art pixels), and the nearest one's cell and centre. Reused. */
export const cellHit = { f1: 0, f2: 0, col: 0, row: 0, cx: 0, cy: 0, cx2: 0, cy2: 0 };

/**
 * Cells round a lattice of centres `w` apart across and `h` down (art pixels), every other row
 * shifted half a cell if `stagger`, each centre moved by up to `jitter` of a cell: with no jitter
 * and staggered rows `w` × `w`·0.866 apart they are hexagons (basalt columns), jittered they are
 * irregular plates (lava crust). The answer is in `cellHit` (with the second-nearest centre, which
 * way the nearest seam lies); a seam lies where f2 − f1 is small.
 */
export function cells(X: number, Y: number, w: number, h: number, stagger: boolean, jitter: number, salt: number): typeof cellHit {
  const row0 = Math.floor(Y / h);
  let f1 = Infinity;
  let f2 = Infinity;
  for (let row = row0 - 1; row <= row0 + 1; row++) {
    const off = stagger && row & 1 ? w / 2 : 0;
    const col0 = Math.floor((X - off) / w);
    for (let col = col0 - 1; col <= col0 + 1; col++) {
      const cx = (col + 0.5) * w + off + (hash2(col, row, salt) - 0.5) * jitter * w;
      const cy = (row + 0.5) * h + (hash2(col, row, salt + 1) - 0.5) * jitter * h;
      const d = Math.hypot(X + 0.5 - cx, Y + 0.5 - cy);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        cellHit.cx2 = cellHit.cx;
        cellHit.cy2 = cellHit.cy;
        cellHit.col = col;
        cellHit.row = row;
        cellHit.cx = cx;
        cellHit.cy = cy;
      } else if (d < f2) {
        f2 = d;
        cellHit.cx2 = cx;
        cellHit.cy2 = cy;
      }
    }
  }
  cellHit.f1 = f1;
  cellHit.f2 = f2;
  return cellHit;
}

export function tileAt(X: number, Y: number): { col: number; row: number; dx: number; dy: number } {
  const row = Math.floor(Y / T);
  const off = (row & 1) * (T / 2);
  const col = Math.floor((X - off) / T);
  return { col, row, dx: X - off - col * T, dy: Y - row * T };
}

export function line(x0: number, y0: number, x1: number, y1: number, plot: (x: number, y: number) => void): void {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    plot(x0, y0);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

export function circle(cx: number, cy: number, r: number, plot: (x: number, y: number) => void): void {
  let x = r;
  let y = 0;
  let err = 1 - r;
  while (x >= y) {
    for (const [px, py] of [
      [x, y],
      [y, x],
      [-y, x],
      [-x, y],
      [-x, -y],
      [-y, -x],
      [y, -x],
      [x, -y],
    ]) {
      plot(cx + px, cy + py);
    }
    y++;
    if (err < 0) err += 2 * y + 1;
    else {
      x--;
      err += 2 * (y - x) + 1;
    }
  }
}
