import { afflict } from './afflictions';
import { damageEnemy, enemyHitTest } from './combat';
import { MUTATIONS, SNAKE, SPELLS } from './config';
import { burst } from './effects';
import { dist2 } from './math';
import { COLORS } from './palette';
import { spawnBolt } from './spells';
import type { Enemy, EnemyShot, World } from './world';

/**
 * Serpent mutations (M1): level-up cards that give the body a job.
 *  - Barbed Scales: foes touching a body segment (not the head, which already bites) are cut and shoved off.
 *  - Venom Trail: the tail drops poison puddles; foes crossing one are poisoned. They never hurt the serpent.
 *  - Mirror Scales: a foe's shot that strikes a body segment (not the head) flies back at its shooter.
 * Ranks live in `world.mutations`. Barbs and venom run from `updateMutations`; the mirror is checked
 * by `updateShots` through `mirrorShot`.
 */

/** Colour of the venom pools and the poison they give, and of the mirror's glints and reflected bolts. */
export const MUTATION_COLORS = { barbs: '#d8c8a0', venom: '#9be04a', mirror: '#bfe8ff' } as const;

/** A foe that can be hurt: not dead, not under the floor and not a pile of bones. */
const alive = (e: Enemy) => !e.dead && !e.hidden && e.pile <= 0;

/** How far the body reaches from the head, for the cheap early-outs. */
function bodyReach(world: World): number {
  return world.snake.segments.length * SNAKE.segmentSpacing + SNAKE.segmentRadiusMax;
}

/** Per step: the venom puddles age and poison what stands in them, the tail drops new ones, and barbs cut what touches the body. */
export function updateMutations(world: World, dt: number): void {
  const ranks = world.mutations;
  for (let i = world.puddles.length - 1; i >= 0; i--) {
    const p = world.puddles[i];
    p.t += dt;
    if (p.t >= p.life) world.puddles.splice(i, 1);
  }
  if (ranks.venom > 0) dropPuddles(world, ranks.venom);
  else world.puddleFrom = null;
  if (world.puddles.length > 0) poisonFoes(world);
  if (ranks.barbs > 0) barbFoes(world, ranks.barbs);
}

/** The tail drops a puddle each `spacing` units it travels. A jump (a teleport or a new map) restarts the line instead of drawing it. */
function dropPuddles(world: World, rank: number): void {
  const cfg = MUTATIONS.venom;
  const s = world.snake;
  const tail = s.segments.length > 0 ? s.segments[s.segments.length - 1] : s;
  const from = world.puddleFrom;
  const d2 = from ? dist2(from.x, from.y, tail.x, tail.y) : Infinity;
  if (d2 > (cfg.spacing * 4) ** 2) {
    world.puddleFrom = { x: tail.x, y: tail.y };
    return;
  }
  if (d2 < cfg.spacing * cfg.spacing) return;
  world.puddleFrom = { x: tail.x, y: tail.y };
  if (world.puddles.length >= cfg.max) world.puddles.shift();
  world.puddles.push({ x: tail.x, y: tail.y, r: cfg.radius, t: 0, life: cfg.life[rank - 1], dps: cfg.dps[rank - 1] });
}

/** Foes standing in a puddle are poisoned (bosses too: it's the serpent's own magic). */
function poisonFoes(world: World): void {
  const cfg = MUTATIONS.venom;
  for (const e of world.enemies) {
    if (!alive(e)) continue;
    for (const p of world.puddles) {
      if (!enemyHitTest(e, p.x, p.y, p.r)) continue;
      afflict(world, e, 'poison', p.dps, cfg.poisonTime, 'venom');
      break;
    }
  }
}

/** Foes touching a body segment (not the head) take a cut and a shove, at most once each `interval` seconds. */
function barbFoes(world: World, rank: number): void {
  const cfg = MUTATIONS.barbs;
  const s = world.snake;
  const segs = s.segments;
  if (segs.length === 0) return;
  const reach = bodyReach(world) + cfg.reach;
  const damage = cfg.damage[rank - 1] * world.stats.damageMult;
  for (const e of world.enemies) {
    if (!alive(e) || e.barbedUntil > world.time) continue;
    // Far from the whole body (a long foe counts its own length too): no need to look at each segment.
    const near = reach + e.r + e.segments.length * e.segRadius * 2;
    if (dist2(e.x, e.y, s.x, s.y) > near * near) continue;
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      if (!enemyHitTest(e, seg.x, seg.y, s.segmentRadius(i) + cfg.reach)) continue;
      const d = Math.sqrt(dist2(e.x, e.y, seg.x, seg.y)) || 1;
      e.barbedUntil = world.time + cfg.interval;
      damageEnemy(world, e, damage, 'barbs', MUTATION_COLORS.barbs, ((e.x - seg.x) / d) * cfg.shove, ((e.y - seg.y) / d) * cfg.shove, seg.x + ((e.x - seg.x) / d) * 8, seg.y + ((e.y - seg.y) / d) * 8, true);
      break;
    }
  }
}

/** True while the mirror scales are glinting, ready to catch a shot. */
export function mirrorReady(world: World): boolean {
  return world.mutations.mirror > 0 && world.time >= world.mirrorReadyAt;
}

/**
 * Mirror Scales: if `p` strikes a body segment (not the head) while the scales are ready, it flies
 * back at its shooter as a bolt credited to 'mirror' and the scales go on cooldown. Returns true
 * when the shot was caught (the caller removes it).
 */
export function mirrorShot(world: World, p: EnemyShot): boolean {
  if (!mirrorReady(world)) return false;
  const cfg = MUTATIONS.mirror;
  const s = world.snake;
  const segs = s.segments;
  // Far from the body altogether: the usual case, and cheap.
  const near = bodyReach(world) + p.r + cfg.reach;
  if (dist2(p.x, p.y, s.x, s.y) > near * near) return false;
  for (let i = 0; i < segs.length; i++) {
    const rr = s.segmentRadius(i) + p.r * 0.75 + cfg.reach;
    if (dist2(p.x, p.y, segs[i].x, segs[i].y) >= rr * rr) continue;
    const rank = world.mutations.mirror;
    const shooter = p.shooter !== undefined ? world.enemies.find((e) => e.id === p.shooter && alive(e)) : undefined;
    // At the shooter if it's still there; otherwise (or if it can't be told) straight back where it came from.
    const angle = shooter ? Math.atan2(shooter.y - p.y, shooter.x - p.x) : Math.atan2(-p.vy, -p.vx);
    spawnBolt(world, p.x, p.y, angle, SPELLS.bolt.damage * world.stats.damageMult * cfg.damage[rank - 1], 0, SPELLS.bolt.radius, { mirror: true });
    world.mirrorReadyAt = world.time + cfg.cooldown[rank - 1];
    burst(world, p.x, p.y, MUTATION_COLORS.mirror, 10, 200, { kind: 'glow', size: 4, life: 0.3 });
    burst(world, p.x, p.y, COLORS.bolt, 5, 140, { size: 2.5, life: 0.25 });
    world.sfx('ward');
    return true;
  }
  return false;
}
