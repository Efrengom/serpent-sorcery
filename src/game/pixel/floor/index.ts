/** The pixel floor: each map's floor and stonework, painted chunk by chunk and cached. */

import type { AnyShape, Hazard, HazardKind, MapLayout, Solid } from '../../maps/types';
import { hash2 } from '../../hash';
import { mulberry32, TAU } from '../../math';
import { clearanceAt, nearestSolid, solidBounds, type Contact } from '../../terrain';
import { bayer, createCanvas, hexRgb } from '../bake';
import { PX } from '../palette';
import { besideBridge, bridgeInfo, bridgePixel, bridgeReaches, type BridgeInfo } from './bridges';
import { flagstone, groundAt, groundHit, groundPixel, patchesNear, patchInfo, type PatchInfo } from './ground';
import { hazardPixel, icicleVentPixel, shorePixel, sporeVentPixel } from './hazards';
import { LANDMARK_REACH, paintLandmark } from './landmarks';
import { CHUNK, P, T, tileAt, type Plot } from './paint';
import { LAVA, PALETTES, RUINS, type FloorPalette } from './palette';
import { paintProps } from './props';
import { frontPixel, icePrismPixel, setGiant, solidHeight, spirePixel, topPixel, type Giant } from './stone';

/** Rows painted per step of an unfinished chunk, so painting can be spread over frames. */
const BAND = 32;

/** A chunk being painted: its pixels, and the details placed ahead of the per-pixel pass. */
interface Job {
  key: number;
  X0: number;
  Y0: number;
  img: ImageData;
  /** Pixel colours placed by details (runes, cracks, pebbles, moss), by local index. */
  marks: Map<number, string>;
  /** Grout-like pixels (cracks) that moss grows in. */
  groutMarks: Set<number>;
  /** Details on ice (the Frozen Lake's cracks), by local index. */
  iceMarks: Map<number, string>;
  /** Pixels laid over any ground patch: landmarks' floor art and props. */
  over: Map<number, string>;
  torches: { x: number; y: number }[];
  /** Whether any hazard ground, or any ground patch, reaches into this chunk. */
  hazards: boolean;
  /** Per 16×16 block, the ground patches that can reach it (null where none can, or none reach the chunk). */
  blocks: (PatchInfo[] | null)[] | null;
  /** The bridges (or their shadows) reaching into this chunk, or null. */
  bridges: BridgeInfo[] | null;
  /** Deep lava pixels the heat shimmers over, by local index: at its faintest, and the next level up. */
  heat: [number[], number[]];
  row: number;
}

/** How far (art pixels) the tallest solid's shadow reaches, and lava's glow on the ground round it. */
const SHADOW_REACH = 16;
const LAVA_GLOW = 14;
/** How far a glowcap's light reaches over the floor round it, and the Fallen Giant's magenta. */
const GLOW_REACH = 16;
const STALK_GLOW = ['#16443e', '#1f6254'];
const CAP_GLOW = ['#2e1230', '#4a1a46'];

const darker = new Map<string, string>();
/** A colour in shadow (cached): darkened to 55% of itself, for ground of any colour. */
function darken(hex: string): string {
  const f = 0.55;
  const key = hex;
  let out = darker.get(key);
  if (!out) {
    const [r, g, b] = hexRgb(hex);
    const c = (v: number) => Math.round(v * f).toString(16).padStart(2, '0');
    out = `#${c(r)}${c(g)}${c(b)}`;
    darker.set(key, out);
  }
  return out;
}

/**
 * The pixel floor of a map, painted chunk by chunk (256×256 art pixels) and cached. Chunks
 * entering the view are painted at once; the ring just outside is painted a band at a time
 * within a small per-frame budget, ahead of need.
 */
export class PixelFloor {
  private chunks = new Map<number, HTMLCanvasElement>();
  /** Each painted chunk's heat shimmer over its lava, at two levels (null where it has none). */
  private heat = new Map<number, [HTMLCanvasElement, HTMLCanvasElement]>();
  private job: Job | null = null;
  private readonly C: FloorPalette;
  private readonly cols: number;
  private readonly rows: number;
  private readonly hit: Contact = { d: 0, nx: 0, ny: -1, solid: null };
  private readonly hazHit: Contact = { d: 0, nx: 0, ny: -1, solid: null };
  private readonly lift: Contact = { d: 0, nx: 0, ny: -1, solid: null };
  private readonly shade: Contact = { d: 0, nx: 0, ny: -1, solid: null };
  /** Torch positions in art pixels (their flames are animated by the renderer). */
  readonly torches: { x: number; y: number }[];
  /** The map's ground patches, with what's worked out once for each. */
  private readonly patches: PatchInfo[];
  private readonly bridges: BridgeInfo[];
  /** Where the map's Fallen Giant lies (its longest stalk lying down), or null. */
  private readonly giant: Giant | null;

  constructor(
    private readonly map: MapLayout,
    private readonly area: number,
  ) {
    this.C = PALETTES[area] ?? RUINS;
    this.cols = Math.ceil(map.width / P / CHUNK);
    this.rows = Math.ceil(map.height / P / CHUNK);
    this.torches = map.torches.map((t) => ({ x: Math.round(t.x / P), y: Math.round(t.y / P) }));
    this.patches = map.ground.map((g, i) => patchInfo(g, i));
    this.bridges = map.bridges.map(bridgeInfo);
    const stalks = map.solids.flatMap((s) => (s.name === 'stalk' && s.shape === 'capsule' ? [s] : []));
    const long = stalks.sort((a, b) => Math.hypot(b.bx - b.ax, b.by - b.ay) - Math.hypot(a.bx - a.ax, a.by - a.ay))[0];
    const len = long ? Math.hypot(long.bx - long.ax, long.by - long.ay) : 0;
    this.giant = long ? { tx: long.bx / P, ty: long.by / P, ux: (long.bx - long.ax) / len, uy: (long.by - long.ay) / len } : null;
  }

  /** Draws the chunks covering art-pixel rect [x0, x1) × [y0, y1), painting any that are missing. */
  draw(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
    const c0 = Math.max(0, Math.floor(x0 / CHUNK));
    const r0 = Math.max(0, Math.floor(y0 / CHUNK));
    const c1 = Math.min(this.cols - 1, Math.floor((x1 - 1) / CHUNK));
    const r1 = Math.min(this.rows - 1, Math.floor((y1 - 1) / CHUNK));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) ctx.drawImage(this.chunk(c, r), c * CHUNK, r * CHUNK);
    const keep = 2 * (c1 - c0 + 3) * (r1 - r0 + 3);
    while (this.chunks.size > keep) {
      const old = this.chunks.keys().next().value!;
      this.chunks.delete(old);
      this.heat.delete(old);
    }
  }

  /**
   * Lava's breathing heat over the chunks covering the rect (drawn after them): `level` 0 shows
   * none, 1 a faint dither of light over the melt, 2 twice as much. The shore's crust is left dark.
   */
  drawHeat(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, level: number): void {
    if (level <= 0 || this.heat.size === 0) return;
    const c0 = Math.max(0, Math.floor(x0 / CHUNK));
    const r0 = Math.max(0, Math.floor(y0 / CHUNK));
    const c1 = Math.min(this.cols - 1, Math.floor((x1 - 1) / CHUNK));
    const r1 = Math.min(this.rows - 1, Math.floor((y1 - 1) / CHUNK));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const h = this.heat.get(r * this.cols + c);
        if (!h) continue;
        ctx.drawImage(h[0], c * CHUNK, r * CHUNK);
        if (level >= 2) ctx.drawImage(h[1], c * CHUNK, r * CHUNK);
      }
    }
  }

  /** Paints ahead into the ring of chunks around the view, for up to `budgetMs`. */
  prefetch(x0: number, y0: number, x1: number, y1: number, budgetMs: number): void {
    const end = performance.now() + budgetMs;
    while (performance.now() < end) {
      if (!this.job) {
        const next = this.missingAround(x0, y0, x1, y1);
        if (next === null) return;
        this.job = this.start(next % this.cols, Math.floor(next / this.cols));
      }
      this.paintBand(this.job);
      if (this.job.row >= CHUNK) this.finish(this.job);
    }
  }

  private missingAround(x0: number, y0: number, x1: number, y1: number): number | null {
    const c0 = Math.max(0, Math.floor(x0 / CHUNK) - 1);
    const r0 = Math.max(0, Math.floor(y0 / CHUNK) - 1);
    const c1 = Math.min(this.cols - 1, Math.floor((x1 - 1) / CHUNK) + 1);
    const r1 = Math.min(this.rows - 1, Math.floor((y1 - 1) / CHUNK) + 1);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (!this.chunks.has(r * this.cols + c)) return r * this.cols + c;
    return null;
  }

  private chunk(c: number, r: number): HTMLCanvasElement {
    const key = r * this.cols + c;
    let canvas = this.chunks.get(key);
    if (canvas) {
      this.chunks.delete(key);
      this.chunks.set(key, canvas);
      return canvas;
    }
    // Needed now: finish it in one go (picking up the background job if it's this chunk).
    const job = this.job?.key === key ? this.job : this.start(c, r);
    while (job.row < CHUNK) this.paintBand(job);
    canvas = this.finish(job);
    return canvas;
  }

  private finish(job: Job): HTMLCanvasElement {
    const canvas = createCanvas(CHUNK, CHUNK);
    canvas.getContext('2d')!.putImageData(job.img, 0, 0);
    this.chunks.set(job.key, canvas);
    if (job.heat[0].length + job.heat[1].length > 0) this.heat.set(job.key, [heatLayer(job.heat[0]), heatLayer(job.heat[1])]);
    else this.heat.delete(job.key);
    if (this.job === job) this.job = null;
    return canvas;
  }

  /** Places the details that span several pixels, ahead of the per-pixel pass. */
  private start(c: number, r: number): Job {
    const C = this.C;
    const X0 = c * CHUNK;
    const Y0 = r * CHUNK;
    const marks = new Map<number, string>();
    const groutMarks = new Set<number>();
    const iceMarks = new Map<number, string>();
    const over = new Map<number, string>();
    const setOver: Plot = (x, y, hex) => {
      x = Math.round(x) - X0;
      y = Math.round(y) - Y0;
      if (x >= 0 && y >= 0 && x < CHUNK && y < CHUNK) over.set(y * CHUNK + x, hex);
    };
    const set: Plot = (x, y, hex, grout = false) => {
      x = Math.round(x) - X0;
      y = Math.round(y) - Y0;
      if (x < 0 || y < 0 || x >= CHUNK || y >= CHUNK) return;
      marks.set(y * CHUNK + x, hex);
      if (grout) groutMarks.add(y * CHUNK + x);
    };
    const setIce: Plot = (x, y, hex) => {
      x = Math.round(x) - X0;
      y = Math.round(y) - Y0;
      if (x >= 0 && y >= 0 && x < CHUNK && y < CHUNK) iceMarks.set(y * CHUNK + x, hex);
    };
    const salt = this.area * 101;

    if (C.ground === 'flag') {
      // Cracks and chipped corners, per flagstone (tiles just outside the chunk can reach in).
      for (let row = Math.floor(Y0 / T) - 1; row <= Math.floor((Y0 + CHUNK) / T); row++) {
        const off = (row & 1) * (T / 2);
        for (let col = Math.floor((X0 - off) / T) - 1; col <= Math.floor((X0 + CHUNK - off) / T); col++) {
          const x0 = col * T + off;
          const y0 = row * T;
          if (hash2(col, row, salt + 1) < (C.lava ? 0.3 : 0.15)) {
            const rng = mulberry32(Math.floor(hash2(col, row, salt + 2) * 1e9));
            let cx = x0 + 4 + Math.floor(rng() * 8);
            let cy = y0 + 4 + Math.floor(rng() * 8);
            const steps = 4 + Math.floor(rng() * 5);
            const bias = rng() < 0.5 ? 1 : -1;
            for (let s = 0; s < steps; s++) {
              set(cx, cy, C.lava && s % 3 === 1 ? (C.lavaHot ?? C.lava) : (C.lava ?? C.grout), true);
              cx += rng() < 0.6 ? bias : 0;
              cy += rng() < 0.6 ? 1 : 0;
            }
          }
          if (hash2(col, row, salt + 3) < 0.12) {
            set(x0 + 1, y0 + 1, C.grout, true);
            set(x0 + 2, y0 + 1, C.grout, true);
            set(x0 + 1, y0 + 2, C.grout, true);
          }
        }
      }
    } else {
      // Mycelium: pale threads wandering over the earth, branching now and then, with a glowing knot at some ends.
      for (let j = Math.floor(Y0 / 24) - 1; j <= Math.floor((Y0 + CHUNK) / 24) + 1; j++) {
        for (let i = Math.floor(X0 / 24) - 1; i <= Math.floor((X0 + CHUNK) / 24) + 1; i++) {
          if (hash2(i, j, salt + 1) > 0.45) continue;
          const rng = mulberry32(Math.floor(hash2(i, j, salt + 2) * 1e9));
          let x = i * 24 + rng() * 24;
          let y = j * 24 + rng() * 24;
          let a = rng() * TAU;
          const steps = 10 + Math.floor(rng() * 16);
          for (let s = 0; s < steps; s++) {
            set(x, y, s === steps - 1 && rng() < 0.4 ? C.runeHi : C.rune);
            a += (rng() - 0.5) * 0.9;
            x += Math.cos(a);
            y += Math.sin(a);
            if (rng() < 0.08) {
              const b = a + (rng() < 0.5 ? 1 : -1) * 0.9;
              for (let k = 1; k <= 3; k++) set(x + Math.cos(b) * k, y + Math.sin(b) * k, C.rune);
            }
          }
        }
      }
    }

    // Vents: an eruption's blackened crater, a spore vent's glowing pit, or the frost-marked spot icicles fall on.
    const vent = this.map.def.vent;
    for (const v of this.map.vents) {
      const vx = Math.round(v.x / P);
      const vy = Math.round(v.y / P);
      if (vx < X0 - 20 || vx > X0 + CHUNK + 20 || vy < Y0 - 20 || vy > Y0 + CHUNK + 20) continue;
      for (let y = -13; y <= 13; y++) {
        for (let x = -13; x <= 13; x++) {
          const r = Math.hypot(x, y * 1.1);
          if (r > 13) continue;
          const X = vx + x;
          const Y = vy + y;
          if (vent === 'vent') {
            set(X, Y, r < 3.5 ? LAVA.rim : r < 6.5 ? LAVA.melt : r < 11.5 ? (bayer(X, Y) < 0.2 ? C.stone0 : '#2a120c') : y < 0 ? C.stoneHi : C.stone0, true);
          } else if (vent === 'spores') {
            const hex = sporeVentPixel(C, X, Y, x, y, r);
            if (hex) set(X, Y, hex);
          } else {
            const hex = icicleVentPixel(C, X, Y, x, y, r);
            if (hex) set(X, Y, hex, hex === C.grout);
          }
        }
      }
    }

    // Landmarks: their own floor art (the plaza's summoning circle, the Caldera's ring, the Glowcap Ring, the Bell Court's bell...).
    for (const l of this.map.landmarks) {
      const reach = LANDMARK_REACH[l.kind];
      if (!reach) continue;
      const cx = Math.round(l.x / P);
      const cy = Math.round(l.y / P);
      if (cx < X0 - reach || cx > X0 + CHUNK + reach || cy < Y0 - reach || cy > Y0 + CHUNK + reach) continue;
      paintLandmark(C, l, cx, cy, setOver, setIce);
    }
    // Props, over everything else on the floor.
    // The ground patches that can reach this chunk, then each 16×16 block of it.
    const near = patchesNear(this.patches, X0 + CHUNK / 2, Y0 + CHUNK / 2, CHUNK * 0.71 + 1);
    const blocks = near.length > 0 ? Array.from({ length: (CHUNK / 16) ** 2 }, (_, b) => {
      const list = patchesNear(near, X0 + (b % (CHUNK / 16)) * 16 + 8, Y0 + Math.floor(b / (CHUNK / 16)) * 16 + 8, 11.4);
      return list.length > 0 ? list : null;
    }) : null;
    paintProps(this.map, C, X0, Y0, setOver, near);

    // Pebbles and glowing mushrooms (ice crystals in the Catacombs) where floor meets stone; moss blobs, thickest against it.
    const index = this.map.index;
    const soil = C.ground === 'soil';
    for (let j = Math.floor(Y0 / 6) - 1; j <= Math.ceil((Y0 + CHUNK) / 6); j++) {
      for (let i = Math.floor(X0 / 6) - 1; i <= Math.ceil((X0 + CHUNK) / 6); i++) {
        const h = hash2(i, j, salt + 4);
        if (h > 0.2) continue;
        const x = i * 6 + Math.floor(hash2(i, j, salt + 5) * 6);
        const y = j * 6 + Math.floor(hash2(i, j, salt + 6) * 6);
        const d = nearestSolid(index, x * P, y * P, this.hit).d;
        if (d < 4 || d > 45) continue;
        if (h < 0.03) {
          set(x, y, C.mush);
          set(x, y + 1, C.mushDim);
          if (h < 0.018) {
            set(x + 2, y + 1, C.mushDim);
            set(x + 2, y + 2, C.moss1);
          }
        } else {
          set(x, y, C.stone0);
          set(x + 1, y, C.stone0);
          set(x, y - 1, C.stoneHi);
          if (h < 0.1) set(x + 1, y - 1, C.stone3);
        }
      }
    }
    for (let j = Math.floor(Y0 / 64) - 1; j <= Math.floor((Y0 + CHUNK) / 64) + 1; j++) {
      for (let i = Math.floor(X0 / 64) - 1; i <= Math.floor((X0 + CHUNK) / 64) + 1; i++) {
        const mx = (i + hash2(i, j, salt + 7)) * 64;
        const my = (j + hash2(i, j, salt + 8)) * 64;
        const near = nearestSolid(index, mx * P, my * P, this.hit).d < 150;
        if (hash2(i, j, salt + 9) > (near ? 0.6 : soil ? 0.2 : 0.06)) continue;
        const r = 7 + hash2(i, j, salt + 10) * 11;
        for (let y = Math.floor(my - r); y <= my + r; y++) {
          for (let x = Math.floor(mx - r); x <= mx + r; x++) {
            const dd = Math.hypot(x - mx, y - my);
            if (dd > r) continue;
            const k = 1 - dd / r;
            const lx = x - X0;
            const ly = y - Y0;
            if (lx < 0 || ly < 0 || lx >= CHUNK || ly >= CHUNK) continue;
            const li = ly * CHUNK + lx;
            if (soil) {
              // Moss carpets bare earth in soft patches, brightest at their hearts.
              if (!marks.has(li) && hash2(x, y, salt + 11) < k * 0.85) marks.set(li, k > 0.5 && hash2(x, y, salt + 12) < 0.55 ? C.moss1 : C.moss0);
              continue;
            }
            const t = tileAt(x, y);
            const grout = t.dx === 0 || t.dy === 0 || groutMarks.has(li);
            if (grout) {
              if (hash2(x, y, salt + 11) < k * 1.3) marks.set(li, C.moss1);
            } else if ((t.dx === 1 || t.dy === 1 || t.dx === T - 1 || t.dy === T - 1) && hash2(x, y, salt + 12) < k * 0.55 && !marks.has(li)) {
              marks.set(li, C.moss0);
            }
          }
        }
      }
    }

    const torches = this.torches.filter((t) => t.x > X0 - 40 && t.x < X0 + CHUNK + 40 && t.y > Y0 - 40 && t.y < Y0 + CHUNK + 40);
    const reaches = (s: AnyShape, m: number) => {
      const b = solidBounds(s);
      return b.x1 / P > X0 - m && b.x0 / P < X0 + CHUNK + m && b.y1 / P > Y0 - m && b.y0 / P < Y0 + CHUNK + m;
    };
    // (Lava's glow reaches past its shore.)
    const hazards = this.map.hazards.some((h) => reaches(h, LAVA_GLOW + 2));
    const bridges = this.bridges.filter((b) => bridgeReaches(b, X0, Y0, X0 + CHUNK, Y0 + CHUNK));
    return { key: r * this.cols + c, X0, Y0, img: new ImageData(CHUNK, CHUNK), marks, groutMarks, iceMarks, over, torches, hazards, blocks, bridges: bridges.length > 0 ? bridges : null, heat: [[], []], row: 0 };
  }

  /** Paints the next band of rows of a chunk: stonework, then floor with its details and shadows. */
  private paintBand(job: Job): void {
    const C = this.C;
    const data = job.img.data;
    const index = this.map.index;
    const hit = this.hit;
    const salt = this.area * 101;
    const end = Math.min(CHUNK, job.row + BAND);
    setGiant(this.giant);
    for (let ly = job.row; ly < end; ly++) {
      const Y = job.Y0 + ly;
      for (let lx = 0; lx < CHUNK; lx++) {
        const X = job.X0 + lx;
        const li = ly * CHUNK + lx;
        const c = nearestSolid(index, (X + 0.5) * P, (Y + 0.5) * P, hit);
        const d = c.d / P;
        const hz = job.hazards ? nearestSolid(this.map.hazardIndex!, (X + 0.5) * P, (Y + 0.5) * P, this.hazHit) : null;
        const ld = hz ? hz.d / P : Infinity;
        const kind: HazardKind = (hz?.solid as Hazard | null)?.name ?? 'lava';
        const deck = job.bridges ? bridgePixel(job.bridges, X, Y) : null;
        let hex: string;
        if (c.solid && d < 0) hex = this.solid(c.solid as Solid, X, Y, d, c.nx, c.ny);
        else if (c.solid && d < 1) hex = PX.ink;
        else if (deck) hex = deck;
        else if (ld < 0) {
          hex = (kind === 'ice' ? job.iceMarks.get(li) : undefined) ?? hazardPixel(kind, X, Y, ld > -2.4 ? this.hazardDepth(X, Y, ld) : ld);
          if (kind === 'lava') {
            // The heat shimmers over the melt, not its crusted shore.
            if (ld < -2.5) {
              const b = bayer(X, Y);
              if (b < 0.125) job.heat[0].push(li);
              else if (b < 0.25) job.heat[1].push(li);
            }
            if (job.bridges) hex = besideBridge(job.bridges, X, Y, hex);
          }
        } else {
          const shore = ld < 3 ? shorePixel(kind, X, Y, ld) : null;
          if (shore) hex = shore;
          else {
            // Landmark art and props lie over everything; a ground patch covers the floor's own details.
            const top = job.over.get(li);
            const list = top === undefined && job.blocks ? job.blocks[(ly >> 4) * (CHUNK >> 4) + (lx >> 4)] : null;
            const g = !!list && groundAt(list, X, Y);
            hex = top ?? (g ? groundPixel(C, groundHit.patch!, X, Y, groundHit.d, salt) : (job.marks.get(li) ?? flagstone(C, X, Y, salt)));
            const grout = hex === C.grout || job.groutMarks.has(li);
            // Torch light pools on bare stone.
            for (const t of job.torches) {
              const td = Math.hypot(X - t.x, (Y - t.y) * 1.4);
              if (td > 26 || grout) continue;
              const k = 1 - td / 26;
              const th = bayer(X, Y);
              if (k > 0.62) hex = k > 0.8 ? C.torchGlow2 : th < (k - 0.62) * 5 ? C.torchGlow2 : C.torchGlow;
              else if (k > 0.35) hex = C.torchGlow;
              else if (th < (k / 0.35) * 0.5) hex = C.torchGlow;
            }
            // Glowcaps light the floor round them (the Fallen Giant's cap in its own magenta).
            const glower = c.solid && ((c.solid.name === 'stalk' && c.solid.shape === 'circle') || c.solid.name === 'cap');
            if (glower && d < GLOW_REACH) {
              const k = 1 - d / GLOW_REACH;
              if (bayer(X, Y) < k * 0.75) hex = c.solid!.name === 'cap' ? (k > 0.55 ? CAP_GLOW[1] : CAP_GLOW[0]) : k > 0.55 ? STALK_GLOW[1] : STALK_GLOW[0];
            }
            // Lava lights the ground round it, warmest at its shore.
            if (kind === 'lava' && ld < LAVA_GLOW) {
              const k = 1 - ld / LAVA_GLOW;
              if (bayer(X, Y) < k * 0.62) hex = k > 0.55 ? LAVA.plate : C.torchGlow2;
            }
            // Darkness pooled against the stone, and shadows cast down and to the right as long as
            // the stone is tall (only on the side away from the light).
            const patched = g || top !== undefined;
            if (d < 1.6) hex = this.dim(hex, grout, patched);
            else if (d < SHADOW_REACH && c.nx * 0.55 + c.ny * 0.85 > -0.3) {
              const k = this.shadow(X, Y);
              if (k > 0 && bayer(X, Y) < k) hex = this.dim(hex, grout, patched);
            }
          }
        }
        const [r, g, b] = hexRgb(hex);
        const k = li * 4;
        data[k] = r;
        data[k + 1] = g;
        data[k + 2] = b;
        data[k + 3] = 255;
      }
    }
    job.row = end;
  }

  /** A floor pixel in shadow: grout goes to the void, bare stone to its darkest, anything else darkened. */
  private dim(hex: string, grout: boolean, patched: boolean): string {
    return grout ? this.C.void : patched ? darken(hex) : this.C.stone0;
  }

  /**
   * A pixel of a solid, `d` art pixels inside it: on its top (the footprint lifted by the solid's
   * height) or on its south face below, by whether the stone a height below is solid too.
   */
  private solid(s: Solid, X: number, Y: number, d: number, nx: number, ny: number): string {
    // A spire is a crystal: drawn whole as its facets, not as a top and a face.
    if (s.name === 'spire' && s.shape === 'circle') return spirePixel(this.C, s, X, Y, d);
    if (s.name === 'icePillar' && s.shape === 'circle') return icePrismPixel(this.C, s, X, Y, d);
    const index = this.map.index;
    const h = solidHeight(s);
    const x = (X + 0.5) * P;
    const lifted = nearestSolid(index, x, (Y + 0.5 + h) * P, this.lift);
    if (lifted.solid && lifted.d < 0) return topPixel(this.C, lifted.solid as Solid, X, Y, h, d, nx, ny, lifted.d / P, lifted.nx, lifted.ny);
    let j = 1;
    while (j < h && clearanceAt(index, x, (Y + 0.5 + j) * P) < 0) j++;
    return frontPixel(this.C, s, X, Y, h - j, h);
  }

  /**
   * How strongly (0..1, a dither level) a floor pixel lies in shadow: walking up and to the left
   * towards the light, the first stone met casts one if it stands tall enough to reach.
   */
  private shadow(X: number, Y: number): number {
    for (let k = 1; k <= SHADOW_REACH; k++) {
      const c = nearestSolid(this.map.index, (X + 0.5 - k * 0.55) * P, (Y + 0.5 - k * 0.85) * P, this.shade);
      if (c.solid && c.d < 0) {
        const len = solidHeight(c.solid as Solid) * 0.8;
        return k <= len ? 0.8 - 0.4 * (k / (len + 1)) : 0;
      }
      // Nothing solid is nearer than that: skip ahead.
      if (c.d / P > 2) k += Math.floor(c.d / P) - 1;
    }
    return 0;
  }

  /**
   * How deep inside hazard ground a pixel near some zone's edge really is. Grid cells of lava, ice
   * or brambles are merged into rectangles that abut, and a pixel beside a seam is near its own
   * rectangle's edge but deep in the hazard; probing its neighbours tells a true shore (rim, then
   * lip) from a seam.
   */
  private hazardDepth(X: number, Y: number, d: number): number {
    const hz = this.map.hazardIndex!;
    const out = (dx: number, dy: number) => clearanceAt(hz, (X + 0.5 + dx) * P, (Y + 0.5 + dy) * P) >= 0;
    if (out(1, 0) || out(-1, 0) || out(0, 1) || out(0, -1)) return Math.max(d, -1);
    if (out(2, 0) || out(-2, 0) || out(0, 2) || out(0, -2)) return Math.min(Math.max(d, -2.2), -1.3);
    return -2.5;
  }
}

/** A chunk-sized layer lit with the heat's colour at the given pixels (local indices). */
function heatLayer(list: number[]): HTMLCanvasElement {
  const canvas = createCanvas(CHUNK, CHUNK);
  const g = canvas.getContext('2d')!;
  const img = g.createImageData(CHUNK, CHUNK);
  const [r, gg, b] = hexRgb(PX.flame0);
  for (const li of list) {
    const k = li * 4;
    img.data[k] = r;
    img.data[k + 1] = gg;
    img.data[k + 2] = b;
    img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return canvas;
}

/** A finished `w`×`h` art-pixel picture of the floor centred on world point (x, y): the menus' backdrop. */
export function pixelFloorPicture(map: MapLayout, area: number, x: number, y: number, w: number, h: number): HTMLCanvasElement {
  const floor = new PixelFloor(map, area);
  const canvas = createCanvas(w, h);
  const g = canvas.getContext('2d')!;
  const x0 = Math.round(x / P - w / 2);
  const y0 = Math.round(y / P - h / 2);
  g.translate(-x0, -y0);
  floor.draw(g, x0, y0, x0 + w, y0 + h);
  return canvas;
}
