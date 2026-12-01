/** The floor: bevelled flagstones (frosted in the Catacombs), earth in the Hollows, and patches of other ground laid over them. */

import { hash2 } from '../../hash';
import type { GroundKind, GroundPatch } from '../../maps/types';
import { solidDistance } from '../../terrain';
import { bayer } from '../bake';
import { cells, P, T, tileAt, valueNoise } from './paint';
import { ASH, BONE, CARPET, CINDER, DIRT, HMOSS, MOSAIC, POOL, SILT, SNOW, TURF, WATER, type FloorPalette } from './palette';

/** The next stone shade up (the lit edge of a flagstone of that shade). */
function lighter(C: FloorPalette, hex: string): string {
  return hex === C.stone0 ? C.stone1 : hex === C.stone1 ? C.stone2 : hex === C.stone2 ? C.stone3 : hex === C.stone3 ? C.stoneHi : hex;
}

/** The floor: bevelled flagstones in a running bond with speckle (frosted in the Catacombs), or bare earth. */
export function flagstone(C: FloorPalette, X: number, Y: number, salt: number): string {
  if (C.ground === 'soil') return soil(C, X, Y, salt);
  const t = tileAt(X, Y);
  const frost = C.frost ? valueNoise(X, Y, 22, salt + 16) : 0;
  if (t.dx === 0 || t.dy === 0) return frost > 0.7 ? C.moss0 : C.grout;
  const shades = [C.stone1, C.stone2, C.stone2, C.stone3];
  const base = hash2(t.col, t.row, salt + 13) < 0.08 ? C.stone0 : shades[Math.floor(hash2(t.col, t.row, salt + 14) * 4)];
  const light = lighter(C, base);
  const lit = t.dx === 1 || t.dy === 1;
  let hex: string;
  if (lit) hex = light;
  else if (t.dx === T - 1 || t.dy === T - 1) hex = C.stone0;
  else {
    const n = hash2(X, Y, salt + 15);
    hex = n < 0.04 ? light : n < 0.08 ? C.stone0 : base;
  }
  return rime(C, X, Y, salt, hex, lit, frost);
}

/**
 * Rime over stone (the Catacombs; a map without frost leaves it be): frost lying in drifts across
 * the stones, catching on their lit edges. `frost` can be passed when it's already worked out.
 */
function rime(C: FloorPalette, X: number, Y: number, salt: number, hex: string, lit: boolean, frost = -1): string {
  if (!C.frost) return hex;
  if (frost < 0) frost = valueNoise(X, Y, 22, salt + 16);
  if (frost > 0.6 && bayer(X, Y) < Math.min(0.5, (frost - 0.6) * 2.2)) return lit ? C.moss1 : C.frost;
  return hex;
}

/** Bare earth (the Hollows): soft drifts of three tones, broken up with grit. */
function soil(C: FloorPalette, X: number, Y: number, salt: number): string {
  const g = hash2(X, Y, salt + 15);
  if (g < 0.025) return C.stoneHi;
  if (g < 0.06) return C.stone0;
  const n = valueNoise(X, Y, 14, salt + 13) * 0.7 + valueNoise(X, Y, 5, salt + 14) * 0.3 + (bayer(X, Y) - 0.5) * 0.12;
  return n < 0.4 ? C.stone1 : n < 0.6 ? C.stone2 : C.stone3;
}

// ---------------------------------------------------------------- ground patches

/** Kinds whose edge is soft: they spread a little ragged, dithered into the floor round them. */
const SOFT: Partial<Record<GroundKind, number>> = { moss: 3, silt: 3, cracked: 2.5, ash: 3, cinder: 2.5, basalt: 1.5, snow: 3, bones: 2.5, mycelium: 3 };
/** How far (art pixels) a kind's edge wanders in and out, so it isn't a drawn circle or box (round puddles too, not basins). */
const WANDER: Partial<Record<GroundKind, number>> = { moss: 9, silt: 12, cracked: 8, water: 5, ash: 12, cinder: 9, basalt: 6, snow: 12, bones: 9, mycelium: 12, glowpool: 7 };

/** A ground patch with what's worked out once for it: its place in the map's list and how far its edge can wander. */
export interface PatchInfo {
  patch: GroundPatch;
  i: number;
  soft: number;
  wander: number;
  /** Beyond this far from the patch's true edge (art pixels), either way, its edge never reaches. */
  reach: number;
}

export function patchInfo(patch: GroundPatch, i: number): PatchInfo {
  const soft = SOFT[patch.name] ?? 0;
  // The wander grows with the patch, so a big one's outline wanders as far for its size as a small one's.
  const size = patch.shape === 'circle' || patch.shape === 'capsule' ? patch.r / P : Math.min(patch.x1 - patch.x0, patch.y1 - patch.y0) / 2 / P;
  const base = WANDER[patch.name] ?? 0;
  const wander = (patch.name === 'water' && patch.shape === 'rect') || !base ? 0 : Math.min(30, Math.max(base, size * 0.16));
  return { patch, i, soft, wander, reach: soft * 2 + wander * 2.3 + 0.5 };
}

/** The patches (in order) whose edge can reach within `radius` art pixels of art point (x, y). */
export function patchesNear(list: PatchInfo[], x: number, y: number, radius: number): PatchInfo[] {
  return list.filter((p) => solidDistance(p.patch, x * P, y * P) / P <= p.reach + radius);
}

/** The patch a pixel lies in, and how far inside it (negative, art pixels): reused, so read it before the next call. */
export const groundHit = { patch: null as GroundPatch | null, d: 0 };

/**
 * The ground patch at art pixel (X, Y) out of `list` (in `groundHit`), or false for the map's own
 * floor. Later patches lie over earlier ones; a soft patch's edge is ragged by a pixel or two, and
 * an organic one's wanders in and out.
 */
export function groundAt(list: PatchInfo[], X: number, Y: number): boolean {
  const x = (X + 0.5) * P;
  const y = (Y + 0.5) * P;
  for (let k = list.length - 1; k >= 0; k--) {
    const p = list[k];
    const d = solidDistance(p.patch, x, y) / P;
    // Far from the edge either way, the noise can't change the answer: skip it.
    if (d > p.reach) continue;
    if (d < -p.reach) {
      groundHit.patch = p.patch;
      groundHit.d = d;
      return true;
    }
    const ragged = p.soft ? (bayer(X, Y) - 0.5) * p.soft * 2 + (valueNoise(X, Y, 7, 801) - 0.5) * p.soft * 2 : 0;
    const edge = ragged + (p.wander ? wobble(p.patch, p.i, X, Y) * p.wander : 0);
    if (d < edge) {
      groundHit.patch = p.patch;
      groundHit.d = d - edge;
      return true;
    }
  }
  return false;
}

/**
 * How far out (up to about ±2.3) a patch's edge wanders at art pixel (X, Y). A round patch's
 * wanders by its angle round the middle (a few waves, cheap); others' by two octaves of noise.
 */
function wobble(patch: GroundPatch, i: number, X: number, Y: number): number {
  if (patch.shape === 'circle') {
    const a = Math.atan2(Y + 0.5 - patch.y / P, X + 0.5 - patch.x / P);
    const p = hash2(i, 0, 804) * 6.283;
    return 1.2 * Math.sin(3 * a + p) + 0.7 * Math.sin(5 * a + p * 1.7) + 0.4 * Math.sin(11 * a + p * 2.3);
  }
  return ((valueNoise(X, Y, 22, 802 + i) - 0.5) * 1.3 + (valueNoise(X, Y, 61, 803 + i) - 0.5)) * 2;
}

/** A pixel of a ground patch, `d` art pixels inside its edge. */
export function groundPixel(C: FloorPalette, patch: GroundPatch, X: number, Y: number, d: number, salt: number): string {
  switch (patch.name) {
    case 'mosaic':
      return mosaic(C, patch, X, Y, d);
    case 'worn':
      return worn(C, X, Y, d, salt);
    case 'cracked':
      return cracked(C, X, Y, salt);
    case 'moss':
      return C.ground === 'soil' ? hollowsMoss(X, Y, d) : moss(X, Y, d);
    case 'water':
      return water(C, patch, X, Y, d);
    case 'silt':
      return silt(X, Y);
    case 'steps':
      return steps(C, patch, X, Y, d);
    case 'ash':
      return ash(X, Y);
    case 'cinder':
      return cinder(X, Y);
    case 'basalt':
      return basaltFloor(C, X, Y);
    case 'snow':
      return snow(patch, X, Y, d);
    case 'bones':
      return bones(C, X, Y, d, salt);
    case 'graves':
      return graves(C, X, Y, d, salt);
    case 'carpet':
      return carpet(C, X, Y, d, salt);
    case 'rings':
      return rings(C, patch, X, Y, salt);
    case 'mycelium':
      return mycelium(C, X, Y, d, salt);
    case 'glowpool':
      return glowpool(X, Y, d);
  }
}

/** Moss in the Hollows: a deep teal-green carpet, brighter tufts standing up out of it, a glowing tip here and there. */
function hollowsMoss(X: number, Y: number, d: number): string {
  const n = valueNoise(X, Y, 8, 821) + (bayer(X, Y) - 0.5) * 0.2;
  const tx = X >> 2;
  const ty = Y >> 2;
  if (hash2(tx, ty, 823) < 0.25 && -d > 2) {
    const ox = (X & 3) - Math.floor(hash2(tx, ty, 824) * 3);
    const oy = (Y & 3) - Math.floor(hash2(tx, ty, 825) * 2);
    if (oy === 0 && (ox === 0 || ox === 2)) return hash2(tx, ty, 826) < 0.15 ? HMOSS.tip : HMOSS.tuft;
    if (oy === 1 && ox === 1) return HMOSS.m1;
  }
  return n > 0.55 ? HMOSS.m1 : HMOSS.m0;
}

/**
 * A mat of mycelium over the earth: a web of pale threads (the walls of little cells), thickest
 * towards the mat's middle, glowing where they knot; at its edge the web thins out into the soil.
 */
function mycelium(C: FloorPalette, X: number, Y: number, d: number, salt: number): string {
  const c = cells(X, Y, 14, 12, false, 0.95, 1101);
  const seam = c.f2 - c.f1;
  const fade = Math.min(1, -d / 14);
  if (c.f1 < 1 && hash2(c.col, c.row, 1102) < 0.12 * fade) return C.runeHi;
  if (seam < 1 && hash2(c.col, c.row, 1103) < 0.2 + 0.4 * fade) return seam < 0.45 && hash2(c.col, c.row, 1104) < 0.25 ? C.runeHi : C.rune;
  return bayer(X, Y) < 0.2 * fade ? C.stone3 : flagstone(C, X, Y, salt);
}

/**
 * Still water lit from within (the Luminous Pool): a glowing shore, shallows, then deeper and
 * darker towards the middle, bands of light drifting through it, glints, and lily pads (a notch
 * cut to each one's middle, lit along its top) with the odd glowing flower.
 */
function glowpool(X: number, Y: number, d: number): string {
  const depth = -d;
  if (depth < 1.4) return POOL.shore;
  if (depth < 3.6) return bayer(X, Y) < 0.5 ? POOL.shallow : POOL.glow;
  // Lily pads: one in some cells of a loose grid, round, notched.
  const gx = Math.floor(X / 16);
  const gy = Math.floor(Y / 14);
  if (depth > 10 && hash2(gx, gy, 1111) < 0.3) {
    const px = gx * 16 + 4 + hash2(gx, gy, 1112) * 8;
    const py = gy * 14 + 4 + hash2(gx, gy, 1113) * 6;
    const pr = 2.6 + hash2(gx, gy, 1114) * 2.2;
    const dx = X + 0.5 - px;
    const dy = Y + 0.5 - py;
    const r = Math.hypot(dx, dy);
    if (r < pr) {
      const notch = hash2(gx, gy, 1115) * Math.PI * 2;
      let da = (((Math.atan2(dy, dx) - notch) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      da = Math.min(da, Math.PI * 2 - da);
      if (da < 0.35 && r > 0.8) return POOL.deep;
      if (r < 1.2 && hash2(gx, gy, 1116) < 0.35) return POOL.bloom;
      if (r > pr - 1) return dy < 0 ? POOL.padHi : POOL.pad0;
      return dx + dy < 0 ? POOL.pad1 : POOL.pad0;
    }
    if (r < pr + 1 && dy > 0) return POOL.deep;
  }
  if (hash2(X >> 1, Y, 1117) < 0.004) return POOL.shine;
  // Light drifting through the water in soft bands, and darker towards the middle.
  const band = valueNoise(X, Y, 18, 1118) + Math.sin((X + Y) * 0.09) * 0.08;
  if (band > 0.68 && bayer(X, Y) < (band - 0.68) * 3) return POOL.glow;
  const deep = Math.min(1, (depth - 3.6) / 30);
  return bayer(X, Y) < deep * 0.8 ? POOL.deep : POOL.mid;
}

/**
 * Snow blown in: drifts sculpted by the wind, lit on the sides that face the light and shaded on
 * the others, rippled across their tops, the odd crystal sparkling (its ragged edge thins it out
 * over the stones).
 */
function snow(patch: GroundPatch, X: number, Y: number, d: number): string {
  // The drift's edge: lit where it faces the light (up and left), shaded where it faces away.
  if (-d < 2.2) {
    const facing = solidDistance(patch, (X - 1) * P, (Y - 1) * P) - solidDistance(patch, (X + 2) * P, (Y + 2) * P);
    if (facing > P) return SNOW.hi;
    if (facing < -P) return SNOW.shade;
  }
  if (hash2(X, Y, 891) < 0.003) return SNOW.sparkle;
  const height = (x: number, y: number) => valueNoise(x, y, 40, 892) * 0.7 + valueNoise(x, y, 15, 893) * 0.3;
  const n = height(X, Y);
  // Which way the drift's surface slopes: towards the light (up and left) it's lit, away it's in shade.
  const slope = n - height(X - 4, Y - 4);
  const dither = (bayer(X, Y) - 0.5) * 0.03;
  if (slope + dither < -0.05) return n > 0.6 && slope < -0.07 ? SNOW.hi : SNOW.s2;
  if (slope + dither > 0.05) return SNOW.s0;
  // Ripples the wind left across the tops of the drifts.
  const w = Y * 0.55 + X * 0.2 + valueNoise(X, Y, 26, 894) * 9;
  const f = ((w % 7) + 7) % 7;
  if (f < 0.8 && n > 0.55 && hash2(X >> 3, Y >> 2, 895) < 0.7) return SNOW.s2;
  return n < 0.3 ? SNOW.s0 : SNOW.s1;
}

/**
 * The Ossuary's drifts: bones heaped on the stones (long bones at every angle, each lit along one
 * side and shadowed along the other, knobbed at its ends) and skulls, thickest along the drift's
 * middle, grave dust between them there.
 */
function bones(C: FloorPalette, X: number, Y: number, d: number, salt: number): string {
  const S = 8;
  const ci = Math.floor(X / S);
  const cj = Math.floor(Y / S);
  let out = '';
  let shade = false;
  // Heaped thickest along the drift's middle, thinning to its edge.
  const heap = Math.min(1, -d / 24);
  for (let j = cj - 1; j <= cj + 1 && !out; j++) {
    for (let i = ci - 1; i <= ci + 1; i++) {
      // How thickly the bones lie here: the same answer for every pixel of a cell.
      const thick = (0.08 + 0.42 * valueNoise(i * S, j * S, 26, 905)) * (0.2 + 0.8 * heap);
      const h = hash2(i, j, 901);
      if (h > thick) continue;
      const cx = (i + hash2(i, j, 902)) * S;
      const cy = (j + hash2(i, j, 903)) * S;
      const dx = X + 0.5 - cx;
      const dy = Y + 0.5 - cy;
      if (h < thick * 0.13) {
        // A skull, crown up: lit at its top left, two sockets, the jaw's shadow under it.
        const e = (dx / 2.6) ** 2 + (dy / 2.3) ** 2;
        if (e > 1.45) continue;
        if (e > 1) {
          if (dy > 0.5 || dx > 1) shade = true;
          continue;
        }
        if (dy > -0.4 && dy < 0.9 && Math.abs(Math.abs(dx) - 1.1) < 0.6) out = BONE.socket;
        else out = dx + dy < -1.6 ? BONE.hi : dy > 1.2 ? BONE.dark : dx + dy < 0 ? BONE.mid : BONE.lo;
        break;
      }
      // A long bone across the cell.
      const a = hash2(i, j, 904) * Math.PI;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const half = 2.2 + hash2(i, j, 906) * 2.2;
      const along = dx * ux + dy * uy;
      const across = -dx * uy + dy * ux;
      const t = Math.max(-half, Math.min(half, along));
      const knob = Math.abs(along) > half - 0.6 ? 1.25 : 0.75;
      const r = Math.hypot(along - t, across);
      if (r < knob) {
        // Lit along the side that faces up and left; old bones, mostly dull.
        const side = (-uy * -1 + ux * -1) * Math.sign(across || 1);
        out = side > 0.3 ? BONE.mid : side < -0.3 ? BONE.lo : r < 0.5 ? BONE.mid : BONE.lo;
        if (Math.abs(along) > half - 0.6 && side > 0) out = BONE.hi;
        break;
      }
      if (r < knob + 1 && across * (ux - uy) > 0) shade = true;
    }
  }
  if (out) return out;
  if (shade) return BONE.dark;
  // Grave dust between them where they're heaped; the floor's stones showing through elsewhere.
  if (valueNoise(X, Y, 10, 909) < heap * 0.9 - 0.15) return hash2(X, Y, 907) < 0.05 ? BONE.lo : valueNoise(X, Y, 5, 908) < 0.5 ? BONE.dust0 : BONE.dust1;
  return flagstone(C, X, Y, salt);
}

/**
 * Ledger stones over the graves: big slabs in rows, each lit along its top and left, a groove cut
 * round it, and lines of worn lettering or a carved skull; frost settles in the carving.
 */
function graves(C: FloorPalette, X: number, Y: number, d: number, salt: number): string {
  // A kerb round the paving where it meets the plain floor.
  if (d > -2) return d > -1 ? C.stone0 : C.stoneHi;
  const W = 30;
  const H = 16;
  const row = Math.floor(Y / H);
  const off = (row & 1) * (W / 2);
  const col = Math.floor((X - off) / W);
  const dx = X - off - col * W;
  const dy = Y - row * H;
  const frost = C.frost ? valueNoise(X, Y, 22, salt + 16) : 0;
  if (dx === 0 || dy === 0) return frost > 0.62 ? C.moss0 : C.grout;
  const shades = [C.stone1, C.stone2, C.stone2, C.stone3];
  const base = shades[Math.floor(hash2(col, row, salt + 51) * 4)];
  const light = lighter(C, base);
  if (dx === 1 || dy === 1) return rime(C, X, Y, salt, light, true, frost);
  if (dx === W - 1 || dy === H - 1) return C.stone0;
  // Some slabs are carved: a groove round the slab, then lines of lettering half worn away, or a skull.
  const kind = hash2(col, row, salt + 52);
  const cut = C.stone0;
  if (kind < 0.45) {
    const inBorder = dx >= 3 && dx <= W - 3 && dy >= 3 && dy <= H - 3;
    if (inBorder && (dx === 3 || dx === W - 3 || dy === 3 || dy === H - 3)) return cut;
    if (inBorder && (dx === 4 || dy === 4) && dx < W - 3 && dy < H - 3) return light;
    if (kind < 0.3) {
      // Each line is a run of letters with gaps between words, and the wear has taken some.
      const word = hash2(Math.floor((X - off) / 4), row * 16 + dy, salt + 53);
      if ((dy === 7 || dy === 10) && dx > 6 && dx < W - 6 && word < 0.75 && (X & 3) !== 3 && valueNoise(X, Y, 7, salt + 54) > 0.35) return cut;
    } else {
      const sx = dx - W / 2;
      const sy = dy - H / 2;
      const e = (sx / 3.4) ** 2 + ((sy + 0.5) / 2.8) ** 2;
      if (Math.abs(e - 1) < 0.32 && sy < 2) return cut;
      if (sy === 0 && (sx === -1 || sx === 1)) return cut;
      if (sy === 2 && Math.abs(sx) < 2 && (sx & 1) === 0) return cut;
    }
  }
  const n = hash2(X, Y, salt + 55);
  return rime(C, X, Y, salt, n < 0.04 ? light : n < 0.08 ? C.stone0 : base, false, frost);
}

/**
 * A runner of faded crimson: a dark edge, a gold hem worked in a key pattern, a field of
 * lozenges; worn through to the stones in holes and dusted with frost.
 */
function carpet(C: FloorPalette, X: number, Y: number, d: number, salt: number): string {
  // Worn through here and there: small ragged holes showing the stone, a frayed dark edge round each.
  const wear = valueNoise(X, Y, 9, 911) * 0.8 + valueNoise(X, Y, 3, 914) * 0.2;
  if (wear > 0.8) return flagstone(C, X, Y, salt);
  if (wear > 0.77) return CARPET.deep;
  const depth = -d;
  let hex: string;
  if (depth < 1.2) hex = CARPET.deep;
  else if (depth < 4.5) {
    // The hem: gold, a key pattern of dark notches stepping along it.
    const along = Math.floor(X + Y);
    hex = depth > 2.2 && depth < 3.6 && ((along >> 1) & 3) === 0 ? CARPET.deep : depth < 2.2 ? CARPET.gold : CARPET.goldDim;
  } else if (depth < 5.6) hex = CARPET.deep;
  else {
    // Lozenges in a lattice, a gold pip in each.
    const u = (((X + Y) % 14) + 14) % 14;
    const v = (((X - Y) % 14) + 14) % 14;
    const r = Math.abs(u - 7) + Math.abs(v - 7);
    if (r < 1.5) hex = CARPET.gold;
    else if (u === 0 || v === 0) hex = CARPET.deep;
    else if (r < 5) hex = CARPET.hi;
    else hex = hash2(X, Y, 912) < 0.06 ? CARPET.deep : CARPET.mid;
    if (r >= 5 && valueNoise(X, Y, 7, 913) < 0.35) hex = CARPET.base;
  }
  // Frost dusting it, thickest where the cold gets in.
  const frost = valueNoise(X, Y, 16, salt + 17);
  if (C.frost && frost > 0.6 && bayer(X, Y) < (frost - 0.6) * 2.4) return C.frost;
  return hex;
}

/**
 * Paving laid in rings round a court's middle: each ring of stones a little wider than the last,
 * every stone lit along its inner and leading edges, frost in the joints.
 */
function rings(C: FloorPalette, patch: GroundPatch, X: number, Y: number, salt: number): string {
  if (patch.shape !== 'circle') return flagstone(C, X, Y, salt);
  const dx = X + 0.5 - patch.x / P;
  const dy = Y + 0.5 - patch.y / P;
  const r = Math.hypot(dx, dy);
  const W = 11;
  const ring = Math.floor(r / W);
  const lr = r - ring * W;
  // Stones about 16 pixels long round each ring, the joints staggered ring to ring.
  const count = Math.max(6, Math.round((Math.PI * 2 * (ring + 0.5) * W) / 16));
  const turn = (Math.atan2(dy, dx) / (Math.PI * 2) + 1 + hash2(ring, 0, salt + 61)) % 1;
  const a = turn * count;
  const stone = Math.floor(a);
  const la = (a - stone) * ((Math.PI * 2 * Math.max(r, 1)) / count);
  const frost = C.frost ? valueNoise(X, Y, 22, salt + 16) : 0;
  if (lr < 1 || la < 1) return frost > 0.62 ? C.moss0 : C.grout;
  const shades = [C.stone1, C.stone2, C.stone2, C.stone3];
  const base = shades[Math.floor(hash2(ring, stone, salt + 62) * 4)];
  const lit = lr < 2 || la < 2;
  if (lit) return rime(C, X, Y, salt, lighter(C, base), true, frost);
  if (lr > W - 1) return C.stone0;
  const n = hash2(X, Y, salt + 63);
  return rime(C, X, Y, salt, n < 0.04 ? lighter(C, base) : n < 0.08 ? C.stone0 : base, false, frost);
}

/** Ash lying in soft drifts, rippled where the wind ran over it, an ember still glowing here and there. */
function ash(X: number, Y: number): string {
  if (hash2(X, Y, 862) < 0.003) return ASH.ember;
  const n = valueNoise(X, Y, 13, 861) * 0.8 + (bayer(X, Y) - 0.5) * 0.2;
  const ripple = Math.abs((((Y * 0.45 + valueNoise(X, Y, 20, 863) * 9) % 4) + 4) % 4 - 2) < 0.35;
  if (ripple && n > 0.45) return ASH.hi;
  return n < 0.38 ? ASH.a0 : n < 0.6 ? ASH.a1 : ASH.a2;
}

/** Cinder gravel: dark grit in every shade of burnt, the odd cinder still glowing. */
function cinder(X: number, Y: number): string {
  const g = hash2(X >> 1, Y >> 1, 871);
  if (g < 0.007) return hash2(X, Y, 872) < 0.4 ? CINDER.glow : CINDER.glowDim;
  if ((X & 1) === 1 && (Y & 1) === 1) return CINDER.c0;
  return g < 0.35 ? CINDER.c0 : g < 0.7 ? CINDER.c1 : g < 0.93 ? CINDER.c2 : CINDER.hi;
}

/** A floor of basalt columns worn flat: grey hexagons, each lit along its upper left, in dark joints. */
function basaltFloor(C: FloorPalette, X: number, Y: number): string {
  const w = 14;
  const c = cells(X, Y, w, w * 0.866, true, 0, 881);
  if (c.f2 - c.f1 < 1.2) return C.wall0;
  const lit = (X + 0.5 - c.cx + (Y + 0.5 - c.cy)) / w;
  const shade = hash2(c.col, c.row, 882);
  if (lit < -0.45) return shade < 0.5 ? C.wall2 : C.wallHi;
  if (lit > 0.45) return C.wall0;
  return hash2(X, Y, 883) < 0.05 ? C.wall0 : shade < 0.5 ? C.wall1 : C.wall2;
}

/**
 * A mosaic of little square tesserae in dark grout, worn through here and there. Round ones are
 * laid in rings with eight rays of gold out from a rose medallion; others in a lattice of gold
 * diamonds round teal hearts. Both have a cream border.
 */
function mosaic(C: FloorPalette, patch: GroundPatch, X: number, Y: number, d: number): string {
  if (X % 3 === 2 || Y % 3 === 2) return MOSAIC.grout;
  const tx = Math.floor(X / 3);
  const ty = Math.floor(Y / 3);
  // A tessera is one colour: work it out once, for its first pixel painted.
  if (tessera.patch === patch && tessera.tx === tx && tessera.ty === ty) return tessera.hex;
  tessera.hex = tesseraColour(C, patch, tx, ty, d);
  tessera.patch = patch;
  tessera.tx = tx;
  tessera.ty = ty;
  return tessera.hex;
}

const tessera = { patch: null as GroundPatch | null, tx: 0, ty: 0, hex: '' };

function tesseraColour(C: FloorPalette, patch: GroundPatch, tx: number, ty: number, d: number): string {
  // Worn through: tesserae lost to the dirt beneath, in patches.
  const wear = valueNoise(tx, ty, 6, 811);
  if (wear > 0.72 && hash2(tx, ty, 812) < (wear - 0.72) * 4) return hash2(tx, ty, 813) < 0.5 ? DIRT.d1 : C.grout;
  if (d > -4) return hash2(tx, ty, 814) < 0.12 ? MOSAIC.goldDim : MOSAIC.cream;
  if (d > -7) return MOSAIC.gold;
  if (patch.shape === 'circle') {
    const cx = patch.x / P;
    const cy = patch.y / P;
    const r = Math.hypot(tx * 3 + 1 - cx, ty * 3 + 1 - cy);
    const a = Math.atan2(ty * 3 + 1 - cy, tx * 3 + 1 - cx);
    if (r < 14) return r < 7 ? MOSAIC.gold : MOSAIC.rose;
    const ray = Math.abs(((a / (Math.PI / 4)) % 1 + 1) % 1 - 0.5) * r * (Math.PI / 4) * 2;
    if (ray < 2.2) return MOSAIC.gold;
    const band = Math.floor(r / 9);
    if (band % 4 === 0) return MOSAIC.teal;
    if (band % 4 === 2) return hash2(tx, ty, 815) < 0.5 ? MOSAIC.violetHi : MOSAIC.violet;
    return MOSAIC.violet;
  }
  const cu = (((tx + ty) % 8) + 8) % 8;
  const cv = (((tx - ty) % 8) + 8) % 8;
  if (cu === 0 && cv === 0) return MOSAIC.gold;
  if (cu === 0 || cv === 0) return MOSAIC.goldDim;
  if (Math.abs(cu - 4) + Math.abs(cv - 4) < 2) return cu === 4 && cv === 4 ? MOSAIC.teal : MOSAIC.tealDim;
  return hash2(tx, ty, 816) < 0.18 ? MOSAIC.violetHi : MOSAIC.violet;
}

/** Great slabs, polished pale by feet down the middle of the way, kerbed along its edges. */
function worn(C: FloorPalette, X: number, Y: number, d: number, salt: number): string {
  if (d > -2) return d > -1 ? C.stone0 : C.stoneHi;
  const W = 24;
  const H = 12;
  const row = Math.floor(Y / H);
  const off = (row & 1) * (W / 2);
  const col = Math.floor((X - off) / W);
  const dx = X - off - col * W;
  const dy = Y - row * H;
  if (dx === 0 || dy === 0) return C.grout;
  const polish = Math.min(1, -d / 26) + (hash2(col, row, salt + 31) - 0.5) * 0.35;
  const base = polish > 0.75 ? C.stoneHi : polish > 0.4 ? C.stone3 : C.stone2;
  if (dx === 1 || dy === 1) return lighter(C, base);
  if (dx === W - 1 || dy === H - 1) return C.stone1;
  const n = hash2(X, Y, salt + 32);
  return n < 0.03 ? C.stone1 : base;
}

/** Flagstones broken and heaved, dark earth between, the odd stone gone and grass in the cracks. */
function cracked(C: FloorPalette, X: number, Y: number, salt: number): string {
  const t = tileAt(X, Y);
  const gone = hash2(t.col, t.row, salt + 41) < 0.22;
  const n = valueNoise(X, Y, 4, salt + 42);
  if (gone || t.dx === 0 || t.dy === 0 || t.dx === 1 || t.dy === 1) {
    // Grass in the cracks; where the ground is hot (a map with lava), a cinder glowing instead, in ash.
    if (C.lava) {
      if (hash2(X, Y, salt + 43) < 0.025) return CINDER.glowDim;
      return n < 0.45 ? CINDER.c0 : n < 0.8 ? ASH.a0 : ASH.a1;
    }
    if (hash2(X, Y, salt + 43) < 0.08) return TURF.grass1;
    if (gone && hash2(X >> 1, Y >> 1, salt + 44) < 0.1) return DIRT.stone;
    return n < 0.45 ? DIRT.d0 : n < 0.8 ? DIRT.d1 : DIRT.d2;
  }
  const hex = flagstone(C, X, Y, salt);
  // Cracks running across what's left of the stones.
  return Math.abs(n - 0.5) < 0.035 ? C.grout : hex;
}

/** Moss and grass over the stones: soft carpets with tufts of brighter blades and the odd flower. */
function moss(X: number, Y: number, d: number): string {
  const n = valueNoise(X, Y, 8, 821) + (bayer(X, Y) - 0.5) * 0.25;
  const h = hash2(X, Y, 822);
  // A tuft: a couple of bright blades over a dark root.
  const tx = X >> 2;
  const ty = Y >> 2;
  if (hash2(tx, ty, 823) < 0.22 && -d > 2) {
    const ox = (X & 3) - Math.floor(hash2(tx, ty, 824) * 3);
    const oy = (Y & 3) - Math.floor(hash2(tx, ty, 825) * 2);
    if (oy === 0 && (ox === 0 || ox === 2)) return TURF.grassHi;
    if (oy === 1 && ox === 1) return TURF.grass1;
    if (oy === 2 && ox === 1) return TURF.moss0;
  }
  if (h < 0.0025) return TURF.flower;
  return n > 0.62 ? TURF.grass0 : n > 0.4 ? TURF.moss1 : TURF.moss0;
}

/** Shallow standing water over sunken flagstones: a basin's stone kerb, a wet bright rim, darker as it deepens, and glints. */
function water(C: FloorPalette, patch: GroundPatch, X: number, Y: number, d: number): string {
  if (patch.shape === 'rect') {
    if (d > -1.2) return C.stone0;
    if (d > -3.4) return (patch.x1 / P - X < 3.4 || patch.y1 / P - Y < 3.4) ? C.stone2 : C.stoneHi;
    d += 3.4;
  }
  if (d > -1.2) return WATER.rim;
  if (d > -2.4) return WATER.deep;
  const deep = -d > 9 && bayer(X, Y) < Math.min(1, (-d - 9) / 10);
  const t = tileAt(X, Y);
  // Glints: short streaks of light lying across the surface.
  const gx = Math.floor(X / 7);
  const gy = Math.floor(Y / 5);
  if (hash2(gx, gy, 831) < 0.07 && Y % 5 === 2 && X % 7 < 3) return WATER.shine;
  if (t.dx === 0 || t.dy === 0) return WATER.deep;
  if (deep) return WATER.mid;
  return t.dx === 1 || t.dy === 1 ? WATER.stoneHi : hash2(t.col, t.row, 832) < 0.3 ? WATER.mid : WATER.stone;
}

/** Silt the marsh left: smooth drifts in three tones, a sheen where it's wet, dried cracks where it isn't. */
function silt(X: number, Y: number): string {
  const n = valueNoise(X, Y, 16, 841) * 0.85 + (hash2(X >> 1, Y >> 1, 842) - 0.5) * 0.12 + (bayer(X, Y) - 0.5) * 0.15;
  if (n < 0.45 && Math.abs(valueNoise(X, Y, 6, 843) - 0.5) < 0.03) return SILT.crack;
  if (n > 0.7 && bayer(X, Y) < 0.4) return SILT.sheen;
  return n < 0.4 ? SILT.s0 : n < 0.6 ? SILT.s1 : SILT.s2;
}

/** Steps climbing north: each a lit nose, a tread, and the shadow of the riser below it, laid in long blocks. */
function steps(C: FloorPalette, patch: GroundPatch, X: number, Y: number, d: number): string {
  const top = patch.shape === 'rect' ? patch.y0 / P : 0;
  const k = Math.floor(Y - top);
  const local = ((k % 5) + 5) % 5;
  const step = Math.floor(k / 5);
  if (d > -2) return C.stone0;
  if (local === 0) return C.stoneHi;
  if (local === 4) return C.stone0;
  if ((((X + step * 9) % 20) + 20) % 20 === 0) return C.grout;
  return local === 1 ? C.stone3 : C.stone2;
}
