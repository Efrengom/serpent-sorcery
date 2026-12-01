/** The stonework: walls, pillars and every other solid, rim-lit from the top left like the sprites. */

import { hash2 } from '../../hash';
import type { Solid, SolidName } from '../../maps/types';
import { TAU } from '../../math';
import { bayer } from '../bake';
import { cells, dome, P, valueNoise } from './paint';
import { BONE, FALLEN_STALK, GLACIER, GLOW, ICE, LAVA, SHRUB, SNOW, STONE_LOOKS, WATER, type FloorPalette } from './palette';

/**
 * How tall each kind of solid stands, in art pixels. Seen from a little south of overhead, a
 * solid shows its top lifted by its height and, below that, its south face, both inside its
 * footprint, so nothing it stands beside is ever hidden and what you see is what you hit.
 */
const HEIGHT: Partial<Record<SolidName, number>> = {
  wall: 10,
  ruin: 5,
  pillar: 9,
  column: 10,
  statue: 12,
  colossus: 7,
  obelisk: 14,
  fountain: 4,
  rubble: 4,
  basalt: 9,
  spire: 18,
  ridge: 6,
  anvil: 6,
  stalk: 9,
  heartroot: 16,
  root: 4,
  cap: 7,
  icePillar: 13,
  sarcophagus: 6,
  furnace: 9,
  falls: 14,
  glacier: 16,
};

/** A solid's height in art pixels: broken pillars stand at different heights, a fallen stalk lies low. */
export function solidHeight(s: Solid): number {
  if (s.name === 'pillar' && s.shape === 'circle') return 5 + Math.floor(hash2(Math.round(s.x), Math.round(s.y), 41) * 5);
  if (s.name === 'stalk' && s.shape === 'capsule') return 5;
  // A root stands as tall as it is thick: highest where it leaves the trunk, sinking into the floor at its tip.
  if (s.name === 'root' && s.shape !== 'rect') return Math.max(2, Math.min(7, Math.round((s.r / P) * 0.38)));
  return HEIGHT[s.name] ?? 6;
}

/** A solid's colours: dark, mid, light and rim-lit. */
export function lookOf(C: FloorPalette, s: Solid): readonly [string, string, string, string] {
  if (s.name === 'stalk' && s.shape === 'capsule') return FALLEN_STALK;
  const look = STONE_LOOKS[s.name];
  if (look) return look;
  return s.name === 'statue' || s.name === 'colossus' || s.name === 'obelisk' ? [C.carve0, C.carve1, C.carve2, C.carveHi] : [C.wall0, C.wall1, C.wall2, C.wallHi];
}

/**
 * A pixel of a solid's top: the footprint lifted by its height, so its pattern is the footprint's
 * at (X, Y + h) (`dl`, `nxl`, `nyl` measured there), lit along the footprint's own north and west
 * rim (`d`, `nx`, `ny`) where the lifted top is cut off, and catching the light along its lip, where
 * it drops away to the south face. A ruined wall's top is broken along its edges.
 */
export function topPixel(C: FloorPalette, s: Solid, X: number, Y: number, h: number, d: number, nx: number, ny: number, dl: number, nxl: number, nyl: number): string {
  // The Fallen Giant's bulb draws its own edge: half of it is the soil it was torn out of.
  if (isBulb(s)) return stonePixel(C, s, X, Y + h, dl, nxl, nyl);
  const [c0, c1, , hi] = lookOf(C, s);
  if (d > -1.2 && nx + ny < -0.3 && ny < 0.3) return hi;
  if (s.name === 'ruin' && dl > -3.5 && hash2(X >> 1, (Y + h) >> 1, 61) < 0.42) return bayer(X, Y) < 0.5 ? c0 : c1;
  if (dl > -1.2 && nyl > 0.5) return hi;
  return stonePixel(C, s, X, Y + h, dl, nxl, nyl);
}

/** The crack running across the Colossus's face, from brow to chin, in units of the head's radius. */
const FACE_CRACK: [number, number][] = [
  [0.62, -0.55],
  [0.4, -0.3],
  [0.48, -0.08],
  [0.28, 0.12],
  [0.34, 0.36],
  [0.12, 0.62],
  [0.16, 0.8],
];

/** Distance from (x, y) to a polyline. */
function toPolyline(pts: [number, number][], x: number, y: number): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const ex = bx - ax;
    const ey = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
    best = Math.min(best, Math.hypot(x - ax - t * ex, y - ay - t * ey));
  }
  return best;
}

/**
 * The Fallen Colossus, carved, lying face down so it shows its back. Each piece is drawn as what
 * it is: the legs (an ankle broken off at the plinth, the calf, the crease behind the knee, the
 * tunic's hem over the thigh), the torso (spine, shoulder blades, a studded belt, the tunic's
 * folds over the hips, and the broken neck), the shoulders, the arms (elbow, wrist, a hand of
 * fingers), the plinth (two sandalled feet still standing on it, broken at the ankles) and the
 * head that rolled away, face up (curled hair, a laurel, brows, blank almond eyes, a nose that
 * casts its shadow, lips, and a crack). Every part is rounded and lit from the top left, and the
 * whole of it is weathered, cracked right across and patched with lichen.
 */
function colossusPixel(s: Solid, X: number, Y: number, d: number, [c0, c1, c2, hi]: readonly [string, string, string, string]): string {
  const ramp = [c0, c1, c2, hi];
  // A few long cracks running right across the statue, whichever piece they cross.
  if (Math.abs(valueNoise(X, Y, 44, 75) - 0.5) < 0.009 && valueNoise(X, Y, 70, 73) > 0.58) return c0;
  const weather = (tone: number) => {
    if (hash2(X, Y, 77) < 0.035) return c0;
    const lichen = valueNoise(X, Y, 9, 79);
    if (lichen > 0.72 && bayer(X, Y) < (lichen - 0.72) * 3) return tone >= 2 ? '#4a6a4a' : '#2f4a3c';
    return ramp[Math.max(0, Math.min(3, tone))];
  };
  const lit = (dx: number, dy: number) => {
    const k = dome(dx, dy, X, Y);
    return k > 0.62 ? 3 : k > 0.3 ? 2 : k > 0.02 ? 1 : 0;
  };
  // A clean break through the stone: paler and rough where it's fresh, ringed dark.
  const broken = (r: number) => (r > 0.82 ? c0 : hash2(X, Y, 76) < 0.3 ? c1 : hash2(X >> 1, Y >> 1, 74) < 0.5 ? hi : c2);

  if (s.shape === 'rect') {
    // The plinth, a carved border round its top, and the two feet standing on it, toes east.
    const W = (s.x1 - s.x0) / P;
    const H = (s.y1 - s.y0) / P;
    for (const fy of [s.y0 / P + H * 0.32, s.y0 / P + H * 0.68]) {
      const heel = s.x0 / P + W * 0.12;
      const len = W * 0.72;
      const u = (X + 0.5 - heel) / len;
      const v = Y + 0.5 - fy;
      if (u < -0.02 || u > 1.02) continue;
      const half = 7 + 3.5 * Math.sin(Math.min(1, u / 0.75) * Math.PI * 0.5) - (u > 0.9 ? (u - 0.9) * 40 : 0);
      if (Math.abs(v) > half) continue;
      // The ankle, broken off where the rest of the statue fell.
      const ar = Math.hypot(X + 0.5 - (heel + 11), v) / 8;
      if (ar < 1) return broken(ar);
      // Five toes, grooved apart, and the sandal's straps across the instep.
      if (u > 0.82 && Math.abs(((((v + half) / (2 * half)) * 5) % 1) - 0.5) > 0.42) return c0;
      if (Math.abs(u - 0.42) < 0.03 || Math.abs(u - 0.62) < 0.03) return c0;
      if (Math.abs(u - 0.45) < 0.03 || Math.abs(u - 0.65) < 0.03) return c2;
      return weather(lit(u * 2 - 1, v / half));
    }
    if (Math.abs(d + 3) < 0.6) return c1;
    if (Math.abs(d + 5) < 0.6) return (X + Y) % 4 === 0 ? c2 : c0;
    return weather(-d < 3 ? 2 : 1);
  }

  if (s.shape === 'circle') {
    // The head, face up.
    const R = s.r / P;
    const dx = (X + 0.5 - s.x / P) / R;
    const dy = (Y + 0.5 - s.y / P) / R;
    const r = Math.hypot(dx, dy);
    if (toPolyline(FACE_CRACK, dx, dy) < 0.024) return c0;
    if (r > 0.8) {
      // Curled hair: a round curl in every 4×4 cell, lit on its upper left.
      const cx = X & 3;
      const cy = Y & 3;
      const curl = cx < 2 && cy < 2 ? 1 : cx >= 2 && cy >= 2 ? -1 : 0;
      return weather(lit(dx, dy) + curl);
    }
    if (r > 0.73) {
      // A laurel round the brow: leaves catching the light in turn.
      if (dy < 0.15) return Math.floor((Math.atan2(dy, dx) + Math.PI) * 9) % 2 === 0 ? hi : c1;
      return weather(lit(dx, dy) - 1);
    }
    for (const side of [-1, 1]) {
      const ex = dx - side * 0.27;
      // A brow over each eye, lit along its top.
      if (Math.abs(ex) < 0.17) {
        const brow = dy - (-0.25 + 0.9 * ex * ex);
        if (Math.abs(brow) < 0.03) return c0;
        if (brow < -0.03 && brow > -0.07) return hi;
      }
      // Blank almond eyes, shadowed under the lid, the lower lid catching the light.
      const e = (ex / 0.14) ** 2 + ((dy + 0.07) / 0.055) ** 2;
      if (e < 1) return dy < -0.085 ? c0 : c1;
      if (e < 1.6 && dy > -0.05) return hi;
    }
    // The nose: lit down its left, its shadow cast to the right, two nostrils.
    if (dy > -0.13 && dy < 0.22) {
      const hw = 0.04 + (dy + 0.13) * 0.16;
      if (dx > -hw && dx < hw) return dx < -hw * 0.2 ? hi : c2;
      if (dx >= hw && dx < hw + 0.05) return c0;
    }
    if (dy > 0.19 && dy < 0.24 && (Math.abs(dx - 0.05) < 0.025 || Math.abs(dx + 0.05) < 0.025)) return c0;
    // Lips: the line between them, the lower one full and lit, and the shadow under it.
    if (Math.abs(dx) < 0.18 && Math.abs(dy - (0.34 + 0.6 * dx * dx)) < 0.024) return c0;
    if (Math.abs(dx) < 0.13 && dy > 0.37 && dy < 0.42) return hi;
    if (Math.abs(dx) < 0.1 && dy > 0.44 && dy < 0.48) return c1;
    return weather(lit(dx, dy));
  }

  if (s.shape !== 'capsule') return weather(2);
  const ex = s.bx - s.ax;
  const ey = s.by - s.ay;
  const len = Math.hypot(ex, ey) || 1;
  const ux = ex / len;
  const uy = ey / len;
  const px = (X + 0.5) * P - s.ax;
  const py = (Y + 0.5) * P - s.ay;
  const along = (px * ux + py * uy) / P;
  const across = (-px * uy + py * ux) / P;
  const R = s.r / P;
  const L = len / P;
  // Rounded like a limb: the offset from its axis, lit from the top left.
  const t = Math.max(0, Math.min(L, along));
  const ox = (X + 0.5 - (s.ax / P + ux * t)) / R;
  const oy = (Y + 0.5 - (s.ay / P + uy * t)) / R;
  let tone = lit(ox, oy);
  const lengthwise = Math.abs(ex) > Math.abs(ey);

  if (R > 40) {
    // The torso, hips west, shoulders east.
    // The neck, broken off beyond the shoulders.
    const nr = Math.hypot(along - (L + R * 0.5), across) / (R * 0.42);
    if (nr < 1) return broken(nr);
    // The tunic over the hips: cloth, a shade darker than the stone body, hanging in folds lengthwise from the belt.
    if (along < 0) {
      const fold = (((across + 60) % 6) + 6) % 6;
      if (fold < 1) return c0;
      if (fold < 2) return weather(Math.min(3, tone));
      return weather(tone - 1);
    }
    // A broad belt, edged, with a stud every few pixels.
    if (along < 10) {
      if (along < 1.2 || along > 8.8) return c0;
      const stud = Math.abs(((across + 70) % 7) - 3.5) < 1 && along > 3.5 && along < 6.5;
      return stud ? hi : along < 2.5 ? hi : c2;
    }
    // The spine: a groove down the middle of the back, its lower lip lit.
    if (along < L + R * 0.15) {
      if (Math.abs(across) < 0.8) return c0;
      if (across >= 0.8 && across < 1.8) tone = Math.min(3, tone + 1);
    }
    // The shoulder blades.
    for (const side of [-1, 1]) {
      const bx = (along - L * 0.74) / (R * 0.32);
      const by = (across - side * R * 0.42) / (R * 0.26);
      const e = bx * bx + by * by;
      if (e < 1) tone = lit(ox + bx * 0.35, oy + by * 0.35);
      else if (e < 1.3 && bx + by > 0) return c0;
    }
    return weather(tone);
  }

  if (!lengthwise) {
    // The shoulders: a rounded cap at either end of the back.
    return weather(tone);
  }

  if (R > 21) {
    // A leg, ankle west (broken off at the plinth), hip east.
    if (along < 0) {
      const ar = Math.hypot(along, across) / (R * 0.78);
      if (ar < 1) return broken(ar);
    }
    // The calf, swelling and catching more light towards its middle (dithered out at its edge).
    const calf = 1 - (((along - L * 0.26) / (L * 0.19)) ** 2 + ((across + R * 0.2) / (R * 0.62)) ** 2);
    if (calf > 0 && bayer(X, Y) < calf * 1.6) tone = Math.min(3, tone + 1);
    // The crease behind the knee, and the lit lip below it.
    const knee = along - L * 0.5 - across * across * 0.004;
    if (Math.abs(knee) < 0.8) return c0;
    if (knee > 0.8 && knee < 2) tone = Math.min(3, tone + 1);
    // The tunic's hem across the thigh, and its folds above.
    const hem = along - L * 0.86 - Math.sin(across * 0.5) * 1.5;
    if (Math.abs(hem) < 0.7) return c0;
    if (hem > 0.7 && Math.abs(((across % 5) + 5) % 5 - 2.5) < 0.5) return c1;
    return weather(tone);
  }

  // An arm, shoulder east, hand west at the hip.
  if (Math.abs(along - L * 0.42) < 0.8) return c0;
  if (along - L * 0.42 > 0.8 && along - L * 0.42 < 2) tone = Math.min(3, tone + 1);
  if (Math.abs(along - L * 0.8) < 0.6) return c1;
  if (along > L * 0.86) {
    // The hand: a row of knuckles, then fingers grooved apart.
    if (Math.abs(along - L * 0.88) < 0.7) return ((Math.floor(across + 50) % 5) < 2 ? hi : c1);
    if (along > L * 0.9 && Math.abs(((across % 5) + 5) % 5 - 2.5) > 2) return c0;
  }
  return weather(tone);
}

type Capsule = Extract<Solid, { shape: 'capsule' }>;

/** Whether a solid is the Fallen Giant's bulb: a stalk lying down, but hardly longer than it is wide. */
function isBulb(s: Solid): boolean {
  return s.name === 'stalk' && s.shape === 'capsule' && Math.hypot(s.bx - s.ax, s.by - s.ay) / P < 20;
}

/** How far towards the far end of the bulb (away from the stalk) a pixel lies, in units of its radius. */
function bulbBack(s: Capsule, X: number, Y: number): number {
  const len = Math.hypot(s.bx - s.ax, s.by - s.ay) || 1;
  const dx = (X + 0.5 - (s.ax + s.bx) / 2 / P) / (s.r / P);
  const dy = (Y + 0.5 - (s.ay + s.by) / 2 / P) / (s.r / P);
  return -(dx * (s.bx - s.ax) + dy * (s.by - s.ay)) / len;
}

/**
 * The Fallen Giant's bulb, `d` art pixels inside its edge (outward normal nx, ny). It draws its
 * own edge: dark where the soil clings, lit where the pale bulb shows.
 */
function bulbPixel(C: FloorPalette, s: Capsule, X: number, Y: number, d: number, nx: number, ny: number): string {
  const [c0, c1, c2, hi] = lookOf(C, s);
  // The bulb the giant grew from: swollen and pale, lit as a dome, the torn skin of its volva
  // cupping its far end in ragged flaps, soil and threads of mycelium still clinging there.
  const R = s.r / P;
  const dx = (X + 0.5 - (s.ax + s.bx) / 2 / P) / R;
  const dy = (Y + 0.5 - (s.ay + s.by) / 2 / P) / R;
  const back = bulbBack(s, X, Y);
  const r = Math.hypot(dx, dy);
  if (-d < 1.2) return back > 0.1 ? '#140c08' : nx + ny < 0 ? hi : c0;
  // The soil it was torn up out of, clinging to its far half in a ragged clod, threads of
  // mycelium running through it.
  const clod = back - 0.1 - (valueNoise(X, Y, 5, 1075) - 0.5) * 0.5;
  if (clod > 0) {
    if (hash2(X, Y, 1076) < 0.05) return hash2(X, Y, 1077) < 0.3 ? GLOW.lip : C.rune;
    const n = valueNoise(X, Y, 3, 1078) + (dx + dy) * 0.25;
    return clod < 0.08 ? '#140c08' : n < 0.35 ? '#4e3a28' : n < 0.7 ? '#3a2a1e' : '#241812';
  }
  const sector = Math.floor((Math.atan2(dy, dx) / TAU) * 14 + 14);
  const flap = 0.68 + hash2(sector, 3, 1071) * 0.18;
  // Torn: some flaps are gone, the bulb showing to its edge there.
  if (r > flap && hash2(sector, 4, 1074) < 0.55) return r > flap + 0.1 ? c1 : c0;
  const k = dome(dx, dy, X, Y);
  return k > 0.62 ? hi : k > 0.3 ? c2 : c1;
}

/** The Heartroot's cut wood: growth rings in three shades, and the dark lines between them. */
const WOOD = { ring: '#3e261e', w0: '#583a2c', w1: '#6e4a36', w2: '#86603f' };

/**
 * The Heartroot's top: a great stump, the wood of its cut laid open in growth rings (lit a little
 * towards the top left, as a level surface is), split by cracks running out from the middle, a
 * thick rim of bark round it; at its middle, in a hollow, the heart glows, its light running out
 * along the cracks. `dx`, `dy` from its middle and `R` its radius, in art pixels.
 */
function heartrootTop(X: number, Y: number, d: number, dx: number, dy: number, R: number, [c0, c1, c2, hi]: readonly [string, string, string, string]): string {
  const r = Math.hypot(dx, dy);
  // The bark rim: thick, furrowed, its ridges lit on the side facing the light.
  if (-d < 7) {
    const a = Math.atan2(dy, dx);
    const ridge = (((a / TAU) * 90 + valueNoise(X, Y, 4, 1081) * 1.5) % 1 + 1) % 1;
    if (ridge < 0.3) return c0;
    if (-d < 1.5) return dx + dy < 0 ? hi : c1;
    return dx + dy < 0 ? c2 : c1;
  }
  // The heart, glowing in a hollow at the middle, and the hollow's dark lip.
  if (r < 5) return bayer(X, Y) < 0.6 ? GLOW.core : GLOW.heart;
  if (r < 9) return bayer(X, Y) < (9 - r) / 4 ? GLOW.heart : '#1a0a10';
  if (r < 11) return c0;
  // Cracks splitting the wood out from the middle, the heart's light running along the inner part of each.
  const a = Math.atan2(dy, dx);
  for (let k = 0; k < 5; k++) {
    // Each crack wanders as it runs out, and narrows towards its end.
    const ca = (k / 5) * TAU + hash2(k, 5, 1082) * 0.9 + (valueNoise(r, k * 31, 9, 1088) - 0.5) * 0.5;
    let da = (((a - ca) % TAU) + TAU) % TAU;
    da = Math.min(da, TAU - da);
    const reach = R * (0.4 + hash2(k, 6, 1083) * 0.45);
    if (r < reach && da * r < 0.75 - (r / reach) * 0.25) return r < reach * 0.5 && hash2(X >> 1, Y >> 1, 1084) < 0.6 ? GLOW.vein : c0;
  }
  // Growth rings: a dark line every few pixels, wandering a little.
  const ring = r + valueNoise(X, Y, 9, 1085) * 2.5;
  if (((ring % 4) + 4) % 4 < 0.9) return WOOD.ring;
  const light = -(dx + dy) / (R * 1.4) + (bayer(X, Y) - 0.5) * 0.25;
  return light > 0.25 ? WOOD.w2 : light > -0.25 ? WOOD.w1 : WOOD.w0;
}

/** Where the Fallen Giant lies, in art pixels: the top of its stalk, and the way along the stalk from its base to the cap. */
export interface Giant {
  tx: number;
  ty: number;
  ux: number;
  uy: number;
}

let giant: Giant | null = null;

/** Tells the stonework where the Fallen Giant of the map being painted lies (null on a map without one). */
export function setGiant(g: Giant | null): void {
  giant = g;
}

/**
 * The Fallen Giant's cap, lying on its rim and seen side on: wide across and domed away from the
 * stalk. Its gills face back along the stalk, fine plates fanning out from where it meets the cap
 * to the rim, which glows; beyond the rim rises the dome, lit from the top left and freckled with
 * pale warts. (Its two overlapping shapes are drawn as one, in the giant's own frame.)
 */
function giantCapPixel(X: number, Y: number, [c0, c1, c2, hi]: readonly [string, string, string, string]): string {
  const g = giant!;
  const px = X + 0.5 - g.tx;
  const py = Y + 0.5 - g.ty;
  // Out from the stalk's top, and across the cap.
  const a = px * g.ux + py * g.uy;
  const b = -px * g.uy + py * g.ux;
  const W = 102;
  const rim = 15 - 9 * Math.min(1, (b / W) ** 2);
  if (a < rim - 1) {
    const fan = Math.atan2(b, a + 22) * 9;
    if (((fan % 1) + 1) % 1 < 0.3) return c0;
    return a < 3 ? c1 : b < 0 ? c2 : c1;
  }
  if (a < rim + 1.2) return bayer(X, Y) < 0.6 ? GLOW.capLip : hi;
  // The dome: shaded by its surface's slope, as if it were half an egg lying on its side.
  const na = (a - rim) / 104;
  const nb = b / W;
  const nz = Math.sqrt(Math.max(0, 1 - na * na - nb * nb));
  const sx = na * g.ux - nb * g.uy;
  const sy = na * g.uy + nb * g.ux;
  const light = (-sx - sy) * 0.5 + nz * 0.7 + (bayer(X, Y) - 0.5) * 0.14;
  // Warts: pale, round, each shaded on its lower right.
  const gx = Math.floor(X / 12);
  const gy = Math.floor(Y / 12);
  const wx = gx * 12 + 3 + hash2(gx, gy, 90) * 6;
  const wy = gy * 12 + 3 + hash2(gx, gy, 91) * 6;
  const wr = 1.6 + hash2(gx, gy, 92) * 2;
  const wd = Math.hypot(X + 0.5 - wx, Y + 0.5 - wy);
  if (wd < wr && a > rim + 6 && hash2(gx, gy, 93) < 0.55) return wd > wr - 1 && X + Y > wx + wy ? GLOW.capSpotShade : GLOW.capSpot;
  return light > 0.72 ? hi : light > 0.42 ? c2 : light > 0.12 ? c1 : c0;
}

/**
 * An obsidian spire seen from a little south of overhead: a pointed shard of black glass standing
 * up out of its footprint, broad at its foot and narrowing to a peak near the footprint's top, its
 * left face catching the light in glassy streaks, its right face in shadow, a bright ridge between
 * them and a glint at the peak; round its foot, filling the rest of the footprint (it's all solid),
 * broken obsidian heaped in chunks.
 */
export function spirePixel(C: FloorPalette, s: Extract<Solid, { shape: 'circle' }>, X: number, Y: number, d: number): string {
  const [c0, c1, c2, hi] = lookOf(C, s);
  if (d > -1.2) return c0;
  const R = s.r / P;
  const lean = (hash2(Math.round(s.x), Math.round(s.y), 67) - 0.5) * 0.3;
  const ax = s.x / P + lean * R;
  const ay = s.y / P - R * 0.92;
  const by = s.y / P + R * 0.7;
  const y = Y + 0.5;
  const t = (y - ay) / (by - ay);
  if (t > 0 && t < 1) {
    // The ridge runs from the peak down to the middle of the foot; the shard widens as it goes down.
    const ridge = ax + (s.x / P - ax) * t;
    const half = R * 0.9 * Math.pow(t, 0.72);
    const dx = X + 0.5 - ridge;
    if (Math.abs(dx) < half) {
      if (t < 0.07 && Math.abs(dx) < 1.2) return '#ffffff';
      if (Math.abs(dx) < 0.7) return hi;
      if (dx < 0) {
        // The lit face: glass catching the light near the ridge, streaks running down it.
        const streak = (((X - Math.round(t * 6)) % 4) + 4) % 4 === 0 && hash2(X, Math.floor(t * 8), 68) < 0.7;
        if (Math.abs(dx) > half - 1) return c1;
        return streak ? hi : -dx < half * 0.45 ? '#4a3a64' : c2;
      }
      if (Math.abs(dx) > half - 1) return c0;
      return dx < half * 0.25 ? c1 : c0;
    }
  }
  // Broken obsidian heaped round its foot: chunks, a glint on the odd edge.
  const cx = X >> 2;
  const cy = Y >> 2;
  if ((X & 3) === 0 || (Y & 3) === 0) return c0;
  const k = hash2(cx, cy, 69);
  return k > 0.85 ? hi : k > 0.45 ? c1 : c0;
}

/**
 * A pillar of ice seen from a little south of overhead: a six-sided crystal standing up out of
 * its footprint, its three near faces lit left to right (bright, clear, in shadow) with a bright
 * edge between the first two and a glow low in the clear one, its top cut to a point that glints;
 * round its foot, filling the rest of the footprint (it's all solid), broken ice heaped.
 */
export function icePrismPixel(C: FloorPalette, s: Extract<Solid, { shape: 'circle' }>, X: number, Y: number, d: number): string {
  const [c0, c1, c2, hi] = lookOf(C, s);
  if (d > -1.2) return ICE.edge;
  const R = s.r / P;
  const apex = s.y / P - R * 0.98;
  const shoulder = s.y / P - R * 0.42;
  const half = R * 0.66;
  const dx = X + 0.5 - s.x / P;
  const y = Y + 0.5;
  // The foot of its near faces bows down in the middle, the bottom of a hexagon seen from above.
  const foot = s.y / P + R * 0.55 + (1 - Math.min(1, (dx / half) ** 2)) * R * 0.18;
  const w = y < apex || y > foot ? 0 : y < shoulder ? half * ((y - apex) / (shoulder - apex)) : half;
  if (w > 0 && Math.abs(dx) <= w) {
    if (y < apex + 2.2 && Math.abs(dx) < 1.2) return '#ffffff';
    if (Math.abs(dx) > w - 1) return c0;
    const e1 = -0.36 * w;
    const e2 = 0.36 * w;
    if (Math.abs(dx - e1) < 0.6) return hi;
    if (Math.abs(dx - e2) < 0.6) return c1;
    const streak = (((X + Math.round(s.x)) % 4) + 4) % 4 === 0 && hash2(X, Math.floor(y / 3), 1061) < 0.6;
    if (dx < e1) return streak ? hi : bayer(X, Y) < 0.35 ? hi : c2;
    if (dx > e2) return streak ? c1 : bayer(X, Y) < 0.3 ? c1 : c0;
    // The clear face: glowing low down, where the light comes through the ice.
    const glow = (y - shoulder) / (foot - shoulder);
    if (glow > 0.45 && bayer(X, Y) < (glow - 0.45) * 1.6) return hi;
    return streak ? hi : c2;
  }
  // Broken ice heaped round its foot: chunks lit on top, dark seams between.
  const k = hash2(X >> 2, Y >> 2, 1060);
  if (((X & 3) === 0 && k < 0.6) || ((Y & 3) === 0 && k > 0.4)) return ICE.frost;
  return k > 0.8 ? ICE.rim : k > 0.45 ? ICE.lip : ICE.sheet0;
}

/** A pixel of a solid's south face, `u` pixels down from its lip (of `h`): coursed stone, a lit drum, or plain, darkening to the foot. */
export function frontPixel(C: FloorPalette, s: Solid, X: number, Y: number, u: number, h: number): string {
  const [c0, c1, c2] = lookOf(C, s);
  if (s.name === 'glacier') return glacierFace(X, Y, u, h);
  if (s.name === 'wall' && C.walls === 'shrubs') return shrubFace(X, Y, u, h);
  if (u >= h - 1) return c0;
  if (s.name === 'cap') {
    // The cap's underside in its own shadow, the glowing lip along the top of it.
    if (u === 0) return bayer(X, Y) < 0.5 ? GLOW.capLip : c1;
    return u < 3 ? c1 : c0;
  }
  if (s.name === 'heartroot' && s.shape === 'circle') {
    // The stump's side: bark in deep furrows running down it, the ridges lit on the left and in
    // shadow on the right, the odd glowing vein down a furrow, dark at its foot.
    const dx = (X + 0.5 - s.x / P) / (s.r / P);
    const col = Math.floor((X + Math.round(valueNoise(X, 0, 7, 1086) * 3)) / 4);
    const inFurrow = (((X + Math.round(valueNoise(X, 0, 7, 1086) * 3)) % 4) + 4) % 4 === 0;
    if (inFurrow) return hash2(col, 7, 1087) < 0.2 && u > 1 && u < h - 3 ? GLOW.vein : c0;
    const tone = (dx < -0.4 ? 3 : dx < 0.2 ? 2 : dx < 0.65 ? 1 : 0) - (u > h - 4 ? 1 : 0);
    return [c0, c1, c2, lookOf(C, s)[3]][Math.max(0, tone)];
  }
  if (s.name === 'root') return u === 0 ? c2 : (((X % 3) + 3) % 3 === 0 ? c0 : c1);
  if (s.name === 'stalk' && s.shape === 'circle') {
    // A glowcap's underside: the glowing lip, its gills glowing dimly in fine lines, and below
    // them, in the cap's shadow, the pale stalk it stands on.
    const dx = (X + 0.5 - s.x / P) / (s.r / P);
    if (u === 0) return bayer(X, Y) < 0.6 ? GLOW.lip : c2;
    if (u > h * 0.4 && Math.abs(dx) < 0.3) return Math.abs(dx) < 0.1 ? FALLEN_STALK[3] : dx < 0 ? FALLEN_STALK[2] : FALLEN_STALK[1];
    if (u <= h * 0.4) return ((X % 2) + 2) % 2 === 0 ? c0 : hash2(X, u, 85) < 0.2 ? GLOW.lip : c1;
    return c0;
  }
  if (isBulb(s) && bulbBack(s as Capsule, X, Y) > 0.1) return u === 0 ? '#3a2a1e' : hash2(X, u, 1079) < 0.2 ? '#3a2a1e' : '#241812';
  if (s.name === 'wall' && C.walls === 'crypt') return cryptFace(C, X, Y, u, h);
  if (s.name === 'sarcophagus') {
    // Its side carved as an arcade: little arches on pilasters, frost along the foot.
    if (u === 0) return c2;
    if (u >= h - 2) return bayer(X, Y) < 0.4 ? C.frost ?? c1 : c1;
    const x = ((X % 6) + 6) % 6;
    if (x === 0) return c0;
    if (u === 1) return x === 3 ? c0 : c2;
    if (u === 2 && (x === 1 || x === 5)) return c2;
    return x === 1 ? c2 : c0;
  }
  if (s.shape === 'circle' && (s.name === 'statue' || s.name === 'column')) {
    const dx = (X + 0.5 - s.x / P) / (s.r / P);
    // Rime gathered round its foot.
    if (u >= h - 3 && bayer(X, Y) < (u - (h - 4)) * 0.25) return C.frost ?? c2;
    if (s.name === 'statue') {
      // The knight's surcoat falling in folds down to the plinth, the plinth's top round his feet,
      // then its face, a carved band across it.
      const plinth = h - 5;
      if (u < plinth) {
        if (Math.abs(dx) < 0.5) {
          if ((((X - Math.round(s.x / P)) % 3) + 3) % 3 === 0) return c0;
          return dx < -0.15 ? c2 : c1;
        }
        return u === plinth - 1 ? c0 : dx < 0 ? c2 : c1;
      }
      if (u === plinth) return c2;
      if (u === plinth + 2) return c0;
      return dx < -0.45 ? c2 : c1;
    }
    // A crypt column: the shadow under its capital, fluted down to a moulded base.
    if (u === 1) return c0;
    if (u === h - 3) return c2;
  }
  if (s.name === 'falls' && s.shape === 'rect') {
    // Lava pouring down the rock's face in streams, brightening as it falls, between columns of basalt.
    const mx = (X + 0.5 - (s.x0 + s.x1) / 2 / P) / ((s.x1 - s.x0) / P / 2);
    const stream = Math.abs(mx) < 0.62 && hash2(Math.floor(X / 3), 5, 64) < 0.8;
    if (stream) {
      const k = u / h + (hash2(X, Math.floor(u / 2), 65) - 0.5) * 0.3;
      return k > 0.7 ? LAVA.white : k > 0.4 ? LAVA.hot : k > 0.15 ? LAVA.melt : LAVA.plate;
    }
    const x = X % 5;
    if (x === 0) return c0;
    return x === 1 ? c2 : bayer(X, Y) < u / h ? c0 : c1;
  }
  if (s.name === 'furnace' && s.shape === 'rect') {
    // The furnace's mouth, an arch glowing from the fire inside, in a face of brick.
    const mx = (X + 0.5 - (s.x0 + s.x1) / 2 / P) / ((s.x1 - s.x0) / P * 0.22);
    const top = 1 + mx * mx * 2;
    if (Math.abs(mx) < 1 && u >= top && u < h - 1) {
      const k = (u - top) / (h - 1 - top) - Math.abs(mx) * 0.4;
      return k > 0.55 ? LAVA.white : k > 0.2 ? LAVA.hot : bayer(X, Y) < 0.5 ? LAVA.melt : LAVA.plate;
    }
    if (Math.abs(mx) < 1.2 && u >= top - 1 && u < h - 1) return c0;
  }
  if ((s.name === 'wall' && C.walls !== 'basalt') || s.name === 'ruin' || s.name === 'furnace') {
    // Brick courses, each brick's top catching the light.
    const course = Math.floor(u / 3);
    const local = u % 3;
    const pos = (((X + course * 3) % 6) + 6) % 6;
    if (local === 2 || pos === 0) return c0;
    return local === 0 ? c2 : c1;
  }
  if (s.name === 'wall') {
    // A cliff of basalt columns: each column its own width, lit down its left, its top stepped.
    const col = Math.floor(X / 5);
    const x = X - col * 5;
    const cap = Math.floor(hash2(col, 7, 69) * 3);
    if (u < cap) return u === cap - 1 ? c2 : c1;
    if (x === 0) return c0;
    if (x === 1) return c2;
    return bayer(X, Y) < (u - cap) / h ? c0 : c1;
  }
  if (s.shape === 'circle') {
    // A drum, lit on its left, fluted (but for what isn't a column: a carved head, a basin, a heap).
    const cx = s.x / P;
    const dx = (X + 0.5 - cx) / (s.r / P);
    let tone = dx < -0.45 ? 2 : dx < 0.35 ? 1 : 0;
    const fluted = s.name !== 'colossus' && s.name !== 'fountain' && s.name !== 'rubble' && s.name !== 'statue';
    if (fluted && (((X - Math.round(cx)) % 3) + 3) % 3 === 0 && tone > 0) tone--;
    if (s.name === 'obelisk' && u > 2 && u < h - 3 && (u % 4 === 1) && Math.abs(dx) < 0.5 && hash2(X, u, 63) < 0.6) return c0;
    return [c0, c1, c2][tone];
  }
  // Plain: the top of the face catching a little light, darker towards the foot.
  return u === 0 ? c2 : bayer(X, Y) < u / h ? c0 : c1;
}

/**
 * A pixel of stonework, `d` art pixels inside its surface (negative) with outward normal
 * (nx, ny). Every piece is rim-lit from the top-left like the sprites.
 */
export function stonePixel(C: FloorPalette, s: Solid, X: number, Y: number, d: number, nx: number, ny: number): string {
  const edge = d > -1.2;
  const facing = nx + ny;
  if (s.name === 'wall' || s.name === 'ruin' || s.name === 'furnace') {
    if (edge && facing < -0.3) return C.wallHi;
    if (edge && facing > 0.3) return C.wall0;
    if (s.name === 'wall') {
      if (C.walls === 'shrubs') return shrubs(X, Y, d, nx, ny);
      if (C.walls === 'crypt') return crypt(C, X, Y);
      if (C.walls === 'basalt') return basaltTops(C, X, Y);
    }
    if (s.name === 'furnace' && s.shape === 'rect') {
      // The chimney's grate across the furnace's top: dark slots, the fire showing through some.
      const cx = (s.x0 + s.x1) / 2 / P;
      const cy = (s.y0 + s.y1) / 2 / P;
      if (Math.abs(X + 0.5 - cx) < (s.x1 - s.x0) / P * 0.3 && Math.abs(Y + 0.5 - cy) < (s.y1 - s.y0) / P * 0.3) {
        if (X % 3 === 0) return C.wallHi;
        return hash2(X, Y >> 1, 72) < 0.25 ? LAVA.hot : '#0a0404';
      }
    }
    // Capstones along the wall top: big flat slabs, each lit along its top and left (dressed masonry wherever a map's own walls are rock).
    const row = Math.floor(Y / 9);
    const local = ((Y % 9) + 9) % 9;
    const pos = (((X + (row % 2 === 0 ? 0 : 7)) % 14) + 14) % 14;
    if (local === 0 || pos === 0) return C.wall0;
    if (local === 1 || pos === 1) return C.wallHi;
    if (local === 8 || pos === 13) return C.wall1;
    return hash2(X, Y, 68) < 0.06 ? C.wall1 : C.wall2;
  }
  if (s.name === 'falls' && s.shape === 'rect') {
    // The rock the falls pour over: basalt column tops either side of the molten channel running over its lip.
    const mx = (X + 0.5 - (s.x0 + s.x1) / 2 / P) / ((s.x1 - s.x0) / P / 2);
    if (Math.abs(mx) < 0.6) {
      if (Math.abs(mx) > 0.52) return LAVA.crust0;
      const n = valueNoise(X, Y, 5, 66) + (bayer(X, Y) - 0.5) * 0.25;
      return n > 0.7 ? LAVA.white : n > 0.45 ? LAVA.hot : LAVA.melt;
    }
    return basaltTops(C, X, Y);
  }
  const fallen = s.name === 'stalk' && s.shape === 'capsule';
  if (isBulb(s)) return bulbPixel(C, s as Capsule, X, Y, d, nx, ny);
  const [c0, c1, c2, hi] = lookOf(C, s);
  if (edge && facing < -0.3) return hi;
  if (edge && facing > 0.3) return c0;
  if (s.name === 'glacier') return glacierTop(X, Y, d);
  if (s.name === 'rubble') {
    // A heap of broken stones: blocks of every shade, cracks between them, lit up-left as a dome.
    const bx = X >> 2;
    const by = Y >> 2;
    if ((X & 3) === 0 && hash2(bx, by, 64) < 0.7) return c0;
    if ((Y & 3) === 0 && hash2(bx, by, 65) < 0.7) return c0;
    const k = hash2(bx, by, 66) + 0.35 * (-nx - ny) * (-d < 4 ? 1 : 0.3);
    return k > 0.85 ? hi : k > 0.5 ? c2 : k > 0.2 ? c1 : c0;
  }
  if (s.name === 'obelisk' && s.shape === 'circle') {
    // From above: a square shaft round a pyramid cap, each facet lit its own way, on a round plinth.
    const dx = X + 0.5 - s.x / P;
    const dy = Y + 0.5 - s.y / P;
    const half = (s.r / P) * 0.62;
    if (Math.abs(dx) > half || Math.abs(dy) > half) return Math.abs(d + 2.5) < 0.6 ? c0 : c1;
    if (Math.abs(Math.abs(dx) - Math.abs(dy)) < 0.6) return c0;
    if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? hi : c1;
    return dy < 0 ? c2 : c0;
  }
  if (s.name === 'fountain' && s.shape === 'circle') {
    // A broken basin: a stone rim (gapped where it has cracked), water inside, and a toppled pedestal.
    const dx = X + 0.5 - s.x / P;
    const dy = Y + 0.5 - s.y / P;
    const r = Math.hypot(dx, dy);
    const R = s.r / P;
    const rim = R - r < 5;
    const gap = Math.abs(Math.atan2(dy, dx) - 0.7) < 0.22 || Math.abs(Math.atan2(dy, dx) + 2.4) < 0.16;
    if (rim && !gap) return R - r < 1.5 ? (dx + dy < 0 ? hi : c1) : R - r > 4 ? c0 : c2;
    if (r < 6) return r < 4.5 ? (dx + dy < 0 ? c2 : c1) : c0;
    if (Math.abs(r - 11) < 0.6 && bayer(X, Y) < 0.5) return WATER.shine;
    return r > R - 7 ? WATER.deep : (hash2(X, Y, 67) < 0.04 ? WATER.shine : WATER.mid);
  }
  if (s.name === 'spire') {
    // Obsidian glass: thin bright streaks near the edge, darker towards the middle.
    if (-d < 4 && (((X - Y) % 6) + 6) % 6 === 0) return hi;
    return -d > 5 ? c1 : c2;
  }
  if (s.name === 'ridge') return hash2(X >> 1, Y >> 1, 79) < 0.06 ? LAVA.melt : hash2(X, Y, 80) < 0.1 ? c1 : c2;
  if (s.name === 'anvil' && s.shape === 'rect') {
    // An anvil on its stump, from above: the heel, the broad face, the horn tapering east.
    const u = (X + 0.5 - s.x0 / P) / ((s.x1 - s.x0) / P);
    const v = (Y + 0.5 - (s.y0 + s.y1) / 2 / P) / ((s.y1 - s.y0) / P / 2);
    const half = u < 0.12 ? 0 : u < 0.22 ? 0.5 : u < 0.66 ? 0.62 : u < 0.97 ? 0.62 * (1 - (u - 0.66) / 0.31) : 0;
    if (Math.abs(v) < half) {
      if (Math.abs(Math.abs(v) - half) < 0.12) return v < 0 ? hi : c0;
      return u > 0.3 && u < 0.6 && Math.abs(v) < half * 0.5 ? hi : c2;
    }
    // The stump it stands on: end grain in rings.
    const ring = Math.hypot((u - 0.45) * 3, v) * 4;
    return Math.floor(ring) % 2 === 0 ? '#4a2a14' : '#6a3c1e';
  }
  if (s.name === 'basalt') {
    // A hexagonal column top: a facet ring round a flat cap.
    return Math.abs(d + 3.5) < 0.6 ? c1 : -d > 6 ? c1 : c2;
  }
  if (s.name === 'colossus') return colossusPixel(s, X, Y, d, [c0, c1, c2, hi]);
  if (s.shape === 'circle') {
    const cx = s.x / P;
    const cy = s.y / P;
    const R = s.r / P;
    const dx = X + 0.5 - cx;
    const dy = Y + 0.5 - cy;
    if (s.name === 'stalk') {
      // A glowcap from above: its dome lit from the top left and glowing from within towards the
      // crown, a scatter of pale spots (each shaded on its lower right), the glowing lip of its rim.
      if (-d < 1.6) return GLOW.lip;
      if (-d < 2.8) return bayer(X, Y) < 0.5 ? GLOW.lip : c1;
      for (let k = 0; k < 6; k++) {
        const a = hash2(Math.round(s.x), k, 82) * TAU;
        const rr = (0.2 + hash2(Math.round(s.y), k, 83) * 0.55) * R;
        const sr = 1.1 + hash2(k, Math.round(s.x), 84) * 1.1;
        const sd = Math.hypot(dx - Math.cos(a) * rr, dy - Math.sin(a) * rr);
        if (sd < sr) return sd > sr - 0.9 && dx + dy > Math.cos(a) * rr + Math.sin(a) * rr ? c2 : GLOW.spot;
      }
      const k = dome(dx / R, dy / R, X, Y);
      return k > 0.66 ? hi : k > 0.4 ? c2 : k > 0.12 ? c1 : c0;
    }
    if (s.name === 'cap') {
      if (giant) return giantCapPixel(X, Y, [c0, c1, c2, hi]);
      // A cap seen from above: a glowing lip, gills showing round its rim, big pale spots on the dome.
      if (-d < 2.4) return bayer(X, Y) < 0.5 ? GLOW.capLip : c1;
      if (-d < 7) return Math.floor((Math.atan2(dy, dx) / TAU) * 120 + 120) % 2 === 0 ? c0 : c1;
      const gx = Math.floor(X / 12);
      const gy = Math.floor(Y / 12);
      const sx = gx * 12 + 3 + hash2(gx, gy, 90) * 6;
      const sy = gy * 12 + 3 + hash2(gx, gy, 91) * 6;
      const sr = 1.6 + hash2(gx, gy, 92) * 2;
      const sd = Math.hypot(X + 0.5 - sx, Y + 0.5 - sy);
      if (sd < sr && -d > 9 && hash2(gx, gy, 93) < 0.6) return sd > sr - 1 && X + Y > sx + sy ? GLOW.capSpotShade : GLOW.capSpot;
      const light = dome(dx / R, dy / R, X, Y);
      return light > 0.62 ? hi : light > 0.3 ? c2 : c1;
    }
    if (s.name === 'heartroot') return heartrootTop(X, Y, d, dx, dy, R, [c0, c1, c2, hi]);
    if (s.name === 'column') {
      // A crypt column's capital from above: a square abacus, its edges lit up and left, snow heaped on it.
      const half = R * 0.8;
      if (Math.abs(dx) > half || Math.abs(dy) > half) return Math.abs(d + 1.5) < 0.7 ? c0 : c1;
      if (Math.abs(dx) > half - 1.2 || Math.abs(dy) > half - 1.2) return dx < -half + 1.2 || dy < -half + 1.2 ? hi : c0;
      const sr = Math.hypot(dx + 2, dy + 2) + (bayer(X, Y) - 0.5) * 2;
      if (sr < half * 0.5) return dx + dy < -4 ? SNOW.hi : SNOW.s2;
      return c2;
    }
    if (s.name === 'statue') {
      // A knight frozen on his plinth, seen from above: his helm, his shoulders broad under a
      // cloak, the hilt of the sword he leans on before him; rime on whatever faces up, and the
      // plinth's rim round him.
      const helm = Math.hypot(dx, dy + R * 0.1) / (R * 0.27);
      if (helm < 1) {
        const light = dome(dx / (R * 0.27), (dy + R * 0.1) / (R * 0.27), X, Y);
        if (Math.abs(dx) < 0.6 && dy + R * 0.1 > 0) return c0;
        return light > 0.62 ? SNOW.hi : light > 0.35 ? hi : light > 0.1 ? c2 : c1;
      }
      if (helm < 1.2) return c0;
      // The sword's hilt: a pommel, the grip, a crossguard.
      const sy = dy - R * 0.3;
      if (Math.abs(dx) < 0.7 && sy > 0 && sy < R * 0.36) return sy < R * 0.08 ? hi : c2;
      if (Math.abs(sy - R * 0.2) < 0.7 && Math.abs(dx) < R * 0.2) return hi;
      const shoulders = (dx / (R * 0.66)) ** 2 + ((dy - R * 0.02) / (R * 0.34)) ** 2;
      if (shoulders < 1) {
        const light = dome(dx / (R * 0.66), (dy - R * 0.02) / (R * 0.34), X, Y);
        if (light > 0.7 && bayer(X, Y) < 0.5) return SNOW.s2;
        return light > 0.5 ? c2 : light > 0.2 ? c1 : c0;
      }
      if (shoulders < 1.25) return c0;
      // The plinth's top round him, its rim lit up and left.
      return -d < 2 && dx + dy < 0 ? hi : c1;
    }
    // A pillar top: a carved ring and a worn centre.
    if (Math.abs(d + 4) < 0.6 || -d > R - 2.5) return c1;
    return c2;
  }
  if (s.shape === 'capsule') {
    const ex = s.bx - s.ax;
    const ey = s.by - s.ay;
    const len = Math.hypot(ex, ey) || 1;
    const along = (((X + 0.5) * P - s.ax) * ex + ((Y + 0.5) * P - s.ay) * ey) / len / P;
    const across = (-((X + 0.5) * P - s.ax) * ey + ((Y + 0.5) * P - s.ay) * ex) / len / P;
    if (s.name === 'cap' && giant) return giantCapPixel(X, Y, [c0, c1, c2, hi]);
    if (s.name === 'root') {
      // A root, rounded: lit along the flank that faces the light (up and left), dark along the
      // other, a ridge of light along its crest; gnarled bark furrows running along it, and a
      // round knot here and there.
      const R = s.r / P;
      const v = Math.max(-1, Math.min(1, across / R));
      // The way across the root, and how much of the light the surface there faces.
      const wx = -ey / len;
      const wy = ex / len;
      const facing = -(wx + wy) * v * 0.7 + Math.sqrt(1 - v * v) * 0.55;
      let tone = facing * 3.1 + (bayer(X, Y) - 0.5) * 0.5;
      const kx = (X >> 3) * 8 + 4;
      const ky = (Y >> 3) * 8 + 4;
      if (hash2(X >> 3, Y >> 3, 89) < 0.1 && Math.abs(v) < 0.6) {
        const kd = Math.hypot(X + 0.5 - kx, Y + 0.5 - ky);
        if (kd < 1.3) return c0;
        if (kd < 2.4) return X + Y < kx + ky ? hi : c1;
      }
      // (The furrows twist with the map, not the stretch, so a root of many stretches has no seams.)
      const f = (((across + Math.sin((X + Y) * 0.13) * 1.2) % 3.2) + 3.2) % 3.2;
      if (f < 0.8) tone -= 1.3;
      return [c0, c1, c2, hi][Math.max(0, Math.min(3, Math.round(tone)))];
    }
    if (fallen) {
      // A toppled stalk: fibres running its length, its far side in shadow, and near the cap the
      // ring its skirt left, a frill standing proud, lit along its edge.
      const t = along / (len / P);
      const reachesCap = !!giant && Math.abs(s.bx / P - giant.tx) < 1 && Math.abs(s.by / P - giant.ty) < 1;
      if (reachesCap && t > 0.84 && t < 0.92) {
        if (t < 0.855) return c0;
        if (t > 0.905) return c1;
        return ((Math.floor(across) % 3) + 3) % 3 === 0 ? c1 : hi;
      }
      const away = Math.sign(ex - ey) || 1;
      if ((across * away) / (s.r / P) > 0.45 && bayer(X, Y) < 0.5) return c1;
      return ((across % 2.5) + 2.5) % 2.5 < 0.6 ? c1 : hash2(X, Y, 95) < 0.05 ? hi : c2;
    }
    // A toppled column: drum joints across it.
    if (Math.abs((along % 14) - 7) < 0.6) return c1;
    return c2;
  }
  if (s.name === 'sarcophagus') {
    // A lid with a king carved on it, sized to the lid: crowned, broad at the shoulders and
    // narrowing to his feet, hands folded on the hilt of a sword laid down his body, his robe
    // falling in folds either side of it; rime along the lid's rim.
    if (Math.abs(d + 3) < 0.6) return c1;
    const w = (s.x1 - s.x0) / P;
    const h = (s.y1 - s.y0) / P;
    const horiz = w >= h;
    const u = horiz ? X + 0.5 - (s.x0 + s.x1) / 2 / P : Y + 0.5 - (s.y0 + s.y1) / 2 / P;
    const v = horiz ? Y + 0.5 - (s.y0 + s.y1) / 2 / P : X + 0.5 - (s.x0 + s.x1) / 2 / P;
    const L = Math.max(w, h) / 2;
    const W = Math.min(w, h) / 2;
    const headR = W * 0.28;
    const headC = -L * 0.62;
    const uS = headC + headR + 1;
    const uF = L * 0.8;
    const half = W * (0.56 - 0.26 * Math.min(1, Math.max(0, (u - uS) / (uF - uS))));
    const head = Math.hypot(u - headC, v) - headR;
    const body = Math.max(Math.abs(v) - half, uS - 1 - u, u - uF);
    const feet = Math.min(Math.hypot(u - uF, v - half * 0.5), Math.hypot(u - uF, v + half * 0.5)) - W * 0.13;
    const e = Math.min(head, body, feet);
    // His crown, worn over the brow: a band, three points rising from it, outlined dark.
    const cu = u - (headC - headR - 2.6);
    if (cu >= -0.6 && cu < 4.6 && Math.abs(v) < headR + 0.6) {
      const point = Math.min(Math.abs(v), Math.abs(Math.abs(v) - headR * 0.66)) < 1;
      const inside = (cu >= 2.2 && Math.abs(v) < headR - 0.4) || (point && cu >= 0.4);
      if (inside) return cu < 1.4 || (cu >= 2.2 && cu < 3) ? hi : c2;
      if (cu >= 1.6 || (cu >= -0.6 && Math.min(Math.abs(v), Math.abs(Math.abs(v) - headR * 0.66)) < 1.9)) return c0;
    }
    if (Math.abs(e) < 0.6) return c0;
    if (e < 0) {
      const hu = u - uS;
      // Eyes closed in the face.
      if (head < 0 && Math.abs(u - headC - 0.5) < 0.6 && Math.abs(Math.abs(v) - headR * 0.4) < 0.7) return c0;
      // Hands folded on the hilt, then the crossguard and the blade.
      const hand = Math.hypot((hu - W * 0.3) / (W * 0.13), v / (W * 0.2));
      if (hand < 1) return hand < 0.55 && hu < W * 0.3 && v < 0 ? hi : c1;
      if (Math.abs(hu - W * 0.52) < 0.7 && Math.abs(v) < W * 0.26) return hi;
      if (Math.abs(hu - W * 0.52 - 1) < 0.5 && Math.abs(v) < W * 0.26) return c0;
      if (hu > W * 0.55 && u < uF - 3) {
        if (Math.abs(v) < 0.7) return hi;
        if (Math.abs(v) < 1.6) return c1;
      }
      // The robe's folds either side.
      if (hu > W * 0.5 && Math.abs(Math.abs(v) - half * 0.62) < 0.5) return c1;
      return e > -1.6 && u + v < 0 ? hi : e > -1.6 ? c1 : c2;
    }
    // Frost along the lid's rim.
    if (-d < 2.5 && bayer(X, Y) < 0.4) return hi;
    if (Y + 0.5 - s.y0 / P < 3.5 && hash2(X, Y, 93) < 0.45) return hi;
    return hash2(X, Y, 94) < 0.05 ? c1 : c2;
  }
  // A statue's plinth or a free-standing block: an inset border.
  return Math.abs(d + 3) < 0.6 ? c1 : c2;
}

/**
 * Basalt cliffs (the Ember Depths) from above: the tops of hexagonal columns packed together,
 * each lit on its upper left and shaded lower right, some standing a little higher than others.
 */
function basaltTops(C: FloorPalette, X: number, Y: number): string {
  const w = 9;
  const h = w * 0.866;
  const c = cells(X, Y, w, h, true, 0, 71);
  if (c.f2 - c.f1 < 1.1) return C.wall0;
  const cx = (c.col + 0.5) * w + (c.row & 1 ? w / 2 : 0);
  const cy = (c.row + 0.5) * h;
  const k = (X + 0.5 - cx + (Y + 0.5 - cy)) / w;
  const high = hash2(c.col, c.row, 70) < 0.25;
  if (k < -0.45) return high ? C.wallHi : C.wall2;
  if (k > 0.45) return C.wall0;
  return high ? C.wall2 : C.wall1;
}

/**
 * Dense shrubbery (the Hollows) from above: a canopy of round, leafy clumps crowding over one
 * another, the tallest on top, so its surface is all bumps with scalloped edges. Each clump is
 * lit as a dome (bright on its upper left, in shade on its lower right, darkest where it tucks
 * under its neighbour), single leaves catching the light all over it; dark hollows where none
 * reaches; the whole thicket rounding over at its edge (bright along the rim that faces the light,
 * dark along the far one); a leaf-tip glowing here and there, and the odd pale bloom.
 * `d`, `nx`, `ny`: how far inside its edge, and the way out there.
 */
function shrubs(X: number, Y: number, d: number, nx: number, ny: number): string {
  const S = SHRUB;
  const W = 13;
  const ci = Math.floor(X / W);
  const cj = Math.floor(Y / W);
  let best = -1;
  let bx = 0;
  let by = 0;
  for (let j = cj - 1; j <= cj + 1; j++) {
    for (let i = ci - 1; i <= ci + 1; i++) {
      const r = W * (0.58 + hash2(i, j, 1203) * 0.4);
      const dx = X + 0.5 - (i + 0.2 + hash2(i, j, 1201) * 0.6) * W;
      const dy = Y + 0.5 - (j + 0.2 + hash2(i, j, 1202) * 0.6) * W;
      const q = (dx * dx + dy * dy) / (r * r);
      if (q >= 1) continue;
      const h = Math.sqrt(1 - q) * r + hash2(i, j, 1204) * 5;
      if (h > best) {
        best = h;
        bx = dx / r;
        by = dy / r;
      }
    }
  }
  if (best < 0) return S.s0;
  const rim = Math.max(0, 1 + d / 12);
  const q = bx * bx + by * by;
  let tone = 1.7 - (bx + by) * 1.3 + Math.sqrt(1 - q) * 0.8 - (nx + ny) * rim * 1.1;
  // Tucked under the clump beside it: a dark crescent along its lower right.
  if (q > 0.78 && bx + by > 0) tone -= 1.4;
  const leaf = hash2(X >> 1, Y >> 1, 1205);
  if (leaf < 0.12) tone += 1;
  else if (leaf > 0.9) tone -= 1;
  if (hash2(X, Y, 1206) < 0.003) return S.tip;
  if (tone > 2.6 && hash2(X >> 1, Y >> 1, 1207) < 0.006) return S.bloom;
  return [S.s0, S.s1, S.s2, S.s3, S.s4, S.hi][Math.max(0, Math.min(5, Math.round(tone)))];
}

/**
 * Dense shrubbery seen from the side: foliage hanging in layers, each scalloped along its lower
 * edge with shade beneath, leaves catching the light, darker towards the foot, the odd stem
 * showing at the bottom.
 */
function shrubFace(X: number, Y: number, u: number, h: number): string {
  const S = SHRUB;
  const foot = Y + h - u;
  if (u >= h - 1) return S.s0;
  const layer = Math.floor(u / 4);
  const sx = (((X + layer * 3 + Math.floor(hash2(layer, foot >> 4, 1210) * 5)) % 6) + 6) % 6;
  // The scallop's lower edge dips in the middle of each leafy lobe.
  const dip = sx === 0 || sx === 5 ? 1 : sx === 1 || sx === 4 ? 2 : 3;
  if (u % 4 === dip) return S.s0;
  if (u >= h - 3 && hash2(X, foot, 1208) < 0.14) return S.stem;
  let tone = 3.4 - (u / h) * 2.6 - (u % 4 > dip ? 1 : 0) + (sx < 3 ? 0.4 : 0);
  if (hash2(X >> 1, (Y + u) >> 1, 1209) < 0.1) tone += 1;
  if (hash2(X, foot + u, 1211) < 0.004) return S.tip;
  return [S.s0, S.s1, S.s2, S.s3, S.s4][Math.max(0, Math.min(4, Math.round(tone)))];
}

/** A skull looking out of a burial niche (8 × 5): h, m, l bone light to dark, o a socket, n shadow, `.` the niche's dark. */
const NICHE_SKULL = ['..hhhh..', '.hmmmmh.', '.hommoh.', '.mmnnmm.', '..lnnl..'];

/**
 * The crypt's walls seen from the south: dressed stone with a row of burial niches cut into it, a
 * skull looking out of most and bones laid in others, a sill under each; icicles hang from the
 * frosted lip.
 */
function cryptFace(C: FloorPalette, X: number, Y: number, u: number, h: number): string {
  // The row the face stands on: the same for every pixel of one column of it.
  const foot = Y + h - u;
  const icicle = hash2(X, foot, 1020) < 0.22 ? 1 + Math.floor(hash2(X, foot, 1021) * 4) : 0;
  if (u < icicle) return u === icicle - 1 && icicle > 1 ? ICE.lip : ICE.rim;
  if (u === 0) return C.wallHi;
  const pitch = 13;
  const n = Math.floor(X / pitch);
  const nx = X - n * pitch;
  const inNiche = nx >= 3 && nx <= 10;
  if (inNiche && u >= 2 && u <= 6) {
    const i = nx - 3;
    const j = u - 2;
    const k = hash2(n, foot, 1022);
    if (k < 0.6) {
      const ch = NICHE_SKULL[j][i];
      if (ch === 'h') return BONE.hi;
      if (ch === 'm') return BONE.mid;
      if (ch === 'l') return BONE.lo;
      if (ch === 'o' || ch === 'n') return BONE.socket;
    } else if (k < 0.85) {
      // Long bones laid in the niche, ends out.
      if ((j === 3 || j === 4) && i >= 1 && i <= 6) return i === 1 || i === 6 ? BONE.hi : j === 3 ? BONE.mid : BONE.lo;
    }
    return C.void;
  }
  if (inNiche && u === 7) return C.wall2;
  if (inNiche && u === 1) return C.wall0;
  if (u === 8 || nx === 0) return C.wall0;
  return hash2(X, foot * 7 + u, 1023) < 0.06 ? C.wall0 : C.wall1;
}

/**
 * The glacier from above: snow over its back in soft drifts, and crevasses splitting it across
 * the flow (dark, walled in blue, lit on their far side); along its edge, seracs, blocks of ice
 * broken and tilted, each lit on its upper left.
 */
function glacierTop(X: number, Y: number, d: number): string {
  const G = GLACIER;
  // Seracs in a broken band along the edge, as wide here as the noise says.
  if (-d < 5 + valueNoise(X, Y, 16, 1040) * 16) {
    const c = cells(X, Y, 13, 11, true, 0.8, 1041);
    if (c.f2 - c.f1 < 1) return G.deep;
    const lit = (X + 0.5 - c.cx + (Y + 0.5 - c.cy)) / 11;
    const tone = hash2(c.col, c.row, 1042);
    if (lit < -0.4) return tone < 0.6 ? G.snowHi : G.pale;
    if (lit > 0.35) return tone < 0.5 ? G.mid : G.dark;
    return tone < 0.35 ? G.light : G.snow;
  }
  // Crevasses opening across the flow: arcs round the corner it pours in from, open where the noise says.
  const r = Math.hypot(X - GLACIER_FROM.x / P, Y - GLACIER_FROM.y / P) + valueNoise(X, Y, 30, 1043) * 26;
  const f = (((r / 23) % 1) + 1) % 1;
  const open = valueNoise(X, Y, 20, 1044);
  if (open > 0.5) {
    const w = (open - 0.5) * 0.17;
    const e = Math.abs(f - 0.5);
    if (e < w) return e < w * 0.5 ? G.crevasse : G.deep;
    if (e < w + 0.055) return f > 0.5 ? G.pale : G.dark;
  }
  if (hash2(X, Y, 1048) < 0.004) return '#ffffff';
  // Snow in soft drifts, lit on the flanks that face the light.
  const height = (x: number, y: number) => valueNoise(x, y, 36, 1049) * 0.7 + valueNoise(x, y, 12, 1050) * 0.3;
  const slope = height(X, Y) - height(X - 4, Y - 4) + (bayer(X, Y) - 0.5) * 0.03;
  if (slope < -0.035) return G.snowHi;
  if (slope > 0.035) return G.pale;
  return G.snow;
}

/** Where the glacier pours in from: the map's north-east corner. */
const GLACIER_FROM = { x: 8000, y: 0 };

/**
 * The glacier's cliff: snow overhanging its lip with icicles under it, then blue ice laid down in
 * bending strata, split by fractures, darkening to its foot.
 */
function glacierFace(X: number, Y: number, u: number, h: number): string {
  const G = GLACIER;
  const foot = Y + h - u;
  if (u === 0) return G.snowHi;
  const icicle = hash2(X, foot, 1051) < 0.3 ? 1 + Math.floor(hash2(X, foot, 1052) * 5) : 0;
  if (u <= icicle) return u === icicle ? G.pale : G.snow;
  if (u >= h - 1) return G.deep;
  if (hash2(X >> 1, foot >> 3, 1054) < 0.09 && u > 2) return G.deep;
  const band = u + Math.round(valueNoise(X, foot, 25, 1053) * 6 - 3);
  const layer = ((band % 4) + 4) % 4;
  const k = u / h + (bayer(X, Y) - 0.5) * 0.2;
  if (layer === 0) return k > 0.6 ? G.deep : G.dark;
  if (k > 0.75) return G.dark;
  if (k > 0.45) return layer === 2 ? G.light : G.mid;
  return layer === 2 ? G.pale : G.light;
}

/** Crypt masonry (the Catacombs): big dressed blocks in a running bond, rime along their tops, snow drifted on them. */
function crypt(C: FloorPalette, X: number, Y: number): string {
  const sn = valueNoise(X, Y, 7, 1030) * 0.7 + valueNoise(X, Y, 23, 1031) * 0.3 + (bayer(X, Y) - 0.5) * 0.06;
  if (sn > 0.74) return sn > 0.8 ? SNOW.s2 : SNOW.s0;
  const course = Math.floor(Y / 7);
  const local = ((Y % 7) + 7) % 7;
  const pos = (((X + (course % 2 === 0 ? 0 : 7)) % 14) + 14) % 14;
  if (local === 0 || pos === 0) return C.wall0;
  if (local === 1) return bayer(X, Y) < 0.55 ? C.wallHi : C.wall2;
  if (pos === 13 || local === 6) return C.wall0;
  if (local === 2 && hash2(X, course, 97) < 0.3) return C.wall2;
  return hash2(X, Y, 98) < 0.05 ? C.wall0 : C.wall1;
}
