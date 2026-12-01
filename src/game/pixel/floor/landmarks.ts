/** Each landmark's own floor art: the plaza's summoning circle, the Glowcap Ring, the Bell Court's bell... */

import { hash2 } from '../../hash';
import type { Landmark } from '../../maps/types';
import { mulberry32, TAU } from '../../math';
import { bayer } from '../bake';
import { circle, line, P, type Plot } from './paint';
import { BRAMBLE, BRONZE, CARPET, ICE, type FloorPalette } from './palette';
import { bone, glowcap, glowcapGlow, skull } from './props';

const GLYPHS = [
  ['111', '010', '010', '010', '111'],
  ['101', '101', '111', '001', '001'],
  ['110', '101', '110', '101', '110'],
  ['010', '111', '010', '010', '010'],
  ['101', '010', '101', '010', '101'],
  ['111', '100', '110', '100', '111'],
  ['011', '100', '010', '001', '110'],
  ['100', '110', '101', '110', '100'],
];

/** The crown woven into the Crypt of Kings' runner: g gold, j a jewel, d its dark outline. */
const CROWN_BIG = [
  'd...d...d...d',
  'dg.dgd.dgd.gd',
  'dgddgdddgddgd',
  'dgggggggggggd',
  'dgjgggjgggjgd',
  'dgggggggggggd',
  'ddddddddddddd',
];

/** How far (art pixels) each landmark's floor art reaches from its centre. */
export const LANDMARK_REACH: Partial<Record<Landmark['kind'], number>> = {
  plaza: 100,
  caldera: 100,
  glowring: 200,
  heartroot: 130,
  fallen: 120,
  thicket: 120,
  grotto: 240,
  bellcourt: 240,
  ossuary: 420,
  kings: 110,
  lake: 160,
};

/** One landmark's floor art, centred on art pixel (cx, cy). */
export function paintLandmark(C: FloorPalette, l: Landmark, cx: number, cy: number, set: Plot, setIce: Plot): void {
  const rng = mulberry32(Math.floor(l.x * 7 + l.y * 13));
  switch (l.kind) {
    case 'plaza':
    case 'caldera': {
      // The plaza's summoning circle and runes, and the Caldera's ring.
      const caldera = l.kind === 'caldera';
      for (const rr of caldera ? [240, 220] : [210, 190, 120]) circle(cx, cy, Math.round(rr / P), (x, y) => set(x, y, C.rune));
      const hr = 190 / P;
      for (let i = 0; i < (caldera ? 0 : 6); i++) {
        const a = (i / 6) * TAU - Math.PI / 2;
        const b = ((i + 2) / 6) * TAU - Math.PI / 2;
        line(cx + Math.cos(a) * hr, cy + Math.sin(a) * hr, cx + Math.cos(b) * hr, cy + Math.sin(b) * hr, (x, y) => set(x, y, C.rune));
      }
      glyphRing(cx, cy, (caldera ? 230 : 200) / P, set, C.runeHi);
      break;
    }
    case 'glowring': {
      // A fairy ring inside the giant stalks: a ring of little glowcaps (one in three magenta),
      // each glowing on the ground round it; inside, rings of mycelium and threads spiralling in
      // to the middle, glowing at their ends.
      const R = 460 / P;
      const caps: [number, number, number, boolean][] = [];
      for (let i = 0; i < 34; i++) {
        const a = (i / 34) * TAU + (rng() - 0.5) * 0.08;
        const d = R + (rng() - 0.5) * 8;
        caps.push([Math.round(cx + Math.cos(a) * d), Math.round(cy + Math.sin(a) * d), rng() < 0.4 ? 2 : 1, i % 3 === 0]);
      }
      caps.sort((p, q) => p[1] - q[1]);
      for (const [x, y, , magenta] of caps) glowcapGlow(x, y, set, magenta ? '#3e1638' : C.torchGlow2);
      for (const [x, y, size, magenta] of caps) glowcap(x, y, size, set, C, magenta);
      for (const rr of [390, 300]) circle(cx, cy, Math.round(rr / P), (x, y) => (x + y) % 3 !== 0 && set(x, y, C.rune));
      for (let arm = 0; arm < 8; arm++) {
        const a0 = (arm / 8) * TAU;
        let px = cx + Math.cos(a0) * 12;
        let py = cy + Math.sin(a0) * 12;
        for (let s = 1; s <= 90; s++) {
          const t = s / 90;
          const x = cx + Math.cos(a0 + t * 1.9) * (12 + t * 96);
          const y = cy + Math.sin(a0 + t * 1.9) * (12 + t * 96);
          line(px, py, x, y, (lx, ly) => set(lx, ly, s % 15 === 7 ? C.runeHi : C.rune));
          px = x;
          py = y;
        }
        set(px, py, C.runeHi);
        set(px + 1, py, C.runeHi);
      }
      break;
    }
    case 'heartroot': {
      // Glowing veins running out across the floor between the great roots.
      for (let v = 0; v < 10; v++) {
        const a0 = (v / 10) * TAU + Math.PI / 10 + (rng() - 0.5) * 0.3;
        vein(cx + Math.cos(a0) * 42, cy + Math.sin(a0) * 42, a0, 40 + rng() * 60, rng, set, C.mushDim, C.mush);
      }
      break;
    }
    case 'fallen': {
      // Spore dust shed round the toppled cap, and little mushrooms sprouting from it.
      for (let y = -112; y <= 112; y++) {
        for (let x = -112; x <= 112; x++) {
          const d = Math.hypot(x, y);
          if (d < 60 || d > 112) continue;
          const X = Math.round(cx + x);
          const Y = Math.round(cy + y);
          if (hash2(X, Y, 701) < 0.07 * (1 - (d - 60) / 52)) set(X, Y, hash2(X, Y, 702) < 0.3 ? C.mush : C.mushDim);
        }
      }
      for (let i = 0; i < 16; i++) {
        const a = rng() * TAU;
        const d = 74 + rng() * 34;
        sprout(cx + Math.cos(a) * d, cy + Math.sin(a) * d, set, i % 2 === 0 ? C.mush : C.runeHi, C.moss1);
      }
      break;
    }
    case 'thicket': {
      // Trampled dark earth, tufts of thorny scrub and dead twigs strewn about.
      for (let y = -110; y <= 110; y++) {
        for (let x = -110; x <= 110; x++) {
          const d = Math.hypot(x, y);
          if (d < 110 && bayer(cx + x, cy + y) < (1 - d / 110) * 0.4) set(cx + x, cy + y, C.stone0);
        }
      }
      for (let i = 0; i < 26; i++) {
        const a = rng() * TAU;
        const d = Math.sqrt(rng()) * 105;
        const x = cx + Math.cos(a) * d;
        const y = cy + Math.sin(a) * d;
        const spokes = 3 + Math.floor(rng() * 3);
        const turn = rng() * TAU;
        for (let k = 0; k < spokes; k++) {
          const b = turn + (k / spokes) * TAU + (rng() - 0.5) * 0.5;
          const len = 3 + rng() * 3;
          line(x, y, x + Math.cos(b) * len, y + Math.sin(b) * len, (lx, ly) => set(lx, ly, BRAMBLE.vine1));
          set(x + Math.cos(b) * (len + 1), y + Math.sin(b) * (len + 1), BRAMBLE.thorn);
        }
        set(x, y, BRAMBLE.edge);
      }
      for (let i = 0; i < 44; i++) {
        const a = rng() * TAU;
        const d = Math.sqrt(rng()) * 110;
        const x = cx + Math.cos(a) * d;
        const y = cy + Math.sin(a) * d;
        const b = rng() * TAU;
        const len = 3 + rng() * 5;
        line(x, y, x + Math.cos(b) * len, y + Math.sin(b) * len, (lx, ly) => set(lx, ly, BRAMBLE.stray));
        if (rng() < 0.6) set(x + Math.cos(b) * len * 0.5 - Math.sin(b) * 1.4, y + Math.sin(b) * len * 0.5 + Math.cos(b) * 1.4, BRAMBLE.vine1);
      }
      break;
    }
    case 'grotto': {
      // A carpet of spore dust and glowing moss across the Grotto's floor.
      for (let y = -90; y <= 90; y++) {
        for (let x = -230; x <= 230; x++) {
          const e = (x / 230) ** 2 + (y / 90) ** 2;
          if (e > 1) continue;
          const X = Math.round(cx + x);
          const Y = Math.round(cy + y + 10);
          const h = hash2(X, Y, 711);
          if (h < 0.05 * (1 - e)) set(X, Y, h < 0.012 ? C.mush : C.mushDim);
          else if (h > 0.985 - 0.04 * (1 - e)) set(X, Y, C.moss1);
        }
      }
      for (let i = 0; i < 10; i++) sprout(cx + (rng() - 0.5) * 400, cy + 10 + (rng() - 0.5) * 140, set, C.mush, C.moss1);
      break;
    }
    case 'bellcourt': {
      // A great bronze bell inlaid in the court's paving, cracked through, inside a ring of runes.
      for (const rr of [575, 548]) circle(cx, cy, Math.round(rr / P), (x, y) => set(x, y, C.rune));
      glyphRing(cx, cy, 561.5 / P, set, C.runeHi, 24);
      bellInlay(cx, cy, set, C);
      break;
    }
    case 'ossuary': {
      // Bones strewn down the hall's aisles, between the drifts of them, and the odd skull.
      for (let i = 0; i < 36; i++) {
        const x = cx + (rng() - 0.5) * 760;
        const y = cy + (rng() - 0.5) * 260;
        if (rng() < 0.2) skull(x, y, set);
        else bone(x, y, rng() * TAU, 3 + rng() * 3, set);
      }
      break;
    }
    case 'kings': {
      // A crown woven in gold into the runner at the head of the aisle, just in from the door.
      const rows = CROWN_BIG;
      const gx = Math.round(cx - rows[0].length / 2);
      const gy = Math.round(cy - 96);
      for (let y = 0; y < rows.length; y++) {
        for (let x = 0; x < rows[y].length; x++) {
          const ch = rows[y][x];
          if (ch !== '.') set(gx + x, gy + y, ch === 'g' ? CARPET.gold : ch === 'j' ? '#c8a0d8' : CARPET.deep);
        }
      }
      break;
    }
    case 'lake': {
      // The Frozen Lake: a drowned knight lying under the ice, seen dimly through it...
      frozenKnight(cx - 30, cy + 10, rng() * 0.6 - 0.3, setIce);
      // ...then long cracks running out across the ice, and bubbles trapped in it.
      for (let i = 0; i < 8; i++) {
        let x = cx + (rng() - 0.5) * 20;
        let y = cy + (rng() - 0.5) * 20;
        let a = (i / 8) * TAU + rng() * 0.5;
        const len = 30 + rng() * 70;
        for (let s = 0; s < len; s++) {
          setIce(x, y, ICE.crack);
          if (s % 9 === 4) setIce(x - Math.sin(a), y + Math.cos(a), ICE.shine);
          a += (rng() - 0.5) * 0.5;
          x += Math.cos(a);
          y += Math.sin(a);
        }
      }
      for (let i = 0; i < 18; i++) {
        const a = rng() * TAU;
        const d = 10 + rng() * 90;
        circle(Math.round(cx + Math.cos(a) * d), Math.round(cy + Math.sin(a) * d), 1 + Math.floor(rng() * 2), (x, y) => setIce(x, y, ICE.shine));
      }
      break;
    }
  }
}

/** Rune glyphs (sixteen unless told) round a circle of radius `r`. */
function glyphRing(cx: number, cy: number, r: number, set: Plot, hex: string, count = 16): void {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU;
    const gx = Math.round(cx + Math.cos(a) * r) - 1;
    const gy = Math.round(cy + Math.sin(a) * r) - 2;
    const glyph = GLYPHS[i % GLYPHS.length];
    for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if (glyph[y][x] === '1') set(gx + x, gy + y, hex);
  }
}

/** A glowing vein wandering out from (x, y) along `a`, forking once or twice, brightening at its knots. */
function vein(x: number, y: number, a: number, len: number, rng: () => number, set: Plot, dim: string, bright: string): void {
  for (let s = 0; s < len; s++) {
    set(x, y, s % 11 === 5 ? bright : dim);
    a += (rng() - 0.5) * 0.4;
    x += Math.cos(a);
    y += Math.sin(a);
    if (s > 10 && rng() < 0.03) vein(x, y, a + (rng() < 0.5 ? 0.7 : -0.7), (len - s) * 0.5, rng, set, dim, bright);
  }
  set(x, y, bright);
  set(x + 1, y, bright);
}

/** A tiny mushroom: a two-pixel cap over a stem. */
function sprout(x: number, y: number, set: Plot, cap: string, stem: string): void {
  set(x, y, cap);
  set(x + 1, y, cap);
  set(x, y + 1, stem);
}

/**
 * The Bell Court's inlay: a great bell of old bronze set flush in the paving, lit along its left
 * and dark down its right like a cast bell, bands round its waist and lip, its crown loop and
 * clapper, a verdigris bloom, and a crack running down through it.
 */
function bellInlay(cx: number, cy: number, set: Plot, C: FloorPalette): void {
  const S = 1.55;
  const half = (y: number) => (y < -24 ? Math.sqrt(Math.max(0, 100 - (y + 24) ** 2)) : y < 24 ? 10 + 14 * ((y + 24) / 48) ** 2 : 30);
  const inside = (x: number, y: number) => {
    const u = x / S;
    const v = y / S;
    return v >= -34 && v <= 30 && Math.abs(u) <= half(v);
  };
  for (let y = Math.floor(-38 * S); y <= 32 * S; y++) {
    for (let x = Math.floor(-32 * S); x <= 32 * S; x++) {
      if (!inside(x, y)) continue;
      const X = cx + x;
      const Y = cy + y;
      const v = y / S;
      const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
      if (edge) {
        set(X, Y, BRONZE.dark);
        continue;
      }
      // Lit like a cast bell: bright down its left, dark down its right.
      const k = x / (half(v) * S);
      let hex = k < -0.55 ? BRONZE.hi : k < -0.15 ? BRONZE.light : k < 0.5 ? BRONZE.mid : BRONZE.dark;
      if (k >= -0.55 && k < 0.5 && bayer(X, Y) < 0.25) hex = k < -0.15 ? BRONZE.hi : BRONZE.light;
      // Bands cast round its waist and its lip.
      if (Math.abs(v - 17) < 0.7 || Math.abs(v - 23) < 0.7) hex = BRONZE.dark;
      else if (Math.abs(v - 18.5) < 0.7 || Math.abs(v - 24.5) < 0.7) hex = BRONZE.hi;
      else if (Math.abs(v + 18) < 0.7) hex = BRONZE.dark;
      // Verdigris blooming in patches.
      if (hash2(X >> 1, Y >> 1, 731) < 0.08 && hex !== BRONZE.dark) hex = '#6fa890';
      set(X, Y, hex);
    }
  }
  // The crown loop on top, and the clapper.
  for (const [r, hex] of [
    [5, BRONZE.dark],
    [4, BRONZE.light],
  ] as const) {
    circle(Math.round(cx), Math.round(cy - 38 * S - 2), r, (x, y) => set(x, y, hex));
  }
  for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y <= 16) set(cx + x, cy + 27 * S + y, x * x + y * y > 9 ? BRONZE.dark : x + y < -1 ? BRONZE.hi : BRONZE.mid);
  // The crack, from the shoulder down through the lip, with a dark shadow beside it.
  const crack = [
    [-5, -30],
    [-2, -20],
    [-6, -12],
    [1, -2],
    [-2, 6],
    [5, 14],
    [3, 22],
    [9, 31],
  ];
  for (let i = 1; i < crack.length; i++) {
    const [ax, ay] = crack[i - 1];
    const [bx, by] = crack[i];
    line(cx + ax * S + 1, cy + ay * S, cx + bx * S + 1, cy + by * S, (x, y) => set(x, y, BRONZE.hi));
    line(cx + ax * S, cy + ay * S, cx + bx * S, cy + by * S, (x, y) => set(x, y, C.void, true));
  }
}

/** A knight drowned under the Frozen Lake, dim through the ice: helm, shoulders, arms, legs, the sword at his side. */
function frozenKnight(cx: number, cy: number, a: number, setIce: Plot): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const DIM = '#24467e';
  const DIMMER = '#2e548e';
  // In the knight's own frame: u along the body (head at -), v across it.
  const at = (u: number, v: number, hex: string) => setIce(cx + u * -s + v * c, cy + u * c + v * s, hex);
  for (let U = -38; U <= 35; U++) {
    for (let V = -18; V <= 18; V++) {
      // Drawn half as large again as its plan below.
      const u = U / 1.45;
      const v = V / 1.45;
      let hex = '';
      if (Math.hypot(u + 21, v) < 4.2) hex = DIM; // helm
      else if (u >= -16 && u <= 2 && Math.abs(v) <= 8 - Math.max(0, u + 6) * 0.25) hex = DIM; // body
      else if (u >= -15 && u <= -2 && Math.abs(Math.abs(v) - 10) < 1.6) hex = DIMMER; // arms
      else if (u > 2 && u <= 22 && Math.abs(Math.abs(v) - 3.2) < 1.8) hex = DIMMER; // legs
      else if (Math.abs(v + 12) < 0.8 && u > -12 && u < 20) hex = DIM; // sword
      else if (Math.abs(u + 9) < 0.8 && v > -14.5 && v < -9.5) hex = DIM; // its crossguard
      if (hex && (U * 7 + V * 3) % 5 !== 0) at(U, V, hex);
    }
  }
}
