import { BUFFS, HAZARDS, LANDMARKS, SPELLS, type SpellId } from './config';
import { inView } from './camera';
import { damageEnemy, hurtPlayer } from './combat';
import { addShake, burst, floater, hitStop } from './effects';
import { clamp, dist, mulberry32, TAU } from './math';
import type { AnyShape, Landmark, Rect } from './maps/types';
import type { SiteOffer } from './sites';
import { castRay, solidBounds, solidDistance } from './terrain';
import type { Enemy, World } from './world';

/**
 * Living landmarks: two on each map do more than stand there. Their areas are read from the
 * map's own data (its water, mosaic, ice, stone), so a layout tweak moves them with it.
 *
 * - Ruins: the Drowned Garden's water heals; a spell on the Collapsed Hall's cracked pillar
 *   brings the roof down.
 * - Hollows: the Spore Grotto attunes you to the vents; gliding over the Luminous Pool recharges
 *   the ultimate.
 * - Catacombs: looping your body round the Bell Court's bell rings it; a spell cast on the Frozen
 *   Lake's ice shatters it.
 * - Ember: the Forge tempers a spell; the Obsidian Spires make every sigil Perfect.
 *
 * Each is once per visit to a map, or recharges. Nothing here draws from the run's random
 * generator (it has its own), so a recorded run replays the same.
 */

/** The landmarks that live. */
export type LivingKind = 'garden' | 'hall' | 'grotto' | 'pool' | 'bellcourt' | 'lake' | 'forge' | 'spires';
export const LIVING_KINDS: LivingKind[] = ['garden', 'hall', 'grotto', 'pool', 'bellcourt', 'lake', 'forge', 'spires'];

/** What each is called by its effect, its colour (also its tell's), and the hint shown the first time the head nears it. */
export const LIVING_INFO: Record<LivingKind, { effect: string; color: string; hint: string }> = {
  garden: { effect: 'Healing spring', color: '#7fe8ff', hint: 'Glide through the water: the spring heals' },
  hall: { effect: 'Falling roof', color: '#e0c890', hint: 'Strike the cracked pillar with a spell: the roof comes down' },
  grotto: { effect: 'Spore attunement', color: '#d86ae0', hint: 'Enter the grotto: the spore vents will serve you' },
  pool: { effect: 'Moonwell', color: '#b8fff0', hint: 'Glide across the pool to recharge your ultimate' },
  bellcourt: { effect: 'The great bell', color: '#bfe6ff', hint: 'Ring the bell: loop it with your body' },
  lake: { effect: 'Shattering ice', color: '#e8f8ff', hint: 'Cast a spell on the lake’s ice: it will shatter' },
  forge: { effect: 'Tempering', color: '#ffb35c', hint: 'Glide close past the anvil to temper a spell' },
  spires: { effect: 'Focusing glass', color: '#c8a8ff', hint: 'Among the spires, every sigil casts Perfect' },
};

/** One living landmark on this map, and where it stands in its work. */
export interface Living {
  kind: LivingKind;
  name: string;
  /** The landmark's centre. */
  x: number;
  y: number;
  /** Where it works, from the map's data: water, mosaic floor, glowing pool or lake ice patches (empty for the rest). */
  zone: AnyShape[];
  /** The cracked pillar or the anvil. */
  prop: AnyShape | null;
  /** The grotto's radius, or the bell's reach, in world units. */
  r: number;
  /** The spires' region. */
  box: Rect | null;
  /** Used up for this visit (a spring run dry, a roof fallen, a pool taken, a pact tempered). */
  spent: boolean;
  /** Counted in the recap already this visit. */
  woke: boolean;
  /** Working now (the roof's rumble, the lake's cracks) and for how long. */
  working: boolean;
  t: number;
  /** Game time it can be used again (the grotto, bell and lake). */
  readyAt: number;
  /** The grotto: attuned until this game time. */
  until: number;
  /** The garden: the share of max health healed so far this visit. */
  used: number;
  /** The head is in its area now. */
  inside: boolean;
  /** Where the lake's cracks start, and the last game time each vent was made to burst (the grotto). */
  at: { x: number; y: number };
  vented: number[];
  /** Bosses the bell has slowed, and until when. */
  slowed: { id: number; until: number }[];
  /** The lake: when it last shattered, and where the foes it caught stood (for the tell). */
  shatterAt: number;
  hits: { x: number; y: number }[];
  /** Seconds to the next trickle of sparks. */
  spark: number;
  /** Its own random generator, seeded from the run and the map. */
  rng: () => number;
}

/** Development only: `?nosites` leaves the maps without living landmarks too (the play-test's older parts use it). */
function livingOff(): boolean {
  return import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('nosites');
}

const centreOf = (s: AnyShape): { x: number; y: number } => {
  const b = solidBounds(s);
  return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
};

/** Shapes of a map's own data whose nearest edge is within `reach` of the landmark. */
function near<T extends AnyShape>(list: readonly T[], mark: Landmark, reach: number, name: string): T[] {
  return list.filter((s) => s.name === name && solidDistance(s, mark.x, mark.y) <= reach);
}

/** Builds one landmark's living part from the map's data, or null if the map has lost what it needs. */
function build(world: World, mark: Landmark, index: number): Living | null {
  const map = world.map;
  const l: Living = {
    kind: mark.kind as LivingKind,
    name: mark.name,
    x: mark.x,
    y: mark.y,
    zone: [],
    prop: null,
    r: 0,
    box: null,
    spent: false,
    woke: false,
    working: false,
    t: 0,
    readyAt: 0,
    until: 0,
    used: 0,
    inside: false,
    at: { x: mark.x, y: mark.y },
    vented: map.vents.map(() => -Infinity),
    slowed: [],
    shatterAt: -Infinity,
    hits: [],
    spark: 0,
    rng: mulberry32((world.seed ^ Math.imul(world.mapIndex + 1, 0x85ebca6b) ^ Math.imul(index + 1, 0xc2b2ae35)) >>> 0),
  };
  switch (l.kind) {
    case 'garden':
      l.zone = near(map.ground, mark, 500, 'water');
      return l.zone.length > 0 ? l : null;
    case 'hall': {
      // The hall's floor is the mosaic it stands on; its cracked pillar is the westernmost still standing in it.
      const floor = map.ground.find((g) => g.name === 'mosaic' && solidDistance(g, mark.x, mark.y) <= 0);
      if (!floor) return null;
      l.zone = [floor];
      const pillars = map.solids.filter((s) => s.name === 'pillar' && solidDistance(floor, centreOf(s).x, centreOf(s).y) <= 0);
      pillars.sort((a, b) => centreOf(a).x - centreOf(b).x);
      l.prop = pillars[0] ?? null;
      return l.prop ? l : null;
    }
    case 'grotto': {
      // Up to as wide as the thickets round it leave room, which is also the vent's own breathing space.
      const west = castRay(map.index, mark.x, mark.y, mark.x - 900, mark.y);
      const east = castRay(map.index, mark.x, mark.y, mark.x + 900, mark.y);
      l.r = clamp(Math.min(west, east) * 0.75, 260, 560);
      return l;
    }
    case 'pool':
      l.zone = near(map.ground, mark, 200, 'glowpool');
      return l.zone.length > 0 ? l : null;
    case 'bellcourt':
      l.r = 125;
      return l;
    case 'lake':
      // The lake's own lobes of ice, not the other sheets elsewhere on the map.
      l.zone = map.hazards.filter((h) => h.name === 'ice' && dist(centreOf(h).x, centreOf(h).y, mark.x, mark.y) <= 800);
      return l.zone.length > 0 ? l : null;
    case 'forge':
      l.prop = near(map.solids, mark, 500, 'anvil')[0] ?? null;
      return l.prop ? l : null;
    case 'spires': {
      const spires = near(map.solids, mark, 800, 'spire');
      if (spires.length === 0) return null;
      const m = LANDMARKS.spires.margin;
      const bs = spires.map(solidBounds);
      l.box = { x0: Math.min(...bs.map((b) => b.x0)) - m, y0: Math.min(...bs.map((b) => b.y0)) - m, x1: Math.max(...bs.map((b) => b.x1)) + m, y1: Math.max(...bs.map((b) => b.y1)) + m };
      return l;
    }
    default:
      return null;
  }
}

/** Sets up this map's living landmarks, each at its start (called with a new world and on each descent). */
export function placeLandmarks(world: World): void {
  world.living = [];
  if (livingOff()) return;
  world.map.landmarks.forEach((mark, i) => {
    if (!LIVING_KINDS.includes(mark.kind as LivingKind)) return;
    const l = build(world, mark, i);
    if (l) world.living.push(l);
  });
}

/** The living landmark of a kind on this map, if it has one. */
export function livingOf(world: World, kind: LivingKind): Living | undefined {
  return world.living.find((l) => l.kind === kind);
}

const onZone = (l: Living, x: number, y: number): boolean => l.zone.some((z) => solidDistance(z, x, y) <= 0);
const alive = (e: Enemy) => !e.dead && !e.hidden && e.pile <= 0;

/** A landmark was awakened: the recap counts it, and the banner names it if nothing else is up. */
function awaken(world: World, l: Living, banner: string, sub: string): void {
  world.recap.landmarks++;
  // Its hint, if still on screen, gives way to the announcement.
  world.floaters = world.floaters.filter((f) => f.text !== LIVING_INFO[l.kind].hint);
  if (!world.banner) world.banner = { text: banner, sub, t: 0, max: 2.4, color: LIVING_INFO[l.kind].color };
}

/** A flat blow scaled by spell damage (and Empower) plus a share of a non-boss foe's max health, like an ultimate's. */
function blowFor(world: World, e: Enemy, flat: number, share: number): number {
  const empower = world.buffs.empower > 0 ? BUFFS.empower.damage : 1;
  return flat * world.stats.damageMult * empower + (e.kind === 'boss' ? 0 : e.maxHp * share);
}

/** Fine dust or sparks in the landmark's colour, from its own generator. */
function dust(world: World, l: Living, x: number, y: number, color: string, count: number, speed = 120): void {
  burst(world, x, y, color, count, speed, { size: 3, life: 0.6, kind: 'glow', rng: l.rng });
}

/**
 * How far (x, y) is outside the landmark's trigger area (negative inside): its water, floor, pool or
 * ice, the grotto's circle, the forge's reach ring round the anvil, the spires' box, or the bell's ring.
 */
export function triggerDistance(l: Living, x: number, y: number): number {
  if (l.zone.length > 0) return Math.min(...l.zone.map((z) => solidDistance(z, x, y)));
  if (l.kind === 'grotto') return dist(x, y, l.x, l.y) - l.r;
  if (l.kind === 'bellcourt') return dist(x, y, l.x, l.y) - l.r;
  if (l.kind === 'forge' && l.prop) return solidDistance(l.prop, x, y) - LANDMARKS.forge.reach;
  if (l.box) return Math.max(l.box.x0 - x, x - l.box.x1, l.box.y0 - y, y - l.box.y1);
  return Infinity;
}

/** Whether a landmark can be used now (for the minimap): not spent, not working, not recharging. */
export function landmarkReady(world: World, l: Living): boolean {
  if (l.spent || l.working) return false;
  return l.kind === 'grotto' || l.kind === 'bellcourt' || l.kind === 'lake' ? world.time >= l.readyAt : true;
}

/** Seconds until a recharging landmark is ready again, or 0. */
export function landmarkWait(world: World, l: Living): number {
  return Math.max(0, l.readyAt - world.time);
}

/** Per step: each landmark's hint, its work, and (for the forge) the choice to open. */
export function updateLandmarks(world: World, dt: number): SiteOffer | null {
  if (world.living.length === 0) return null;
  const s = world.snake;
  let offer: SiteOffer | null = null;
  for (const l of world.living) {
    if (!world.hinted.includes(l.kind) && dist(s.x, s.y, l.x, l.y) <= LANDMARKS.hintRadius) {
      world.hinted.push(l.kind);
      // Said at the landmark, above it, never over the head; and not at all if it is already awake or the head is in its trigger.
      if (!l.woke && triggerDistance(l, s.x, s.y) > 0) floater(world, l.x, l.y - 150, LIVING_INFO[l.kind].hint, LIVING_INFO[l.kind].color, { size: 14, life: 4, vy: -10 });
    }
    switch (l.kind) {
      case 'garden':
        updateGarden(world, l, dt);
        break;
      case 'hall':
        updateHall(world, l, dt);
        break;
      case 'grotto':
        updateGrotto(world, l);
        break;
      case 'pool':
        updatePool(world, l);
        break;
      case 'lake':
        updateLake(world, l, dt);
        break;
      case 'forge':
        offer = updateForge(world, l) ?? offer;
        break;
      case 'spires':
        l.inside = !!l.box && s.x >= l.box.x0 && s.x <= l.box.x1 && s.y >= l.box.y0 && s.y <= l.box.y1;
        break;
      default:
        break;
    }
  }
  return offer;
}

// ---------------------------------------------------------------- Drowned Garden

function updateGarden(world: World, l: Living, dt: number): void {
  const s = world.snake;
  l.inside = onZone(l, s.x, s.y);
  if (l.spent || !l.inside || world.hp <= 0) return;
  const maxHp = world.stats.maxHp;
  if (world.hp >= maxHp) return;
  const cfg = LANDMARKS.garden;
  const heal = Math.min(cfg.rate * maxHp * dt, (cfg.cap - l.used) * maxHp, maxHp - world.hp);
  if (!l.woke) {
    l.woke = true;
    awaken(world, l, 'The spring mends you', `Heals ${Math.round(cfg.rate * 100)}% a second, up to ${Math.round(cfg.cap * 100)}% a visit`);
    world.sfx('heal');
  }
  world.hp += heal;
  world.recap.healed += heal;
  l.used += heal / maxHp;
  l.spark -= dt;
  if (l.spark <= 0) {
    l.spark = 0.18;
    dust(world, l, s.x + (l.rng() - 0.5) * 30, s.y + (l.rng() - 0.5) * 30, '#9fefff', 2, 70);
  }
  if (l.used >= cfg.cap - 1e-6) {
    l.spent = true;
    const c = centreOf(l.zone.find((z) => z.shape === 'circle') ?? l.zone[0]);
    floater(world, c.x, c.y - 120, 'The spring runs dry', '#9fefff', { size: 16, life: 1.6 });
  }
}

/** How full the garden's spring still is: 1 untouched, 0 run dry. */
export function springLevel(l: Living): number {
  return clamp(1 - l.used / LANDMARKS.garden.cap, 0, 1);
}

// ---------------------------------------------------------------- Collapsed Hall

/** A spell struck stone at (x, y), or burst there and reached `reach` around it: if that's the hall's cracked pillar, the roof begins to come down. */
export function strikeStone(world: World, x: number, y: number, reach = 18): void {
  const l = livingOf(world, 'hall');
  if (!l || l.spent || l.working || !l.prop) return;
  if (solidDistance(l.prop, x, y) <= reach) startRoof(world, l);
}

function startRoof(world: World, l: Living): void {
  l.working = true;
  l.t = 0;
  awaken(world, l, 'The roof gives way!', 'Foes in the hall will be crushed');
  world.sfx('slam');
  addShake(world, 0.25);
}

/** Whether the point is a segment's distance from a pillar (for a beam or arc passing by it). */
function nearPillar(l: Living, x: number, y: number, reach: number): boolean {
  return !!l.prop && solidDistance(l.prop, x, y) <= reach;
}

/** Novas, arcs and beams that reach the cracked pillar set the roof off as a bolt's strike does. */
function spellsOnPillar(world: World, l: Living): boolean {
  const p = l.prop;
  if (!p) return false;
  const c = centreOf(p);
  for (const n of world.novas) if (dist(n.x, n.y, c.x, c.y) <= n.radius + 6) return true;
  for (const a of world.arcs) for (const pt of a.points) if (nearPillar(l, pt.x, pt.y, 24)) return true;
  for (const b of world.beams) {
    const len = Math.hypot(b.x1 - b.x0, b.y1 - b.y0);
    const n = Math.max(1, Math.ceil(len / 20));
    for (let i = 0; i <= n; i++) if (nearPillar(l, b.x0 + ((b.x1 - b.x0) * i) / n, b.y0 + ((b.y1 - b.y0) * i) / n, b.width * 0.5 + 8)) return true;
  }
  return false;
}

function updateHall(world: World, l: Living, dt: number): void {
  if (l.spent) return;
  if (!l.working) {
    if (spellsOnPillar(world, l)) startRoof(world, l);
    return;
  }
  const cfg = LANDMARKS.hall;
  l.t += dt;
  // Dust sifts down over the marked floor.
  const b = solidBounds(l.zone[0]);
  l.spark -= dt;
  if (l.spark <= 0) {
    l.spark = 0.05;
    dust(world, l, b.x0 + l.rng() * (b.x1 - b.x0), b.y0 + l.rng() * (b.y1 - b.y0), '#cdbd9a', 1, 60);
  }
  if (l.t < cfg.rumble) return;
  l.working = false;
  l.spent = true;
  const floor = l.zone[0];
  let hit = 0;
  for (const e of world.enemies) {
    if (!alive(e) || solidDistance(floor, e.x, e.y) > 0) continue;
    damageEnemy(world, e, blowFor(world, e, cfg.damage, cfg.share), 'hazard', '#cdbd9a', 0, 0);
    hit++;
  }
  const s = world.snake;
  if (solidDistance(floor, s.x, s.y) <= 0) hurtPlayer(world, cfg.selfDamage, { kind: 'wall', attack: 'rubble' });
  for (let i = 0; i < 30; i++) dust(world, l, b.x0 + l.rng() * (b.x1 - b.x0), b.y0 + l.rng() * (b.y1 - b.y0), '#cdbd9a', 2, 220);
  if (l.prop) {
    const c = centreOf(l.prop);
    dust(world, l, c.x, c.y, '#e8dcc0', 16, 300);
  }
  floater(world, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, hit > 1 ? `The roof falls ×${hit}` : 'The roof falls', '#e8dcc0', { size: 22, life: 1.3 });
  addShake(world, 0.7);
  hitStop(world, 0.08);
  world.sfx('smashBig');
}

// ---------------------------------------------------------------- Spore Grotto

/** True while the Spore Grotto has the serpent attuned: vents spare it, and burst harder on foes. */
export function sporeAttuned(world: World): boolean {
  const l = livingOf(world, 'grotto');
  return !!l && l.until > world.time;
}

function updateGrotto(world: World, l: Living): void {
  const s = world.snake;
  l.inside = dist(s.x, s.y, l.x, l.y) <= l.r;
  const cfg = LANDMARKS.grotto;
  if (l.inside && world.time >= l.readyAt) {
    l.until = world.time + cfg.duration;
    l.readyAt = world.time + cfg.recharge;
    awaken(world, l, 'Spore attunement', `The vents spare you and hit foes ${cfg.damage}× for ${cfg.duration}s`);
    dust(world, l, s.x, s.y, LIVING_INFO.grotto.color, 24, 220);
    world.sfx('spores');
  }
  if (l.until <= world.time) return;
  // A vent with a foe over it bursts now, once its last burst is a little behind; it runs on the usual clocks otherwise.
  const look = world.map.def.vent;
  const cfgV = HAZARDS[look];
  const cam = world.camera;
  const reach = cfgV.activeViews * Math.max(cam.viewW, cam.viewH) * 0.5;
  world.vents.forEach((v, i) => {
    if (v.next <= world.time || world.time - (l.vented[i] ?? -Infinity) < cfg.ventGap || !inView(cam, v.x, v.y, reach)) return;
    if (world.blasts.some((b) => b.x === v.x && b.y === v.y)) return;
    if (!world.enemies.some((e) => alive(e) && e.kind !== 'boss' && dist(e.x, e.y, v.x, v.y) <= cfgV.radius + e.r)) return;
    l.vented[i] = world.time;
    v.next = world.time;
  });
}

// ---------------------------------------------------------------- Luminous Pool

function updatePool(world: World, l: Living): void {
  const s = world.snake;
  l.inside = onZone(l, s.x, s.y);
  const u = world.ult;
  if (l.spent || !l.inside || u.cooldown <= 0) return;
  l.spent = true;
  // Left a hair over zero so the ultimate's own step announces it ready.
  u.cooldown = Math.max(0.001, u.cooldown - u.total * LANDMARKS.pool.share);
  awaken(world, l, 'The moonwell stirs', `Your ultimate recharges ${Math.round(LANDMARKS.pool.share * 100)}%`);
  dust(world, l, s.x, s.y, LIVING_INFO.pool.color, 26, 240);
  world.sfx('buff');
}

// ---------------------------------------------------------------- Bell Court

/**
 * The serpent's body closed in a loop (Constrict); `inside` says whether a point is within it.
 * A loop round the bell's centre rings it, when it has recharged.
 */
export function loopClosed(world: World, inside: (x: number, y: number) => boolean): void {
  const l = livingOf(world, 'bellcourt');
  if (!l || world.time < l.readyAt || !inside(l.x, l.y)) return;
  const cfg = LANDMARKS.bell;
  l.readyAt = world.time + cfg.recharge;
  let n = 0;
  for (const e of world.enemies) {
    if (!alive(e) || !inView(world.camera, e.x, e.y, 40)) continue;
    n++;
    if (e.kind === 'boss') l.slowed.push({ id: e.id, until: world.time + cfg.slowTime });
    else e.stunned = Math.max(e.stunned, cfg.stun);
    dust(world, l, e.x, e.y, '#dff4ff', 4, 120);
  }
  awaken(world, l, 'The bell tolls', n > 0 ? `${n} foes in view are struck still` : 'Foes in view would be struck still');
  world.ultRings.push({ x: l.x, y: l.y, t: 0, life: 0.9, r: Math.max(world.camera.viewW, world.camera.viewH) * 0.55, color: LIVING_INFO.bellcourt.color });
  dust(world, l, l.x, l.y, '#dff4ff', 24, 260);
  addShake(world, 0.45);
  world.sfx('bossWarn');
}

/** A boss rung by the bell moves slower for a moment; 1 for everyone else. */
export function bellSlow(world: World, e: Enemy): number {
  if (e.kind !== 'boss') return 1;
  const l = livingOf(world, 'bellcourt');
  return l && l.slowed.some((s) => s.id === e.id && s.until > world.time) ? LANDMARKS.bell.bossSlow : 1;
}

// ---------------------------------------------------------------- Frozen Lake

/** Whether (x, y) is on the Frozen Lake's own ice. */
export function onLakeIce(world: World, x: number, y: number): boolean {
  const l = livingOf(world, 'lake');
  return !!l && onZone(l, x, y);
}

/** A sigil was just cast: with the head on the lake's ice, and the lake frozen, cracks begin to spread. */
export function afterCast(world: World): void {
  const l = livingOf(world, 'lake');
  const s = world.snake;
  if (!l || l.working || world.time < l.readyAt || !onZone(l, s.x, s.y)) return;
  l.working = true;
  l.t = 0;
  l.at = { x: s.x, y: s.y };
  awaken(world, l, 'The ice cracks!', 'Foes on the lake will be shattered');
  world.sfx('icicle');
  addShake(world, 0.2);
}

function updateLake(world: World, l: Living, dt: number): void {
  if (!l.working) return;
  const cfg = LANDMARKS.lake;
  l.t += dt;
  l.spark -= dt;
  if (l.spark <= 0) {
    l.spark = 0.07;
    const a = l.rng() * TAU;
    const d = (l.t / cfg.crack) * 420 * l.rng();
    dust(world, l, l.at.x + Math.cos(a) * d, l.at.y + Math.sin(a) * d, '#dff4ff', 1, 60);
  }
  if (l.t < cfg.crack) return;
  l.working = false;
  l.readyAt = world.time + cfg.recharge;
  let hit = 0;
  l.shatterAt = world.time;
  l.hits = [];
  for (const e of world.enemies) {
    if (!alive(e) || e.kind === 'boss' || !onZone(l, e.x, e.y)) continue;
    l.hits.push({ x: e.x, y: e.y });
    damageEnemy(world, e, blowFor(world, e, cfg.damage, cfg.share), 'hazard', '#dff4ff', 0, 0);
    if (!e.dead) {
      e.frozen = Math.max(e.frozen, cfg.freeze);
      e.frozenBy = -3;
    }
    hit++;
  }
  const c = l.zone.map((z) => centreOf(z));
  const c0 = c[0];
  for (const p of c) dust(world, l, p.x, p.y, '#dff4ff', 14, 260);
  floater(world, c0.x, c0.y - 80, hit > 1 ? `The lake shatters ×${hit}` : 'The lake shatters', '#e8f8ff', { size: 22, life: 1.3 });
  addShake(world, 0.6);
  hitStop(world, 0.06);
  world.sfx('smashBig');
  world.sfx('frost');
}

// ---------------------------------------------------------------- Forge

/** What a forge offers: each known spell, and what tempering it does. */
function forgeOffer(world: World): SiteOffer {
  const bonus = Math.round(LANDMARKS.forge.bonus * 100);
  return {
    siteId: 0,
    kind: 'forge',
    title: 'The Forge',
    sub: 'Temper a spell for the rest of the run — or leave it be',
    shards: 0,
    choices: world.known.map((id) => {
      const n = world.tempered[id] ?? 0;
      return {
        id,
        name: SPELLS[id as SpellId].name,
        description: `+${bonus}% damage for the rest of the run${n > 0 ? ` (tempered ${n}× already: now +${bonus * n}%)` : ''}`,
        cost: 0,
        affordable: true,
      };
    }),
  };
}

/** Gliding close past the anvil (never touching it) opens the choice, once on each pass, until a spell is tempered this visit. */
function updateForge(world: World, l: Living): SiteOffer | null {
  const s = world.snake;
  const near = !!l.prop && solidDistance(l.prop, s.x, s.y) <= LANDMARKS.forge.reach;
  const entered = near && !l.inside;
  l.inside = near;
  if (!entered || l.spent || world.known.length === 0) return null;
  return forgeOffer(world);
}

/** Tempers a known spell at the forge: +20% damage for the rest of the run (stacking). False if it can't be. */
export function temperSpell(world: World, spell: string): boolean {
  const l = livingOf(world, 'forge');
  if (!l || l.spent || !world.known.includes(spell as SpellId)) return false;
  l.spent = true;
  world.tempered[spell] = (world.tempered[spell] ?? 0) + 1;
  const name = SPELLS[spell as SpellId].name;
  awaken(world, l, 'Tempered at the forge', `${name} does +${Math.round(LANDMARKS.forge.bonus * 100 * world.tempered[spell])}% damage`);
  dust(world, l, l.prop ? centreOf(l.prop).x : l.x, l.prop ? centreOf(l.prop).y : l.y, '#ffd45e', 26, 300);
  world.sfx('evolve');
  return true;
}

/** The damage a spell has gained from tempering, as a multiplier. */
export function temperMult(world: World, source: string): number {
  const n = world.tempered[source];
  return n ? 1 + LANDMARKS.forge.bonus * n : 1;
}

// ---------------------------------------------------------------- Obsidian Spires

/**
 * Whether a sigil drawn now casts at Perfect power: the head is among the spires. The first
 * such cast of a visit counts in the recap. (It isn't counted as a Perfect cast, so the feats stay honest.)
 */
export function focusCast(world: World): boolean {
  const l = livingOf(world, 'spires');
  if (!l || !l.inside) return false;
  if (!l.woke) {
    l.woke = true;
    awaken(world, l, 'The glass focuses you', 'Sigils cast Perfect, though not counted as Perfect in your recap');
  }
  return true;
}

/** Seconds of Spore Grotto attunement left (for the HUD). */
export function sporeLeft(world: World): number {
  const l = livingOf(world, 'grotto');
  return l ? Math.max(0, l.until - world.time) : 0;
}

/** Whether the head is among the spires right now (for the tell and the hint). */
export function amongSpires(world: World): boolean {
  const l = livingOf(world, 'spires');
  return !!l && l.inside;
}
