/**
 * Stone bridges over the lava: a humped deck of dressed slabs between kerbs, raised on arches. Its
 * south face stands in the melt, inside the deck's own rectangle as every solid's face is, with
 * the lava glowing under each arch and up the foot of the stonework; it casts a shadow down and to
 * the right over the lava, and crust piles against its north edge, so the river runs under it.
 */

import { hash2 } from '../../hash';
import type { Rect } from '../../maps/types';
import { bayer } from '../bake';
import { PX } from '../palette';
import { P } from './paint';
import { BRIDGE, LAVA } from './palette';

/** How tall (art pixels) a bridge's face stands at its crown. It falls away to nothing at the banks. */
export const BRIDGE_CROWN = 26;

/** A bridge in art pixels, and which way it runs (along x when it's longer that way). */
export interface BridgeInfo {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  along: boolean;
}

export function bridgeInfo(b: Rect): BridgeInfo {
  return { x0: b.x0 / P, y0: b.y0 / P, x1: b.x1 / P, y1: b.y1 / P, along: b.x1 - b.x0 >= b.y1 - b.y0 };
}

/** Whether a bridge (or its shadow) can reach into the art-pixel box. */
export function bridgeReaches(b: BridgeInfo, x0: number, y0: number, x1: number, y1: number): boolean {
  const m = BRIDGE_CROWN + 2;
  return b.x1 + m > x0 && b.x0 - m < x1 && b.y1 + m > y0 && b.y0 - m < y1;
}

/** The face's height `u` pixels along a bridge `L` long: highest at the crown, nothing at the ends. */
function rise(u: number, L: number): number {
  return BRIDGE_CROWN * Math.pow(Math.sin(Math.PI * Math.max(0, Math.min(1, u / L))), 0.6);
}

/** The pixel of whichever bridge covers (X, Y), or null where none does. */
export function bridgePixel(list: BridgeInfo[], X: number, Y: number): string | null {
  const px = X + 0.5;
  const py = Y + 0.5;
  for (const b of list) {
    if (px < b.x0 || px >= b.x1 || py < b.y0 || py >= b.y1) continue;
    // Inked round, as every solid is.
    if (px - b.x0 < 1 || b.x1 - px <= 1 || py - b.y0 < 1) return PX.ink;
    if (!b.along) return deckPixel(py - b.y0, px - b.x0, b.y1 - b.y0, b.x1 - b.x0, X, Y);
    const L = b.x1 - b.x0;
    const u = px - b.x0;
    const h = rise(u, L);
    const edge = b.y1 - b.y0 - h;
    const v = py - b.y0;
    return v >= edge ? facePixel(u, v - edge, h, L, X, Y) : deckPixel(u, v, L, edge, X, Y);
  }
  return null;
}

/**
 * The deck, `u` along and `v` across (of `W` here). A kerb runs along each side: a lit coping
 * stone, and on the north side its face, which shades the deck just below it. Between them the
 * stones are laid in courses across the deck, a lit edge on each; a track down the middle is worn
 * paler. The deck rises to its crown, so its first half faces the light and its second falls away.
 */
function deckPixel(u: number, v: number, L: number, W: number, X: number, Y: number): string {
  const end = Math.min(u, L - u);
  // A threshold stone where the deck meets each bank.
  if (end < 1) return BRIDGE.joint;
  if (end < 2.5) return u < L / 2 ? BRIDGE.lip : BRIDGE.slab1;
  const slope = Math.cos((Math.PI * u) / L);
  // The kerbs.
  if (v < 4.5 || v >= W - 3.5) {
    if (Math.floor(u) % 11 === 0) return BRIDGE.joint;
    if (v < 1) return BRIDGE.lip;
    if (v < 2.6) return slope > -0.2 ? BRIDGE.hi : slope > -0.6 ? BRIDGE.slab2 : BRIDGE.slab1;
    if (v < 4.5) return BRIDGE.face1;
    return v < W - 1 ? (slope > -0.2 ? BRIDGE.slab2 : slope > -0.6 ? BRIDGE.slab1 : BRIDGE.slab0) : BRIDGE.hi;
  }
  // The courses across the deck, each split into stones at its own places.
  const course = Math.floor(u / 7);
  const cu = u - course * 7;
  if (cu < 1) return BRIDGE.joint;
  const inner = W - 8;
  const a = 4.5 + inner * (0.28 + hash2(course, 0, 895) * 0.12);
  const b = 4.5 + inner * (0.62 + hash2(course, 1, 895) * 0.12);
  if (Math.abs(v - a) < 0.5 || Math.abs(v - b) < 0.5) return BRIDGE.joint;
  // Under the north kerb, its shadow.
  const shade = v < 6.5 && bayer(X, Y) < 0.7 ? -0.7 : 0;
  const worn = Math.abs(v - W / 2) < inner * 0.18 ? 0.3 : 0;
  const tone = slope * 1.6 + worn + shade + (hash2(course, v < a ? 2 : v < b ? 3 : 4, 896) - 0.5) * 0.5 + (bayer(X, Y) - 0.5) * 0.3;
  // Each stone lit along its west edge and just below the joint above it.
  if (cu < 2 || (v > a && v - a < 1.5) || (v > b && v - b < 1.5)) return tone > -0.6 ? BRIDGE.hi : BRIDGE.slab2;
  return tone > 0.45 ? BRIDGE.slab2 : tone > -0.35 ? BRIDGE.slab1 : BRIDGE.slab0;
}

/** Where the arches stand, as fractions of a bridge's length. */
const ARCHES = [0.27, 0.5, 0.73];

/**
 * The south face, `fv` pixels below the deck's edge (of `h`): its lip catching the light and a
 * string course, then coursed stone with three arches over the lava, each ringed with wedge
 * stones lit on their west side. Under an arch it's dark, the melt glowing at its foot; the glow
 * climbs the foot of the stonework too.
 */
function facePixel(u: number, fv: number, h: number, L: number, X: number, Y: number): string {
  if (fv < 1) return BRIDGE.lip;
  if (fv < 2) return BRIDGE.faceJoint;
  const up = h - fv;
  for (const k of ARCHES) {
    const au = L * k;
    const aw = L * 0.095;
    const ah = rise(au, L) - 4.5;
    const dx = (u - au) / aw;
    const dy = up / ah;
    const e = dx * dx + dy * dy;
    if (e < 1) {
      if (up < 2) return bayer(X, Y) < 0.55 ? LAVA.hot : LAVA.melt;
      if (up < 3.5) return bayer(X, Y) < 0.5 ? LAVA.melt : LAVA.plate;
      if (up < 5) return bayer(X, Y) < 0.35 ? LAVA.plate : BRIDGE.void;
      return BRIDGE.void;
    }
    if (e < 1.55) {
      // Wedge stones radiating round the opening, their joints between.
      const a = Math.atan2(dy, dx) / Math.PI;
      if (Math.abs(((a * 9) % 1) - 0.5) > 0.38) return BRIDGE.faceJoint;
      return dx < -0.1 ? BRIDGE.hi : dx < 0.35 ? BRIDGE.slab2 : BRIDGE.slab1;
    }
  }
  const course = Math.floor((fv - 2) / 3);
  const run = u + (course & 1) * 5;
  if ((fv - 2) % 3 < 1 || run % 10 < 1) return BRIDGE.faceJoint;
  if (up < 4.5 && bayer(X, Y) < (1 - up / 4.5) * 0.75) return up < 1.5 ? LAVA.melt : LAVA.plate;
  if (run % 10 < 2) return BRIDGE.face1;
  return hash2(Math.floor(run / 10), course, 894) < 0.35 ? BRIDGE.face0 : BRIDGE.face1;
}

/** Each lava colour a step darker, for lava in a bridge's shadow. */
const SHADED: Record<string, string> = {
  [LAVA.white]: LAVA.hot,
  [LAVA.hot]: LAVA.melt,
  [LAVA.rim]: LAVA.melt,
  [LAVA.melt]: LAVA.plate,
  [LAVA.plate]: LAVA.crust1,
  [LAVA.crustHi]: LAVA.crust1,
  [LAVA.crust1]: LAVA.crust0,
  [LAVA.crust0]: LAVA.shore0,
};

/**
 * Lava beside a bridge: crust piled against the deck's north edge, and the bridge's shadow cast
 * down and to the right from its south face, as long as the face is tall there. Returns `hex`,
 * changed or not.
 */
export function besideBridge(list: BridgeInfo[], X: number, Y: number, hex: string): string {
  const px = X + 0.5;
  const py = Y + 0.5;
  for (const b of list) {
    if (!b.along) continue;
    const above = b.y0 - py;
    if (above > 0 && above < 2.8 && px >= b.x0 && px < b.x1) return above < 1.4 || bayer(X, Y) < 0.5 ? LAVA.crust0 : LAVA.crust1;
    const dy = py - b.y1;
    if (dy <= 0 || dy >= BRIDGE_CROWN) continue;
    const u = px - dy * 0.65 - b.x0;
    const len = rise(u, b.x1 - b.x0) * 0.8;
    if (u <= 0 || dy >= len) continue;
    // Nearly black just under the face, thinning to a dither at the shadow's end.
    const k = dy / len;
    if (k < 0.45) return bayer(X, Y) < 0.3 ? LAVA.crust0 : LAVA.shore0;
    if (k < 0.75) return bayer(X, Y) < 0.5 ? LAVA.shore0 : SHADED[SHADED[hex] ?? hex] ?? hex;
    return bayer(X, Y) < 1.6 - k * 1.5 ? SHADED[hex] ?? hex : hex;
  }
  return hex;
}
