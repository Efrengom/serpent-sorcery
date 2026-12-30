import { afflict, slowFoe } from './afflictions';
import { ASPECTS, EVOLUTIONS, SNAKE, SPELLS } from './config';
import { damageEnemy, enemyDistance } from './combat';
import { addShake, burst } from './effects';
import { strikeStone } from './landmarks';
import { clamp, dist, TAU, type Vec } from './math';
import { COLORS } from './palette';
import { clearanceAt, pushOut } from './terrain';
import { ULTIMATES } from './ultimate-info';
import type { Enemy, SporeCloud, World } from './world';

/**
 * Sporeburst (the spiral): the serpent lobs a pod that bursts into a cloud of spores. Foes inside
 * the cloud are poisoned, and the poison lingers a while after they leave. A foe that dies
 * poisoned bursts and passes the poison on to the foes near it.
 *
 * Blightbloom (its evolution) makes clouds drift toward foes and sprout a new cloud wherever a
 * foe dies in one. Creeping makes clouds drift too; Virulent lets the poison stack. Miasma (with
 * Nova) releases a cloud round the serpent with each Nova. The poison itself is afflictions.ts.
 */

/** Most clouds alive at once, whatever made them. */
const MAX_CLOUDS = 14;

/** Where a lobbed spell lands: at the target, or ahead of the head when none is aimed, no farther than `maxRange` and on open floor. */
export function lobPoint(world: World, target: Vec | null, ahead: number, maxRange: number): Vec {
  const s = world.snake;
  const aimed = target !== null && dist(s.x, s.y, target.x, target.y) >= SNAKE.aimMinDistance;
  const tx = aimed ? target.x : s.x + Math.cos(s.heading) * ahead;
  const ty = aimed ? target.y : s.y + Math.sin(s.heading) * ahead;
  const d = dist(s.x, s.y, tx, ty);
  const k = d > maxRange ? maxRange / d : 1;
  const b = world.map.bounds;
  const at = { x: clamp(s.x + (tx - s.x) * k, b.minX + 20, b.maxX - 20), y: clamp(s.y + (ty - s.y) * k, b.minY + 20, b.maxY - 20) };
  // It may spill over a pillar, but its centre lands on open floor.
  if (clearanceAt(world.map.index, at.x, at.y) < 0) pushOut(world.map.index, at, 1);
  return at;
}

/** Poison a second for a cloud's foes: the spell's rate with spell damage, Virulence and the wizard's poison strength. */
function cloudDps(world: World, power: number): number {
  const st = world.stats;
  return SPELLS.sporeburst.poisonDps * st.damageMult * st.sporeDamageMult * st.afflictionMult * power;
}

/** Casts Sporeburst: a pod arcs out to the target (or ahead of the head) and bursts on landing. */
export function castSporeburst(world: World, target: Vec | null, power: number): void {
  const s = world.snake;
  const cfg = SPELLS.sporeburst;
  const at = lobPoint(world, target, cfg.placeAhead, cfg.podMaxRange);
  const d = dist(s.x, s.y, at.x, at.y);
  world.sporePods.push({ x0: s.x, y0: s.y, x1: at.x, y1: at.y, t: 0, duration: Math.max(0.18, d / cfg.podSpeed), power });
  const a = Math.atan2(at.y - s.y, at.x - s.x);
  burst(world, s.x + Math.cos(a) * 20, s.y + Math.sin(a) * 20, COLORS.sporeburst, 8, 200, { dir: a, spread: 0.8, size: 2.5, life: 0.3 });
  world.sfx('spores');
}

/**
 * Lays a cloud of spores at (x, y). `radiusScale` sizes it against a full Sporeburst's; sprouted
 * clouds come from `sprout` instead, which names a parent to follow.
 */
export function placeCloud(world: World, x: number, y: number, power: number, radiusScale = 1, sprout: SporeCloud | null = null): void {
  const cfg = SPELLS.sporeburst;
  const radius = sprout ? sprout.radius * EVOLUTIONS.sporeburst.sproutRadius : world.stats.sporeRadius * (1 + (power - 1) * 0.5) * radiusScale;
  const cloud: SporeCloud = {
    x,
    y,
    radius,
    t: 0,
    duration: sprout ? sprout.duration * EVOLUTIONS.sporeburst.sproutDuration : cfg.duration,
    tick: 0,
    dps: sprout ? sprout.dps : cloudDps(world, power),
    gen: sprout ? sprout.gen + 1 : 0,
    seed: world.rng() * 1000,
  };
  if (world.sporeClouds.length >= MAX_CLOUDS) world.sporeClouds.shift();
  world.sporeClouds.push(cloud);
  for (let i = 0; i < 24; i++) {
    const a = world.rng() * TAU;
    const d = Math.sqrt(world.rng()) * radius;
    burst(world, x + Math.cos(a) * d, y + Math.sin(a) * d, i % 3 === 0 ? COLORS.sporeCore : COLORS.sporeburst, 1, 70, { kind: 'glow', size: 4, life: 0.7 });
  }
}

/** How fast clouds creep toward foes this run: Creeping or Blightbloom (the faster of the two). */
function driftSpeed(world: World): number {
  return Math.max(world.aspects.sporeburst === 'creeping' ? ASPECTS.creeping.drift : 0, world.evolved.sporeburst ? EVOLUTIONS.sporeburst.drift : 0);
}

const alive = (e: Enemy) => !e.dead && !e.hidden && e.pile <= 0;

/** A pod lands: a small bang, and the cloud. */
function landPod(world: World, x: number, y: number, power: number): void {
  const cfg = SPELLS.sporeburst;
  for (const e of world.enemies) {
    if (!alive(e) || enemyDistance(e, x, y) > cfg.podRadius) continue;
    const d = dist(x, y, e.x, e.y) || 1;
    damageEnemy(world, e, cfg.podDamage * world.stats.damageMult * power, 'sporeburst', COLORS.sporeburst, ((e.x - x) / d) * 120, ((e.y - y) / d) * 120);
  }
  strikeStone(world, x, y, cfg.podRadius);
  placeCloud(world, x, y, power);
  burst(world, x, y, COLORS.sporeburst, 16, 240, { size: 3, life: 0.45 });
  burst(world, x, y, COLORS.sporeCore, 5, 100, { kind: 'glow', size: 9, life: 0.35 });
  addShake(world, 0.1);
  world.sfx('spores');
}

/** Per step: pods fly and land, clouds drift and poison what is in them, and dying foes pass their poison on. */
export function updateSporeburst(world: World, dt: number): void {
  const cfg = SPELLS.sporeburst;
  for (let i = world.sporePods.length - 1; i >= 0; i--) {
    const p = world.sporePods[i];
    p.t += dt;
    if (p.t < p.duration) continue;
    world.sporePods.splice(i, 1);
    landPod(world, p.x1, p.y1, p.power);
  }

  const drift = driftSpeed(world);
  const stacks = world.aspects.sporeburst === 'virulent' ? ASPECTS.virulent.stacks : 1;
  for (let i = world.sporeClouds.length - 1; i >= 0; i--) {
    const c = world.sporeClouds[i];
    c.t += dt;
    if (drift > 0) {
      const near = nearestFoeTo(world, c.x, c.y, 600);
      if (near) {
        const d = dist(c.x, c.y, near.x, near.y);
        if (d > 10) {
          const step = Math.min(drift * dt, d - 10);
          const nx = c.x + ((near.x - c.x) / d) * step;
          const ny = c.y + ((near.y - c.y) / d) * step;
          if (clearanceAt(world.map.index, nx, ny) >= 0) {
            c.x = nx;
            c.y = ny;
          }
        }
      }
    }
    c.tick -= dt;
    if (c.tick <= 0) {
      c.tick += cfg.tick;
      for (const e of world.enemies) {
        if (!alive(e) || enemyDistance(e, c.x, c.y) > c.radius) continue;
        afflict(world, e, 'poison', c.dps, cfg.poisonTime, 'sporeburst', { maxStacks: stacks });
        slowFoe(world, e, cfg.slow, cfg.slowTime);
      }
    }
    // Drifting spores.
    if (world.rng() < dt * 16) {
      const a = world.rng() * TAU;
      const d = Math.sqrt(world.rng()) * c.radius;
      burst(world, c.x + Math.cos(a) * d, c.y + Math.sin(a) * d, world.rng() < 0.3 ? COLORS.sporeCore : COLORS.sporeburst, 1, 24, { kind: 'glow', size: 3, life: 0.9, drag: 1 });
    }
    if (c.t >= c.duration) world.sporeClouds.splice(i, 1);
  }

  // Foes that died poisoned last step pass it on.
  for (const pl of world.plagues.splice(0, 40)) {
    for (const e of world.enemies) {
      if (alive(e) && enemyDistance(e, pl.x, pl.y) <= pl.radius) afflict(world, e, 'poison', pl.dps, pl.time, pl.source);
    }
    burst(world, pl.x, pl.y, COLORS.sporeburst, 12, 200, { kind: 'glow', size: 5, life: 0.45 });
  }
  world.plagues.length = 0;
}

/** The nearest living foe to a point within `range` (not under the floor or in a pile of bones). */
function nearestFoeTo(world: World, x: number, y: number, range: number): Enemy | null {
  let best: Enemy | null = null;
  let bestD = range;
  for (const e of world.enemies) {
    if (!alive(e)) continue;
    const d = dist(x, y, e.x, e.y);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

/**
 * A foe has died: if it was poisoned by Sporeburst (or Pandemic) it bursts, passing its poison on
 * to the foes near it, and with Blightbloom a foe dying in a cloud sprouts a new one.
 */
export function onFoeDeath(world: World, e: Enemy): void {
  const spore = SPELLS.sporeburst;
  const plague = ULTIMATES.pandemic;
  const p = e.poison;
  if (p && p.until > world.time) {
    if (p.source === 'sporeburst') {
      world.plagues.push({ x: e.x, y: e.y, dps: p.dps * spore.spreadShare, radius: spore.spreadRadius, time: spore.spreadTime, source: 'sporeburst' });
    } else if (p.source === 'ultimate' && world.ult.id === 'pandemic') {
      world.plagues.push({ x: e.x, y: e.y, dps: p.dps * plague.spreadShare, radius: plague.spreadRadius, time: plague.spreadTime, source: 'ultimate' });
    }
  }
  if (world.evolved.sporeburst && world.sporeClouds.length < EVOLUTIONS.sporeburst.maxClouds) {
    const parent = [...world.sporeClouds].reverse().find((c) => c.gen < EVOLUTIONS.sporeburst.generations && dist(c.x, c.y, e.x, e.y) <= c.radius);
    if (parent) placeCloud(world, e.x, e.y, 1, 1, parent);
  }
}
