import { ARCHETYPE, DESCENT, ENEMIES, LANDMARKS, PIXEL_ART, SNAKE, type BossId } from '../config';
import { hash2 } from '../hash';
import { mirrorReady } from '../mutations';
import { aimLines, attackLane, blastInFlight, blastProgress, flameCone, windup } from '../telegraph';
import { castRay, clearanceAt, edgeNoise, solidBounds, solidDistance } from '../terrain';
import type { BreakableLook, Hazard, Rect, Solid } from '../maps/types';
import { angleDiff, clamp, mulberry32, TAU, type Vec } from '../math';
import type { ViewOptions } from '../options';
import type { PlayArea } from '../snake';
import { fireballAt } from '../fireball';
import { stormAngle, ULTIMATES } from '../ultimates';
import { WIZARDS } from '../wizards';
import { FINALE } from '../finale';
import { landmarkWait, springLevel, type Living } from '../landmarks';
import { SITE_INFO, SITES } from '../sites';
import type { Blast, BuffId, Enemy, GestureView, GroundFx, PickupKind, Puddle, World } from '../world';
import { BUFF_INFO, HEAL_COLOR } from '../breakables';
import { bayer, blit, createCanvas, gridSprite, inked, type Sprite } from './bake';
import { BRAMBLE, LAVA } from './floor/palette';
import { solidHeight } from './floor/stone';
import { PX } from './palette';
import {
  boltHead,
  bonePile,
  brute,
  caster,
  CHASER_FRAMES,
  chaser,
  crystal,
  directionIndex,
  exclaim,
  flame,
  FLAME_FRAMES,
  frostArcher,
  golem,
  golemFist,
  icicleShot,
  mound,
  MOUND_FRAMES,
  PUFF_SWELL,
  puffcap,
  RATTLER_FRAMES,
  rattler,
  RETICLE_FRAMES,
  reticle,
  segmentFill,
  segmentOutline,
  SHOT_FRAMES,
  shot,
  skull,
  SPORE_FRAMES,
  sporeShot,
  sporeling,
  thornback,
  VIPER_FRAMES,
  viper,
  WRAITH_FRAMES,
  wizardHead,
  wraith,
  type FlameTint,
  type HeadKind,
  type SegmentStyle,
} from './sprites';

// Everything here draws on a low-res canvas in map art pixels (1 unit = 1 art pixel); the renderer
// offsets the canvas by the camera in whole pixels.
const P = PIXEL_ART.worldPerPixel;
/** The map's play area in art pixels (effects are clipped to it), and the view, for skipping off-screen things. */
let MIN_X = 0;
let MIN_Y = 0;
let MAX_X = 0;
let MAX_Y = 0;
const VIEW_RECT = { x0: 0, y0: 0, x1: 0, y1: 0 };

/** Sets the play area (world units) and the visible area (art pixels) for this frame. */
export function setDrawBounds(bounds: PlayArea, viewX: number, viewY: number, viewW: number, viewH: number): void {
  MIN_X = Math.ceil(bounds.minX / P);
  MIN_Y = Math.ceil(bounds.minY / P);
  MAX_X = Math.floor(bounds.maxX / P);
  MAX_Y = Math.floor(bounds.maxY / P);
  VIEW_RECT.x0 = viewX;
  VIEW_RECT.y0 = viewY;
  VIEW_RECT.x1 = viewX + viewW;
  VIEW_RECT.y1 = viewY + viewH;
}

/** True when art pixel (x, y) is within `margin` pixels of the view. */
const visible = (x: number, y: number, margin: number) =>
  x > VIEW_RECT.x0 - margin && x < VIEW_RECT.x1 + margin && y > VIEW_RECT.y0 - margin && y < VIEW_RECT.y1 + margin;

function px(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, w = 1, h = 1): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}

/** Fills many pixels of one colour with a single fillStyle change. */
function pixels(ctx: CanvasRenderingContext2D, list: number[], color: string): void {
  if (list.length === 0) return;
  ctx.fillStyle = color;
  for (let i = 0; i < list.length; i += 2) ctx.fillRect(list[i], list[i + 1], 1, 1);
}

/** Cheap deterministic hash in [0, 1). */
function hash(a: number, b: number): number {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Bresenham line; `keep(i)` can skip pixels (dashes, dithering). Returns visited pixels. */
function linePixels(x0: number, y0: number, x1: number, y1: number, keep?: (i: number, x: number, y: number) => boolean): number[] {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const out: number[] = [];
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (let i = 0; ; i++) {
    if (!keep || keep(i, x0, y0)) out.push(x0, y0);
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
    if (i > 4000) break;
  }
  return out;
}

/** Midpoint circle outline; `keep` can filter by position (dashes, dithering). */
function circlePixels(cx: number, cy: number, r: number, keep?: (x: number, y: number) => boolean): number[] {
  cx = Math.round(cx);
  cy = Math.round(cy);
  r = Math.max(0, Math.round(r));
  const out: number[] = [];
  let x = r;
  let y = 0;
  let err = 1 - r;
  while (x >= y) {
    const pts = [x, y, y, x, -y, x, -x, y, -x, -y, -y, -x, y, -x, x, -y];
    for (let i = 0; i < pts.length; i += 2) {
      const X = cx + pts[i];
      const Y = cy + pts[i + 1];
      if (!keep || keep(X, Y)) out.push(X, Y);
    }
    y++;
    if (err < 0) err += 2 * y + 1;
    else {
      x--;
      err += 2 * (y - x) + 1;
    }
  }
  return out;
}

function disc(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string): void {
  cx = Math.round(cx);
  cy = Math.round(cy);
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    const half = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy) + 0.25));
    ctx.fillRect(cx - half, cy + dy, 2 * half + 1, 1);
  }
}

const inArena = (x: number, y: number) => x >= MIN_X && x <= MAX_X && y >= MIN_Y && y <= MAX_Y;

/**
 * Ordered-dither fill as a repeating 4x4 pattern: large translucent areas (charge lanes, Nova
 * shimmer) cost one path fill instead of thousands of single-pixel rects. Patterns anchor to the
 * canvas origin, so the dither stays locked to the pixel grid.
 */
const patterns = new Map<string, CanvasPattern>();
function ditherPattern(ctx: CanvasRenderingContext2D, color: string, density: number): CanvasPattern {
  const key = `${color}:${density}`;
  let p = patterns.get(key);
  if (!p) {
    const tile = createCanvas(4, 4);
    const g = tile.getContext('2d')!;
    g.fillStyle = color;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (bayer(x, y) < density) g.fillRect(x, y, 1, 1);
    p = ctx.createPattern(tile, 'repeat')!;
    patterns.set(key, p);
  }
  return p;
}

/** Diagonal yellow-and-black hazard stripes for colorblind-safe charge lanes. */
function hazardStripes(ctx: CanvasRenderingContext2D): CanvasPattern {
  let p = patterns.get('hazard');
  if (!p) {
    const tile = createCanvas(8, 8);
    const g = tile.getContext('2d')!;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        g.fillStyle = (x + y) % 8 < 4 ? PX.warn2 : PX.warn0;
        g.fillRect(x, y, 1, 1);
      }
    }
    p = ctx.createPattern(tile, 'repeat')!;
    patterns.set('hazard', p);
  }
  return p;
}

function withArenaClip(ctx: CanvasRenderingContext2D, draw: () => void): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(MIN_X, MIN_Y, MAX_X - MIN_X + 1, MAX_Y - MIN_Y + 1);
  ctx.clip();
  draw();
  ctx.restore();
}

// ---------------------------------------------------------------- scenery

/** Each area's torch flame: fire in the Ruins and the Ember Depths, teal foxfire in the Hollows, cold blue in the Catacombs. */
const TORCH_TINT: FlameTint[] = ['fire', 'fire', 'foxfire', 'frost'];

export function drawTorches(ctx: CanvasRenderingContext2D, torches: readonly Vec[], t: number, area = 0): void {
  const tint = TORCH_TINT[area] ?? 'fire';
  torches.forEach((torch, i) => {
    if (!visible(torch.x, torch.y, 8)) return;
    const frame = Math.floor(t * 9 + i * 1.7) % FLAME_FRAMES;
    blit(ctx, flame(frame, tint), torch.x, torch.y);
  });
}

/** The clearing the boss is coming to: a dashed gold border on the ground, marching unless flashing is reduced. */
export function drawClearingMark(ctx: CanvasRenderingContext2D, c: Rect, t: number, quiet: boolean): void {
  const x0 = Math.round((c.x0 + 20) / P);
  const y0 = Math.round((c.y0 + 20) / P);
  const x1 = Math.round((c.x1 - 20) / P);
  const y1 = Math.round((c.y1 - 20) / P);
  const off = quiet ? 0 : Math.floor(t * 8);
  const keep = (i: number) => (i + off) % 18 < 11;
  const dash = [
    ...linePixels(x0, y0, x1, y0, keep),
    ...linePixels(x1, y0, x1, y1, keep),
    ...linePixels(x1, y1, x0, y1, keep),
    ...linePixels(x0, y1, x0, y0, keep),
  ];
  const thick: number[] = [];
  for (let i = 0; i < dash.length; i += 2) thick.push(dash[i] + 1, dash[i + 1] + 1);
  pixels(ctx, thick, PX.gold0);
  pixels(ctx, dash, quiet || Math.floor(t * 3) % 2 === 0 ? PX.gold1 : PX.gold2);
}

/**
 * An arrowhead at art pixel (x, y) pointing along `a`, filled with `color` inside an ink outline.
 * Rasterized per pixel, so it stays crisp at any angle.
 */
export function drawEdgeArrow(ctx: CanvasRenderingContext2D, x: number, y: number, a: number, color: string): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  // In the arrow's own frame (u along it): tip at +6, wings back at -4 spanning ±4.5, notched at -2.
  const inside = (dx: number, dy: number) => {
    const u = dx * c + dy * s;
    const v = Math.abs(-dx * s + dy * c);
    return u <= 6 && u >= -4 && v <= ((6 - u) / 10) * 4.5 && !(u < -2 && v < ((-2 - u) / 2) * 4.5);
  };
  const fill: number[] = [];
  const ink: number[] = [];
  const cx = Math.round(x);
  const cy = Math.round(y);
  for (let dy = -8; dy <= 8; dy++) {
    for (let dx = -8; dx <= 8; dx++) {
      if (inside(dx, dy)) fill.push(cx + dx, cy + dy);
      else if (inside(dx + 1, dy) || inside(dx - 1, dy) || inside(dx, dy + 1) || inside(dx, dy - 1)) ink.push(cx + dx, cy + dy);
    }
  }
  pixels(ctx, ink, PX.ink);
  pixels(ctx, fill, color);
}

/**
 * Where foes come through: a vortex, its rim bright on the side toward the light and glowing
 * softly round, spiral arms turning and winding into a near-black heart, sparks drawn in along
 * them. An Archmage's is bigger, with three arms and a ring of gold runes turning round its rim.
 */
export function drawPortals(ctx: CanvasRenderingContext2D, world: World, t: number): void {
  for (const p of world.portals) {
    const k = clamp(p.t / p.duration, 0, 1);
    const boss = p.kind === 'boss';
    const big = boss ? 2.6 : ARCHETYPE[p.kind] === 'brute' ? 1.4 : 1;
    const r = Math.max(2, Math.round(((10 + 18 * k) * big) / P));
    const x = Math.round(p.x / P);
    const y = Math.round(p.y / P);
    if (!visible(x, y, r + 6)) continue;
    const spin = t * (boss ? 2.2 : 3.5);
    const arms = boss ? 3 : 2;
    const glow: number[] = [];
    const rim: number[] = [];
    const rimLit: number[] = [];
    const arm: number[] = [];
    const armDeep: number[] = [];
    const deep: number[] = [];
    const heart: number[] = [];
    for (let Y = y - r - 2; Y <= y + r + 2; Y++) {
      for (let X = x - r - 2; X <= x + r + 2; X++) {
        const dx = X - x;
        const dy = Y - y;
        const d = Math.hypot(dx, dy) / r;
        if (d > 1 + 2 / r) continue;
        if (d > 1) {
          if (bayer(X, Y) < 0.3) glow.push(X, Y);
          continue;
        }
        if (d > 1 - 1.2 / r) {
          (dx + dy < 0 ? rimLit : rim).push(X, Y);
          continue;
        }
        // Arms winding in as they turn.
        if (Math.sin(arms * Math.atan2(dy, dx) - d * 7 + spin) > 0.5 - d * 0.3) {
          (d > 0.45 ? arm : armDeep).push(X, Y);
          continue;
        }
        (d < 0.35 || bayer(X, Y) > (d - 0.35) * 1.6 ? heart : deep).push(X, Y);
      }
    }
    pixels(ctx, glow, PX.portal1);
    pixels(ctx, heart, '#12020c');
    pixels(ctx, deep, PX.portal0);
    pixels(ctx, armDeep, PX.portal1);
    pixels(ctx, arm, PX.portal2);
    pixels(ctx, rim, PX.portal1);
    pixels(ctx, rimLit, PX.portal2);
    // Sparks drawn in, round and down.
    for (let i = 0; i < 3; i++) {
      const ph = (t * 0.9 + i / 3) % 1;
      const a = i * 2.1 + ph * 4 + spin * 0.3;
      const dd = (1 - ph) * (r - 1);
      px(ctx, x + Math.cos(a) * dd, y + Math.sin(a) * dd, ph < 0.5 ? PX.white : PX.portal2);
    }
    if (boss) {
      for (let n = 0; n < 8; n++) {
        const a = (n / 8) * TAU + t * 0.6;
        const rx = Math.round(x + Math.cos(a) * (r + 3));
        const ry = Math.round(y + Math.sin(a) * (r + 3));
        px(ctx, rx - 1, ry - 1, PX.ink, 3, 3);
        px(ctx, rx, ry, n % 2 === 0 ? PX.gold1 : PX.gold2);
      }
    }
  }
}

export function drawCrystals(ctx: CanvasRenderingContext2D, world: World): void {
  for (const c of world.crystals) {
    if (!visible(c.x / P, c.y / P, 8)) continue;
    const tier = c.value >= 10 ? 2 : c.value >= 5 ? 1 : 0;
    const bob = Math.round(Math.sin(c.t * 4));
    const x = c.x / P;
    const y = c.y / P + bob;
    blit(ctx, crystal(tier), x, y);
    // Occasional twinkle on the upper-left facet.
    if (Math.floor(c.t * 3 + c.x) % 5 === 0) px(ctx, x - 1, y - (2 + tier), PX.white);
  }
}

// ---------------------------------------------------------------- attack previews

/**
 * Oriented charge lane: solid border, dithered fill that grows with the telegraph, chevrons.
 * `earth` (a boss burrowing along it) fills it with churned-earth colours inside the same red border.
 */
function lane(ctx: CanvasRenderingContext2D, x: number, y: number, a: number, L: number, hw: number, k: number, safe: boolean, earth = false): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const fillTo = L * k;
  const dim = earth ? PX.dirt2 : PX.teleDim;
  const at = (u: number, v: number) => [x + c * u - s * v, y + s * u + c * v] as const;
  const quad = (u0: number, u1: number) => {
    ctx.beginPath();
    ctx.moveTo(...at(u0, -hw));
    ctx.lineTo(...at(u1, -hw));
    ctx.lineTo(...at(u1, hw));
    ctx.lineTo(...at(u0, hw));
    ctx.closePath();
  };
  withArenaClip(ctx, () => {
    quad(fillTo, L);
    ctx.fillStyle = ditherPattern(ctx, safe ? PX.warn0 : dim, safe ? 0.38 : 0.13);
    ctx.fill();
    if (fillTo > 0) {
      quad(0, fillTo);
      ctx.fillStyle = safe ? hazardStripes(ctx) : ditherPattern(ctx, dim, 0.5);
      ctx.fill();
    }
  });
  // Crisp 1px border.
  const keep = (_: number, X: number, Y: number) => inArena(X, Y);
  const [ax, ay] = at(0, -hw);
  const [bx, by] = at(L, -hw);
  const [cx2, cy2] = at(L, hw);
  const [dx, dy] = at(0, hw);
  const border = [
    ...linePixels(ax, ay, bx, by, keep),
    ...linePixels(bx, by, cx2, cy2, keep),
    ...linePixels(cx2, cy2, dx, dy, keep),
    ...linePixels(dx, dy, ax, ay, keep),
  ];
  if (safe) {
    // A dark rim outside the yellow border keeps the lane readable on any floor.
    const corners = [at(-1, -hw - 1), at(L + 1, -hw - 1), at(L + 1, hw + 1), at(-1, hw + 1)];
    const rim: number[] = [];
    for (let i = 0; i < 4; i++) {
      const [x0, y0] = corners[i];
      const [x1, y1] = corners[(i + 1) % 4];
      rim.push(...linePixels(x0, y0, x1, y1, keep));
    }
    pixels(ctx, rim, PX.warn0);
  }
  pixels(ctx, border, safe ? (k > 0.5 ? PX.warn3 : PX.warn2) : k > 0.5 ? PX.tele : PX.teleDim);
  // Chevrons pointing along the charge.
  const lit: number[] = [];
  const dimMarks: number[] = [];
  for (let u0 = 8; u0 < L - 4; u0 += 14) {
    const target = u0 <= fillTo ? lit : dimMarks;
    const wing = Math.min(4, hw - 1.5);
    for (let t = 0; t <= wing; t++) {
      for (const side of [-1, 1]) {
        const u = u0 + (wing - t);
        const v = side * t;
        const X = Math.round(x + c * u - s * v);
        const Y = Math.round(y + s * u + c * v);
        if (inArena(X, Y)) target.push(X, Y);
      }
    }
  }
  pixels(ctx, dimMarks, safe ? PX.warn1 : dim);
  pixels(ctx, lit, safe ? PX.warn3 : earth ? PX.dirt3 : PX.hostile3);
}

type AimFan = NonNullable<ReturnType<typeof aimLines>>;

/**
 * The lines a foe is about to shoot down (see aimLines): thin, sharp lines for icicles and a soft
 * dotted fan for spores, each stopping where stone would stop the shot. With safe warnings they
 * are yellow inside a dark casing; reduced flashing holds them steady.
 */
function drawAimLines(ctx: CanvasRenderingContext2D, world: World, e: Enemy, fan: AimFan, safe: boolean, quiet: boolean): void {
  const x = e.x / P;
  const y = e.y / P;
  const start = (e.r + 4) / P;
  const inside = (_: number, X: number, Y: number) => inArena(X, Y);
  for (const a of fan.angles) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const L = castRay(world.map.index, e.x, e.y, e.x + c * fan.length, e.y + s * fan.length) / P;
    if (L <= start + 1) continue;
    const x0 = x + c * start;
    const y0 = y + s * start;
    const x1 = x + c * L;
    const y1 = y + s * L;
    if (safe) {
      const keep = (i: number, X: number, Y: number) => inArena(X, Y) && (!fan.spores || i % 4 < 2);
      for (const o of [-1, 1]) pixels(ctx, linePixels(x0 - s * o, y0 + c * o, x1 - s * o, y1 + c * o, keep), PX.warn0);
      pixels(ctx, linePixels(x0, y0, x1, y1, keep), fan.k > 0.6 ? PX.warn3 : PX.warn2);
      continue;
    }
    if (fan.spores) {
      // A soft dotted fan whose dots drift outward as the spores gather, ending in a little puff.
      const off = quiet ? 0 : Math.floor(e.stateTime * 12);
      const color = fan.k > 0.6 ? PX.spore2 : PX.spore1;
      pixels(ctx, linePixels(x0, y0, x1, y1, (i, X, Y) => (i - off + 4000) % 4 === 0 && inArena(X, Y)), color);
      pixels(ctx, circlePixels(x1, y1, 2, (X, Y) => bayer(X, Y) < 0.5 && inArena(X, Y)), color);
      continue;
    }
    // An icicle's line: dim along its length, lit out from the shooter as the wind-up fills, a tick where stone stops it.
    const all = linePixels(x0, y0, x1, y1, inside);
    const lit = Math.floor((all.length / 2) * fan.k) * 2;
    const hot = fan.k > 0.8 && (quiet || Math.floor(e.stateTime * 14) % 2 === 0);
    pixels(ctx, all.slice(lit), PX.teleDim);
    pixels(ctx, all.slice(0, lit), hot ? PX.hostile3 : PX.tele);
    if (L < fan.length / P - 1) pixels(ctx, linePixels(x1 - s * 2, y1 + c * 2, x1 + s * 2, y1 - c * 2, inside), PX.tele);
  }
}

/**
 * Attack previews. `safe` draws them as yellow-and-black hazard markings (colorblind-safe);
 * `quiet` (reduced flashing) holds the newer ones steady.
 */
export function drawTelegraphs(ctx: CanvasRenderingContext2D, world: World, safe = false, quiet = false): void {
  for (const e of world.enemies) {
    if (e.dead || e.state !== 'windup') continue;
    const x = e.x / P;
    const y = e.y / P;
    const fan = aimLines(e);
    if (fan) {
      drawAimLines(ctx, world, e, fan, safe, quiet);
      continue;
    }
    if (e.kind === 'caster' && safe) {
      // A solid aim line with a dark casing on both sides.
      const k = clamp(e.stateTime / ENEMIES.caster.telegraph, 0, 1);
      const L = 260 / P;
      const c = Math.cos(e.aim);
      const s = Math.sin(e.aim);
      const keep = (i: number, X: number, Y: number) => i > 4 && inArena(X, Y);
      for (const o of [-1, 1]) pixels(ctx, linePixels(x - s * o, y + c * o, x + c * L - s * o, y + s * L + c * o, keep), PX.warn0);
      pixels(ctx, linePixels(x, y, x + c * L, y + s * L, keep), k > 0.6 ? PX.warn3 : PX.warn2);
    } else if (e.kind === 'caster') {
      const k = clamp(e.stateTime / ENEMIES.caster.telegraph, 0, 1);
      const L = 260 / P;
      const off = Math.floor(e.stateTime * 20);
      pixels(
        ctx,
        linePixels(x, y, x + Math.cos(e.aim) * L, y + Math.sin(e.aim) * L, (i, X, Y) => i > 4 && (i + off) % 6 < 3 && inArena(X, Y)),
        k > 0.7 ? PX.hostile3 : k > 0.35 ? PX.tele : PX.teleDim,
      );
    } else if (flameCone(e)) {
      const cone = flameCone(e)!;
      const R = cone.reach / P;
      withArenaClip(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, Math.max(1, R * cone.k), cone.angle - cone.half, cone.angle + cone.half);
        ctx.closePath();
        ctx.fillStyle = safe ? hazardStripes(ctx) : ditherPattern(ctx, PX.tele, 0.5);
        ctx.fill();
      });
      const edge: number[] = [];
      for (const side of [-1, 1]) {
        const a = cone.angle + side * cone.half;
        edge.push(...linePixels(x, y, x + Math.cos(a) * R, y + Math.sin(a) * R, (i, X, Y) => i > 3 && inArena(X, Y)));
      }
      edge.push(...circlePixels(x, y, R, (X, Y) => Math.abs(angleDiff(Math.atan2(Y - y, X - x), cone.angle)) <= cone.half && inArena(X, Y)));
      pixels(ctx, edge, safe ? (cone.k > 0.5 ? PX.warn3 : PX.warn2) : cone.k > 0.6 ? PX.hostile3 : PX.tele);
    } else if (attackLane(e)) {
      const l = attackLane(e)!;
      lane(ctx, x, y, e.aim, (l.length + e.r) / P, (e.r * 1.1) / P, windup(e, l.telegraph), safe, e.kind === 'boss' && e.bossMove === 'burrow');
    } else if (e.kind === 'boss' && e.bossMove === 'iceRing') {
      // Rimecoil calling up rings of ice: a frosty dashed ring round it, turning unless flashing is reduced.
      const k = windup(e, ENEMIES.boss.summonTelegraph);
      const spin = quiet ? 0 : e.stateTime * 1.5;
      pixels(
        ctx,
        circlePixels(x, y, 110 / P, (X, Y) => Math.floor((Math.atan2(Y - y, X - x) + Math.PI + spin) / 0.2) % 2 === 0),
        safe ? (k > 0.5 ? PX.warn3 : PX.warn2) : k > 0.5 ? PX.ice3 : PX.ice1,
      );
    } else if (e.kind === 'boss' && e.bossMove === 'volley' && safe) {
      const k = clamp(e.stateTime / ENEMIES.boss.volleyTelegraph, 0, 1);
      const r = (e.r + 20 + 40 * (1 - k)) / P;
      pixels(ctx, [...circlePixels(x, y, r - 1), ...circlePixels(x, y, r + 1)], PX.warn0);
      pixels(ctx, circlePixels(x, y, r), k > 0.5 ? PX.warn3 : PX.warn2);
    } else if (e.kind === 'boss' && e.bossMove === 'volley') {
      const k = clamp(e.stateTime / ENEMIES.boss.volleyTelegraph, 0, 1);
      const r = (e.r + 20 + 40 * (1 - k)) / P;
      pixels(ctx, circlePixels(x, y, r), PX.tele);
      if (k > 0.5) pixels(ctx, circlePixels(x, y, r + 1, (X, Y) => bayer(X, Y) < 0.5), PX.hostile3);
    } else if (e.kind === 'boss' && e.bossMove === 'summon') {
      const k = clamp(e.stateTime / ENEMIES.boss.summonTelegraph, 0, 1);
      pixels(
        ctx,
        circlePixels(x, y, 110 / P, (X, Y) => Math.floor((Math.atan2(Y - y, X - x) + Math.PI) / 0.2) % 2 === 0),
        k > 0.5 ? PX.portal2 : PX.portal1,
      );
    }
  }
}

// ---------------------------------------------------------------- enemies

function hpBar(ctx: CanvasRenderingContext2D, e: Enemy, x: number, top: number): void {
  const w = Math.max(6, Math.round((e.r * 2.2) / P));
  const bx = Math.round(x - w / 2);
  const by = Math.round(top);
  px(ctx, bx - 1, by - 1, PX.ink, w + 2, 4);
  px(ctx, bx, by, PX.hpBack, w, 2);
  px(ctx, bx, by, PX.hpFill, Math.max(0, Math.round(w * clamp(e.hp / e.maxHp, 0, 1))), 2);
}

function eyesAt(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number,
  dist: number,
  spread: number,
  size: number,
  color: string,
  hi: string,
): void {
  for (const side of [-1, 1]) {
    const a = heading + side * spread;
    const ex = Math.round(x + Math.cos(a) * dist - (size - 1) / 2);
    const ey = Math.round(y + Math.sin(a) * dist - (size - 1) / 2);
    px(ctx, ex, ey, color, size, size);
    px(ctx, ex, ey, hi);
  }
}

/** A rounded dark pit round each of a pair of 2×2 eyes placed as `eyesAt` places them. */
function eyeSockets(ctx: CanvasRenderingContext2D, x: number, y: number, heading: number, dist: number, spread: number): void {
  for (const side of [-1, 1]) {
    const a = heading + side * spread;
    const ex = Math.round(x + Math.cos(a) * dist - 0.5);
    const ey = Math.round(y + Math.sin(a) * dist - 0.5);
    px(ctx, ex - 1, ey, PX.ink, 4, 2);
    px(ctx, ex, ey - 1, PX.ink, 2, 4);
  }
}

/** `n` frames cycling `rate` times a second, offset per foe. */
function cycle(time: number, rate: number, e: Enemy, n: number): number {
  return ((Math.floor(time * rate + e.wobble * 3) % n) + n) % n;
}

/** A Sporeling hops: up in an arc over its shadow, squashing as it lands, a teal glow pooled under it. */
function drawSporeling(ctx: CanvasRenderingContext2D, e: Enemy, time: number, quiet: boolean): void {
  const cfg = ENEMIES.sporeling;
  const phase = ((((time + e.wobble) / cfg.hop) % 1) + 1) % 1;
  const air = phase < cfg.burst ? phase / cfg.burst : -1;
  const lift = air >= 0 ? Math.round(Math.sin(air * Math.PI) * 3) : 0;
  const squash: -1 | 0 | 1 = air >= 0 ? (lift >= 2 ? -1 : 0) : phase < cfg.burst + 0.12 ? 1 : 0;
  const flash = e.flash > 0 && !quiet;
  const bx = Math.round(e.x / P);
  const by = Math.round(e.y / P);
  const R = e.r / P;
  pixels(ctx, circlePixels(bx, by + 1, R + 1, (X, Y) => bayer(X, Y) < 0.4), PX.teal1);
  if (lift > 0) {
    const shadow: number[] = [];
    for (let dx = -3; dx <= 3; dx++) if (bayer(bx + dx, by + 3) < 0.6) shadow.push(bx + dx, by + 3);
    pixels(ctx, shadow, PX.ink);
  }
  blit(ctx, sporeling(squash, flash), bx, by - lift);
  // Glowing eyes peeking out under the front of the cap.
  if (!flash) eyesAt(ctx, bx, by - lift, e.heading, R * 0.55, 0.55, 1, PX.teal3, PX.teal3);
}

/** A Burrow Viper above ground; for a moment after it erupts, a ring of thrown-up earth round it. */
function drawViper(ctx: CanvasRenderingContext2D, e: Enemy, time: number, quiet: boolean): void {
  const x = Math.round(e.x / P);
  const y = Math.round(e.y / P);
  const R = e.r / P;
  const flash = e.flash > 0 && !quiet;
  if (e.state === 'recover' || e.state === 'attack') {
    const k = clamp(e.stateTime / ENEMIES.burrowViper.surfaced, 0, 1);
    pixels(ctx, circlePixels(x, y, R + 1, (X, Y) => bayer(X, Y) < 0.75 * (1 - k)), PX.dirt1);
    pixels(ctx, circlePixels(x, y, R + 2 + k * 2, (X, Y) => bayer(X, Y) < 0.5 * (1 - k)), PX.dirt2);
  }
  blit(ctx, viper(directionIndex(e.heading), cycle(time, 5, e, VIPER_FRAMES), flash), x, y);
  if (!flash) eyesAt(ctx, x, y, e.heading, R * 0.85, 0.35, 1, PX.amberHi, PX.amberHi);
}

/** A Bone Rattler walking, or (struck down) a heap of bones whose skull twitches harder as it nears rising. */
function drawRattler(ctx: CanvasRenderingContext2D, e: Enemy, time: number, quiet: boolean): void {
  const x = Math.round(e.x / P);
  const y = Math.round(e.y / P);
  const R = e.r / P;
  const flash = e.flash > 0 && !quiet;
  if (e.pile > 0) {
    const rise = 1 - clamp(e.pile / ENEMIES.rattler.riseTime, 0, 1);
    const twitch = rise > 0.6 && Math.floor(time * (quiet ? 6 : 10 + rise * 20)) % 2 === 0 ? 1 : 0;
    blit(ctx, bonePile(flash), x + (rise > 0.8 ? twitch : 0), y);
    const sx = Math.round(x - 1 + twitch) - 3;
    const sy = Math.round(y - 2 - (rise > 0.85 ? 1 : 0)) - 3;
    blit(ctx, skull(flash), sx + 3, sy + 3);
    // Cold light kindles in its sockets before it gets up.
    if (rise > 0.6 && !flash) {
      px(ctx, sx + 1, sy + 2, PX.ice2);
      px(ctx, sx + 4, sy + 2, PX.ice2);
    }
    return;
  }
  blit(ctx, rattler(directionIndex(e.heading), cycle(time, 6, e, RATTLER_FRAMES), flash), x, y);
  if (!flash) eyesAt(ctx, x, y, e.heading, R * 0.55, 0.45, 1, PX.ice2, PX.ice2);
}

/** A Wraith: ghostly always, fainter still (every other pixel, no outline) while it drifts through stone; its eyes always show. */
function drawWraith(ctx: CanvasRenderingContext2D, e: Enemy, world: World, quiet: boolean): void {
  const R = e.r / P;
  const x = Math.round(e.x / P);
  const y = Math.round(e.y / P) + Math.round(Math.sin(world.time * 2.4 + e.wobble));
  const flash = e.flash > 0 && !quiet;
  const phased = clearanceAt(world.map.index, e.x, e.y) < 0;
  // A cold shimmer gathers round it as it readies a lunge.
  if (e.state === 'windup' && (quiet || Math.floor(world.time * 12) % 2 === 0)) {
    pixels(ctx, circlePixels(x, y, R + 3, (X, Y) => bayer(X, Y) < (quiet ? 0.35 : 0.5)), PX.spectre1);
  }
  blit(ctx, wraith(directionIndex(e.heading), cycle(world.time, 6, e, WRAITH_FRAMES), phased, flash), x, y);
  if (!flash) {
    const eye = e.state === 'windup' ? PX.hostile3 : PX.spectre3;
    eyesAt(ctx, x + Math.cos(e.heading) * R * 0.55, y + Math.sin(e.heading) * R * 0.55, e.heading, 1.2, Math.PI / 2, 1, eye, eye);
  }
}

function drawChaser(ctx: CanvasRenderingContext2D, e: Enemy, world: World, quiet: boolean): void {
  const time = world.time;
  switch (e.kind) {
    case 'sporeling':
      return drawSporeling(ctx, e, time, quiet);
    case 'burrowViper':
      return drawViper(ctx, e, time, quiet);
    case 'rattler':
      return drawRattler(ctx, e, time, quiet);
    case 'wraith':
      return drawWraith(ctx, e, world, quiet);
  }
  const frame = ((Math.floor(time * 8 + e.wobble * 3) % CHASER_FRAMES) + CHASER_FRAMES) % CHASER_FRAMES;
  const flash = e.flash > 0 && !quiet;
  const imp = e.kind === 'imp';
  const bx = Math.round(e.x / P);
  const by = Math.round(e.y / P);
  // An imp gathering itself to leap smoulders.
  if (imp && e.state === 'windup') pixels(ctx, circlePixels(bx, by, e.r / P + 3, (X, Y) => bayer(X, Y) < 0.5), PX.hostile2);
  // The face, and the glowing eyes in it, shift a pixel toward where it is heading.
  const ox = Math.round(Math.cos(e.heading) * 1.4);
  const oy = Math.round(Math.sin(e.heading) * 1.4);
  blit(ctx, chaser(frame, flash, imp, ox, oy), bx, by);
  if (flash) return;
  for (const ex of [bx - 2 + ox, bx + 1 + ox]) {
    px(ctx, ex, by - 1 + oy, PX.amberHi);
    px(ctx, ex, by + oy, PX.amber);
  }
}

/** A Puffcap: it roots and swells through its wind-up, a haze of spores thickening round it; at rest, a spore drifts up now and then. */
function drawPuffcap(ctx: CanvasRenderingContext2D, e: Enemy, time: number, quiet: boolean): void {
  const R = e.r / P;
  const x = Math.round(e.x / P);
  const y = Math.round(e.y / P);
  const flash = e.flash > 0 && !quiet;
  const k = e.state === 'windup' ? windup(e, ENEMIES.puffcap.telegraph) : 0;
  if (k > 0.25) pixels(ctx, circlePixels(x, y, R + 2 + k * 3, (X, Y) => bayer(X, Y) < 0.2 + 0.35 * k), PX.spore1);
  blit(ctx, puffcap(Math.min(PUFF_SWELL - 1, Math.floor(k * PUFF_SWELL)), flash), x, y);
  if (flash) return;
  eyesAt(ctx, x, y, e.heading, R * 0.5, 0.7, 1, PX.ink, PX.ink);
  if (k === 0) {
    for (let i = 0; i < 2; i++) {
      const p = (time * 0.6 + e.wobble + i * 0.5) % 1;
      px(ctx, x - 1 + Math.sin(p * 6 + i) * 2, y - 2 - p * 9, p < 0.7 ? PX.spore1 : PX.spore0);
    }
  }
}

/** A Frost Archer: it draws its bow through the wind-up, the nocked icicle glinting as the shot nears. */
function drawFrostArcher(ctx: CanvasRenderingContext2D, e: Enemy, time: number, quiet: boolean): void {
  const R = e.r / P;
  const x = Math.round(e.x / P);
  const y = Math.round(e.y / P);
  const flash = e.flash > 0 && !quiet;
  const drawn = e.state === 'windup';
  const a = drawn ? e.aim : e.heading;
  blit(ctx, frostArcher(directionIndex(a), drawn, flash), x, y);
  if (flash) return;
  eyesAt(ctx, x + Math.cos(a) * R * 0.3, y + Math.sin(a) * R * 0.3, a, 1.2, Math.PI / 2, 1, PX.ice2, PX.ice2);
  if (drawn && windup(e, ENEMIES.frostArcher.telegraph) > 0.5 && (quiet || Math.floor(time * 10) % 2 === 0)) {
    const tx = x + Math.cos(a) * R * 1.9;
    const ty = y + Math.sin(a) * R * 1.9;
    px(ctx, tx - 1, ty, PX.white, 3, 1);
    px(ctx, tx, ty - 1, PX.white, 1, 3);
  }
}

function drawCaster(ctx: CanvasRenderingContext2D, e: Enemy, time: number, quiet: boolean): void {
  if (e.kind === 'puffcap') return drawPuffcap(ctx, e, time, quiet);
  if (e.kind === 'frostArcher') return drawFrostArcher(ctx, e, time, quiet);
  const R = e.r / P;
  const x = Math.round(e.x / P);
  const y = Math.round(e.y / P);
  const flash = e.flash > 0 && !quiet;
  const pyro = e.kind === 'pyromancer';
  blit(ctx, caster(directionIndex(e.heading), flash, pyro), x, y);
  if (!flash) eyesAt(ctx, x + Math.cos(e.heading) * R * 0.3, y + Math.sin(e.heading) * R * 0.3, e.heading, 1.4, Math.PI / 2, 1, PX.amber, PX.amber);
  if (pyro) {
    // A fireball swelling over its hands while it casts.
    const k = e.state === 'windup' ? clamp(e.stateTime / 0.35, 0, 1) : 0;
    const fy = y - R - 3;
    if (k > 0.3) pixels(ctx, circlePixels(x, fy, 2 + k * 3, (X, Y) => bayer(X, Y) < 0.5), PX.hostile2);
    disc(ctx, x, fy, Math.round(k * 2), PX.flame0);
    px(ctx, x, fy, PX.flame2);
    return;
  }
  // Staff orb in front: tiny ember normally, swelling with a halo while the shot charges.
  const ox = x + (Math.cos(e.aim) * (e.r + 6)) / P;
  const oy = y + (Math.sin(e.aim) * (e.r + 6)) / P;
  if (e.state === 'windup') {
    const k = clamp(e.stateTime / ENEMIES.caster.telegraph, 0, 1);
    const r = 1 + Math.round(k * 2);
    if (k > 0.4) pixels(ctx, circlePixels(ox, oy, r + 2, (X, Y) => bayer(X, Y) < 0.6), PX.hostile1);
    disc(ctx, ox, oy, r, PX.hostile2);
    px(ctx, ox, oy, PX.hostile4);
  } else {
    px(ctx, ox, oy, PX.hostile1);
  }
}

/** A Crypt Golem's fists at its sides: through its wind-up they rise (bigger, over their shadows), then come down for the slam. */
function drawGolemFists(ctx: CanvasRenderingContext2D, e: Enemy, x: number, y: number, flash: boolean): void {
  const R = e.r / P;
  const k = e.state === 'windup' ? windup(e, ENEMIES.golem.telegraph) : 0;
  const up = k > 0 && k < 0.88;
  const lift = up ? Math.round(Math.min(1, k / 0.35) * 5) : 0;
  const c = Math.cos(e.heading);
  const s = Math.sin(e.heading);
  for (const side of [-1, 1]) {
    const fx = x + c * R * 0.45 - s * side * R * 1.05;
    const fy = y + s * R * 0.45 + c * side * R * 1.05;
    if (lift > 0) pixels(ctx, circlePixels(fx, fy + 1, 2, (X, Y) => bayer(X, Y) < 0.5), PX.ink);
    blit(ctx, golemFist(up, flash), fx, fy - lift);
  }
}

function drawBrute(ctx: CanvasRenderingContext2D, e: Enemy, time: number, quiet: boolean, safe: boolean): void {
  const R = e.r / P;
  const golemKind = e.kind === 'golem';
  // A golem stands rooted while its fists go up; the others shake as they gather for a charge.
  const shakeX = e.state === 'windup' && !golemKind ? (Math.floor(time * 30) % 2 === 0 ? 1 : -1) : 0;
  const x = Math.round(e.x / P) + shakeX;
  const y = Math.round(e.y / P);
  const flash = e.flash > 0 && !quiet;
  const hot = e.state === 'windup' || e.state === 'attack';
  const magma = e.kind === 'magmaBrute';
  const dir = directionIndex(e.heading);
  if (magma && !flash) pixels(ctx, circlePixels(x, y, R + 3, (X, Y) => bayer(X, Y) < (hot ? 0.55 : 0.25)), PX.hostile1);
  if (golemKind && hot && !flash) pixels(ctx, circlePixels(x, y, R + 2, (X, Y) => bayer(X, Y) < 0.4), PX.ice1);
  blit(ctx, e.kind === 'thornback' ? thornback(dir, hot, flash) : golemKind ? golem(dir, hot, flash) : brute(dir, hot, flash, magma), x, y);
  if (golemKind) drawGolemFists(ctx, e, x, y, flash);
  if (!flash) {
    if (e.kind === 'thornback') eyesAt(ctx, x, y, e.heading, R, 0.22, 1, hot ? PX.thorn3 : PX.amberHi, hot ? PX.white : PX.amberHi);
    else if (golemKind) eyesAt(ctx, x, y, e.heading, R * 0.55, 0.45, 2, hot ? PX.rimeGlow : PX.ice2, PX.white);
    else {
      // Set in dark sockets and brighter than any crack, so they read as eyes, not more cracks.
      eyeSockets(ctx, x, y, e.heading, R * 0.5, 0.6);
      eyesAt(ctx, x, y, e.heading, R * 0.5, 0.6, 2, hot ? PX.white : PX.amberHi, PX.white);
    }
  }
  // With safe warnings every attacker gets its "!" from drawWarningMarks instead.
  if (e.state === 'windup' && !safe) blit(ctx, exclaim(), x, y - R - 8);
  // Dazed after a charge (a golem's slam doesn't daze it).
  if (e.state === 'recover' && !golemKind) {
    for (let i = 0; i < 3; i++) {
      const a = time * 5 + (i / 3) * TAU;
      px(ctx, x + Math.cos(a) * 6, y - R - 3 + Math.sin(a) * 2, PX.crackHot);
    }
  }
}

/** Each serpent foe's look: its plain and marked segments, its head, and its eyes. */
const SNAKE_LOOK: Record<'rival' | 'salamander' | BossId, { plain: SegmentStyle; marked: SegmentStyle; head: HeadKind; eye: string; eyeHi: string }> = {
  rival: { plain: 'rival', marked: 'rivalStripe', head: 'rival', eye: PX.amber, eyeHi: PX.amberHi },
  salamander: { plain: 'salamander', marked: 'salamanderStripe', head: 'salamander', eye: PX.amber, eyeHi: PX.amberHi },
  ouroboros: { plain: 'boss', marked: 'bossSpot', head: 'boss', eye: PX.gold1, eyeHi: PX.gold3 },
  pyrecoil: { plain: 'pyre', marked: 'pyreSpot', head: 'pyrecoil', eye: PX.flame1, eyeHi: PX.flame2 },
  sporemaw: { plain: 'spore', marked: 'sporeSpot', head: 'sporemaw', eye: PX.cap3, eyeHi: PX.spot },
  rimecoil: { plain: 'rime', marked: 'rimeSpot', head: 'rimecoil', eye: PX.ice3, eyeHi: PX.white },
  // The Ascendant's body is banded with the four Archmages' spotted segments (see drawEnemySnake).
  ascendant: { plain: 'boss', marked: 'bossSpot', head: 'boss', eye: PX.gold3, eyeHi: PX.white },
};

/**
 * A Salamander's four legs, splayed from under its body (drawn before it, so the body covers their
 * roots): a pair at its shoulders reaching forward and a pair at its hips reaching back, each foot
 * stepping in turn with its opposite as it runs.
 */
function drawSalamanderLegs(ctx: CanvasRenderingContext2D, e: Enemy, radii: number[], time: number, flash: boolean): void {
  const segs = e.segments;
  for (const [pair, i] of [1, 4].entries()) {
    if (i + 1 >= segs.length) continue;
    let fx = segs[i - 1].x - segs[i + 1].x;
    let fy = segs[i - 1].y - segs[i + 1].y;
    const L = Math.hypot(fx, fy) || 1;
    fx /= L;
    fy /= L;
    const cx = segs[i].x / P;
    const cy = segs[i].y / P;
    const r = radii[i];
    const reach = pair === 0 ? 1.2 : -1.2;
    for (const side of [-1, 1]) {
      // Each foot steps with the one diagonally across from it, as a lizard runs.
      const phase = (pair === 0) === side > 0 ? 0 : Math.PI;
      const step = Math.sin(time * 9 + e.wobble * 5 + phase) * 1.6;
      const sx = -fy * side;
      const sy = fx * side;
      // A stubby limb, rounded and outlined: a few discs from the root to the foot, a bright toe.
      const joints = [0, 0.5, 1].map((t) => ({
        x: cx + sx * (r - 1 + t * 2.8) + fx * (reach + step) * t,
        y: cy + sy * (r - 1 + t * 2.8) + fy * (reach + step) * t,
      }));
      for (const p of joints) disc(ctx, p.x, p.y, 2, PX.ink);
      for (const p of joints) disc(ctx, p.x, p.y, 1, flash ? PX.white : PX.hostile1);
      const foot = joints[2];
      px(ctx, foot.x + fx * 0.8, foot.y + fy * 0.8, flash ? PX.white : PX.hostile3);
    }
  }
}

/** The Ascendant's bands: Ouroboros, Sporemaw, Rimecoil and Pyrecoil, round and round. */
const ASCENDANT_BANDS: SegmentStyle[] = ['bossSpot', 'sporeSpot', 'rimeSpot', 'pyreSpot'];

/**
 * Something tunnelling under the floor: a mound of earth at its head (and, for a boss, humps along
 * its body), crumbs flung up behind. Nothing else shows: no body, no status marks.
 */
function drawBurrowed(ctx: CanvasRenderingContext2D, e: Enemy, time: number): void {
  const frame = cycle(time, 8, e, MOUND_FRAMES);
  const segs = e.segments;
  for (let i = segs.length - 1; i >= 0; i -= 2) {
    const r = Math.max(2, Math.round(((e.segRadius * (1 - (i / segs.length) * 0.45)) / P) * 0.7));
    blit(ctx, mound(r, (frame + i) % MOUND_FRAMES), segs[i].x / P, segs[i].y / P);
  }
  const R = Math.max(3, Math.round((e.r / P) * (segs.length > 0 ? 0.9 : 1.1)));
  const x = e.x / P;
  const y = e.y / P;
  blit(ctx, mound(R, frame), x, y);
  const back = e.aim + Math.PI;
  const tick = Math.floor(time * 10);
  for (let i = 0; i < 4; i++) {
    const a = back + (hash(i, tick + e.id) - 0.5) * 1.6;
    const d = R + 1 + hash(i + 3, tick + e.id) * 4;
    px(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, i % 2 === 0 ? PX.dirt2 : PX.dirt3);
  }
}

function drawEnemySnake(ctx: CanvasRenderingContext2D, e: Enemy, time: number, quiet: boolean): void {
  const boss = e.kind === 'boss';
  const look = SNAKE_LOOK[boss ? e.bossId : e.kind === 'salamander' ? 'salamander' : 'rival'];
  const { plain, marked } = look;
  const flash = e.flash > 0 && !quiet;
  const segs = e.segments;
  const n = segs.length;
  const radii = segs.map((_, i) => Math.max(2, Math.round((e.segRadius * (1 - (i / n) * 0.45)) / P)));
  const x = Math.round(e.x / P);
  const y = Math.round(e.y / P);
  const R = e.r / P;
  const ascendant = boss && e.bossId === 'ascendant';
  if (boss && (e.enraged || ascendant) && !flash) {
    // Pulsing dithered aura: red when enraged, gold for the Ascendant.
    const pulse = quiet ? 0.45 : 0.35 + 0.25 * Math.sin(time * 8);
    for (let ring = 0; ring < 3; ring++) {
      pixels(ctx, circlePixels(x, y, R * 1.9 + ring * 2, (X, Y) => bayer(X, Y) < pulse - ring * 0.1), e.enraged ? PX.enrage : PX.gold1);
    }
  }
  if (e.kind === 'salamander') drawSalamanderLegs(ctx, e, radii, time, flash);
  for (let i = n - 1; i >= 0; i--) blit(ctx, segmentOutline(radii[i]), segs[i].x / P, segs[i].y / P);
  for (let i = n - 1; i >= 0; i--) {
    const style: SegmentStyle = flash ? 'flash' : ascendant ? (i % 2 === 0 ? ASCENDANT_BANDS[(i / 2) % 4] : plain) : (boss ? i % 2 === 0 : i % 3 === 0) ? marked : plain;
    blit(ctx, segmentFill(radii[i], style), segs[i].x / P, segs[i].y / P);
  }
  const sway = clamp(Math.round(Math.sin(time * 3.2 + e.wobble) * 1.3), -1, 1);
  if (e.state === 'windup' && (quiet || Math.floor(time * 12) % 2 === 0)) {
    pixels(ctx, circlePixels(x, y, R + 3, (X, Y) => bayer(X, Y) < (quiet ? 0.35 : 0.5)), PX.hostile2);
  }
  // A Salamander's breath: a flickering cone of fire while it attacks.
  const cone = flameCone(e);
  if (cone?.burning) {
    const Rf = cone.reach / P;
    withArenaClip(ctx, () => {
      for (const [reach, color] of [
        [Rf, PX.hostile2],
        [Rf * 0.55, PX.flame1],
      ] as const) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, reach, cone.angle - cone.half, cone.angle + cone.half);
        ctx.closePath();
        ctx.fillStyle = ditherPattern(ctx, color, quiet ? 0.5 : Math.floor(time * 20) % 2 === 0 ? 0.5 : 0.6);
        ctx.fill();
      }
    });
  }
  blit(ctx, wizardHead(look.head, directionIndex(e.heading), sway, flash ? 'flash' : 'normal'), x, y);
  if (!flash) eyesAt(ctx, x, y, e.heading, R * 0.55, 0.6, boss ? 3 : 2, look.eye, look.eyeHi);
}

export function drawEnemies(ctx: CanvasRenderingContext2D, world: World, view: ViewOptions): void {
  const quiet = view.reduceFlashing;
  for (const e of world.enemies) {
    if (!visible(e.x / P, e.y / P, e.segments.length > 0 ? 180 : 32)) continue;
    if (e.hidden) {
      drawBurrowed(ctx, e, world.time);
      continue;
    }
    switch (ARCHETYPE[e.kind]) {
      case 'chaser':
        drawChaser(ctx, e, world, quiet);
        break;
      case 'caster':
        drawCaster(ctx, e, world.time, quiet);
        break;
      case 'brute':
        drawBrute(ctx, e, world.time, quiet, view.safeWarnings);
        break;
      case 'rival':
      case 'boss':
        drawEnemySnake(ctx, e, world.time, quiet);
        break;
    }
    drawEnemyStatus(ctx, e, world.time);
    if (ARCHETYPE[e.kind] !== 'chaser' && e.kind !== 'boss' && e.hp < e.maxHp) hpBar(ctx, e, e.x / P, (e.y - e.r) / P - 6);
  }
}

/** Colorblind-safe warnings: a yellow "!" over every foe winding up an attack (a burrower's warning is its marked circle). */
export function drawWarningMarks(ctx: CanvasRenderingContext2D, world: World): void {
  for (const e of world.enemies) {
    if (e.dead || e.hidden || e.state !== 'windup') continue;
    blit(ctx, exclaim(true), e.x / P, (e.y - e.r) / P - 8);
  }
}

/** Elite auras, poison bubbles and flames, the frosty dither on chilled foes and the ice block around frozen ones. */
function drawEnemyStatus(ctx: CanvasRenderingContext2D, e: Enemy, time: number): void {
  const x = e.x / P;
  const y = e.y / P;
  const R = e.r / P;
  if (e.elite) {
    const color = e.elite === 'shielded' ? PX.eliteShield : e.elite === 'swift' ? PX.eliteSwift : PX.eliteSplit;
    if (e.elite === 'shielded' && e.shield > 0) {
      const k = e.shield / e.shieldMax;
      const hex: number[] = [];
      for (let i = 0; i < 6; i++) {
        const a0 = (i / 6) * TAU + time * 0.6;
        const a1 = ((i + 1) / 6) * TAU + time * 0.6;
        hex.push(
          ...linePixels(x + Math.cos(a0) * R * 1.55, y + Math.sin(a0) * R * 1.55, x + Math.cos(a1) * R * 1.55, y + Math.sin(a1) * R * 1.55, (_, X, Y) => bayer(X, Y) < 0.35 + 0.65 * k),
        );
      }
      pixels(ctx, hex, color);
    } else if (e.elite === 'swift') {
      const back = e.heading + Math.PI;
      const c = Math.cos(back);
      const sn = Math.sin(back);
      const streak: number[] = [];
      for (const side of [-1, 1]) {
        const ox = -sn * side * R * 0.6;
        const oy = c * side * R * 0.6;
        const len = R * (1.2 + 0.4 * Math.sin(time * 20 + side));
        streak.push(...linePixels(x + c * R * 1.2 + ox, y + sn * R * 1.2 + oy, x + c * (R * 1.2 + len) + ox, y + sn * (R * 1.2 + len) + oy));
      }
      pixels(ctx, streak, color);
    } else if (e.elite === 'splitting') {
      const spin = time * 3;
      pixels(
        ctx,
        circlePixels(x, y, R * 1.45, (X, Y) => Math.floor((((Math.atan2(Y - y, X - x) + spin) % TAU) + TAU) / 0.45) % 2 === 0),
        color,
      );
    }
    // Crown marker so elites read at a glance.
    const cx = Math.round(x);
    const cy = Math.round(y - R - 6);
    px(ctx, cx - 1, cy, color, 3, 1);
    px(ctx, cx, cy - 1, color, 1, 3);
    px(ctx, cx, cy, PX.white);
  }
  if (e.stunned > 0) {
    // Held by Constrict: little stars circling overhead.
    for (let i = 0; i < 3; i++) {
      const a = time * 5 + (i / 3) * TAU;
      px(ctx, x + Math.cos(a) * (R + 2), y - R - 3 + Math.sin(a) * 2, PX.crackHot);
    }
  }
  if (e.slowed > 0 && !(e.stunned > 0)) {
    // Slowed (Pandemic, Wildfire, Sporefang's poison): drag marks trailing under it.
    const c = e.burning ? PX.flame1 : PX.green2;
    for (let i = 0; i < 3; i++) px(ctx, x - R + i * R * 0.9, y + R + 2 + (i % 2), c, 2, 1);
  }
  if (e.poison) {
    // Poisoned: green bubbles rising off it.
    for (let i = 0; i < 3; i++) {
      const k = (time * 0.9 + i / 3) % 1;
      const bx = x + Math.sin(i * 2.4 + time * 2) * R * 0.6;
      px(ctx, bx, y - R * 0.2 - k * (R + 6), k < 0.7 ? PX.green1 : PX.green2);
    }
  }
  if (e.burning) {
    // Burning: flames licking up round it.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.4;
      const fx = x + Math.cos(a) * R * 0.7;
      const fy = y + Math.sin(a) * R * 0.5 - R * 0.3;
      const h = 2 + Math.round(1.5 + 1.5 * Math.sin(time * 14 + i * 1.7));
      for (let j = 0; j < h; j++) px(ctx, fx, fy - j, j === h - 1 ? PX.flame1 : PX.flame0);
    }
  }
  if (e.frozen > 0) {
    const r = Math.round(R) + 2;
    const box = [
      ...linePixels(x - r, y - r, x + r, y - r),
      ...linePixels(x + r, y - r, x + r, y + r),
      ...linePixels(x + r, y + r, x - r, y + r),
      ...linePixels(x - r, y + r, x - r, y - r),
    ];
    const fill: number[] = [];
    for (let yy = Math.round(y - r + 1); yy < y + r; yy++) for (let xx = Math.round(x - r + 1); xx < x + r; xx++) if (bayer(xx, yy) < 0.35) fill.push(xx, yy);
    pixels(ctx, fill, PX.ice2);
    pixels(ctx, box, PX.ice3);
  } else if (e.chill > 0) {
    const r = Math.round(R);
    const frost: number[] = [];
    for (let yy = -r; yy <= r; yy++) {
      for (let xx = -r; xx <= r; xx++) {
        const X = Math.round(x) + xx;
        const Y = Math.round(y) + yy;
        if (xx * xx + yy * yy <= r * r && bayer(X, Y) < 0.22) frost.push(X, Y);
      }
    }
    pixels(ctx, frost, PX.ice3);
  }
}

// ---------------------------------------------------------------- new spells

/** Frost Fields: a dithered icy pool with a turning dashed rim and snowflake glints. */
export function drawFrostFields(ctx: CanvasRenderingContext2D, world: World, t: number): void {
  for (const f of world.frostFields) {
    const grow = clamp(f.t / 0.25, 0, 1);
    const k = grow * clamp((f.duration - f.t) / 0.5, 0, 1);
    const x = Math.round(f.x / P);
    const y = Math.round(f.y / P);
    const R = Math.max(3, Math.round((f.radius * (0.85 + 0.15 * grow)) / P));
    withArenaClip(ctx, () => {
      ctx.beginPath();
      ctx.arc(x, y, R, 0, TAU);
      ctx.fillStyle = ditherPattern(ctx, PX.ice0, k > 0.5 ? 0.38 : 0.2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, R - 2, 0, TAU);
      ctx.arc(x, y, R * 0.7, 0, TAU, true);
      ctx.fillStyle = ditherPattern(ctx, PX.ice1, 0.13);
      ctx.fill();
    });
    const spin = t * 0.6 + f.id;
    pixels(
      ctx,
      circlePixels(x, y, R, (X, Y) => inArena(X, Y) && Math.floor((((Math.atan2(Y - y, X - x) + spin) % TAU) + TAU) / 0.22) % 2 === 0 && bayer(X, Y) < k + 0.25),
      PX.ice3,
    );
    pixels(ctx, circlePixels(x, y, R - 1, (X, Y) => inArena(X, Y) && bayer(X, Y) < 0.5 * k), PX.ice2);
    if (k > 0.3) {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + t * 0.25 + f.id;
        const d = R * (i % 2 === 0 ? 0.72 : 0.42);
        const fx = x + Math.cos(a) * d;
        const fy = y + Math.sin(a) * d;
        px(ctx, fx - 1, fy, PX.ice3, 3, 1);
        px(ctx, fx, fy - 1, PX.ice3, 1, 3);
      }
    }
  }
}

/** Arcane Ward: a dithered ring, a turning triangle, and one glint per remaining charge. */
export function drawWard(ctx: CanvasRenderingContext2D, world: World, t: number, quiet = false): void {
  const w = world.ward;
  if (!w) return;
  const s = world.snake;
  // Ending: blinks, or with reduced flashing thins out steadily instead.
  const left = w.duration - w.t;
  if (!quiet && left < 1.5 && Math.floor(t * 10) % 2 === 0) return;
  const thin = quiet && left < 1.5 ? 0.3 + 0.7 * (left / 1.5) : 1;
  const flash = quiet ? w.flash * 0.3 : w.flash;
  const x = s.x / P;
  const y = s.y / P;
  const R = (SNAKE.headRadius * 2.3) / P;
  pixels(ctx, circlePixels(x, y, R, (X, Y) => bayer(X, Y) < (0.55 + 0.45 * flash) * thin), PX.ward1);
  if (flash > 0.2) pixels(ctx, circlePixels(x, y, R + 2, (X, Y) => bayer(X, Y) < flash * 0.6), PX.ward2);
  const rot = t * 1.6;
  const tri: number[] = [];
  for (let i = 0; i < 3; i++) {
    const a0 = rot + (i / 3) * TAU;
    const a1 = rot + ((i + 1) / 3) * TAU;
    tri.push(...linePixels(x + Math.cos(a0) * R * 1.12, y + Math.sin(a0) * R * 1.12, x + Math.cos(a1) * R * 1.12, y + Math.sin(a1) * R * 1.12));
  }
  pixels(ctx, tri, PX.ward2);
  for (let i = 0; i < w.charges; i++) {
    const a = -rot * 0.7 + (i / Math.max(1, w.charges)) * TAU;
    const cx = x + Math.cos(a) * R * 1.4;
    const cy = y + Math.sin(a) * R * 1.4;
    px(ctx, cx - 1, cy, PX.white, 3, 1);
    px(ctx, cx, cy - 1, PX.white, 1, 3);
  }
}

/** Arcane Lance beams: a white core inside cyan bands that dither away as the beam fades. */
export function drawBeams(ctx: CanvasRenderingContext2D, world: World): void {
  for (const b of world.beams) {
    const k = b.life / b.maxLife;
    const x0 = b.x0 / P;
    const y0 = b.y0 / P;
    const x1 = b.x1 / P;
    const y1 = b.y1 / P;
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = -(y1 - y0) / len;
    const ny = (x1 - x0) / len;
    const half = Math.max(1, Math.round((b.width / P) * 0.5 * (0.6 + 0.4 * k)));
    for (let o = half; o >= 1; o--) {
      const color = o === half ? PX.cyan1 : PX.cyan2;
      const keep = (_: number, X: number, Y: number) => inArena(X, Y) && bayer(X, Y) < k + 0.15;
      pixels(ctx, linePixels(x0 + nx * o, y0 + ny * o, x1 + nx * o, y1 + ny * o, keep), color);
      pixels(ctx, linePixels(x0 - nx * o, y0 - ny * o, x1 - nx * o, y1 - ny * o, keep), color);
    }
    pixels(ctx, linePixels(x0, y0, x1, y1, (_, X, Y) => inArena(X, Y)), k > 0.4 ? PX.white : PX.cyan3);
  }
}

// ---------------------------------------------------------------- the player's serpent

/**
 * Mutations on the body: Barbed Scales put bone spikes out of every third segment (longer with each
 * rank), and ready Mirror Scales carry a pale sheen running down the body (steady glints when `quiet`).
 */
function drawMutationScales(ctx: CanvasRenderingContext2D, world: World, radii: number[], t: number, quiet: boolean): void {
  const { barbs } = world.mutations;
  const segs = world.snake.segments;
  const n = segs.length;
  if (barbs > 0) {
    for (let i = 2; i < n; i += 3) {
      const a = segs[Math.max(0, i - 1)];
      const b = segs[Math.min(n - 1, i + 1)];
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / d;
      const ny = (b.x - a.x) / d;
      const x = segs[i].x / P;
      const y = segs[i].y / P;
      for (const side of [-1, 1]) {
        for (let k = 0; k < barbs; k++) px(ctx, x + nx * side * (radii[i] + k), y + ny * side * (radii[i] + k), k === barbs - 1 ? PX.eye : PX.teal3);
      }
    }
  }
  if (mirrorReady(world)) {
    const head = quiet ? -1 : (t * 16) % (n + 10);
    for (let i = 0; i < n; i++) {
      const k = quiet ? (i % 4 === 0 ? 1 : 0) : Math.max(0, 1 - Math.abs(i - head) / 3);
      if (k < 0.3) continue;
      const x = segs[i].x / P - radii[i] * 0.3;
      const y = segs[i].y / P - radii[i] * 0.4;
      px(ctx, x, y, k > 0.7 ? PX.white : PX.ice3, k > 0.7 ? 2 : 1, 1);
      if (k > 0.7) px(ctx, x + 1, y + 1, PX.ice2);
    }
  }
}

export function drawSerpent(ctx: CanvasRenderingContext2D, world: World, gesture: GestureView, t: number, quiet = false): void {
  const invulnerable = world.invuln > 0 && world.time > 1.6;
  if (quiet && invulnerable) {
    // Reduced flashing: see-through for the whole invulnerability window instead of flickering.
    ctx.globalAlpha = 0.55;
    drawSerpentBody(ctx, world, gesture, t, false, true);
    ctx.globalAlpha = 1;
    return;
  }
  // Classic pixel-game invulnerability: the sprite flickers instead of fading.
  if (invulnerable && Math.floor(world.invuln * 14) % 2 === 0) return;
  drawSerpentBody(ctx, world, gesture, t, !quiet && world.hurtFlash > 0.6, quiet);
}

function drawSerpentBody(ctx: CanvasRenderingContext2D, world: World, gesture: GestureView, t: number, hurt: boolean, quiet = false): void {
  const s = world.snake;
  const segs = s.segments;
  const radii = segs.map((_, i) => Math.max(2, Math.round(s.segmentRadius(i) / P)));

  for (let i = segs.length - 1; i >= 0; i--) blit(ctx, segmentOutline(radii[i]), segs[i].x / P, segs[i].y / P);
  for (let i = segs.length - 1; i >= 0; i--) {
    const style: SegmentStyle = hurt ? 'hurt' : i % 4 === 1 ? 'stripe' : 'body';
    blit(ctx, segmentFill(radii[i], style, world.wizard), segs[i].x / P, segs[i].y / P);
  }

  drawMutationScales(ctx, world, radii, t, quiet);

  // Magic sparkles along the body grow with spell power.
  const power = clamp((world.upgrades.potency + world.level * 0.3) / 8, 0, 1);
  if (power > 0.05) {
    const tick = Math.floor(t * 8);
    for (let i = 0; i < segs.length; i += 2) {
      if (hash(i, tick) < power * 0.35) {
        const r = radii[i] + 1;
        px(ctx, segs[i].x / P + (hash(i + 7, tick) - 0.5) * 2 * r, segs[i].y / P + (hash(i + 13, tick) - 0.5) * 2 * r, PX.sparkle);
      }
    }
  }

  const sway = clamp(Math.round(Math.sin(s.anim * 3.2) * 1.3), -1, 1);
  const hx = Math.round(s.x / P);
  const hy = Math.round(s.y / P);
  blit(ctx, wizardHead('player', directionIndex(s.heading), sway, hurt ? 'hurt' : 'normal', world.wizard), hx, hy);

  // Eyes: 2x2 whites with a pupil pixel that looks toward the recorded aim target.
  const R = SNAKE.headRadius / P;
  const look = gesture.active && gesture.target ? Math.atan2(gesture.target.y - s.y, gesture.target.x - s.x) : s.heading;
  for (const side of [-1, 1]) {
    const a = s.heading + side * 0.62;
    const ex = Math.round(hx + Math.cos(a) * R * 0.62) - 1;
    const ey = Math.round(hy + Math.sin(a) * R * 0.62) - 1;
    px(ctx, ex, ey, PX.eye, 2, 2);
    px(ctx, ex + (Math.cos(look) > 0.2 ? 1 : Math.cos(look) < -0.2 ? 0 : side > 0 ? 1 : 0), ey + (Math.sin(look) > 0 ? 1 : 0), PX.ink);
  }

  if (s.anim % 2.4 < 0.25) {
    const c = Math.cos(s.heading);
    const sn = Math.sin(s.heading);
    for (let k = 0; k < 3; k++) px(ctx, hx + c * (R * 1.2 + 1 + k), hy + sn * (R * 1.2 + 1 + k), PX.tongue);
    const fx = hx + c * (R * 1.2 + 4);
    const fy = hy + sn * (R * 1.2 + 4);
    px(ctx, fx - sn, fy + c, PX.tongue);
    px(ctx, fx + sn, fy - c, PX.tongue);
  }
}

// ---------------------------------------------------------------- spells and projectiles

export function drawBolts(ctx: CanvasRenderingContext2D, world: World): void {
  for (const b of world.bolts) {
    const r = clamp(Math.round(b.r / P), 2, 5);
    const x = b.x / P;
    const y = b.y / P;
    const sp = Math.hypot(b.vx, b.vy) || 1;
    const L = (sp * 0.045) / P;
    const tx = x - (b.vx / sp) * L;
    const ty = y - (b.vy / sp) * L;
    const trail = linePixels(tx, ty, x, y);
    const n = trail.length / 2;
    const far: number[] = [];
    const mid: number[] = [];
    const near: number[] = [];
    for (let i = 0; i < n; i++) {
      const bucket = i < n / 3 ? far : i < (2 * n) / 3 ? mid : near;
      bucket.push(trail[2 * i], trail[2 * i + 1]);
      if (r >= 4 && i >= n / 3) bucket.push(trail[2 * i] + (Math.abs(b.vy) > Math.abs(b.vx) ? 1 : 0), trail[2 * i + 1] + (Math.abs(b.vy) > Math.abs(b.vx) ? 0 : 1));
    }
    pixels(ctx, far, PX.cyan0);
    pixels(ctx, mid, PX.cyan1);
    pixels(ctx, near, PX.cyan2);
    blit(ctx, boltHead(r), x, y);
  }
}

export function drawArcs(ctx: CanvasRenderingContext2D, world: World, t: number, quiet = false): void {
  for (const arc of world.arcs) {
    const k = arc.life / arc.maxLife;
    // Lightning re-jitters 30 times a second; with reduced flashing it holds one shape.
    const rng = mulberry32(Math.floor(arc.seed + (quiet ? 0 : t * 30)));
    const pts: Vec[] = [];
    for (let i = 0; i < arc.points.length - 1; i++) {
      const a = { x: arc.points[i].x / P, y: arc.points[i].y / P };
      const b = { x: arc.points[i + 1].x / P, y: arc.points[i + 1].y / P };
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(2, Math.floor(len / 8));
      const nx = -(b.y - a.y) / (len || 1);
      const ny = (b.x - a.x) / (len || 1);
      for (let j = 0; j < steps; j++) {
        const u = j / steps;
        const jitter = j === 0 ? 0 : (rng() - 0.5) * 9;
        pts.push({ x: a.x + (b.x - a.x) * u + nx * jitter, y: a.y + (b.y - a.y) * u + ny * jitter });
      }
    }
    const end = arc.points[arc.points.length - 1];
    pts.push({ x: end.x / P, y: end.y / P });
    const core: number[] = [];
    for (let i = 1; i < pts.length; i++) core.push(...linePixels(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y));
    if (k > 0.4 && !arc.fizzle && !quiet) {
      const halo: number[] = [];
      for (let i = 0; i < core.length; i += 2) halo.push(core[i] + 1, core[i + 1], core[i] - 1, core[i + 1], core[i], core[i + 1] + 1, core[i], core[i + 1] - 1);
      pixels(ctx, halo, PX.green1);
    }
    pixels(ctx, core, k > 0.5 ? PX.green3 : PX.green2);
    for (let i = 1; i < arc.points.length; i++) {
      const hx = arc.points[i].x / P;
      const hy = arc.points[i].y / P;
      px(ctx, hx - 1, hy, PX.green3, 3, 1);
      px(ctx, hx, hy - 1, PX.green3, 1, 3);
    }
  }
}

export function drawNovas(ctx: CanvasRenderingContext2D, world: World): void {
  for (const n of world.novas) {
    const expanding = n.t < n.duration;
    const fade = expanding ? 1 : clamp(1 - (n.t - n.duration) / 0.25, 0, 1);
    const x = n.x / P;
    const y = n.y / P;
    const R = Math.round(n.radius / P);
    if (R < 2) continue;
    const keep = (X: number, Y: number) => bayer(X, Y) < fade;
    // Sparse dithered shimmer filling the band just inside the ring.
    withArenaClip(ctx, () => {
      ctx.beginPath();
      ctx.arc(Math.round(x), Math.round(y), R - 2, 0, TAU);
      ctx.arc(Math.round(x), Math.round(y), R * 0.72, 0, TAU, true);
      ctx.fillStyle = ditherPattern(ctx, PX.gold0, fade > 0.5 ? 0.13 : 0.07);
      ctx.fill();
    });
    pixels(ctx, circlePixels(x, y, R + 1, (X, Y) => bayer(X, Y) < 0.5 * fade), PX.gold0);
    pixels(ctx, circlePixels(x, y, R, keep), PX.gold1);
    pixels(ctx, circlePixels(x, y, R - 1, keep), fade > 0.5 ? PX.gold3 : PX.gold1);
    pixels(ctx, circlePixels(x, y, R - 2, keep), PX.gold1);
    // Rune ticks riding the ring.
    const ticks: number[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + n.t * 3;
      for (let d = R - 5; d <= R - 3; d++) ticks.push(Math.round(x + Math.cos(a) * d), Math.round(y + Math.sin(a) * d));
    }
    if (fade > 0.4) pixels(ctx, ticks, PX.gold3);
  }
}

/**
 * Sporeburst in pixels: pods arcing through the air, and clouds as a dithered green haze with a
 * dotted rim and spores rising off it, growing in and thinning out at the end.
 */
export function drawSporeClouds(ctx: CanvasRenderingContext2D, world: World, t: number, quiet = false): void {
  for (const c of world.sporeClouds) {
    const x = Math.round(c.x / P);
    const y = Math.round(c.y / P);
    const grow = clamp(c.t / 0.3, 0, 1);
    const k = grow * clamp((c.duration - c.t) / 0.6, 0, 1);
    const R = Math.max(3, Math.round((c.radius * (0.7 + 0.3 * grow)) / P));
    if (!visible(x, y, R + 4)) continue;
    withArenaClip(ctx, () => {
      ctx.beginPath();
      ctx.arc(x, y, R, 0, TAU);
      ctx.fillStyle = ditherPattern(ctx, PX.green0, k > 0.5 ? 0.4 : 0.22);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, R - 2, 0, TAU);
      ctx.arc(x, y, R * 0.6, 0, TAU, true);
      ctx.fillStyle = ditherPattern(ctx, PX.green1, 0.16 * k);
      ctx.fill();
    });
    const spin = quiet ? 0 : t * 0.5 + c.seed;
    pixels(ctx, circlePixels(x, y, R, (X, Y) => inArena(X, Y) && Math.floor((((Math.atan2(Y - y, X - x) + spin) % TAU) + TAU) / 0.3) % 3 === 0 && bayer(X, Y) < k + 0.2), PX.green2);
    // Spores lifting off the cloud.
    const motes: number[] = [];
    for (let i = 0; i < 9; i++) {
      const ph = (quiet ? 0.3 : t * 0.4 + i / 9) % 1;
      const a = c.seed + i * 2.4;
      const d = R * (0.2 + 0.7 * ((i * 0.37) % 1));
      const mx = Math.round(x + Math.cos(a) * d);
      const my = Math.round(y + Math.sin(a) * d * 0.8 - ph * 7);
      if (inArena(mx, my) && ph < 0.85) motes.push(mx, my);
    }
    pixels(ctx, motes, PX.green3);
  }
}

/** Sporeburst's pods in flight, drawn over the foes. */
export function drawSporeburst(ctx: CanvasRenderingContext2D, world: World, _t: number, _quiet = false): void {
  for (const p of world.sporePods) {
    const k = clamp(p.t / p.duration, 0, 1);
    const x = (p.x0 + (p.x1 - p.x0) * k) / P;
    const gy = (p.y0 + (p.y1 - p.y0) * k) / P;
    const y = gy - Math.sin(k * Math.PI) * 14;
    if (!visible(x, y, 8)) continue;
    pixels(ctx, circlePixels(x, gy, 2, (X, Y) => bayer(X, Y) < 0.45), PX.ink);
    pixels(ctx, circlePixels(x, y, 4, (X, Y) => bayer(X, Y) < 0.5), PX.green1);
    disc(ctx, x, y, 2, PX.green2);
    px(ctx, x, y - 1, PX.green3);
  }
}

/**
 * Fireball in pixels: burning ground (a dithered glow of flames edged in pale yellow, so it reads
 * apart from the red fire foes leave), fireballs flying, embers, and a meteor falling over its mark.
 */
export function drawFlames(ctx: CanvasRenderingContext2D, world: World, t: number, quiet = false): void {
  for (const g of world.flames) {
    const x = g.x / P;
    const y = g.y / P;
    const R = Math.max(3, Math.round(g.r / P));
    if (!visible(x, y, R + 4)) continue;
    const fade = clamp((g.life - g.t) / (g.life * 0.35), 0, 1);
    ctx.beginPath();
    ctx.arc(Math.round(x), Math.round(y), R, 0, TAU);
    ctx.fillStyle = ditherPattern(ctx, PX.flame0, fade > 0.6 ? 0.34 : fade > 0.25 ? 0.2 : 0.1);
    ctx.fill();
    pixels(ctx, circlePixels(x, y, R, (X, Y) => inArena(X, Y) && (X + Y) % 3 === 0 && bayer(X, Y) < fade), PX.flame1);
    if (fade > 0.25) {
      const frame = quiet ? 0 : Math.floor(t * 10 + g.x * 0.1) % FLAME_FRAMES;
      blit(ctx, flame(frame), x - R * 0.25, y - 2);
      if (R > 7) blit(ctx, flame((frame + 1) % FLAME_FRAMES), x + R * 0.35, y);
      if (R > 12) blit(ctx, flame((frame + 2) % FLAME_FRAMES), x - R * 0.1, y + R * 0.4);
    }
  }
}

/** Fireballs in flight, embers and a meteor falling over its mark, drawn over the foes. */
export function drawFireball(ctx: CanvasRenderingContext2D, world: World, _t: number, _quiet = false): void {
  for (const f of world.fireballs) {
    const at = fireballAt(f);
    const x = at.x / P;
    const gy = at.y / P;
    const y = (at.y - at.height) / P;
    if (!visible(x, y, 16)) continue;
    const r = f.ember ? 2 : f.meteor ? 5 : 3;
    if (f.meteor) {
      // The blast's mark on the ground, closing in as the meteor falls.
      const k = clamp(f.t / f.duration, 0, 1);
      const R = Math.round(((world.stats.fireRadius * 1.45) / P) * (1.15 - 0.15 * k));
      pixels(ctx, circlePixels(x, gy, R, (X, Y) => (X + Y) % 2 === 0), PX.flame1);
      pixels(ctx, circlePixels(x, gy, Math.max(1, R * k), (X, Y) => bayer(X, Y) < 0.5), PX.flame0);
      pixels(ctx, linePixels(x, y, x + 8, y - 36, (i) => i % 2 === 0), PX.flame0);
    } else {
      pixels(ctx, circlePixels(x, gy, 2, (X, Y) => bayer(X, Y) < 0.45), PX.ink);
    }
    pixels(ctx, circlePixels(x, y, r + 2, (X, Y) => bayer(X, Y) < 0.5), PX.flame0);
    disc(ctx, x, y, r, PX.flame1);
    disc(ctx, x, y, Math.max(1, r - 2), PX.flame2);
  }
}

/** The ultimates in pixels: cast waves, Bastion's gilded body, Maelstrom's storm ring, Starfall's stars and their marks. */
export function drawUltimatePixel(ctx: CanvasRenderingContext2D, world: World, t: number, quiet = false): void {
  for (const r of world.ultRings) {
    const k = r.t / r.life;
    const R = (r.r * (1 - (1 - k) * (1 - k))) / P;
    const keep = (X: number, Y: number) => bayer(X, Y) < (1 - k) * (quiet ? 0.5 : 0.9);
    pixels(ctx, circlePixels(r.x / P, r.y / P, R, keep), r.color);
    pixels(ctx, circlePixels(r.x / P, r.y / P, R - 1, keep), PX.white);
  }
  const u = world.ult;
  const s = world.snake;
  if (u.active > 0 && u.id === 'bastion') {
    const fade = Math.min(1, u.active / 0.8);
    const on = quiet ? 0.5 : 0.45 + 0.25 * Math.sin(t * 9);
    const keep = (X: number, Y: number) => bayer(X, Y) < on * fade;
    const gold = ULTIMATES.bastion.color;
    pixels(ctx, circlePixels(s.x / P, s.y / P, (SNAKE.headRadius * 1.9) / P, keep), gold);
    for (let i = 0; i < s.segments.length; i += 2) pixels(ctx, circlePixels(s.segments[i].x / P, s.segments[i].y / P, 7, keep), gold);
  }
  if (u.active > 0 && u.id === 'wildfire') {
    // The body wreathed in flame, flickering out as the ultimate ends.
    const fade = Math.min(1, u.active / 0.8);
    const keep = (X: number, Y: number) => bayer(X, Y) < (quiet ? 0.4 : 0.3 + 0.2 * Math.sin(t * 11)) * fade;
    const fire = ULTIMATES.wildfire.color;
    pixels(ctx, circlePixels(s.x / P, s.y / P, (SNAKE.headRadius * 1.7) / P, keep), fire);
    for (let i = 0; i < s.segments.length; i += 2) pixels(ctx, circlePixels(s.segments[i].x / P, s.segments[i].y / P, 6, keep), fire);
  }
  if (u.active > 0 && u.id === 'maelstrom') {
    const R = ULTIMATES.maelstrom.radius / P;
    const fade = Math.min(1, u.active / 0.8, u.t / 0.3);
    const spin = stormAngle(t);
    const out: number[] = [];
    for (let i = 0; i < 7; i++) {
      const a0 = spin + (i / 7) * TAU;
      for (let j = 0; j < 14; j++) {
        const a = a0 + (j / 14) * 0.55;
        const X = Math.round(s.x / P + Math.cos(a) * R);
        const Y = Math.round(s.y / P + Math.sin(a) * R);
        if (bayer(X, Y) < 0.8 * fade) out.push(X, Y);
      }
    }
    pixels(ctx, out, ULTIMATES.maelstrom.color);
  }
  const gold = ULTIMATES.starfall.color;
  for (const st of world.stars) {
    const k = Math.min(1, st.t / st.fall);
    pixels(ctx, circlePixels(st.x / P, st.y / P, (st.r * (1.3 - 0.3 * k)) / P, (X, Y) => (X + Y) % 4 < 2 && bayer(X, Y) < 0.4 + 0.5 * k), gold);
    const x = Math.round((st.x + 160 * (1 - k)) / P);
    const y = Math.round((st.y - 520 * (1 - k)) / P);
    pixels(ctx, linePixels(x + 19, y - 62, x, y, (i) => i % 2 === 0), '#fff3c4');
    px(ctx, x - 2, y, gold, 5, 1);
    px(ctx, x, y - 2, gold, 1, 5);
    px(ctx, x - 1, y - 1, PX.white, 3, 3);
  }
}

/** Hostile shots: magic orbs, drifting spores, and icicles pointing the way they fly over a frosty streak. */
export function drawShots(ctx: CanvasRenderingContext2D, world: World): void {
  for (const p of world.shots) {
    const x = p.x / P;
    const y = p.y / P;
    if (!visible(x, y, 16)) continue;
    if (p.look === 'spore') {
      blit(ctx, sporeShot(Math.max(3, Math.round(p.r / P)), Math.floor(p.spin * 0.5) % SPORE_FRAMES), x, y);
    } else if (p.look === 'icicle') {
      const r = Math.max(2, Math.round(p.r / P));
      const sp = Math.hypot(p.vx, p.vy) || 1;
      const ux = p.vx / sp;
      const uy = p.vy / sp;
      const tail = r * 2.6;
      pixels(ctx, linePixels(x - ux * (tail + 9), y - uy * (tail + 9), x - ux * tail, y - uy * tail, (i, X, Y) => bayer(X, Y) < 0.2 + i * 0.08), PX.ice1);
      blit(ctx, icicleShot(r, directionIndex(Math.atan2(p.vy, p.vx))), x, y);
    } else {
      // A short trail of embers behind the orb, thickening toward it.
      const r = Math.max(2, Math.round(p.r / P));
      const sp = Math.hypot(p.vx, p.vy) || 1;
      const ux = p.vx / sp;
      const uy = p.vy / sp;
      pixels(ctx, linePixels(x - ux * (r + 6), y - uy * (r + 6), x - ux * (r + 1), y - uy * (r + 1), (i, X, Y) => bayer(X, Y) < 0.2 + i * 0.12), PX.hostile1);
      blit(ctx, shot(r, Math.floor(p.spin) % SHOT_FRAMES), x, y);
    }
  }
}

export function drawParticles(ctx: CanvasRenderingContext2D, world: World): void {
  for (const p of world.particles) {
    const k = p.life / p.max;
    const x = Math.round(p.x / P);
    const y = Math.round(p.y / P);
    if (!visible(x, y, 4)) continue;
    if (bayer(x, y) > k + 0.2) continue; // dithered fade-out
    const size = (p.size * (0.5 + k)) / P;
    if (p.kind === 'glow') {
      if (size >= 2.2) {
        px(ctx, x - 1, y, p.color, 3, 1);
        px(ctx, x, y - 1, p.color, 1, 3);
      } else px(ctx, x, y, p.color);
    } else {
      const s = size >= 1.6 ? 2 : 1;
      px(ctx, x, y, p.color, s, s);
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > 120 && p.kind === 'spark') px(ctx, x - (p.vx / sp) * 1.5, y - (p.vy / sp) * 1.5, p.color);
    }
  }
}

/**
 * The aim while drawing: a dashed guide from the head, and a reticle where the cast will go, or
 * with auto-aim locked onto a foe, brackets round it (so the foe stays in sight) and the guide
 * stopping at them.
 */
export function drawAim(ctx: CanvasRenderingContext2D, world: World, target: Vec, t: number, lock: { x: number; y: number; r: number } | null = null): void {
  const s = world.snake;
  const far = lock !== null || Math.hypot(target.x - s.x, target.y - s.y) >= SNAKE.aimMinDistance;
  const hx = s.x / P;
  const hy = s.y / P;
  const off = Math.floor(t * 14);
  if (lock) {
    const lx = lock.x / P;
    const ly = lock.y / P;
    const h = Math.round(lock.r / P) + 3 + (Math.floor(t * 4) % 2);
    const len = Math.hypot(lx - hx, ly - hy);
    const k = Math.max(0, (len - h - 2) / Math.max(1e-6, len));
    pixels(ctx, linePixels(hx, hy, hx + (lx - hx) * k, hy + (ly - hy) * k, (i) => i > 8 && (i + off) % 8 < 3), PX.cyan1);
    drawLock(ctx, Math.round(lx), Math.round(ly), h);
    return;
  }
  const ex = far ? target.x / P : hx + (Math.cos(s.heading) * 140) / P;
  const ey = far ? target.y / P : hy + (Math.sin(s.heading) * 140) / P;
  pixels(ctx, linePixels(hx, hy, ex, ey, (i) => i > 8 && (i + off) % 8 < 3), far ? PX.cyan1 : PX.cyan0);
  blit(ctx, reticle(Math.floor(t * 6) % RETICLE_FRAMES, far), target.x / P, target.y / P);
}

/** Four corner brackets `h` pixels out from (x, y) on each side, bright and cased in ink. */
function drawLock(ctx: CanvasRenderingContext2D, x: number, y: number, h: number): void {
  const L = 3;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cx = x + sx * h;
      const cy = y + sy * h;
      const ax = sx > 0 ? cx - L + 1 : cx;
      const ay = sy > 0 ? cy - L + 1 : cy;
      px(ctx, ax - 1, cy - 1, PX.ink, L + 2, 3);
      px(ctx, cx - 1, ay - 1, PX.ink, 3, L + 2);
      px(ctx, ax, cy, PX.cyan3, L, 1);
      px(ctx, cx, ay, PX.cyan3, 1, L);
    }
  }
}

// ---------------------------------------------------------------- screen-space overlay (sigil trail, hurt flash)

/** Draws a stroke on the screen-space pixel overlay: a bright core with a coloured halo. */
export function drawTrail(ctx: CanvasRenderingContext2D, pts: Vec[], color: string, k: number): void {
  if (pts.length < 2) return;
  const core: number[] = [];
  const seen = new Set<number>();
  for (let i = 1; i < pts.length; i++) {
    const seg = linePixels(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
    for (let j = 0; j < seg.length; j += 2) {
      const key = seg[j] * 8192 + seg[j + 1];
      if (!seen.has(key)) {
        seen.add(key);
        core.push(seg[j], seg[j + 1]);
      }
    }
  }
  const halo: number[] = [];
  for (let i = 0; i < core.length; i += 2) {
    const x = core[i];
    const y = core[i + 1];
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const key = (x + dx) * 8192 + (y + dy);
      if (!seen.has(key) && bayer(x + dx, y + dy) < k) halo.push(x + dx, y + dy);
    }
  }
  pixels(ctx, halo, color);
  // While a finished stroke fades out, its core dithers away too.
  const kept: number[] = [];
  for (let i = 0; i < core.length; i += 2) if (k >= 0.95 || bayer(core[i], core[i + 1]) < k + 0.25) kept.push(core[i], core[i + 1]);
  pixels(ctx, kept, k > 0.6 ? PX.white : color);
}

export function drawTrailTip(ctx: CanvasRenderingContext2D, p: Vec): void {
  px(ctx, p.x - 1, p.y, PX.white, 3, 1);
  px(ctx, p.x, p.y - 1, PX.white, 1, 3);
}

/** Pre-dithered red border used for the hurt flash and low-health warning (one canvas per level). */
export function buildVignette(w: number, h: number, level: number): HTMLCanvasElement {
  const c = createCanvas(w, h);
  const g = c.getContext('2d')!;
  const list: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = (x - w / 2) / (w / 2);
      const ny = (y - h / 2) / (h / 2);
      // Only the outer edge of the screen, and never more than about half the pixels.
      const e = clamp((Math.hypot(nx * 0.9, ny) - 0.85) / 0.45, 0, 1);
      if (bayer(x, y) < e * level * 0.55) list.push(x, y);
    }
  }
  pixels(g, list, PX.hurt1);
  return c;
}

// ---------------------------------------------------------------- Constrict

function loopPath(ctx: CanvasRenderingContext2D, pts: readonly Vec[]): void {
  ctx.beginPath();
  ctx.moveTo(Math.round(pts[0].x / P), Math.round(pts[0].y / P));
  for (const p of pts) ctx.lineTo(Math.round(p.x / P), Math.round(p.y / P));
  ctx.closePath();
}

/**
 * Constrict visuals. Under the bodies (`hint` false): the dithered flash of a loop that just
 * crushed foes. Over the serpent (`hint` true): the gap still to close around enclosed foes.
 */
export function drawCoilPixel(ctx: CanvasRenderingContext2D, world: World, t: number, hint: boolean, quiet = false): void {
  const ramp = WIZARDS[world.wizard].look.px.body;
  if (!hint) {
    for (const c of world.constricts) {
      const k = c.life / c.maxLife;
      withArenaClip(ctx, () => {
        loopPath(ctx, c.points);
        ctx.fillStyle = ditherPattern(ctx, ramp[0], quiet ? 0.25 : k > 0.5 ? 0.5 : 0.25);
        ctx.fill();
      });
      const edge: number[] = [];
      for (let i = 0; i < c.points.length; i++) {
        const a = c.points[i];
        const b = c.points[(i + 1) % c.points.length];
        edge.push(...linePixels(a.x / P, a.y / P, b.x / P, b.y / P, (_, X, Y) => inArena(X, Y) && bayer(X, Y) < k + 0.2));
      }
      pixels(ctx, edge, quiet ? ramp[1] : PX.white);
    }
    return;
  }
  const coil = world.coil;
  if (!coil || coil.closed) return;
  const s = world.snake;
  const seg = s.segments[coil.index];
  if (!seg) return;
  const loop = [{ x: s.x, y: s.y }, ...s.segments.slice(0, coil.index + 1)];
  withArenaClip(ctx, () => {
    loopPath(ctx, loop);
    ctx.fillStyle = ditherPattern(ctx, ramp[0], 0.13);
    ctx.fill();
  });
  const off = Math.floor(t * 20);
  pixels(ctx, linePixels(s.x / P, s.y / P, seg.x / P, seg.y / P, (i) => (i + off) % 4 < 2), quiet || Math.floor(t * 10) % 2 === 0 ? PX.white : ramp[1]);
}

// ---------------------------------------------------------------- breakables and pickups

const URN_ROWS = [
  '..kkkk..',
  '.kRRRRk.',
  '..kMMk..',
  '.kLLLMk.',
  'kLLMMMDk',
  'kLMMMMDk',
  'kBBBBBBk',
  'kMMMMMDk',
  '.kMMDDk.',
  '..kkkk..',
];
const RELIQUARY_ROWS = [
  '.kkkkkkkkkkkkkkkkkkkk.',
  'kGGGGGGGGGGGGGGGGGGGGk',
  'kGWWWWWWWWGGWWWWWWWWGk',
  'kGWwwwwwwwGGwwwwwwwwGk',
  'kGGGGGGGGGCCGGGGGGGGGk',
  'kGWWWWWWWGCCGWWWWWWWGk',
  'kGWwwwwwwwGGwwwwwwwwGk',
  'kGWwwwwwwwGGwwwwwwwwGk',
  'kGWwwwwwwwGGwwwwwwwwGk',
  'kGGGGGGGGGGGGGGGGGGGGk',
  '.kkkkkkkkkkkkkkkkkkkk.',
];
/** The Ember Depths' containers: a geode of glowing crystal, and an iron brazier full of coals. */
const GEODE_ROWS = [
  '..kkkk..',
  '.kSSSSk.',
  'kSCcCSSk',
  'kSccCcSk',
  'kSCcccSk',
  'kSScCcSk',
  'kSSSccSk',
  '.kSSSSDk',
  '.kDDDDk.',
  '..kkkk..',
];
const BRAZIER_ROWS = [
  '.kkkkkkkkkkkkkkkkkkkk.',
  'kIIIIIIIIIIIIIIIIIIIIk',
  'kIffFFffFFffFFffFFffIk',
  'kIfFFyyFFffFFyyFFffFIk',
  'kIFFyyyyFFFFyyyyFFFFIk',
  'kIfFFyyFFffFFyyFFffFIk',
  'kIffFFffFFffFFffFFffIk',
  'kIIIIIIIIIIIIIIIIIIIIk',
  'kiiiiiiiiiiiiiiiiiiiik',
  '.kiik............kiik.',
  '..kk..............kk..',
];
const BREAKABLE_COLORS = {
  k: PX.ink,
  R: '#3a180c',
  L: '#d98a52',
  M: '#a85a32',
  D: '#6e3220',
  B: PX.gold1,
  G: '#e8c87a',
  W: '#7a4424',
  w: '#4a2412',
  C: PX.cyan2,
  S: '#4a3a3a',
  c: '#ffd36b',
  I: '#5a5260',
  i: '#2e2a34',
  f: '#a8321e',
  F: '#ff7a2a',
  y: '#ffd36b',
};
/** The Hollows' containers: a little cluster of glowcaps, and a big woody seed pod split along a seam of glowing seeds. */
const GLOWCAP_ROWS = [
  '..kkkk....',
  '.kCcCCk...',
  'kCcCCCCk..',
  'kCCCCCCkk.',
  '.kkSSkkCCk',
  '..kSSkkCCk',
  '..kSSkkSk.',
  '.kMSSMMSMk',
  'kMMMMMMMMk',
  '.kkkkkkkk.',
];
const SEEDPOD_ROWS = [
  '......kkkkkkkkkk......',
  '...kkkWLLWWLLWWWkkk...',
  '..kWWLLWWWWWWWWWLLWk..',
  '.kWLLWWWWWWWWWWWWWWWk.',
  'kWLWWkkkkkkkkkkkkWWWDk',
  'kWWWkBcBBcBBcBBcBkWWDk',
  'kWWWWkkkkkkkkkkkkWWDDk',
  '.kWWWWWWWWWWWWWWWWDDk.',
  '..kDWWWWWWWWWWWWDDDk..',
  '...kkkDDDDDDDDDDkkk...',
  '......kkkkkkkkkk......',
];
/** The Catacombs' containers: a frost-rimed urn, and a lidded coffin bound with iron and marked with a cross. */
const FROST_URN_ROWS = [
  '..kkkk..',
  '.kRRRRk.',
  '..kMMk..',
  '.kFFFFk.',
  'kLFLMFDk',
  'kLMMMMDk',
  'kBBBBBBk',
  'kMMMMMDk',
  '.kMMDDk.',
  '..kkkk..',
];
const COFFIN_ROWS = (() => {
  // Broad at the shoulders (the head end, west), tapering to the feet.
  const top = [3, 2, 1, 1, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3];
  const rows: string[] = [];
  for (let y = 0; y < 11; y++) {
    let row = '';
    for (let x = 0; x < top.length; x++) {
      const t = top[x];
      const b = 10 - t;
      if (y < t || y > b) row += '.';
      else if (y === t || y === b || x === 0 || x === top.length - 1) row += 'k';
      else if ((x === 9 && y >= 3 && y <= 7) || (y === 4 && x >= 8 && x <= 10)) row += 'B';
      else if (x === 5 || x === 16) row += 'I';
      else if (y === t + 1) row += 'L';
      else if (y === b - 1) row += 'D';
      else row += 'M';
    }
    rows.push(row);
  }
  return rows;
})();
const BREAKABLE_ROWS: Record<BreakableLook, string[]> = {
  urn: URN_ROWS,
  reliquary: RELIQUARY_ROWS,
  geode: GEODE_ROWS,
  brazier: BRAZIER_ROWS,
  glowcap: GLOWCAP_ROWS,
  seedpod: SEEDPOD_ROWS,
  frostUrn: FROST_URN_ROWS,
  coffin: COFFIN_ROWS,
};
/** Colours of the newer looks over the shared ones; B and C (and c) also vary with each container's seeded band. */
const LOOK_COLORS: Partial<Record<BreakableLook, Record<string, string>>> = {
  glowcap: { S: '#d8f0e8', M: '#1c5a3e' },
  seedpod: { W: '#6a4a30', L: '#9a7448', D: '#3a2414' },
  frostUrn: { R: '#141c34', L: '#8a9ac0', M: '#5a6a94', D: '#34405e', F: PX.ice3 },
  // Warm pale limestone, so a coffin never reads as the crypt's blue stonework.
  coffin: { L: '#d8cfbc', M: '#9a8f7c', D: '#5a5244', I: '#26222a' },
};
function bandColors(look: BreakableLook, band: number): Record<string, string> {
  const even = band % 2 === 0;
  switch (look) {
    // Geodes come in amber and in red.
    case 'geode':
      return { B: even ? PX.gold1 : PX.teal2, C: even ? '#ff9a4a' : '#ff5a3a' };
    // Glowcaps and seed pods glow teal or magenta.
    case 'glowcap':
    case 'seedpod':
      return { B: even ? PX.teal2 : PX.cap2, C: even ? PX.teal2 : PX.cap2, c: even ? PX.teal3 : PX.cap3 };
    case 'frostUrn':
      return { B: even ? PX.ice2 : PX.gold1 };
    case 'coffin':
      return { B: even ? PX.gold1 : PX.ice2 };
    default:
      return { B: even ? PX.gold1 : PX.teal2, C: PX.cyan2 };
  }
}
const breakableSprites = new Map<string, Sprite>();
function breakableSprite(look: BreakableLook, flash: boolean, band: number): Sprite {
  const key = `${look}:${flash}:${band}`;
  let s = breakableSprites.get(key);
  if (!s) {
    const colors: Record<string, string> = { ...BREAKABLE_COLORS, ...LOOK_COLORS[look], ...bandColors(look, band) };
    if (flash) for (const k of Object.keys(colors)) if (k !== 'k') colors[k] = PX.white;
    s = gridSprite(BREAKABLE_ROWS[look], colors);
    breakableSprites.set(key, s);
  }
  return s;
}

/** Containers, each on a dithered shadow (glowcaps and seed pods in a faint glow of their own); a worn large one shows cracks. */
export function drawBreakables(ctx: CanvasRenderingContext2D, world: World, quiet: boolean): void {
  for (const b of world.breakables) {
    const x = b.x / P;
    const y = b.y / P;
    if (!visible(x, y, 16)) continue;
    const R = Math.round(b.r / P);
    const shadow: number[] = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const X = Math.round(x) + dx + 1;
        const Y = Math.round(y + R * 0.7) + dy;
        if ((dx * dx) / (R * R) + dy * dy <= 1 && bayer(X, Y) < 0.5) shadow.push(X, Y);
      }
    }
    pixels(ctx, shadow, PX.ink);
    if (b.look === 'glowcap' || b.look === 'seedpod') {
      pixels(ctx, circlePixels(x, y, R + 2, (X, Y) => bayer(X, Y) < 0.3), b.variant % 2 === 0 ? PX.teal1 : PX.cap1);
    }
    blit(ctx, breakableSprite(b.look, b.flash > 0 && !quiet, b.variant), x, y);
    const wear = 1 - b.hp / b.maxHp;
    if (b.size === 'large' && wear > 0.05) {
      const rng = mulberry32(b.id);
      const crack: number[] = [];
      for (let i = 0; i < Math.ceil(wear * 4); i++) {
        let cx = Math.round(x - 8 + rng() * 16);
        let cy = Math.round(y - 3 + rng() * 6);
        for (let k = 0; k < 4; k++) {
          crack.push(cx, cy);
          cx += rng() < 0.5 ? 1 : -1;
          cy += rng() < 0.6 ? 1 : 0;
        }
      }
      pixels(ctx, crack, PX.ink);
    }
  }
}

/**
 * Every pickup drawn by hand, as a sign shaded from its colour: two hearts (the HUD's heart, and a
 * bigger one), an hourglass running (Quickening), a faceted four-point star (Empower), a chevron
 * with a fainter one trailing (Swiftscale), a cracked stone shield (Stoneskin), a horseshoe magnet
 * with silver poles (Lodestone) and crystal shards on a rock (Shard Cache). `k` is ink.
 */
const HEART_COLORS: Record<string, string> = { W: PX.white, w: PX.hurt2, r: PX.hurt1, d: PX.hurt0 };
const PICKUP_ART: Record<PickupKind, { rows: string[]; colors: Record<string, string> }> = {
  heal: { rows: ['.kk...kk.', 'kwrk.krrk', 'kwrrkrrdk', 'krrrrrrdk', '.krrrrdk.', '..krrdk..', '...kdk...', '....k....'], colors: HEART_COLORS },
  bigHeal: {
    rows: [
      '.kkk...kkk.',
      'kWwrk.krrrk',
      'kwrrrkrrrdk',
      'krrrrrrrrdk',
      'krrrrrrrrdk',
      '.krrrrrrdk.',
      '..krrrrdk..',
      '...krrdk...',
      '....kdk....',
      '.....k.....',
    ],
    colors: HEART_COLORS,
  },
  quickening: {
    rows: inked([
      'GGGGGGGGg',
      'kkkkkkkkk',
      '.weeeeee.',
      '..wsssc..',
      '...wsc...',
      '....s....',
      '...ese...',
      '..essse..',
      '.wsssssc.',
      'kkkkkkkkk',
      'GGGGGGGGg',
    ]),
    colors: { G: PX.gold1, g: PX.gold0, w: PX.cyan3, e: PX.ice0, s: BUFF_INFO.quickening.color, c: PX.cyan1 },
  },
  empower: {
    rows: inked([
      '....W....',
      '....W....',
      '...YWA...',
      '..YYWAA..',
      'WWWWWAAAA',
      '..AAADD..',
      '...AAD...',
      '....A....',
      '....A....',
    ]),
    colors: { W: PX.flame2, Y: PX.gold1, A: BUFF_INFO.empower.color, D: PX.gold0 },
  },
  swiftscale: {
    rows: inked([
      'rr..LM...',
      '.rr..LM..',
      '..rr..LM.',
      '...rr..MM',
      '..rs..MN.',
      '.rs..MN..',
      'rs..MN...',
    ]),
    colors: { r: PX.green1, s: PX.green0, L: '#d6ffbe', M: BUFF_INFO.swiftscale.color, N: PX.green1 },
  },
  stoneskin: {
    rows: inked([
      'hhhhhhhhh',
      'hmmmmmmms',
      'hmllmcmms',
      'hmlmmcmds',
      'hmmmcmmds',
      '.hmmcmds.',
      '.hmmmcds.',
      '..hmmds..',
      '...hds...',
      '....s....',
    ]),
    colors: { h: PX.bone3, l: '#f4ecdc', m: BUFF_INFO.stoneskin.color, d: '#a89a82', s: '#6e6452', c: '#5a5244' },
  },
  lodestone: {
    rows: [
      'kkkk...kkkk',
      'kWWk...kWWk',
      'kssk...kssk',
      'kkkk...kkkk',
      'kLpk...kLdk',
      'kLpk...kLdk',
      'kLpk...kLdk',
      'kLppk.kppdk',
      '.kLpppppdk.',
      '..kkdddkk..',
      '....kkk....',
    ],
    colors: { W: PX.eye, s: PX.golem3, L: PX.xp2, p: PX.xp1, d: PX.xp0 },
  },
  shardCache: {
    rows: inked([
      '....W....',
      '...LWD...',
      '...LMD...',
      '.W.LMD...',
      'LDkLMD.W.',
      'LDkLMDkMD',
      'LDkLMDkMD',
      'LDkLMDkMD',
      'bbbbbbbbb',
    ]),
    colors: { W: '#f0faff', L: '#cfe8ff', M: BUFF_INFO.shardCache.color, D: '#4f7cc0', b: PX.golem2 },
  },
};

const pickupSprites = new Map<PickupKind, Sprite>();
function pickupSprite(kind: PickupKind): Sprite {
  let s = pickupSprites.get(kind);
  if (!s) {
    s = gridSprite(PICKUP_ART[kind].rows, { k: PX.ink, ...PICKUP_ART[kind].colors });
    pickupSprites.set(kind, s);
  }
  return s;
}

/** Hearts and buffs bobbing on the floor, each with a dithered halo in its colour. */
export function drawPickups(ctx: CanvasRenderingContext2D, world: World, t: number, quiet: boolean): void {
  for (const p of world.pickups) {
    const x = p.x / P;
    const y = p.y / P + Math.round(Math.sin(p.t * 4));
    if (!visible(x, y, 10)) continue;
    const heal = p.kind === 'heal' || p.kind === 'bigHeal';
    const color = heal ? HEAL_COLOR : BUFF_INFO[p.kind as BuffId].color;
    const size = p.kind === 'heal' ? 8 : 11;
    const halo = quiet ? 0.3 : 0.25 + 0.15 * Math.sin(t * 5 + p.id);
    pixels(ctx, circlePixels(x, y, size * 0.75 + 1, (X, Y) => bayer(X, Y) < halo), color);
    blit(ctx, pickupSprite(p.kind), x, y);
  }
}

// ---------------------------------------------------------------- hazards and the way down

/** Adds the outline of one of the map's hazard shapes (its smooth edge) to `path`, in art pixels. */
function hazardOutline(path: Path2D, h: Hazard): void {
  if (h.shape === 'circle') {
    path.moveTo((h.x + h.r) / P, h.y / P);
    path.arc(h.x / P, h.y / P, h.r / P, 0, TAU);
  } else if (h.shape === 'rect') path.rect(h.x0 / P, h.y0 / P, (h.x1 - h.x0) / P, (h.y1 - h.y0) / P);
  else {
    const a = Math.atan2(h.by - h.ay, h.bx - h.ax);
    path.moveTo((h.ax + Math.cos(a + Math.PI / 2) * h.r) / P, (h.ay + Math.sin(a + Math.PI / 2) * h.r) / P);
    path.arc(h.ax / P, h.ay / P, h.r / P, a + Math.PI / 2, a + Math.PI * 1.5);
    path.arc(h.bx / P, h.by / P, h.r / P, a - Math.PI / 2, a + Math.PI / 2);
    path.closePath();
  }
}

/**
 * Hazard ground's live touches over the baked floor: lava's breathing heat and popping bubbles,
 * pollen drifting off brambles, and a sheen sweeping over ice with the odd glint. Reduced flashing
 * stills the heat, the twinkle, the sweep and the glints.
 */
export function drawHazards(ctx: CanvasRenderingContext2D, world: World, t: number, quiet: boolean): void {
  if (!world.map.hazardIndex) return;
  const bridges = world.map.bridges.map((b) => ({ x0: b.x0 / P, y0: b.y0 / P, x1: b.x1 / P, y1: b.y1 / P }));
  world.map.hazards.forEach((h, i) => {
    const b = solidBounds(h);
    const x0 = b.x0 / P;
    const y0 = b.y0 / P;
    const x1 = b.x1 / P;
    const y1 = b.y1 / P;
    if (!visible((x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) / 2 + 8)) return;
    const zone = world.map.zones[h.name];
    if (!zone) return;
    if (h.name === 'lava') drawLava(ctx, world.map, h, i, zone, bridges, x0, y0, x1, y1, t, quiet);
    else if (h.name === 'bramble') drawBrambleLife(ctx, zone, x0, y0, x1, y1, t, quiet);
  });
  const ice = world.map.zones.ice;
  if (ice) iceSheets(world.map).forEach((sheet, k) => drawIceLife(ctx, sheet, k, ice, t, quiet));
  if (world.map.zones.bramble) drawBrambleTendrils(ctx, world.map, t, quiet);
  for (const s of world.map.solids) if (s.name === 'falls' && s.shape === 'rect') drawFalls(ctx, s, t, quiet);
}

/** Bright drops running down the Lava Falls' streams, over the rock's face (inside its footprint, as the face is). */
function drawFalls(ctx: CanvasRenderingContext2D, s: Extract<Solid, { shape: 'rect' }>, t: number, quiet: boolean): void {
  const x0 = Math.round(s.x0 / P);
  const x1 = Math.round(s.x1 / P);
  const bottom = Math.round(s.y1 / P);
  const h = solidHeight(s);
  if (!visible((x0 + x1) / 2, bottom - h / 2, (x1 - x0) / 2 + 4)) return;
  const mid = (x0 + x1) / 2;
  const half = (x1 - x0) / 2;
  const drops: number[] = [];
  const tails: number[] = [];
  for (let X = x0; X < x1; X++) {
    // The same streams the face is painted with.
    if (Math.abs((X + 0.5 - mid) / half) >= 0.62 || hash2(Math.floor(X / 3), 5, 64) >= 0.8) continue;
    for (let k = 0; k < 2; k++) {
      const u = Math.floor((t * (quiet ? 8 : 16) + hash2(X, k, 974) * h) % h);
      drops.push(X, bottom - h + u);
      if (u > 0) tails.push(X, bottom - h + u - 1);
    }
  }
  pixels(ctx, tails, PX.flame1);
  pixels(ctx, drops, PX.flame2);
}

type Zone = NonNullable<World['map']['hazardIndex']>;

/** A river of lava: capsules each starting where the last ends, and how far along it each one starts (art pixels). */
interface LavaRiver {
  parts: number[];
  from: number[];
  length: number;
}

const riversOf = new WeakMap<World['map'], Map<number, { river: LavaRiver; id: number; part: number }>>();

/** Which river each lava capsule of the map belongs to (worked out once per map): chains of capsules, each starting where the one before ends. */
function lavaRivers(map: World['map']): Map<number, { river: LavaRiver; id: number; part: number }> {
  let found = riversOf.get(map);
  if (found) return found;
  found = new Map();
  const caps = map.hazards.flatMap((h, i) => (h.name === 'lava' && h.shape === 'capsule' ? [i] : []));
  const cap = (i: number) => map.hazards[i] as Extract<Hazard, { shape: 'capsule' }>;
  const next = (i: number) => caps.find((j) => j !== i && cap(j).ax === cap(i).bx && cap(j).ay === cap(i).by);
  const heads = caps.filter((j) => !caps.some((i) => next(i) === j));
  heads.forEach((head, id) => {
    const river: LavaRiver = { parts: [], from: [], length: 0 };
    for (let i: number | undefined = head; i !== undefined && !river.parts.includes(i); i = next(i)) {
      const c = cap(i);
      found!.set(i, { river, id, part: river.parts.length });
      river.parts.push(i);
      river.from.push(river.length);
      river.length += Math.hypot(c.bx - c.ax, c.by - c.ay) / P;
    }
  });
  riversOf.set(map, found);
  return found;
}

/**
 * Lava's live touches (its breathing heat is drawn with the floor): plates of crust drifting with
 * the flow, down a whole river from its head (under the bridges) and slowly round a pool, each
 * ringed with a glowing seam; and bubbles that swell and pop. Reduced flashing slows the drift.
 */
function drawLava(
  ctx: CanvasRenderingContext2D,
  map: World['map'],
  h: Hazard,
  i: number,
  zone: Zone,
  bridges: Rect[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  t: number,
  quiet: boolean,
): void {
  // Under a bridge, or in the shadow it casts down and to the right (plates would light it up).
  const underBridge = (X: number, Y: number) => bridges.some((b) => X + 0.5 >= b.x0 && X + 0.5 < b.x1 + 16 && Y + 0.5 >= b.y0 && Y + 0.5 < b.y1 + 22);
  const dark: number[] = [];
  const lit: number[] = [];
  const seam: number[] = [];
  // A plate of crust w × hh art pixels, its upper-left edge lit, ringed by a glowing seam; never near the shore.
  const plate = (px: number, py: number, k: number) => {
    const w = 5 + Math.floor(hash2(k, 0, 975) * 4);
    const hh = 3 + Math.floor(hash2(k, 1, 975) * 3);
    // Never near the shore (a bridge doesn't count: plates drift on under it), nor under stone (the falls' lip).
    if (!visible(px, py, 8) || clearanceAt(zone, px * P, py * P, false) > -(w + 4) * P || clearanceAt(map.index, px * P, py * P) < (w + 2) * P) return;
    const X0 = Math.round(px - w / 2);
    const Y0 = Math.round(py - hh / 2);
    for (let yy = -1; yy <= hh; yy++) {
      for (let xx = -1; xx <= w; xx++) {
        const outX = xx < 0 || xx >= w;
        const outY = yy < 0 || yy >= hh;
        if (outX && outY) continue;
        // Its own corners rounded off into the seam.
        const corner = (xx === 0 || xx === w - 1) && (yy === 0 || yy === hh - 1);
        if (bridges.length > 0 && underBridge(X0 + xx, Y0 + yy)) continue;
        (outX || outY || corner ? seam : yy === 0 || xx === 0 ? lit : dark).push(X0 + xx, Y0 + yy);
      }
    }
  };
  const speed = quiet ? 3 : 6;
  if (h.shape === 'capsule') {
    const ax = h.ax / P;
    const ay = h.ay / P;
    const len = Math.hypot(h.bx - h.ax, h.by - h.ay) / P || 1;
    const ux = (h.bx - h.ax) / P / len;
    const uy = (h.by - h.ay) / P / len;
    const R = h.r / P;
    // The plates drift down the whole river this stretch belongs to: each is drawn by the stretch it's on.
    const at = lavaRivers(map).get(i);
    const total = at?.river.length ?? len;
    const from = at ? at.river.from[at.part] : 0;
    const id = at ? 5000 + at.id : i;
    const count = Math.max(3, Math.round(total / 16));
    for (let k = 0; k < count; k++) {
      const s = (hash2(id, k, 970) * total + t * speed) % total;
      if (s < from || s >= from + len) continue;
      const f = (s - from) / len;
      if (!at && (f < 0.06 || f > 0.94)) continue;
      const across = (hash2(id, k, 971) - 0.5) * R * 1.3;
      plate(ax + ux * f * len - uy * across, ay + uy * f * len + ux * across, id * 97 + k);
    }
  } else if (h.shape === 'circle') {
    const R = h.r / P;
    const count = Math.max(3, Math.round(R / 7));
    for (let k = 0; k < count; k++) {
      const rr = Math.sqrt(hash2(i, k, 972)) * R * 0.78;
      const a = hash2(i, k, 973) * TAU + (t * speed * 0.5) / Math.max(12, rr);
      plate(h.x / P + Math.cos(a) * rr, h.y / P + Math.sin(a) * rr, i * 97 + k);
    }
  }
  pixels(ctx, seam, LAVA.hot);
  pixels(ctx, dark, LAVA.crust1);
  pixels(ctx, lit, LAVA.crustHi);
  const bubbles: number[] = [];
  const pops: number[] = [];
  for (let gy = Math.floor(y0 / 28); gy <= y1 / 28; gy++) {
    for (let gx = Math.floor(x0 / 28); gx <= x1 / 28; gx++) {
      if (hash2(gx, gy, 960) > 0.35) continue;
      const bx = Math.round((gx + hash2(gx, gy, 961)) * 28);
      const by = Math.round((gy + hash2(gx, gy, 962)) * 28);
      if (!visible(bx, by, 6) || clearanceAt(zone, bx * P, by * P) > -8 || clearanceAt(map.index, bx * P, by * P) < 8) continue;
      const phase = (t * 0.6 + hash2(gx, gy, 963)) % 1;
      (phase < 0.75 ? bubbles : pops).push(...circlePixels(bx, by, 1 + phase * 3, phase < 0.75 ? undefined : (X, Y) => bayer(X, Y) < 0.5));
    }
  }
  pixels(ctx, bubbles, PX.flame1);
  pixels(ctx, pops, PX.flame2);
}

/** A thorny tendril at the edge of a bramble clump: where it starts (art pixels), the way out there, its length and its own sway. */
interface Tendril {
  x: number;
  y: number;
  nx: number;
  ny: number;
  len: number;
  phase: number;
}

const tendrilsOf = new WeakMap<World['map'], Tendril[]>();

/**
 * The tendrils round the map's bramble clumps (worked out once per map): one every few pixels
 * along each round clump's true, wandering edge, leaving out the stretches inside another clump.
 */
function brambleTendrils(map: World['map']): Tendril[] {
  let found = tendrilsOf.get(map);
  if (found) return found;
  found = [];
  const clumps = map.hazards.filter((h): h is Extract<Hazard, { shape: 'circle' }> => h.name === 'bramble' && h.shape === 'circle');
  clumps.forEach((h, i) => {
    const rough = h.rough ?? 0;
    const n = Math.ceil((TAU * h.r) / P / 6);
    for (let k = 0; k < n; k++) {
      const a = ((k + hash2(i, k, 990)) / n) * TAU;
      const c = Math.cos(a);
      const s = Math.sin(a);
      let r = h.r;
      if (rough) for (let it = 0; it < 4; it++) r = h.r + rough * edgeNoise(h.x + c * r, h.y + s * r);
      const x = h.x + c * r;
      const y = h.y + s * r;
      if (clumps.some((o) => o !== h && solidDistance(o, x, y) < -P)) continue;
      found!.push({ x: x / P, y: y / P, nx: c, ny: s, len: 4 + Math.floor(hash2(i, k, 991) * 5), phase: hash2(i, k, 992) * TAU });
    }
  });
  tendrilsOf.set(map, found);
  return found;
}

/**
 * Thorny tendrils fraying out along the brambles' edges, swaying: each runs along the edge and
 * curls outward, a thorn at its tip and others off its side. They reach no further out than the
 * serpent is stung from (its body touching the edge), so the brambles look no bigger than they
 * sting. Still with reduced flashing.
 */
function drawBrambleTendrils(ctx: CanvasRenderingContext2D, map: World['map'], t: number, quiet: boolean): void {
  const dark: number[] = [];
  const vine: number[] = [];
  const thorns: number[] = [];
  for (const d of brambleTendrils(map)) {
    if (!visible(d.x, d.y, 10)) continue;
    // Along the edge (one way or the other, by its phase), turned outward by its sway.
    const side = d.phase < Math.PI ? 1 : -1;
    const tx = -d.ny * side;
    const ty = d.nx * side;
    const out = 0.75 + (quiet ? 0 : 0.35 * Math.sin(t * 1.7 + d.phase));
    for (let j = 1; j <= d.len; j++) {
      const lift = Math.min(4, j * j * out * 0.12);
      const x = Math.round(d.x + tx * j + d.nx * lift);
      const y = Math.round(d.y + ty * j + d.ny * lift);
      (j === d.len ? thorns : vine).push(x, y);
      // Its shadow below it, and a thorn off its outer side every few pixels.
      if (j < d.len) dark.push(x + 1, y + 1);
      if (j % 3 === 2) thorns.push(Math.round(x + d.nx * 1.4), Math.round(y + d.ny * 1.4));
    }
  }
  pixels(ctx, dark, BRAMBLE.edge);
  pixels(ctx, vine, BRAMBLE.vine1);
  pixels(ctx, thorns, BRAMBLE.thorn);
}

/** Pollen drifting up off a bramble patch, the motes twinkling pink (steady with reduced flashing). */
function drawBrambleLife(ctx: CanvasRenderingContext2D, zone: Zone, x0: number, y0: number, x1: number, y1: number, t: number, quiet: boolean): void {
  const dim: number[] = [];
  const bright: number[] = [];
  for (let gy = Math.floor(y0 / 14); gy <= y1 / 14; gy++) {
    for (let gx = Math.floor(x0 / 14); gx <= x1 / 14; gx++) {
      if (hash2(gx, gy, 965) > 0.3) continue;
      const phase = (t * 0.25 + hash2(gx, gy, 966)) % 1;
      const mx = Math.round((gx + hash2(gx, gy, 967)) * 14 + Math.sin(t * 1.3 + gx) * 1.5);
      const my = Math.round((gy + hash2(gx, gy, 968)) * 14 - phase * 10);
      if (!visible(mx, my, 2) || clearanceAt(zone, mx * P, my * P) > -4) continue;
      (!quiet && Math.floor(t * 4 + gx * 3 + gy) % 3 === 0 ? bright : dim).push(mx, my);
    }
  }
  pixels(ctx, dim, PX.thorn2);
  pixels(ctx, bright, PX.spore2);
}

/** A sheet of ice: the ice zones that touch, taken as one, with the outline of their true (wandering) edge and their bounds, in art pixels. */
interface IceSheet {
  path: Path2D;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const sheetsOf = new WeakMap<World['map'], IceSheet[]>();

/**
 * The map's ice sheets (worked out once per map): its ice zones grouped by which touch, each
 * group's outline traced along the edge play uses (a round zone's wandering edge found angle by
 * angle), drawn a couple of pixels in so the sheen keeps off the rim.
 */
function iceSheets(map: World['map']): IceSheet[] {
  let found = sheetsOf.get(map);
  if (found) return found;
  const ice = map.hazards.filter((h) => h.name === 'ice');
  const parent = ice.map((_, k) => k);
  const root = (k: number): number => (parent[k] === k ? k : (parent[k] = root(parent[k])));
  const touch = (a: Hazard, b: Hazard) => {
    const p = solidBounds(a);
    const q = solidBounds(b);
    if (p.x1 < q.x0 || q.x1 < p.x0 || p.y1 < q.y0 || q.y1 < p.y0) return false;
    if (a.shape !== 'circle' || b.shape !== 'circle') return true;
    return Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r + (a.rough ?? 0) + (b.rough ?? 0);
  };
  for (let a = 0; a < ice.length; a++) for (let b = a + 1; b < ice.length; b++) if (touch(ice[a], ice[b])) parent[root(a)] = root(b);
  const groups = new Map<number, Hazard[]>();
  ice.forEach((h, k) => groups.set(root(k), [...(groups.get(root(k)) ?? []), h]));
  found = [...groups.values()].map((members) => {
    const path = new Path2D();
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const h of members) {
      const b = solidBounds(h);
      x0 = Math.min(x0, b.x0 / P);
      y0 = Math.min(y0, b.y0 / P);
      x1 = Math.max(x1, b.x1 / P);
      y1 = Math.max(y1, b.y1 / P);
      if (h.shape !== 'circle') {
        hazardOutline(path, h);
        continue;
      }
      const rough = h.rough ?? 0;
      const n = Math.max(24, Math.ceil((TAU * h.r) / P / 2));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * TAU;
        const c = Math.cos(a);
        const s = Math.sin(a);
        // The edge lies where the distance outward equals the radius plus the wander there.
        let r = h.r;
        if (rough) for (let it = 0; it < 4; it++) r = h.r + rough * edgeNoise(h.x + c * r, h.y + s * r);
        r -= 2 * P;
        if (k === 0) path.moveTo((h.x + c * r) / P, (h.y + s * r) / P);
        else path.lineTo((h.x + c * r) / P, (h.y + s * r) / P);
      }
      path.closePath();
    }
    return { path, x0, y0, x1, y1 };
  });
  sheetsOf.set(map, found);
  return found;
}

/**
 * Ice's sheen: a bright band sweeping across each sheet now and then, a fainter one trailing it,
 * and glints that wink on and off. Both rest with reduced flashing.
 */
function drawIceLife(ctx: CanvasRenderingContext2D, sheet: IceSheet, k: number, zone: Zone, t: number, quiet: boolean): void {
  if (quiet) return;
  const { x0, y0, x1, y1 } = sheet;
  if (!visible((x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) / 2 + 8)) return;
  const span = x1 - x0 + (y1 - y0);
  const s0 = x0 + y0 - 20 + ((t * 50 + k * 137) % (span + 160));
  if (s0 - 14 < x1 + y1) {
    ctx.save();
    ctx.clip(sheet.path);
    for (const [from, w, density] of [
      [s0, 5, 0.5],
      [s0 - 12, 2, 0.25],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(from - y0, y0);
      ctx.lineTo(from + w - y0, y0);
      ctx.lineTo(from + w - y1, y1);
      ctx.lineTo(from - y1, y1);
      ctx.closePath();
      ctx.fillStyle = ditherPattern(ctx, PX.ice3, density);
      ctx.fill();
    }
    ctx.restore();
  }
  const glints: number[] = [];
  for (let gy = Math.floor(y0 / 24); gy <= y1 / 24; gy++) {
    for (let gx = Math.floor(x0 / 24); gx <= x1 / 24; gx++) {
      if (hash2(gx, gy, 980) > 0.3 || (t * 0.7 + hash2(gx, gy, 981)) % 1 > 0.08) continue;
      const cx = Math.round((gx + hash2(gx, gy, 982)) * 24);
      const cy = Math.round((gy + hash2(gx, gy, 983)) * 24);
      if (!visible(cx, cy, 2) || clearanceAt(zone, cx * P, cy * P) > -6) continue;
      glints.push(cx, cy, cx - 1, cy, cx + 1, cy, cx, cy - 1, cx, cy + 1);
    }
  }
  pixels(ctx, glints, PX.white);
}

/** A Thornback's trail: thorny stems sprouting where it charged, inside a ragged outline, withering as they go. */
function drawBramblePatch(ctx: CanvasRenderingContext2D, g: GroundFx, x: number, y: number, R: number, fade: number): void {
  const grow = clamp(g.t / 0.2, 0, 1);
  const r = R * (0.5 + 0.5 * grow);
  const k = fade * grow;
  ctx.beginPath();
  ctx.arc(Math.round(x), Math.round(y), r, 0, TAU);
  ctx.fillStyle = ditherPattern(ctx, PX.thorn0, k > 0.5 ? 0.5 : 0.25);
  ctx.fill();
  const rng = mulberry32(Math.floor(g.x * 3 + g.y * 7));
  const stems: number[] = [];
  const tips: number[] = [];
  for (let i = 0; i < 5; i++) {
    const a = rng() * TAU;
    const b = rng() * TAU;
    const d = rng() * r * 0.6;
    const sx = x + Math.cos(a) * d;
    const sy = y + Math.sin(a) * d;
    const len = r * (0.5 + rng() * 0.5);
    const ex = sx + Math.cos(b) * len;
    const ey = sy + Math.sin(b) * len;
    stems.push(...linePixels(sx, sy, ex, ey, (_, X, Y) => bayer(X, Y) < k + 0.2));
    for (let j = 1; j <= 2; j++) {
      const side = j === 1 ? 1 : -1;
      tips.push(Math.round(sx + ((ex - sx) * j) / 3 - Math.sin(b) * 1.4 * side), Math.round(sy + ((ey - sy) * j) / 3 + Math.cos(b) * 1.4 * side));
    }
  }
  pixels(ctx, circlePixels(x, y, r, (X, Y) => bayer(X, Y) < k * 0.6), PX.thorn1);
  pixels(ctx, stems, PX.thorn2);
  if (k > 0.3) pixels(ctx, tips, PX.thorn3);
}

/** Ice left on the floor (a golem's slam, Rimecoil's rings): a pale sheet with a clear, bright edge and a sheen, melting away. */
function drawIcePatch(ctx: CanvasRenderingContext2D, g: GroundFx, x: number, y: number, R: number, fade: number): void {
  const grow = clamp(g.t / 0.2, 0, 1);
  const r = Math.max(2, Math.round(R * (0.7 + 0.3 * grow)));
  const k = fade * grow;
  withArenaClip(ctx, () => {
    ctx.beginPath();
    ctx.arc(Math.round(x), Math.round(y), r, 0, TAU);
    ctx.fillStyle = ditherPattern(ctx, PX.ice1, k > 0.5 ? 0.5 : 0.25);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(Math.round(x), Math.round(y), r * 0.7, 0, TAU);
    ctx.fillStyle = ditherPattern(ctx, PX.ice2, k > 0.5 ? 0.25 : 0.07);
    ctx.fill();
  });
  pixels(ctx, circlePixels(x, y, r + 1, (X, Y) => inArena(X, Y) && bayer(X, Y) < k), PX.ice0);
  pixels(ctx, circlePixels(x, y, r, (X, Y) => inArena(X, Y) && bayer(X, Y) < k + 0.3), PX.ice3);
  if (k > 0.3) {
    pixels(ctx, linePixels(x - r * 0.5, y - r * 0.1, x - r * 0.1, y - r * 0.5, (_, X, Y) => inArena(X, Y)), PX.ice3);
    const rng = mulberry32(Math.floor(g.x * 5 + g.y * 11));
    const cracks: number[] = [];
    for (let i = 0; i < 2; i++) {
      const a = rng() * TAU;
      cracks.push(...linePixels(x + Math.cos(a) * r * 0.15, y + Math.sin(a) * r * 0.15, x + Math.cos(a + 0.3) * r * 0.75, y + Math.sin(a + 0.3) * r * 0.75, (_, X, Y) => inArena(X, Y)));
    }
    pixels(ctx, cracks, PX.ice0);
  }
}

/** Ground left behind: burning ground flickers, lava trails glow and crust over, brambles wither and ice melts, each fading in and out. */
export function drawGroundFx(ctx: CanvasRenderingContext2D, world: World, t: number): void {
  for (const g of world.groundFx) {
    const x = g.x / P;
    const y = g.y / P;
    const R = g.r / P;
    if (!visible(x, y, R + 4)) continue;
    const fade = clamp((g.life - g.t) / (g.life * 0.35), 0, 1);
    if (g.kind === 'bramble') {
      drawBramblePatch(ctx, g, x, y, R, fade);
      continue;
    }
    if (g.kind === 'ice') {
      drawIcePatch(ctx, g, x, y, R, fade);
      continue;
    }
    if (g.kind === 'lava') {
      disc(ctx, x, y, Math.round(R + 1), '#2a0a04');
      disc(ctx, x, y, Math.round(R), fade > 0.5 ? '#d8461c' : '#7a1e0c');
      if (fade > 0.3) disc(ctx, x, y, Math.round(R * 0.5), PX.flame0);
      continue;
    }
    ctx.beginPath();
    ctx.arc(Math.round(x), Math.round(y), R, 0, TAU);
    ctx.fillStyle = ditherPattern(ctx, PX.hostile2, fade > 0.6 ? 0.5 : fade > 0.25 ? 0.25 : 0.125);
    ctx.fill();
    if (fade > 0.25) {
      const frame = Math.floor(t * 10 + g.x) % FLAME_FRAMES;
      blit(ctx, flame(frame), x - R * 0.3, y - 2);
      if (R > 8) blit(ctx, flame((frame + 2) % FLAME_FRAMES), x + R * 0.35, y + 1);
    }
  }
}

/**
 * Venom Trail's puddles: a sickly violet slick with one ragged green outline round the whole trail
 * (overlapping puddles merge, so only the outer edge of the union gets a rim), bubbles popping on it,
 * thinning out as the puddles fade. `quiet` (reduced flashing) holds the bubbles still.
 */
export function drawPuddles(ctx: CanvasRenderingContext2D, world: World, t: number, quiet: boolean): void {
  // The puddles in view, in art pixels, with how far each has faded.
  const seen: { x: number; y: number; r: number; fade: number; src: Puddle }[] = [];
  for (const p of world.puddles) {
    const x = Math.round(p.x / P);
    const y = Math.round(p.y / P);
    const R = Math.max(3, Math.round(p.r / P));
    if (!visible(x, y, R + 3)) continue;
    const grow = clamp(p.t / 0.2, 0, 1);
    seen.push({ x, y, r: Math.max(2, Math.round(R * (0.7 + 0.3 * grow))), fade: clamp((p.life - p.t) / (p.life * 0.4), 0, 1), src: p });
  }
  // First every pool's fill, then the rims, so no rim is painted over by a neighbour's fill.
  for (const q of seen) {
    withArenaClip(ctx, () => {
      ctx.beginPath();
      ctx.arc(q.x, q.y, q.r, 0, TAU);
      ctx.fillStyle = ditherPattern(ctx, PX.purple1, q.fade > 0.6 ? 0.55 : q.fade > 0.25 ? 0.3 : 0.15);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(q.x, q.y, Math.max(1, q.r - 2), 0, TAU);
      ctx.fillStyle = ditherPattern(ctx, PX.green0, q.fade > 0.6 ? 0.3 : 0.12);
      ctx.fill();
    });
  }
  for (const q of seen) {
    const near = seen.filter((o) => o !== q && Math.hypot(o.x - q.x, o.y - q.y) < o.r + q.r);
    const inside = (X: number, Y: number) => near.some((o) => Math.hypot(X - o.x, Y - o.y) < o.r - 0.5);
    pixels(ctx, circlePixels(q.x, q.y, q.r, (X, Y) => inArena(X, Y) && Math.hypot(X - q.x, Y - q.y) > q.r - 1.2 && bayer(X, Y) < 0.55 * q.fade + 0.1 && !inside(X, Y)), PX.green1);
  }
  // Bubbles that rise and pop.
  const tick = quiet ? 0 : Math.floor(t * 3);
  for (const q of seen) {
    if (q.fade <= 0.3) continue;
    for (let i = 0; i < 3; i++) {
      const a = hash(i + Math.floor(q.src.x), Math.floor(q.src.y)) * TAU;
      const d = hash(i + 5 + tick, Math.floor(q.src.x)) * q.r * 0.65;
      const bx = q.x + Math.cos(a) * d;
      const by = q.y + Math.sin(a) * d;
      px(ctx, bx, by, PX.green2);
      if (!quiet && (Math.floor(t * 6) + i) % 3 === 0) px(ctx, bx + 1, by - 1, PX.green3);
    }
  }
}

/**
 * Each blast's own small mark inside its circle, so the kinds tell apart: a meteor's crosshair,
 * a spore puff's dotted ring, an icicle's frost star, a slam's ring of teeth, a burrower's cracks.
 */
function blastMark(ctx: CanvasRenderingContext2D, b: Blast, x: number, y: number, R: number, k: number, hot: boolean, t: number, quiet: boolean): void {
  const color = hot ? PX.hostile3 : PX.tele;
  switch (b.look) {
    case 'meteor': {
      const c = Math.round(R * 0.4);
      pixels(ctx, [...linePixels(x - c, y, x + c, y), ...linePixels(x, y - c, x, y + c)], color);
      break;
    }
    case 'spores': {
      pixels(ctx, circlePixels(x, y, R * 0.55, (X, Y) => (X + Y) % 3 === 0 && inArena(X, Y)), PX.spore1);
      const spin = quiet ? 0 : t * 0.8;
      for (let i = 0; i < 5; i++) {
        const a = spin + (i / 5) * TAU;
        px(ctx, x + Math.cos(a) * R * 0.3 - 0.5, y + Math.sin(a) * R * 0.3 - 0.5, PX.spore2, 2, 2);
      }
      break;
    }
    case 'icicle': {
      const c = Math.max(2, Math.round(R * 0.35));
      const star: number[] = [];
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI + Math.PI / 6;
        star.push(...linePixels(x - Math.cos(a) * c, y - Math.sin(a) * c, x + Math.cos(a) * c, y + Math.sin(a) * c));
      }
      pixels(ctx, star, hot ? PX.white : PX.ice2);
      break;
    }
    case 'slam': {
      const teeth: number[] = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        teeth.push(...linePixels(x + Math.cos(a) * (R - 1), y + Math.sin(a) * (R - 1), x + Math.cos(a) * (R - 4), y + Math.sin(a) * (R - 4), (_, X, Y) => inArena(X, Y)));
      }
      pixels(ctx, circlePixels(x, y, R - 2, (X, Y) => inArena(X, Y) && bayer(X, Y) < 0.5), PX.ice2);
      pixels(ctx, teeth, color);
      break;
    }
    case 'burrow': {
      // The ground splitting as something comes up: cracks reaching out as the circle fills.
      const rng = mulberry32(Math.floor(b.x * 5 + b.y * 3));
      const dark: number[] = [];
      const lit: number[] = [];
      for (let i = 0; i < 5; i++) {
        let a = rng() * TAU;
        let cx = x;
        let cy = y;
        const step = (R * (0.3 + 0.5 * k)) / 3;
        for (let s = 0; s < 3; s++) {
          a += (rng() - 0.5) * 0.9;
          const nx = cx + Math.cos(a) * step;
          const ny = cy + Math.sin(a) * step;
          dark.push(...linePixels(cx, cy, nx, ny, (_, X, Y) => inArena(X, Y)));
          lit.push(...linePixels(cx - 1, cy - 1, nx - 1, ny - 1, (_, X, Y) => inArena(X, Y)));
          cx = nx;
          cy = ny;
        }
      }
      pixels(ctx, lit, PX.dirt3);
      pixels(ctx, dark, PX.dirt0);
      break;
    }
  }
}

/**
 * The circles marked where blasts will land, filling as they near (a golem's slam closes in from
 * its rim, as a ring); with safe warnings, hazard stripes inside a yellow, dark-cased ring. The
 * ring blinks near the end unless flashing is reduced, when it simply turns bright.
 */
export function drawBlastMarks(ctx: CanvasRenderingContext2D, world: World, t: number, safe: boolean, quiet = false): void {
  for (const b of world.blasts) {
    const x = b.x / P;
    const y = b.y / P;
    const R = b.r / P;
    if (!visible(x, y, R + 4)) continue;
    const k = blastProgress(b);
    withArenaClip(ctx, () => {
      ctx.beginPath();
      ctx.arc(Math.round(x), Math.round(y), R, 0, TAU);
      ctx.fillStyle = ditherPattern(ctx, safe ? PX.warn0 : PX.teleDim, 0.25);
      ctx.fill();
      ctx.beginPath();
      if (b.look === 'slam') {
        ctx.arc(Math.round(x), Math.round(y), R, 0, TAU);
        ctx.arc(Math.round(x), Math.round(y), Math.max(0, R * (1 - k)), 0, TAU, true);
      } else {
        ctx.arc(Math.round(x), Math.round(y), Math.max(1, R * k), 0, TAU);
      }
      ctx.fillStyle = safe ? hazardStripes(ctx) : ditherPattern(ctx, PX.tele, 0.5);
      ctx.fill();
    });
    if (safe) {
      pixels(ctx, [...circlePixels(x, y, R - 1), ...circlePixels(x, y, R + 1)], PX.warn0);
      pixels(ctx, circlePixels(x, y, R), k > 0.6 ? PX.warn3 : PX.warn2);
      continue;
    }
    const hot = k > 0.7 && (quiet || Math.floor(t * 16) % 2 === 0);
    pixels(ctx, circlePixels(x, y, R), hot ? PX.hostile3 : PX.tele);
    blastMark(ctx, b, x, y, R, k, hot, t, quiet);
  }
}

/** Where a blast's falling thing is: a lobbed fireball or a meteor (as both styles have them), or an icicle dropping from the ceiling over the last 40% of its wait. */
function inFlight(b: Blast): { x: number; y: number; height: number } | null {
  const f = blastInFlight(b);
  if (f || b.look !== 'icicle') return f;
  const k = blastProgress(b);
  return k > 0.6 ? { x: b.x, y: b.y, height: (1 - (k - 0.6) / 0.4) * 320 } : null;
}

/** Just before a spore vent or a burrower goes off: spores lifting out of the ground, or clods of earth jumping. */
function drawBlastStir(ctx: CanvasRenderingContext2D, b: Blast, t: number): void {
  const k = blastProgress(b);
  if (k < 0.55) return;
  const x = b.x / P;
  const y = b.y / P;
  const R = b.r / P;
  if (!visible(x, y, R + 4)) return;
  const s = (k - 0.55) / 0.45;
  const spores = b.look === 'spores';
  const rng = mulberry32(Math.floor(b.x * 13 + b.y * 7));
  const dim: number[] = [];
  const bright: number[] = [];
  for (let i = 0; i < (spores ? 10 : 8); i++) {
    const a = rng() * TAU;
    const d = Math.sqrt(rng()) * R * 0.8;
    const ph = rng();
    const bx = Math.round(x + Math.cos(a) * d);
    const by = Math.round(y + Math.sin(a) * d - (spores ? ((s * 2 + ph) % 1) * 8 * s : Math.abs(Math.sin(t * 9 + ph * 6)) * 3 * s));
    if (inArena(bx, by)) (i % 2 === 0 ? dim : bright).push(bx, by);
  }
  pixels(ctx, dim, spores ? PX.spore1 : PX.dirt2);
  pixels(ctx, bright, spores ? PX.spore2 : PX.dirt3);
}

/** Fireballs arcing to their circles, meteors and icicles falling into theirs (each over its shadow), and the stir before a spore puff or an eruption. */
export function drawBlastsInFlight(ctx: CanvasRenderingContext2D, world: World): void {
  for (const b of world.blasts) {
    if (b.look === 'spores' || b.look === 'burrow') {
      drawBlastStir(ctx, b, world.time);
      continue;
    }
    const f = inFlight(b);
    if (!f) continue;
    const x = f.x / P;
    const gy = f.y / P;
    const y = (f.y - f.height) / P;
    if (!visible(x, y, 12)) continue;
    if (b.look === 'icicle') {
      // Point down, with streaks above it, over a shadow that sharpens as it nears.
      pixels(ctx, circlePixels(x, gy, Math.max(1, 4 - f.height / 100), (X, Y) => bayer(X, Y) < 0.5), PX.ink);
      pixels(ctx, [...linePixels(x - 3, y - 26, x - 3, y - 14, (i) => i % 3 === 0), ...linePixels(x + 3, y - 22, x + 3, y - 12, (i) => i % 3 === 0)], PX.ice2);
      blit(ctx, icicleShot(4, directionIndex(Math.PI / 2)), x, y);
      continue;
    }
    const meteor = b.look === 'meteor';
    const r = meteor ? 5 : 3;
    pixels(ctx, circlePixels(x, gy, Math.max(1, r - f.height / 200), (X, Y) => bayer(X, Y) < 0.5), PX.ink);
    if (meteor) pixels(ctx, linePixels(x, y, x + 10, y - 40, (i) => i % 2 === 0), PX.hostile2);
    pixels(ctx, circlePixels(x, y, r + 2, (X, Y) => bayer(X, Y) < 0.5), PX.hostile2);
    disc(ctx, x, y, r, meteor ? '#3a1a12' : PX.flame0);
    disc(ctx, x - 1, y - 1, Math.max(1, r - 3), meteor ? PX.flame0 : PX.flame2);
  }
}

// ---------------------------------------------------------------- sites

/** Lays parts (text rows) on a blank w × h grid at their column and row; a later part covers an earlier one. */
function stamp(w: number, h: number, parts: [number, number, string[]][]): string[] {
  const grid = Array.from({ length: h }, () => new Array<string>(w).fill('.'));
  for (const [c, r, rows] of parts) {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) if (row[i] !== '.') grid[r + j][c + i] = row[i];
    });
  }
  return grid.map((row) => row.join(''));
}

/** Weathered stone for the shrine and the rift's shards, lit from the top left. */
const SITE_STONE: Record<string, string> = { k: PX.ink, h: '#b8b0cc', l: PX.golem3, m: PX.golem2, d: PX.golem1, e: PX.golem0 };

/**
 * The Shrine of Pacts: an altar on two steps between two horned pillars, each with a gem, a pact's
 * sigil carved in its face and a bowl of coals on top, where a crimson flame burns until a pact is
 * made. The sigil's centre is at the shrine's position.
 */
const SHRINE_ROWS = inked([
  '..h.....................h..',
  '.hld...................hld.',
  '.hld...................hld.',
  '.hrd...................hrd.',
  '.hld...................hld.',
  '.hld......lllllll......hld.',
  '.hld.....lrRrprRrd.....hld.',
  '.hld.....hhhhhhhhd.....hld.',
  '.hld......mmmmmmd......hld.',
  '.hldkhhhhhhhhhhhhhhhhlkhld.',
  '.hldkmmmmmmmmmmmmmmmmdkhld.',
  '.hld..eeeeeeeeeeeeeee..hld.',
  '.hld..lmmmmmmrmmmmmmd..hld.',
  '.hld..lmmmmmrmrmmmmmd..hld.',
  '.hld..lmmmmrmpmrmmmmd..hld.',
  '.hld..lmmmmmrmrmmmmmd..hld.',
  '.hld..lmmmmmmrmmmmmmd..hld.',
  '.lllllllllllllllllllllllll.',
  '.mmmmmmmmmmmmmmmmmmmmmmmmd.',
  'lllllllllllllllllllllllllll',
  'mmmmmmmmmmmmmmmmmmmmmmmmmmd',
]);
/** The sigil's pixels, in the shrine's art (before its outline). */
const SHRINE_SIGIL = [13, 12, 12, 13, 14, 13, 11, 14, 15, 14, 12, 15, 14, 15, 13, 16];
const SHRINE_FLAME = [
  ['...a...', '..aa...', '.aaba..', '.abbba.', 'aabcbaa', '.abcba.'],
  ['....a..', '...aa..', '..abaa.', '.abbba.', 'aabcbaa', '.abcba.'],
  ['..a....', '..aaa..', '.abba..', '.abbba.', 'aabcbaa', '.abcba.'],
];

/**
 * The Cursed Chest: banded in iron, locked with a skull whose eyes glow, its curse leaking from
 * under the lid. Once opened, the lid stands back over an empty hold and the lock hangs broken.
 */
const CHEST_BODY = [
  '.wwwIiwwwwwwwwwwwIiwww.',
  '.DDDIiDDDDDDDDDDDIiDDD.',
  '.wwwIiwwwwwwwwwwwIiwww.',
  '.wwwIiwwwwwwwwwwwIiwww.',
  '.DDDIiDDDDDDDDDDDIiDDD.',
  '.iii...............iii.',
];
const CHEST_ROWS = inked([
  '......WWWWWWWWWWW......',
  '...WIiWWWWWWWWWWWIiW...',
  '..wwIiwwwwwwwwwwwIiww..',
  '.wwwIiwwwwwwwwwwwIiwww.',
  '.DDDIiDDDDSSSDDDDIiDDD.',
  '.gggIigggSSSSSgggIiggg.',
  '.WWWIiWWWSgSgSWWWIiWWW.',
  '.wwwIiwwwSSkSSwwwIiwww.',
  '.wwwIiwwwwSkSwwwwIiwww.',
  ...CHEST_BODY,
]);
const CHEST_OPEN_ROWS = inked([
  '....DDDDDDDDDDDDDDD....',
  '...DwwwwwwwwwwwwwwwD...',
  '..DwwwwwwwwwwwwwwwwwD..',
  '.DDDDDDDDDDDDDDDDDDDDD.',
  '.ivvvvvvvvvvvvvvvvvvvi.',
  '.ivvvvvvvvvvvvvvvvvvvi.',
  '.WWWIiWWWWkSkWWWWIiWWW.',
  '.wwwIiwwwwwSwwwwwIiwww.',
  '.wwwIiwwwwwwwwwwwIiwww.',
  ...CHEST_BODY,
]);
const CHEST_COLORS: Record<string, string> = {
  k: PX.ink,
  W: PX.bark3,
  w: PX.bark2,
  D: PX.bark1,
  I: PX.golem3,
  i: PX.golem2,
  S: PX.bone2,
  g: SITE_INFO.chest.color,
  v: '#1a0e24',
};

/**
 * The Wandering Merchant: a stall under a striped, scalloped awning, a pennant and a lantern hung
 * from it, and the merchant in a deep hood behind the counter, eyes glowing, between a potion and a
 * stack of coins, a cloth with a gold hem over the counter's front.
 */
const MERCHANT_ROWS = inked(
  stamp(31, 21, [
    [2, 0, ['QQQZZZQQQZZZQQQZZZQQQZZZQQQ', 'PPPYYYPPPYYYPPPYYYPPPYYYPPP', 'PPPYYYPPPYYYPPPYYYPPPYYYPPP', 'pppyyypppyyypppyyypppyyyppp', '.p..y..p..y..p..y..p..y..p.']],
    [3, 5, Array<string>(9).fill('Ww')],
    [26, 5, Array<string>(9).fill('Ww')],
    [6, 5, ['.i.', 'PPP', 'PYP', 'P.P']],
    [11, 5, ['...HHh...', '..HHhhh..', '.HHfffhh.', '.HfEfEfh.', '.Hhfffho.', 'HHhhhhhoo', 'HhhhGhhoo', 'Hhhhhhhoo', 'Hhhhhhhoo']],
    [22, 5, ['.i.', 'iii', 'iFi', 'iFi', 'iii']],
    [6, 10, ['.n.', 'xrr', 'rrr', 'rrR']],
    [22, 11, ['ZYy', 'yyy', 'ZYy']],
    [
      2,
      14,
      [
        'WWWWWWWWWWWWWWWWWWWWWWWWWWW',
        'wwwwwYYYYYYYYYYYYYYYYYwwwww',
        'wwwwwPPPPPPPPPPPPPPPPPwwwww',
        'DDDDDPPPPPPPPPPPPPPPPPDDDDD',
        'wwwwwPwPwPwPwPwPwPwPwPwwwww',
        'DDDDDDDDDDDDDDDDDDDDDDDDDDD',
      ],
    ],
    [3, 20, ['DD']],
    [26, 20, ['DD']],
  ]),
);
const MERCHANT_COLORS: Record<string, string> = {
  k: PX.ink,
  Q: '#a866d8',
  P: '#7a3aa8',
  p: '#4a1a78',
  Z: PX.gold2,
  Y: PX.gold1,
  y: PX.gold0,
  W: PX.bark3,
  w: PX.bark2,
  D: PX.bark1,
  H: '#6a3a9a',
  h: '#3a1a5a',
  o: '#24103a',
  f: '#0a0410',
  E: PX.gold3,
  G: PX.gold1,
  i: PX.golem2,
  F: PX.flame1,
  n: PX.bone1,
  x: PX.white,
  r: PX.hurt1,
  R: PX.hurt0,
};

/** The rift's tear from its top row down: half its width, and how far the row sways off centre. */
const RIFT_HALF = [0, 1, 1, 2, 3, 2, 3, 4, 3, 4, 5, 4, 5, 5, 4, 5, 4, 3, 4, 3, 2, 3, 2, 1, 0];
const RIFT_SWAY = [0, 0, 1, 1, 1, 0, 0, -1, -1, -1, 0, 0, 1, 1, 1, 0, 0, -1, -1, 0, 0, 0, 1, 1, 1];
const RIFT_TOP = -15;
const RIFT_SHARD_ROWS = [inked(['lm', 'md']), inked(['llm', 'mdd']), inked(['l', 'm', 'd'])];

const siteSprites = new Map<string, Sprite>();
function siteSprite(key: string, rows: string[], colors: Record<string, string>, ox: number, oy: number): Sprite {
  let s = siteSprites.get(key);
  if (!s) {
    s = gridSprite(rows, colors, ox, oy);
    siteSprites.set(key, s);
  }
  return s;
}

function drawShrine(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, quiet: boolean, live: boolean, id: number): void {
  const colors = live
    ? { ...SITE_STONE, r: SITE_INFO.shrine.color, R: PX.hurt0, p: PX.hurt2 }
    : { ...SITE_STONE, r: PX.golem0, R: '#1a1226', p: PX.golem1 };
  // Art pixel (c, r) lands at (x - 13 + c, y - 13 + r).
  blit(ctx, siteSprite(`shrine:${live}`, SHRINE_ROWS, colors, 14, 14), x, y);
  if (!live) return;
  if (!quiet && Math.sin(t * 2.5 + id) > 0.2) {
    for (let i = 0; i < SHRINE_SIGIL.length; i += 2) px(ctx, x - 13 + SHRINE_SIGIL[i], y - 13 + SHRINE_SIGIL[i + 1], PX.crim3);
  }
  const frame = quiet ? 0 : Math.floor(t * 7 + id) % SHRINE_FLAME.length;
  const flame = siteSprite(`flame:${frame}`, SHRINE_FLAME[frame], { a: PX.crim2, b: PX.crim3, c: PX.flash }, 0, 0);
  blit(ctx, flame, x - 3, y - 13);
}

function drawChest(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, quiet: boolean, live: boolean): void {
  blit(ctx, siteSprite(`chest:${live}`, live ? CHEST_ROWS : CHEST_OPEN_ROWS, CHEST_COLORS, 12, 9), x, y);
  if (!live) return;
  // Wisps of the curse rising from under the lid.
  for (let i = 0; i < 3; i++) {
    const k = quiet ? 0.25 + i * 0.2 : (t * 0.45 + i / 3) % 1;
    if (k > 0.85) continue;
    const wx = x + (i - 1) * 7 + Math.round(Math.sin(k * TAU + i * 2) * 1.5);
    const wy = y - 4 - Math.round(k * 14);
    px(ctx, wx, wy, k < 0.45 ? SITE_INFO.chest.color : PX.purple2);
    if (k < 0.6) px(ctx, wx, wy + 1, PX.purple1);
  }
}

function drawMerchant(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, quiet: boolean, id: number): void {
  // Art pixel (c, r) lands at (x - 15 + c, y - 13 + r).
  if (!quiet) pixels(ctx, circlePixels(x + 8, y - 6, 4, (X, Y) => bayer(X, Y) < 0.25), PX.flame0);
  blit(ctx, siteSprite('merchant', MERCHANT_ROWS, MERCHANT_COLORS, 16, 14), x, y);
  const flicker = quiet || Math.sin(t * 13 + id) > -0.3 ? PX.flame1 : PX.flame0;
  px(ctx, x + 8, y - 6, flicker);
  px(ctx, x + 8, y - 5, PX.flame0);
  // A blink now and then.
  if ((t + id * 1.7) % 4.3 < 0.14) {
    px(ctx, x - 1, y - 5, MERCHANT_COLORS.f);
    px(ctx, x + 1, y - 5, MERCHANT_COLORS.f);
  }
}

function drawRift(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, quiet: boolean, open: boolean, id: number): void {
  const shard = (i: number) => siteSprite(`shard:${i}`, RIFT_SHARD_ROWS[i % RIFT_SHARD_ROWS.length], SITE_STONE, 1, 1);
  if (!open) {
    // Closed, it leaves a crack in the floor with a little light still in it, and the stones that fell.
    for (let j = 5; j < RIFT_HALF.length - 2; j++) {
      const cx = x + RIFT_SWAY[j];
      const cy = y + RIFT_TOP + j;
      px(ctx, cx, cy, PX.ink);
      px(ctx, cx + 1, cy, j % 4 === 0 ? PX.purple1 : PX.purple0);
    }
    blit(ctx, shard(0), x - 6, y + 6);
    blit(ctx, shard(1), x + 4, y + 8);
    blit(ctx, shard(2), x - 3, y + 10);
    return;
  }
  const color = SITE_INFO.rift.color;
  const mid = y + RIFT_TOP + RIFT_HALF.length / 2;
  // A soft violet glow round the tear.
  const glow: number[] = [];
  for (let Y = Math.floor(mid - 15); Y <= mid + 15; Y++) {
    for (let X = x - 9; X <= x + 9; X++) if (((X - x) / 9) ** 2 + ((Y - mid) / 15) ** 2 <= 1 && bayer(X, Y) < 0.35) glow.push(X, Y);
  }
  pixels(ctx, glow, PX.purple1);
  // The floor cracked where it opened.
  const base = y + RIFT_TOP + RIFT_HALF.length - 1;
  for (const [dx, dy] of [
    [-7, 3],
    [6, 2],
    [1, 4],
  ]) {
    pixels(ctx, linePixels(x, base, x + dx, base + dy), PX.ink);
  }
  // Stones turning round it, behind the tear and then in front.
  const spin = quiet ? 0 : t * 0.7;
  const stones = [0, 1, 2, 3].map((i) => {
    const a = spin + (i / 4) * TAU + id;
    return { i, front: Math.sin(a) > 0, x: x + Math.round(Math.cos(a) * 13), y: mid + Math.round(Math.sin(a) * 4 + (quiet ? 0 : Math.sin(t * 2 + i))) };
  });
  for (const s of stones) if (!s.front) blit(ctx, shard(s.i), s.x, s.y);
  const shimmer = quiet ? 0 : Math.floor(t * 10);
  for (let j = 0; j < RIFT_HALF.length; j++) {
    const w = RIFT_HALF[j];
    const cx = x + RIFT_SWAY[j];
    const cy = y + RIFT_TOP + j;
    const rim = (j + shimmer) % 5 === 0 ? PX.white : PX.purple3;
    if (w === 0) {
      px(ctx, cx, cy, rim);
      continue;
    }
    px(ctx, cx - w - 1, cy, PX.purple2);
    px(ctx, cx + w + 1, cy, PX.purple2);
    px(ctx, cx - w, cy, rim);
    px(ctx, cx + w, cy, rim);
    if (w > 1) px(ctx, cx - w + 1, cy, '#05010a', 2 * w - 1);
    else px(ctx, cx, cy, '#05010a');
  }
  // Stars drifting deeper inside it.
  for (let i = 0; i < 8; i++) {
    const k = quiet ? hash2(i, id) : (t * 0.35 + hash2(i, id)) % 1;
    const j = 2 + Math.floor(k * (RIFT_HALF.length - 4));
    const w = RIFT_HALF[j];
    if (w < 2) continue;
    const dx = Math.round((hash2(i, 7) * 2 - 1) * (w - 1.5));
    px(ctx, x + RIFT_SWAY[j] + dx, y + RIFT_TOP + j, i % 3 === 0 ? PX.white : color);
  }
  for (const s of stones) if (s.front) blit(ctx, shard(s.i), s.x, s.y);
}

/** The map's sites in pixels: a shrine, a rift, a cursed chest and a merchant's stall, each in a turning ring while it can be used. */
export function drawSites(ctx: CanvasRenderingContext2D, world: World, t: number, quiet: boolean): void {
  for (const s of world.sites) {
    const x = Math.round(s.x / P);
    const y = Math.round(s.y / P);
    if (!visible(x, y, 30)) continue;
    const color = SITE_INFO[s.kind].color;
    const live = !s.spent;
    if (live) {
      const R = SITES.radius / P;
      const spin = quiet ? 0 : t * 0.9;
      pixels(ctx, circlePixels(x, y, R, (X, Y) => Math.floor((((Math.atan2(Y - y, X - x) + spin) % TAU) + TAU) / (TAU / 16)) % 2 === 0), color);
      pixels(ctx, circlePixels(x, y, R * 1.6, (X, Y) => bayer(X, Y) < (quiet ? 0.12 : 0.1 + 0.05 * Math.sin(t * 3 + s.id))), color);
    }
    if (s.kind === 'shrine') drawShrine(ctx, x, y, t, quiet, live, s.id);
    else if (s.kind === 'rift') drawRift(ctx, x, y, t, quiet, live || world.rift?.siteId === s.id, s.id);
    else if (s.kind === 'chest') drawChest(ctx, x, y, t, quiet, live);
    else drawMerchant(ctx, x, y, t, quiet, s.id);
  }
}

// ---------------------------------------------------------------- living landmarks

/** A zone's pixels on a sparse jittered grid (art x, y, and a fixed hash each), found once per landmark; stone and solids' footprints left out. */
const zoneCache = new WeakMap<Living, number[]>();
function zoneDots(world: World, l: Living, step: number): number[] {
  let dots = zoneCache.get(l);
  if (dots) return dots;
  dots = [];
  for (const z of l.zone) {
    const b = solidBounds(z);
    for (let Y = Math.floor(b.y0 / P / step) * step; Y <= b.y1 / P; Y += step) {
      for (let X = Math.floor(b.x0 / P / step) * step; X <= b.x1 / P; X += step) {
        const x = X + Math.floor(hash(X, Y) * step);
        const y = Y + Math.floor(hash(Y, X + 3) * step);
        if (solidDistance(z, x * P, y * P) > -10 || clearanceAt(world.map.index, x * P, y * P) < 22) continue;
        dots.push(x, y, hash(x, y + 9));
      }
    }
  }
  zoneCache.set(l, dots);
  return dots;
}

/** Twinkles over a zone: a share (`density`) of its pixels lit at a time, in two colours. */
function twinkle(ctx: CanvasRenderingContext2D, dots: number[], t: number, quiet: boolean, density: number, a: string, b: string): void {
  const la: number[] = [];
  const lb: number[] = [];
  for (let i = 0; i < dots.length; i += 3) {
    const X = dots[i];
    const Y = dots[i + 1];
    if (!visible(X, Y, 2)) continue;
    const h = dots[i + 2];
    if (((h * 7 + (quiet ? 0 : t * 0.7)) % 1) >= density) continue;
    (h > 0.55 ? la : lb).push(X, Y);
  }
  pixels(ctx, lb, b);
  pixels(ctx, la, a);
}

/** A rune ring: `fill` of it (clockwise from the top) lit and solid, the rest a dim dither. */
function runeRing(ctx: CanvasRenderingContext2D, x: number, y: number, R: number, fill: number, lit: string, dim: string): void {
  const turn = (X: number, Y: number) => (((Math.atan2(Y - y, X - x) + Math.PI / 2) % TAU) + TAU) % TAU / TAU;
  pixels(ctx, circlePixels(x, y, R, (X, Y) => turn(X, Y) <= fill), lit);
  if (fill < 1) pixels(ctx, circlePixels(x, y, R, (X, Y) => turn(X, Y) > fill && bayer(X, Y) < 0.5), dim);
}

/** The outline of an axis-aligned box in art pixels, marching dashes if `spin` moves. */
function boxDashes(x0: number, y0: number, x1: number, y1: number, spin: number): number[] {
  const out: number[] = [];
  let n = 0;
  const dash = (X: number, Y: number) => {
    if (Math.floor((n++ + spin) / 4) % 2 === 0) out.push(X, Y);
  };
  for (let X = x0; X < x1; X++) dash(X, y0);
  for (let Y = y0; Y < y1; Y++) dash(x1, Y);
  for (let X = x1; X > x0; X--) dash(X, y1);
  for (let Y = y1; Y > y0; Y--) dash(x0, Y);
  return out;
}

/** The lake's cracks spreading from where the head cast, as far along as `k` (0 to 1): the pixels of the lines and of their tips. */
function lakeCracks(l: Living, k: number): { lines: number[]; tips: number[] } {
  const ox = Math.round(l.at.x / P);
  const oy = Math.round(l.at.y / P);
  const lines: number[] = [];
  const tips: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + hash(i, 4) * 0.5;
    const len = (120 + 150 * hash(i, 6)) * k;
    let X = ox;
    let Y = oy;
    for (let s = 0; s < len; s += 2) {
      const aa = a + (hash(s, i) - 0.5) * 0.9;
      X += Math.cos(aa) * 2;
      Y += Math.sin(aa) * 2;
      lines.push(Math.round(X), Math.round(Y));
    }
    tips.push(Math.round(X), Math.round(Y));
  }
  return { lines, tips };
}

/**
 * The living landmarks' tells, in pixels: the spring's glow dimming as it drains, the cracked
 * pillar and the floor marked while the roof comes down, the grotto's ring (lit while attuned, a
 * counting arc while it recharges), the pool's shimmer, the bell's rune ring filling, the lake's
 * cracks, the anvil's heat and reach, and the spires' focusing glass.
 */
export function drawLandmarks(ctx: CanvasRenderingContext2D, world: World, t: number, quiet: boolean): void {
  for (const l of world.living) {
    const x = Math.round(l.x / P);
    const y = Math.round(l.y / P);
    const pulse = quiet ? 1 : 0.5 + 0.5 * Math.sin(t * 3);
    if (l.kind === 'garden') {
      const level = springLevel(l);
      const near = l.zone.some((z) => {
        const b = solidBounds(z);
        return visible((b.x0 + b.x1) / 2 / P, (b.y0 + b.y1) / 2 / P, Math.max(b.x1 - b.x0, b.y1 - b.y0) / 2 / P + 10);
      });
      if (!near) continue;
      // Glints on the water, thinning as the spring drains; run dry, only a few cold ones.
      twinkle(ctx, zoneDots(world, l, 3), t, quiet, l.spent ? 0.03 : 0.04 + 0.2 * level, l.spent ? PX.ice1 : PX.cyan3, l.spent ? PX.ice0 : PX.cyan2);
      // A gauge round the first pool of water: the share of the spring still full.
      const pool = l.zone.find((z) => z.shape === 'circle');
      if (pool && pool.shape === 'circle') runeRing(ctx, Math.round(pool.x / P), Math.round(pool.y / P), Math.round((pool.r - 14) / P), level, l.spent ? PX.ice1 : PX.cyan2, PX.ice0);
    } else if (l.kind === 'hall' && l.prop && l.prop.shape === 'circle') {
      const px0 = Math.round(l.prop.x / P);
      const py0 = Math.round(l.prop.y / P);
      const h = solidHeight(l.prop as Solid);
      if (!visible(px0, py0 - h / 2, 30 + h)) continue;
      const floor = solidBounds(l.zone[0]);
      const k = l.working ? clamp(l.t / LANDMARKS.hall.rumble, 0, 1) : 0;
      // The floor is marked while the roof gives: a dither thickening to the fall, and a dashed edge.
      if (l.working) {
        const fx0 = Math.round(floor.x0 / P);
        const fy0 = Math.round(floor.y0 / P);
        const fx1 = Math.round(floor.x1 / P);
        const fy1 = Math.round(floor.y1 / P);
        const vx0 = Math.max(fx0, VIEW_RECT.x0);
        const vy0 = Math.max(fy0, VIEW_RECT.y0);
        const vx1 = Math.min(fx1, VIEW_RECT.x1);
        const vy1 = Math.min(fy1, VIEW_RECT.y1);
        withArenaClip(ctx, () => {
          // A sparse dither over the floor with holes cut for every solid (pillars, rubble) and the height they stand to, so stone is never covered.
          ctx.beginPath();
          ctx.rect(vx0, vy0, vx1 - vx0, vy1 - vy0);
          for (const sd of world.map.solids) {
            const b = solidBounds(sd);
            const hh = solidHeight(sd);
            const hx0 = Math.floor(b.x0 / P) - 1;
            const hx1 = Math.ceil(b.x1 / P) + 1;
            const hy0 = Math.floor(b.y0 / P - hh) - 1;
            const hy1 = Math.ceil(b.y1 / P) + 1;
            if (hx1 < vx0 || hx0 > vx1 || hy1 < vy0 || hy0 > vy1) continue;
            ctx.rect(hx0, hy0, hx1 - hx0, hy1 - hy0);
          }
          ctx.clip('evenodd');
          ctx.fillStyle = ditherPattern(ctx, PX.tele, 0.03 + 0.07 * k);
          ctx.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
        });
        // The edge: a dashed line and a dithered band just inside it, thickening as the roof goes.
        pixels(ctx, boxDashes(fx0, fy0, fx1, fy1, quiet ? 0 : Math.floor(t * 12)), k > 0.6 ? PX.warn3 : PX.warn2);
        pixels(ctx, boxDashes(fx0 + 1, fy0 + 1, fx1 - 1, fy1 - 1, quiet ? 0 : Math.floor(t * 12) + 2), PX.tele);
        // Dust specks falling, over open floor only.
        const specks: number[] = [];
        for (let i = 0; i < 90; i++) {
          const X = fx0 + hash(i, 11) * (fx1 - fx0);
          const Y = fy0 + ((hash(i, 12) * (fy1 - fy0) + (quiet ? 0 : t * (26 + 30 * hash(i, 13)))) % (fy1 - fy0));
          if (!visible(X, Y, 1) || clearanceAt(world.map.index, X * P, Y * P) < 30) continue;
          specks.push(Math.round(X), Math.round(Y));
        }
        pixels(ctx, specks, PX.bone2);
      }
      // A crack climbing the shaft, glowing while it is ready, shaking while it goes, dark when spent.
      const shake = l.working && !quiet ? (Math.floor(t * 40) % 2) * 2 - 1 : 0;
      const crack: number[] = [];
      let cx = px0 + shake;
      for (let j = 0; j < h - 2; j++) {
        cx += hash(j, px0) < 0.35 ? -1 : hash(j, px0 + 1) < 0.7 ? 0 : 1;
        crack.push(cx, py0 - 2 - j);
        if (j % 7 === 3) crack.push(cx + (hash(j, 5) < 0.5 ? -1 : 1), py0 - 2 - j);
      }
      if (l.spent) {
        pixels(ctx, crack, PX.ink);
        // The heap where it fell.
        const rubble: number[] = [];
        for (let i = 0; i < 26; i++) rubble.push(px0 + Math.round((hash(i, 2) - 0.5) * 22), py0 + Math.round((hash(i, 3) - 0.3) * 8));
        pixels(ctx, rubble, PX.golem2);
        pixels(ctx, rubble.filter((_, i) => i % 6 < 2), PX.golem3);
      } else {
        // Ready: a wide glowing crack from foot to top, a slow pulse, a halo round it, a little rubble at the foot and a ring marking the pillar.
        const slow = quiet ? 1 : 0.5 + 0.5 * Math.sin(t * 1.6);
        const wide = crack.flatMap((v, i) => (i % 2 === 0 ? [v + 1] : [v]));
        pixels(ctx, circlePixels(px0, py0 - h / 2, Math.round(Math.max(14, h * 0.7)), (X, Y) => bayer(X, Y) < 0.1 + 0.15 * slow), PX.crack);
        pixels(ctx, wide, PX.crack);
        pixels(ctx, crack, slow > 0.55 || l.working ? PX.white : PX.crackHot);
        const heap: number[] = [];
        for (let i = 0; i < 12; i++) heap.push(px0 + Math.round((hash(i, 2) - 0.5) * 16), py0 + 1 + Math.round(hash(i, 3) * 4));
        pixels(ctx, heap, PX.golem2);
        pixels(ctx, heap.filter((_, i) => i % 6 < 2), PX.golem3);
        if (!l.working) pixels(ctx, circlePixels(px0, py0, Math.round((l.prop.r + 14) / P), (X, Y) => Math.floor(X + Y + (quiet ? 0 : t * 6)) % 3 === 0), PX.crackHot);
      }
    } else if (l.kind === 'grotto') {
      const R = Math.round(l.r / P);
      if (!visible(x, y, R + 10)) continue;
      const attuned = l.until > world.time;
      const wait = landmarkWait(world, l);
      if (attuned) {
        // Spinning, lit spores round the rim, and an arc counting the attunement down.
        const spin = quiet ? 0 : t * 0.6;
        pixels(ctx, circlePixels(x, y, R, (X, Y) => Math.floor((((Math.atan2(Y - y, X - x) + spin) % TAU) + TAU) / (TAU / 40)) % 2 === 0), PX.spore1);
        runeRing(ctx, x, y, R - 3, (l.until - world.time) / LANDMARKS.grotto.duration, PX.spore2, PX.spore0);
        for (let i = 0; i < 8; i++) {
          const a = (quiet ? 0 : t * 0.4) + (i / 8) * TAU;
          px(ctx, x + Math.cos(a) * R * 0.9, y + Math.sin(a) * R * 0.9 + (quiet ? 0 : Math.sin(t * 2 + i) * 2), PX.spore2);
        }
      } else if (wait > 0) {
        // Dim, and the ring fills as the grotto recharges.
        runeRing(ctx, x, y, R, 1 - wait / LANDMARKS.grotto.recharge, PX.spore1, PX.spore0);
      } else {
        pixels(ctx, circlePixels(x, y, R, (X, Y) => Math.floor((((Math.atan2(Y - y, X - x)) % TAU) + TAU) / (TAU / 40)) % 2 === 0 && (quiet || pulse > 0.25)), PX.spore2);
        pixels(ctx, circlePixels(x, y, R * 0.55, (X, Y) => bayer(X, Y) < 0.06 + 0.05 * pulse), PX.spore1);
      }
    } else if (l.kind === 'pool') {
      const b = solidBounds(l.zone[0]);
      if (!visible((b.x0 + b.x1) / 2 / P, (b.y0 + b.y1) / 2 / P, (b.x1 - b.x0) / 2 / P + 10)) continue;
      // Ready: it shimmers, and a ring marks its edge. Taken: dim and still.
      const poolDots = zoneDots(world, l, 3);
      if (l.spent) {
        // Taken: the water goes dark and still.
        const dim: number[] = [];
        for (let i = 0; i < poolDots.length; i += 3) if (visible(poolDots[i], poolDots[i + 1], 2) && poolDots[i + 2] < 0.45) dim.push(poolDots[i], poolDots[i + 1]);
        pixels(ctx, dim, PX.ink);
        twinkle(ctx, poolDots, t, quiet, 0.01, PX.teal0, PX.teal0);
      } else {
        // Ready: a gentle shimmer across the whole pool.
        twinkle(ctx, poolDots, t, quiet, 0.2 + 0.1 * pulse, PX.mush, PX.teal3);
      }
      if (!l.spent && l.zone[0].shape === 'circle') {
        const z = l.zone[0];
        const spin = quiet ? 0 : t * 0.5;
        const zx = Math.round(z.x / P);
        const zy = Math.round(z.y / P);
        pixels(ctx, circlePixels(zx, zy, Math.round((z.r - 6) / P), (X, Y) => Math.floor((((Math.atan2(Y - zy, X - zx) + spin) % TAU) + TAU) / (TAU / 32)) % 2 === 0), PX.mush);
      }
    } else if (l.kind === 'bellcourt') {
      const R = Math.round(l.r / P) + 4;
      if (!visible(x, y, R + 6)) continue;
      const wait = landmarkWait(world, l);
      if (wait > 0) {
        runeRing(ctx, x, y, R, 1 - wait / LANDMARKS.bell.recharge, PX.ice2, PX.ice0);
      } else {
        // Ready: a whole ring of runes, each lit in turn, and a glint at the bell's heart.
        const spin = quiet ? 0 : t * 1.2;
        pixels(ctx, circlePixels(x, y, R, (X, Y) => Math.floor((((Math.atan2(Y - y, X - x) + spin) % TAU) + TAU) / (TAU / 24)) % 2 === 0), PX.ice3);
        pixels(ctx, circlePixels(x, y, R - 3, (X, Y) => bayer(X, Y) < 0.14 + 0.1 * pulse), PX.cyan2);
        px(ctx, x, y - 1, PX.white, 1, 3);
        px(ctx, x - 1, y, PX.white, 3, 1);
      }
    } else if (l.kind === 'lake') {
      const near = l.zone.some((z) => {
        const b = solidBounds(z);
        return visible((b.x0 + b.x1) / 2 / P, (b.y0 + b.y1) / 2 / P, Math.max(b.x1 - b.x0, b.y1 - b.y0) / 2 / P + 10);
      });
      if (!near) continue;
      const wait = landmarkWait(world, l);
      const dots = zoneDots(world, l, 3);
      if (l.working) {
        // Cracks spreading from where you cast, brightest at the tips.
        const k = clamp(l.t / LANDMARKS.lake.crack, 0, 1);
        const cr = lakeCracks(l, k);
        withArenaClip(ctx, () => {
          pixels(ctx, cr.lines, k > 0.8 && !quiet && Math.floor(t * 14) % 2 === 0 ? PX.white : PX.ice3);
          pixels(ctx, cr.tips, PX.white);
        });
        twinkle(ctx, dots, t, quiet, 0.12 + 0.2 * k, PX.white, PX.ice2);
        // Faint dark seams open under the ice as it gives.
        pixels(ctx, cr.lines.filter((_, i) => i % 8 < 2), PX.ice0);
      } else if (world.time - l.shatterAt < 1.4) {
        // The moment it shatters: cracks blaze across the whole lake, shards fly out, and dark water opens under each foe it caught.
        const k = clamp((world.time - l.shatterAt) / 1.4, 0, 1);
        const cr = lakeCracks(l, 1);
        withArenaClip(ctx, () => {
          pixels(ctx, cr.lines, k < 0.3 && !quiet ? PX.white : PX.ice3);
          if (k < 0.6) pixels(ctx, cr.lines.map((v, i) => (i % 2 === 0 ? v + 1 : v)), PX.ice2);
          const shards: number[] = [];
          const centres = l.zone.map((z) => solidBounds(z)).map((b) => ({ x: (b.x0 + b.x1) / 2 / P, y: (b.y0 + b.y1) / 2 / P }));
          for (const c of [...centres, ...l.hits.map((h) => ({ x: h.x / P, y: h.y / P }))]) {
            for (let i = 0; i < 9; i++) {
              const a = (i / 9) * TAU + hash(i, c.x) * 0.6;
              const d = (6 + k * 46 * (0.5 + hash(i, 8))) * (1 - 0.3 * k);
              shards.push(Math.round(c.x + Math.cos(a) * d), Math.round(c.y + Math.sin(a) * d), Math.round(c.x + Math.cos(a) * d * 0.8), Math.round(c.y + Math.sin(a) * d * 0.8));
            }
          }
          pixels(ctx, shards, k < 0.5 ? PX.white : PX.ice3);
          for (const h of l.hits) {
            const rr = Math.round(14 * (1 - k * 0.5));
            disc(ctx, Math.round(h.x / P), Math.round(h.y / P), rr, PX.ice0);
            pixels(ctx, circlePixels(h.x / P, h.y / P, rr + 1, (X, Y) => bayer(X, Y) < 0.7), PX.ice2);
          }
        });
      } else if (wait > 0) {
        // Open, dark water that refreezes: the dither thins as the lake sets again.
        const left = wait / LANDMARKS.lake.recharge;
        const dark: number[] = [];
        for (let i = 0; i < dots.length; i += 3) {
          if (visible(dots[i], dots[i + 1], 2) && dots[i + 2] < left * 0.5) dark.push(dots[i], dots[i + 1]);
        }
        pixels(ctx, dark, PX.ice0);
        twinkle(ctx, dots, t, quiet, 0.02, PX.ice2, PX.ice1);
      } else {
        // Ready: frost glinting across the ice.
        twinkle(ctx, dots, t, quiet, 0.06 + 0.04 * pulse, PX.white, PX.ice3);
      }
    } else if (l.kind === 'forge' && l.prop && l.prop.shape === 'rect') {
      const a = l.prop;
      const x0 = Math.round(a.x0 / P);
      const y0 = Math.round(a.y0 / P);
      const x1 = Math.round(a.x1 / P);
      const y1 = Math.round(a.y1 / P);
      if (!visible((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2 + 70)) continue;
      if (l.spent) {
        // Cooled: a dull bloom, no embers, and no ring.
        pixels(ctx, [x0 + 2, y0 + 1, x1 - 3, y0 + 1, (x0 + x1) >> 1, y0], PX.golem2);
        continue;
      }
      // Ready: a dashed ring at the reach, the anvil glowing and embers rising off it.
      const reach = Math.round(LANDMARKS.forge.reach / P);
      pixels(ctx, boxDashes(x0 - reach, y0 - reach, x1 + reach, y1 + reach, quiet ? 0 : Math.floor(t * 6)), PX.flame0);
      pixels(ctx, circlePixels((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2 + 3, (X, Y) => bayer(X, Y) < 0.1 + 0.12 * pulse), PX.flame1);
      for (let i = 0; i < 7; i++) {
        const k = quiet ? hash(i, 1) : (t * 0.5 + hash(i, 1)) % 1;
        px(ctx, x0 + hash(i, 2) * (x1 - x0), y0 - k * 22, k < 0.5 ? PX.flame2 : PX.flame0);
      }
    } else if (l.kind === 'spires' && l.box) {
      const b = l.box;
      const x0 = Math.round(b.x0 / P);
      const y0 = Math.round(b.y0 / P);
      const x1 = Math.round(b.x1 / P);
      const y1 = Math.round(b.y1 / P);
      if (!visible((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2 + 30)) continue;
      const on = l.inside;
      // The glass's edge: faint while you are outside, lit and marching while you are among them.
      pixels(ctx, boxDashes(x0, y0, x1, y1, on && !quiet ? Math.floor(t * 10) : 0), on ? PX.purple3 : PX.purple1);
      // A glint on each spire's tip, gold while the glass is focusing you.
      for (const s of world.map.solids) {
        if (s.name !== 'spire' || s.shape !== 'circle' || s.x < b.x0 || s.x > b.x1 || s.y < b.y0 || s.y > b.y1) continue;
        const sx = Math.round(s.x / P);
        const sy = Math.round(s.y / P) - Math.round(solidHeight(s));
        const on2 = on || (quiet ? true : (t * 0.8 + hash(sx, sy)) % 1 < 0.3);
        if (!on2) continue;
        const c = on ? PX.gold2 : PX.purple3;
        px(ctx, sx, sy - 1, c, 1, 3);
        px(ctx, sx - 1, sy, c, 3, 1);
        if (on) px(ctx, sx, sy, PX.white);
      }
    }
  }
}

/** The Ascendant rising: the four Archmages' colours circling in on a widening crack. */
export function drawFinale(ctx: CanvasRenderingContext2D, world: World, t: number, quiet: boolean): void {
  const f = world.finale;
  if (!f || f.stage !== 'rising') return;
  const x = f.x / P;
  const y = f.y / P;
  const k = clamp(f.t / FINALE.rise, 0, 1);
  if (!visible(x, y, 110)) return;
  const colors = [PX.gold1, PX.cap3, PX.ice3, PX.flame1];
  colors.forEach((color, i) => {
    const a = (quiet ? t * 0.6 : t * 2.2) + (i / 4) * TAU;
    const d = (30 + (1 - k) * 230) / P;
    const cx = x + Math.cos(a) * d;
    const cy = y + Math.sin(a) * d;
    pixels(ctx, circlePixels(cx, cy, 5 + 4 * k, (X, Y) => bayer(X, Y) < 0.6), color);
    disc(ctx, cx, cy, 2 + Math.round(2 * k), color);
  });
  pixels(ctx, circlePixels(x, y, (40 + 60 * k) / P, (X, Y) => bayer(X, Y) < 0.15 + 0.35 * k), PX.white);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.4;
    const len = ((40 + 70 * hash2(i, 9)) * (0.3 + k)) / P;
    for (let s = 0; s <= len; s++) px(ctx, x + Math.cos(a) * s, y + Math.sin(a) * s, '#05010a');
  }
  disc(ctx, x, y, Math.round((14 + 26 * k) / P), '#05010a');
}

/**
 * The way down: a pit ringed with shaped stones, lit like everything else, a gold rune glowing in
 * every other one; inside, it falls away from violet at the rim to black, spiral arms turning
 * down into it and sparks drawn in. A ring round it counts down to its pull.
 */
export function drawDescent(ctx: CanvasRenderingContext2D, world: World, t: number, quiet: boolean): void {
  const d = world.descent;
  if (!d) return;
  const x = Math.round(d.x / P);
  const y = Math.round(d.y / P);
  const R = (DESCENT.radius * (0.4 + 0.8 * clamp(d.t / 0.6, 0, 1))) / P;
  if (!visible(x, y, R + 10)) return;
  const spin = quiet ? t * 0.8 : t * 2.4;
  const stones = Math.max(8, Math.round(R * 0.45));
  const lists: Record<string, number[]> = {};
  const put = (color: string, X: number, Y: number) => (lists[color] ??= []).push(X, Y);
  const outer = R + 3;
  for (let Y = Math.floor(y - outer - 1); Y <= y + outer + 1; Y++) {
    for (let X = Math.floor(x - outer - 1); X <= x + outer + 1; X++) {
      const dx = X - x;
      const dy = Y - y;
      const dist = Math.hypot(dx, dy);
      if (dist > outer) continue;
      const a = Math.atan2(dy, dx);
      if (dist > R) {
        // The rim: stones with dark joints between them, the outer faces toward the light lit.
        const f = (((a + TAU) % TAU) / TAU) * stones;
        const joint = f - Math.floor(f) < 0.12;
        if (joint || dist > outer - 0.6) {
          put(PX.ink, X, Y);
          continue;
        }
        const lit = (dx * -0.62 + dy * -0.62) / dist;
        put(lit > 0.35 ? PX.golem3 : lit > -0.35 ? PX.golem2 : PX.golem1, X, Y);
        continue;
      }
      const k = dist / R;
      // Arms turning down into the dark.
      if (k > 0.12 && Math.sin(4 * a - k * 9 + spin) > 0.62 - k * 0.25) {
        put(k > 0.65 ? PX.purple3 : k > 0.35 ? PX.purple2 : PX.cyan2, X, Y);
        continue;
      }
      if (k > 0.82) put(bayer(X, Y) < (k - 0.82) * 4 ? PX.purple2 : PX.purple1, X, Y);
      else if (k > 0.5) put(bayer(X, Y) < (k - 0.5) * 3 ? PX.purple1 : PX.purple0, X, Y);
      else put(bayer(X, Y) < k * 1.6 ? PX.purple0 : '#05010a', X, Y);
    }
  }
  for (const [color, list] of Object.entries(lists)) pixels(ctx, list, color);
  // A rune in every other stone, glowing and dimming.
  const glow = quiet ? 1 : 0.5 + 0.5 * Math.sin(t * 3);
  for (let n = 0; n < stones; n += 2) {
    const a = ((n + 0.56) / stones) * TAU;
    px(ctx, x + Math.cos(a) * (R + 1.5), y + Math.sin(a) * (R + 1.5), glow > 0.5 ? PX.gold1 : PX.gold0);
  }
  // Sparks drawn in.
  for (let i = 0; i < 5; i++) {
    const ph = (t * 0.6 + i / 5) % 1;
    const a = i * 1.7 + ph * 3 + spin * 0.2;
    const dd = (1 - ph) * (R - 1);
    px(ctx, x + Math.cos(a) * dd, y + Math.sin(a) * dd, ph < 0.6 ? PX.white : PX.cyan2);
  }
  const k = clamp(d.t / DESCENT.pullAfter, 0, 1);
  pixels(
    ctx,
    circlePixels(x, y, R + 7, (X, Y) => (((Math.atan2(Y - y, X - x) + Math.PI / 2) % TAU) + TAU) % TAU <= k * TAU),
    PX.white,
  );
}
