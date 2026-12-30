import { afflict } from './afflictions';
import { damageBreakable, eachBreakableNear } from './breakables';
import { ASPECTS, DUOS, EVOLUTIONS, SPELLS } from './config';
import { damageEnemy, enemyDistance, enemyHitTest } from './combat';
import { addShake, burst } from './effects';
import { strikeStone } from './landmarks';
import { clamp, dist, TAU, type Vec } from './math';
import { COLORS } from './palette';
import { lobPoint } from './sporeburst';
import { clearanceAt, pushOut } from './terrain';
import type { Enemy, Fireball, World } from './world';

/**
 * Fireball (the square): a ball of fire flies to the target, or the first foe in its way, and
 * explodes, setting the foes it catches alight (afflictions.ts). It leaves burning ground that
 * burns foes only: this fire is the serpent's own, so it never touches the serpent, and it has
 * its own list rather than the stinging ground foes leave.
 *
 * Meteor (its evolution) falls from above, its blast marked on the ground first, in a wider,
 * harder blast that leaves a pool of fire. Cluster scatters embers; Ignite makes burning foes
 * take more from everything (combat.ts); Brimstone (with Lightning) leaves fire where it strikes.
 */

/** Most patches of burning ground at once. */
const MAX_FLAMES = 220;

const alive = (e: Enemy) => !e.dead && !e.hidden && e.pile <= 0;

/** Burn a second for a fire's foes: the base rate with spell damage, Kindling and the wizard's fire strength. */
function burnDps(world: World, base: number, power = 1): number {
  const st = world.stats;
  return base * st.damageMult * st.fireDamageMult * st.afflictionMult * power;
}

/** Leaves burning ground that burns foes (never the serpent) for `life` seconds. */
export function addFlame(world: World, x: number, y: number, r: number, life: number, dps: number, source: 'fireball' | 'ultimate' = 'fireball'): void {
  if (world.flames.length >= MAX_FLAMES) world.flames.shift();
  world.flames.push({ x, y, r, t: 0, life, dps, tick: 0, source });
}

/** Casts Fireball: a ball flies to the target (or ahead of the head), or as a Meteor falls onto it. */
export function castFireball(world: World, target: Vec | null, power: number): void {
  const s = world.snake;
  const cfg = SPELLS.fireball;
  const at = lobPoint(world, target, cfg.placeAhead, cfg.maxRange);
  const meteor = !!world.evolved.fireball;
  const d = dist(s.x, s.y, at.x, at.y);
  world.fireballs.push({
    x0: s.x,
    y0: s.y,
    x1: at.x,
    y1: at.y,
    t: 0,
    duration: meteor ? EVOLUTIONS.fireball.fall : Math.max(0.12, d / cfg.speed),
    power,
    meteor,
    ember: false,
  });
  const a = Math.atan2(at.y - s.y, at.x - s.x);
  burst(world, s.x + Math.cos(a) * 20, s.y + Math.sin(a) * 20, COLORS.fireball, 8, 220, { dir: a, spread: 0.8, size: 2.5, life: 0.3 });
  world.sfx('flame');
}

/** Where a fireball is now (a Meteor's ground mark stays put; `height` is how far above it the meteor still is). */
export function fireballAt(f: Fireball): { x: number; y: number; height: number } {
  const k = clamp(f.t / f.duration, 0, 1);
  if (f.meteor) return { x: f.x1, y: f.y1, height: (1 - k) * 420 };
  return { x: f.x0 + (f.x1 - f.x0) * k, y: f.y0 + (f.y1 - f.y0) * k, height: Math.sin(k * Math.PI) * (f.ember ? 8 : 18) };
}

/** The blast: foes in it are hit and set alight, breakables break, and ground is left burning. */
function explode(world: World, f: Fireball, x: number, y: number): void {
  const cfg = SPELLS.fireball;
  const st = world.stats;
  const evo = EVOLUTIONS.fireball;
  const cluster = ASPECTS.cluster;
  let radius = st.fireRadius * (1 + (f.power - 1) * 0.5);
  let damage = cfg.damage * st.damageMult * st.fireDamageMult * f.power;
  if (f.meteor) {
    radius *= evo.radius;
    damage *= evo.damage;
  }
  const scale = radius / cfg.radius;
  if (f.ember) {
    radius = cluster.radius;
    damage = cfg.damage * st.damageMult * st.fireDamageMult * f.power * cluster.damage;
  }
  const burnRate = burnDps(world, cfg.burnDps, f.power);
  for (const e of world.enemies) {
    if (!alive(e) || enemyDistance(e, x, y) > radius) continue;
    const d = dist(x, y, e.x, e.y) || 1;
    damageEnemy(world, e, damage, 'fireball', COLORS.fireball, ((e.x - x) / d) * cfg.knockback, ((e.y - y) / d) * cfg.knockback);
    if (!e.dead) {
      afflict(world, e, 'burning', burnRate, cfg.burnTime, 'fireball');
      if (e.kind !== 'boss' && !f.ember) e.stunned = Math.max(e.stunned, cfg.stagger);
    }
  }
  eachBreakableNear(world, x, y, radius, (b) => damageBreakable(world, b, damage));
  strikeStone(world, x, y, radius);
  if (!f.ember) {
    addFlame(world, x, y, cfg.groundRadius * scale * (f.meteor ? evo.pool : 1), cfg.groundLife + (f.meteor ? evo.poolLife : 0), burnDps(world, cfg.groundDps, f.power));
  }
  const big = !f.ember;
  burst(world, x, y, COLORS.fireball, big ? 26 : 10, big ? 320 : 200, { size: 3.5, life: 0.5 });
  burst(world, x, y, COLORS.fireCore, big ? 8 : 3, 120, { kind: 'glow', size: big ? 11 : 6, life: 0.35 });
  if (big) {
    addShake(world, f.meteor ? 0.22 : 0.14);
    world.sfx('erupt');
  }
  // Cluster: the blast throws embers outward that burst again.
  if (world.aspects.fireball === 'cluster' && !f.ember) {
    const off = world.rng() * TAU;
    for (let i = 0; i < cluster.embers; i++) {
      const a = off + (i / cluster.embers) * TAU;
      const to = { x: x + Math.cos(a) * cluster.reach, y: y + Math.sin(a) * cluster.reach };
      const b = world.map.bounds;
      to.x = clamp(to.x, b.minX + 10, b.maxX - 10);
      to.y = clamp(to.y, b.minY + 10, b.maxY - 10);
      if (clearanceAt(world.map.index, to.x, to.y) < 0) pushOut(world.map.index, to, 1);
      world.fireballs.push({ x0: x, y0: y, x1: to.x, y1: to.y, t: 0, duration: 0.24, power: f.power, meteor: false, ember: true });
    }
  }
}

/** Per step: fireballs fly (and burst on a foe or wall in their way) or fall, and burning ground burns foes standing in it. */
export function updateFireball(world: World, dt: number): void {
  const cfg = SPELLS.fireball;
  for (let i = world.fireballs.length - 1; i >= 0; i--) {
    const f = world.fireballs[i];
    f.t += dt;
    let landed = f.t >= f.duration;
    let at = fireballAt(f);
    if (!landed && !f.meteor && !f.ember) {
      // A flying fireball bursts on the first foe or wall it meets.
      if (clearanceAt(world.map.index, at.x, at.y) < 6 || world.enemies.some((e) => alive(e) && enemyHitTest(e, at.x, at.y, 12))) landed = true;
    } else if (landed) at = { x: f.x1, y: f.y1, height: 0 };
    if (!landed) {
      if (world.rng() < dt * 40) burst(world, at.x, at.y - at.height, COLORS.fireball, 1, 40, { kind: 'glow', size: 3, life: 0.3 });
      continue;
    }
    world.fireballs.splice(i, 1);
    explode(world, f, at.x, at.y);
  }

  for (let i = world.flames.length - 1; i >= 0; i--) {
    const g = world.flames[i];
    g.t += dt;
    g.tick -= dt;
    if (g.tick <= 0) {
      g.tick += cfg.groundTick;
      // Foes standing in it burn a moment longer each tick; it never reaches the serpent.
      for (const e of world.enemies) {
        if (alive(e) && enemyDistance(e, g.x, g.y) <= g.r) afflict(world, e, 'burning', g.dps, cfg.groundTick * 2.4, g.source);
      }
    }
    if (world.rng() < dt * 8) {
      const a = world.rng() * TAU;
      const d = Math.sqrt(world.rng()) * g.r;
      burst(world, g.x + Math.cos(a) * d, g.y + Math.sin(a) * d, world.rng() < 0.4 ? COLORS.fireCore : COLORS.fireball, 1, 30, { kind: 'glow', size: 3, life: 0.5, drag: 1 });
    }
    if (g.t >= g.life) world.flames.splice(i, 1);
  }
}

/** Brimstone: a foe lightning struck is set alight and leaves burning ground. */
export function brimstone(world: World, e: Enemy): void {
  if (e.dead) return;
  const cfg = SPELLS.fireball;
  afflict(world, e, 'burning', burnDps(world, cfg.burnDps), cfg.burnTime, 'fireball');
  const scale = world.stats.fireRadius / cfg.radius;
  addFlame(world, e.x, e.y, cfg.groundRadius * scale * DUOS.brimstone.radius, cfg.groundLife * DUOS.brimstone.life, burnDps(world, cfg.groundDps));
}
