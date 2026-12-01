/**
 * Things lying on the floor that nothing collides with, painted in over the ground: the props a
 * map places by hand, and what gathers by itself (rubble at the foot of ruined walls, lily pads
 * and reeds in standing water). All of it is seeded by world position, so it's seamless across
 * chunks and the same every run.
 */

import { hash2 } from '../../hash';
import type { MapLayout, Prop, PropKind } from '../../maps/types';
import { mulberry32, TAU } from '../../math';
import { nearestSolid, type Contact } from '../../terrain';
import { groundAt, groundHit, type PatchInfo } from './ground';
import { CHUNK, line, P, type Plot } from './paint';
import { BONE, ICE, WATER, type FloorPalette } from './palette';

/** Pixel stamps: rows of letters, each a colour (h light, m mid, d dark stone; s the shadow it casts; others its own). */
const STAMPS: Partial<Record<PropKind, string[]>> = {
  // Two dressed blocks, fallen one against the other.
  blocks: ['.hhhhhh......', 'hmmmmmmd.hhh.', 'hmmmmmmdhmmmd', 'hmmmmmmdhmmmd', 'ddddddddddddd', '.sssssssssss.'],
  // Pottery broken on the stones.
  shards: ['.oo....', 'opq..o.', '.q..op.', '...q.q.', 'po.....'],
  // The arch's wedge-shaped stones, fallen in a row.
  archStones: ['.hhh..hhhh..hhh.', 'hmmmd.hmmd.hmmmd', '.hmd..hmmd..hmd.', '..d....dd....d..', '.sss..ssss..sss.'],
};

/** Each stamp's own colours beyond the stone ones. */
const POTTERY = { o: '#a8582e', p: '#d88a4a', q: '#6a3018' };

/** Paints every prop and gathered detail reaching into the chunk at (X0, Y0) with `set` (`patches`: the ground patches reaching it). */
export function paintProps(map: MapLayout, C: FloorPalette, X0: number, Y0: number, set: Plot, patches: PatchInfo[]): void {
  const stone = { h: C.wallHi, m: C.wall2, d: C.wall0, s: C.void };
  for (const p of map.props) {
    const x = Math.round(p.x / P);
    const y = Math.round(p.y / P);
    if (x < X0 - 24 || x > X0 + CHUNK + 24 || y < Y0 - 24 || y > Y0 + CHUNK + 24) continue;
    if (p.kind === 'skulls') skullHeap(x, y, set);
    else if (p.kind === 'bones') boneScatter(x, y, set);
    else if (p.kind === 'iceChunks') iceChunks(x, y, set, C);
    else if (p.kind === 'shrooms') shrooms(x, y, set, C);
    else if (p.kind === 'puffballs') puffballs(x, y, set);
    else stamp(p, x, y, stone, set);
  }
  rubble(map, C, X0, Y0, set);
  const water = patches.filter((p) => p.patch.name === 'water');
  if (water.length > 0) waterLife(water, X0, Y0, set);
}

function stamp(p: Prop, x: number, y: number, colours: Record<string, string>, set: Plot): void {
  const rows = STAMPS[p.kind];
  if (!rows) return;
  // Turned a half turn, a prop reads mirrored: enough variety for things lying about.
  const flip = Math.cos(p.a ?? 0) < 0;
  const w = Math.max(...rows.map((r) => r.length));
  const x0 = x - Math.floor(w / 2);
  const y0 = y - Math.floor(rows.length / 2);
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const ch = row[flip ? row.length - 1 - i : i];
      const hex = colours[ch] ?? POTTERY[ch as keyof typeof POTTERY];
      if (hex) set(x0 + i, y0 + j, hex);
    }
  });
}

/** A bone on the floor: a shaft with knobbed ends, lit along one side, its shadow cast below. */
export function bone(x: number, y: number, a: number, len: number, set: Plot): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const x1 = x + c * len;
  const y1 = y + s * len;
  line(x + 1, y + 1, x1 + 1, y1 + 1, (lx, ly) => set(lx, ly, BONE.dark));
  line(x, y, x1, y1, (lx, ly) => set(lx, ly, BONE.mid));
  for (const [ex, ey] of [
    [x, y],
    [x1, y1],
  ]) {
    set(ex - s, ey + c, BONE.hi);
    set(ex + s, ey - c, BONE.lo);
  }
}

/** A skull on the floor, seen from above: a dome with two dark sockets. */
export function skull(x: number, y: number, set: Plot): void {
  const rows = ['.hh.', 'hmmh', 'dmmd', '.ml.'];
  const col: Record<string, string> = { h: BONE.hi, m: BONE.mid, l: BONE.lo, d: BONE.dark };
  for (let j = 0; j < rows.length; j++) for (let i = 0; i < 4; i++) if (col[rows[j][i]]) set(x + i, y + j, col[rows[j][i]]);
  set(x + 1, y + 4, BONE.dark);
  set(x + 2, y + 4, BONE.dark);
}

/** A skull facing out of a heap: a lit crown, two sockets and a nose, a row of teeth. */
const SKULL_FACE = ['.hhh.', 'hmmmh', 'momom', 'mmnmm', '.lnl.', '..l..'];
/** Skulls heaped against a wall: rows of them stacked, each row set back and half a skull over. */
function skullHeap(x: number, y: number, set: Plot): void {
  const col: Record<string, string> = { h: BONE.hi, m: BONE.mid, l: BONE.lo, o: BONE.socket, n: BONE.dark };
  // Back to front: the top of the heap first, so the skulls in front lie over the ones behind.
  const at: [number, number][] = [
    [0, -8],
    [-3, -4],
    [3, -4],
    [-6, 0],
    [0, 0],
    [6, 0],
  ];
  for (let k = 0; k < at.length; k++) {
    const [ox, oy] = at[k];
    for (let j = 0; j < SKULL_FACE.length; j++) {
      for (let i = 0; i < 5; i++) {
        const hex = col[SKULL_FACE[j][i]];
        if (hex) set(x + ox + i - 2, y + oy + j - 3, hex);
      }
    }
  }
  // The heap's shadow on the floor in front of it.
  for (let i = -8; i <= 8; i++) set(x + i, y + 4, BONE.socket);
  for (let i = -6; i <= 6; i++) if ((i & 1) === 0) set(x + i, y + 5, BONE.socket);
}

/** Bones lying where they fell: a few long bones at all angles round a skull. */
function boneScatter(x: number, y: number, set: Plot): void {
  const rng = mulberry32(Math.floor(x * 31 + y * 17));
  for (let i = 0; i < 5; i++) {
    const a = rng() * TAU;
    const d = 2 + rng() * 6;
    bone(x + Math.cos(a) * d, y + Math.sin(a) * d, rng() * TAU, 3 + rng() * 3, set);
  }
  skull(x - 2, y - 2, set);
}

/** Broken ice lying about: a few angular chunks, each lit on top with a dark edge, a glint and a shadow. */
function iceChunks(x: number, y: number, set: Plot, C: FloorPalette): void {
  const rng = mulberry32(Math.floor(x * 13 + y * 29));
  for (let k = 0; k < 6; k++) {
    const cx = x + (rng() - 0.5) * 18;
    const cy = y + (rng() - 0.5) * 10;
    const w = 2 + Math.floor(rng() * 4);
    const h = 2 + Math.floor(rng() * 2);
    const lean = rng() < 0.5 ? -1 : 1;
    for (let j = 0; j <= h + 1; j++) {
      for (let i = 0; i <= w + 1; i++) {
        // An irregular block: its corners cut off on a slant.
        const cutTop = j === 0 && (lean > 0 ? i === 0 : i === w);
        if (cutTop) continue;
        const X = Math.round(cx + i);
        const Y = Math.round(cy + j);
        if (j === h + 1 || i === w + 1) set(X, Y, j === h + 1 && i > 0 ? C.void : ICE.edge);
        else if (j === 0 || i === 0) set(X, Y, ICE.rim);
        else set(X, Y, j === h ? ICE.sheet0 : ICE.sheet1);
      }
    }
    set(Math.round(cx + 1), Math.round(cy + 1), ICE.shine);
  }
}

/** A cluster of little glowcaps: each a domed cap on a pale stem, lit on top, its glow on the ground round it. */
function shrooms(x: number, y: number, set: Plot, C: FloorPalette): void {
  const rng = mulberry32(Math.floor(x * 7 + y * 41));
  const count = 4 + Math.floor(rng() * 4);
  const caps: [number, number, number][] = [];
  for (let k = 0; k < count; k++) caps.push([Math.round(x + (rng() - 0.5) * 16), Math.round(y + (rng() - 0.5) * 10), rng() < 0.35 ? 2 : 1]);
  // Back to front, so the caps in front lie over those behind.
  caps.sort((a, b) => a[1] - b[1]);
  // Their glow on the ground first.
  for (const [cx, cy] of caps) glowcapGlow(cx, cy, set, C.torchGlow2);
  for (const [cx, cy, size] of caps) glowcap(cx, cy, size, set, C, false);
}

/** The glow a little glowcap casts on the ground round it (drawn before the cap). */
export function glowcapGlow(cx: number, cy: number, set: Plot, hex: string): void {
  for (let j = -3; j <= 4; j++) for (let i = -4; i <= 4; i++) if (i * i + j * j < 14 && (i + j) % 2 === 0) set(cx + i, cy + j + 1, hex);
}

/** A little glowcap (size 1 or 2): a domed cap on a pale stem, lit on top, its rim glowing; teal, or magenta. */
export function glowcap(cx: number, cy: number, size: number, set: Plot, C: FloorPalette, magenta: boolean): void {
  const [dark, mid, lit, top] = magenta ? ['#5a1450', '#86286f', '#ff8ad8', '#ffe2f6'] : ['#163e3c', '#215c56', '#7ef0d6', '#c8fff0'];
  for (let j = 1; j <= size + 1; j++) set(cx, cy + j, '#9a9480');
  for (let i = -size - 1; i <= size + 1; i++) {
    set(cx + i, cy, Math.abs(i) === size + 1 ? (magenta ? C.mush : C.runeHi) : mid);
    if (Math.abs(i) <= size) set(cx + i, cy - 1, i < 0 ? lit : dark);
  }
  if (size > 1) for (let i = -1; i <= 1; i++) set(cx + i, cy - 2, i <= 0 ? top : mid);
}

/** Puffballs: two or three pale balls sitting on the earth, lit on their upper left, a dark mouth on some, each with its shadow. */
function puffballs(x: number, y: number, set: Plot): void {
  const rng = mulberry32(Math.floor(x * 11 + y * 23));
  const count = 2 + Math.floor(rng() * 2);
  for (let k = 0; k < count; k++) {
    const cx = x + (rng() - 0.5) * 12;
    const cy = y + (rng() - 0.5) * 8;
    const r = 2 + rng() * 1.8;
    const mouth = rng() < 0.4;
    for (let j = -4; j <= 5; j++) {
      for (let i = -4; i <= 5; i++) {
        const dx = i + 0.5 - (cx - Math.floor(cx));
        const dy = j + 0.5 - (cy - Math.floor(cy));
        const dd = Math.hypot(dx, dy);
        const X = Math.floor(cx) + i;
        const Y = Math.floor(cy) + j;
        if (dd < r) {
          if (mouth && Math.hypot(dx + 0.3, dy + r * 0.45) < 0.9) set(X, Y, '#3a3428');
          else set(X, Y, dx + dy < -r * 0.6 ? '#f0ead8' : dx + dy < r * 0.3 ? '#cfc6ae' : '#8e866e');
        } else if (Math.hypot(dx - 1, dy - 1) < r) set(X, Y, '#081614');
      }
    }
  }
}

const near: Contact = { d: 0, nx: 0, ny: -1, solid: null };

/** Rubble at the foot of fallen walls and round heaps of it: broken stones, lit on top, each with its shadow. */
function rubble(map: MapLayout, C: FloorPalette, X0: number, Y0: number, set: Plot): void {
  const S = 5;
  for (let j = Math.floor(Y0 / S) - 3; j <= Math.ceil((Y0 + CHUNK) / S) + 3; j++) {
    for (let i = Math.floor(X0 / S) - 3; i <= Math.ceil((X0 + CHUNK) / S) + 3; i++) {
      const h = hash2(i, j, 851);
      if (h > 0.55) continue;
      const x = i * S + Math.floor(hash2(i, j, 852) * S);
      const y = j * S + Math.floor(hash2(i, j, 853) * S);
      const c = nearestSolid(map.index, (x + 0.5) * P, (y + 0.5) * P, near);
      if (!c.solid || (c.solid.name !== 'ruin' && c.solid.name !== 'rubble')) continue;
      const d = c.d / P;
      if (d < 2 || d > 14 || h > 0.55 * (1 - d / 14)) continue;
      const big = hash2(i, j, 854) < 0.4;
      set(x, y, C.wallHi);
      set(x + 1, y, big ? C.wallHi : C.wall2);
      set(x, y + 1, C.wall2);
      set(x + 1, y + 1, C.wall0);
      if (big) {
        set(x + 2, y, C.wall2);
        set(x + 2, y + 1, C.wall0);
      }
      set(x + 1, y + 2, C.void);
      if (big) set(x + 2, y + 2, C.void);
    }
  }
}

/** Lily pads (now and then in flower) out on standing water, and reeds along its edges. */
function waterLife(water: PatchInfo[], X0: number, Y0: number, set: Plot): void {
  const S = 9;
  for (let j = Math.floor(Y0 / S) - 2; j <= Math.ceil((Y0 + CHUNK) / S) + 2; j++) {
    for (let i = Math.floor(X0 / S) - 2; i <= Math.ceil((X0 + CHUNK) / S) + 2; i++) {
      if (hash2(i, j, 861) > 0.2) continue;
      const x = i * S + Math.floor(hash2(i, j, 862) * (S - 4));
      const y = j * S + Math.floor(hash2(i, j, 863) * (S - 3));
      if (!groundAt(water, x, y) || groundHit.d > -6) continue;
      // A pad: a round leaf with a notch cut to its middle, lit along its top.
      const pad = ['.lll.', 'lLLhl', 'lL.Ll', '.lll.'];
      const col: Record<string, string> = { l: WATER.lily0, L: WATER.lily1, h: WATER.lilyHi };
      pad.forEach((row, b) => [...row].forEach((ch, a) => col[ch] && set(x + a, y + b, col[ch])));
      if (hash2(i, j, 864) < 0.25) {
        set(x + 1, y + 1, WATER.bloom);
        set(x + 2, y + 1, WATER.bloom);
      }
    }
  }
  const R = 4;
  for (let j = Math.floor(Y0 / R) - 2; j <= Math.ceil((Y0 + CHUNK) / R) + 2; j++) {
    for (let i = Math.floor(X0 / R) - 2; i <= Math.ceil((X0 + CHUNK) / R) + 2; i++) {
      if (hash2(i, j, 871) > 0.3) continue;
      const x = i * R + Math.floor(hash2(i, j, 872) * R);
      const y = j * R + Math.floor(hash2(i, j, 873) * R);
      if (!groundAt(water, x, y) || groundHit.d < -3) continue;
      // A clump of reeds standing up out of the shallows.
      const tall = 3 + Math.floor(hash2(i, j, 874) * 3);
      for (let k = 0; k < tall; k++) set(x, y - k, k === tall - 1 ? WATER.reedHi : WATER.reed);
      if (hash2(i, j, 875) < 0.5) for (let k = 0; k < tall - 1; k++) set(x + 1, y - k, WATER.reed);
    }
  }
}
