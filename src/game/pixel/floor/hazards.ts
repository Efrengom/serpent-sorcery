/** Hazard ground (lava, brambles, ice), its shores, and the floor round each kind of vent. */

import { TAU } from '../../math';
import { hash2 } from '../../hash';
import type { HazardKind } from '../../maps/types';
import { bayer } from '../bake';
import { PX } from '../palette';
import { cells, tileAt, valueNoise } from './paint';
import { BRAMBLE, ICE, LAVA, type FloorPalette } from './palette';

/** A pixel of hazard ground `d` art pixels inside its edge. */
export function hazardPixel(kind: HazardKind, X: number, Y: number, d: number): string {
  return kind === 'bramble' ? bramblePixel(X, Y, d) : kind === 'ice' ? icePixel(X, Y, d) : lavaPixel(X, Y, d);
}

/** Just outside hazard ground: lava's dark shore, a bramble's outline and stray thorns, ice's edge and frost; null for plain floor. */
export function shorePixel(kind: HazardKind, X: number, Y: number, d: number): string | null {
  if (kind === 'lava') return d < 1.2 || bayer(X, Y) < 0.5 ? LAVA.shore0 : LAVA.shore1;
  if (kind === 'bramble') return d < 1.2 ? BRAMBLE.edge : hash2(X, Y, 972) < 0.14 ? BRAMBLE.stray : null;
  // Ice: its dark edge, then frost feathering out over the floor round it.
  if (d < 1.2) return ICE.edge;
  const k = 1 - (d - 1.2) / 1.8;
  return bayer(X, Y) < k * 0.6 ? (hash2(X, Y, 976) < 0.3 ? ICE.frostHi : ICE.frost) : null;
}

/**
 * A pixel of molten lava `d` art pixels inside its shore. At the edge, a dark crust whose inner
 * edge wanders (so a pool never reads as a drawn circle), glowing just inside it; then plates of
 * cooling crust, each lit along its upper left and split from the next by a bright seam, fewer
 * and fewer towards the hot middle, over melt that swirls from orange to white.
 */
function lavaPixel(X: number, Y: number, d: number): string {
  const depth = -d;
  const crust = 2.4 + valueNoise(X, Y, 11, 951) * 4.5;
  if (depth < crust) return depth < 1.2 ? LAVA.crust0 : bayer(X, Y) < 0.3 ? LAVA.crustHi : LAVA.crust1;
  if (depth < crust + 1.5) return bayer(X, Y) < 0.5 ? LAVA.rim : LAVA.hot;
  const c = cells(X, Y, 12, 10, false, 0.85, 952);
  const seam = c.f2 - c.f1;
  const cool = hash2(c.col, c.row, 953) < 0.78 - Math.min(0.55, (depth - crust) / 36);
  if (cool) {
    // A plate afloat: a seam glowing white-hot round it, then its edge, its upper left catching the glow, its body dark.
    if (seam < 1.1) return seam < 0.45 ? LAVA.white : LAVA.hot;
    if (seam < 2.1) return LAVA.melt;
    const lit = (X + 0.5 - c.cx + (Y + 0.5 - c.cy)) / Math.max(1, c.f1 + seam / 2);
    if (lit < -0.55 && seam < 3.5) return LAVA.crustHi;
    return hash2(X, Y, 955) < 0.06 ? LAVA.plate : bayer(X, Y) < 0.15 ? LAVA.crustHi : LAVA.crust1;
  }
  // Open melt between the plates: swirling, mostly dark orange, brightening in streaks.
  const n = valueNoise(X, Y, 8, 954) * 0.75 + valueNoise(X, Y, 3, 956) * 0.25 + (bayer(X, Y) - 0.5) * 0.2;
  return n > 0.76 ? LAVA.white : n > 0.55 ? LAVA.hot : n > 0.3 ? LAVA.melt : LAVA.plate;
}

/**
 * A pixel of brambles: a rim of vines (bright, broken where the tangle frays), then two families of
 * wavy vines crossing over the dark, each lit along one side; thorns sprouting off them, and here
 * and there a cluster of berries.
 */
function bramblePixel(X: number, Y: number, d: number): string {
  if (d > -1.2) return hash2(X >> 1, Y >> 1, 971) < 0.7 ? BRAMBLE.rim : BRAMBLE.vine1;
  // Slow noise bends the vines and swells or thins them, so the tangle doesn't repeat.
  const pa = X * 0.42 + Math.sin(Y * 0.23) * 1.8 + valueNoise(X, Y, 12, 973) * 4;
  const pb = Y * 0.38 - X * 0.12 + Math.sin(X * 0.19) * 1.6 + valueNoise(X, Y, 15, 974) * 4;
  const a = Math.abs(Math.sin(pa));
  const b = Math.abs(Math.sin(pb));
  const w = 0.16 + 0.14 * valueNoise(X, Y, 9, 979);
  const h = hash2(X, Y, 970);
  if (a < w || b < w) {
    if (h < 0.08) return BRAMBLE.thorn;
    // Lit along the side towards the light: which side that is follows the wave's slope.
    const lit = a < w ? Math.cos(pa) * Math.sin(pa) < 0 : Math.cos(pb) * Math.sin(pb) > 0;
    return a < w && b < w ? BRAMBLE.vine1 : lit ? BRAMBLE.vine1 : BRAMBLE.vine0;
  }
  // Thorns: single bright pixels just off a vine.
  if ((a < w * 2 || b < w * 2) && h < 0.09) return BRAMBLE.thorn;
  // Berries, in little clusters deep in the tangle.
  if (-d > 6 && hash2(X >> 2, Y >> 2, 975) < 0.03 && ((X & 3) === 1 || (Y & 3) === 1) && (X & 3) < 3 && (Y & 3) < 3) return (X & 1) === (Y & 1) ? BRAMBLE.berry : BRAMBLE.berryHi;
  return h > 0.93 ? BRAMBLE.vine0 : BRAMBLE.base;
}

/**
 * A pixel of an ice sheet `d` art pixels inside its edge. A white rim, then a crust of frost whose
 * inner edge wanders; then clear ice, palest where it's shallow (the floor's joints showing
 * faintly through it) and darker blue where it's deep, split into plates by fracture lines (each
 * catching a sliver of light along one side), bubbles trapped in strings, and snow dusted over it.
 */
function icePixel(X: number, Y: number, d: number): string {
  const depth = -d;
  if (depth < 1.2) return ICE.rim;
  const crust = 2 + valueNoise(X, Y, 9, 981) * 4.5;
  if (depth < crust) return hash2(X, Y, 982) < 0.1 ? ICE.shine : depth < crust - 1.2 && bayer(X, Y) < 0.6 ? ICE.rim : ICE.lip;
  // Fracture lines between irregular plates, here and there.
  const c = cells(X, Y, 54, 46, false, 0.9, 983);
  const seam = c.f2 - c.f1;
  // (f2 − f1 is about twice the distance to the seam: 1.2 keeps the crack a pixel wide at any angle.)
  if (seam < 3.2 && hash2(c.col, c.row, 984) < 0.45) {
    if (seam < 1.2) return ICE.crack;
    // The plate below and right of a crack (the crack lies up and left of it) catches the light along it.
    if (c.cx2 - c.cx + (c.cy2 - c.cy) < 0) return ICE.shine;
  }
  // Strings of bubbles caught in the ice.
  const bx = Math.floor(X / 7);
  const by = Math.floor(Y / 9);
  if (hash2(bx, by, 985) < 0.06) {
    const ox = bx * 7 + 1 + Math.floor(hash2(bx, by, 986) * 5);
    const oy = by * 9 + 1 + Math.floor(hash2(bx, by, 987) * 7);
    if (X === ox && Y === oy) return ICE.rim;
    if (Math.abs(X - ox) + Math.abs(Y - oy) === 1) return ICE.lip;
  }
  // Snow dusted over it in drifts.
  const dust = valueNoise(X, Y, 21, 988);
  if (dust > 0.74 && bayer(X, Y) < (dust - 0.74) * 2) return ICE.snow;
  // How deep the ice is: shallow near its edge, deeper towards the middle, varying as it goes.
  const t = depth / 46 + (valueNoise(X, Y, 28, 978) - 0.5) * 0.9 + (bayer(X, Y) - 0.5) * 0.12;
  if (t < 0.55) {
    // Shallow: the floor's joints show through.
    const tile = tileAt(X, Y);
    if ((tile.dx === 0 || tile.dy === 0) && bayer(X, Y) < 0.75 - t) return ICE.sunk;
    return t < 0.2 ? ICE.lip : ICE.sheet1;
  }
  return t > 1.05 ? (bayer(X, Y) < Math.min(1, (t - 1.05) * 3) ? ICE.deep : ICE.sheet0) : ICE.sheet0;
}

/** A spore vent (local x, y, radius r from its middle): a dark pit glowing magenta, spore dust, a ring of tiny glowcaps. */
export function sporeVentPixel(C: FloorPalette, X: number, Y: number, x: number, y: number, r: number): string | null {
  if (r < 2.5) return '#05020a';
  if (r < 4.5) return bayer(X, Y) < 0.6 ? PX.spore1 : PX.cap1;
  if (r < 9) return bayer(X, Y) < 0.1 + 0.35 * (1 - (r - 4.5) / 4.5) ? PX.spore0 : null;
  if (r > 10.5 && r < 13) {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      const d = Math.hypot(x - Math.cos(a) * 11.6, y * 1.1 - Math.sin(a) * 11.6);
      if (d < 0.9) return i % 2 === 0 ? C.runeHi : C.mush;
      if (d < 1.6 && y > Math.sin(a) * 11.6 / 1.1) return C.mushDim;
    }
  }
  return null;
}

/** Where icicles fall (local x, y, radius r): a frost ring marked on the stone, shattered ice and cracks inside. */
export function icicleVentPixel(C: FloorPalette, X: number, Y: number, x: number, y: number, r: number): string | null {
  if (r > 10.5 && r < 12.2) return bayer(X, Y) < 0.6 ? ICE.lip : (C.frost ?? ICE.frost);
  if (r < 1.5) return C.grout;
  if (r < 8) {
    const a = Math.atan2(y, x);
    for (let k = 0; k < 5; k++) {
      let da = (((a - ((k / 5) * TAU + 0.3)) % TAU) + TAU) % TAU;
      da = Math.min(da, TAU - da);
      if (da * r < 0.55) return C.grout;
    }
    const h = hash2(X, Y, 990);
    if (h < 0.12) return ICE.shine;
    if (h < 0.22) return ICE.sheet0;
  }
  return null;
}
