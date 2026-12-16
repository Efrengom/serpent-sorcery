import { AFFLICTIONS } from './config';
import { damageEnemy } from './combat';
import type { DamageSource } from './recap';
import type { Enemy, World } from './world';

/**
 * Afflictions: damage over time the serpent's own magic leaves on foes. Poison (Venom Trail,
 * Sporeburst, Pandemic) and burning (Fireball, Wildfire). A foe carries at most one of each.
 * Afflicting it again refreshes the time left and keeps the stronger rate; a source that allows
 * stacking (`maxStacks` above 1) adds a stack instead, each stack dealing the rate again.
 *
 * Ticks are quiet (no hit sound, a small tinted number), so a crowd of poisoned foes doesn't
 * drown out the fight. The damage goes through `damageEnemy` as usual, so shields, Overload,
 * Hunter's Mark and Empower all apply, and the recap credits `source`.
 */

export type AfflictionKind = 'poison' | 'burning';
export const AFFLICTION_KINDS: AfflictionKind[] = ['poison', 'burning'];

export interface Affliction {
  /** Damage a second for each stack, already scaled by whoever applied it (spell damage and so on). */
  dps: number;
  /** Game time it wears off. */
  until: number;
  /** Seconds to the next tick. */
  tick: number;
  stacks: number;
  /** Who is credited in the recap. */
  source: DamageSource;
}

export interface AfflictOptions {
  /** Stacks it may build to when the same source afflicts again (1: refresh only). */
  maxStacks?: number;
}

/** Poisons or burns a foe for `duration` seconds at `dps` (see the module comment for refreshing and stacking). */
export function afflict(world: World, e: Enemy, kind: AfflictionKind, dps: number, duration: number, source: DamageSource, opts: AfflictOptions = {}): void {
  if (e.dead || e.hidden || e.pile > 0 || dps <= 0 || duration <= 0) return;
  const until = world.time + duration;
  const cur = e[kind];
  if (!cur || cur.until <= world.time) {
    e[kind] = { dps, until, tick: AFFLICTIONS.tick, stacks: 1, source };
    // Cinderscale's perk: a foe newly set alight is staggered a moment (bosses shrug it off; not again for a while).
    if (kind === 'burning' && world.stats.burnStagger > 0 && e.kind !== 'boss' && e.staggerReady <= world.time) {
      e.stunned = Math.max(e.stunned, world.stats.burnStagger);
      e.staggerReady = world.time + AFFLICTIONS.staggerCooldown;
    }
    return;
  }
  const maxStacks = opts.maxStacks ?? 1;
  if (maxStacks > 1 && cur.source === source) {
    cur.stacks = Math.min(maxStacks, cur.stacks + 1);
    cur.dps = Math.max(cur.dps, dps);
  } else if (dps >= cur.dps * cur.stacks) {
    // A stronger single affliction takes over (and its source the credit).
    cur.dps = dps;
    cur.stacks = 1;
    cur.source = source;
  }
  cur.until = Math.max(cur.until, until);
}

/** Slows a foe to `scale` of its speed for `seconds` (the stronger slow and the longer time win; bosses take a share of it). */
export function slowFoe(world: World, e: Enemy, scale: number, seconds: number): void {
  const active = e.slowUntil > world.time;
  e.slowScale = active ? Math.min(e.slowScale, scale) : scale;
  e.slowUntil = Math.max(e.slowUntil, world.time + seconds);
}

/** True while the foe is poisoned (or burning). */
export function isAfflicted(world: World, e: Enemy, kind: AfflictionKind): boolean {
  const a = e[kind];
  return a !== null && a.until > world.time;
}

/** Per foe and step (from updateEnemies): ticks each affliction and drops the ones that wore off. */
export function updateAfflictions(world: World, e: Enemy, dt: number): void {
  for (const kind of AFFLICTION_KINDS) {
    const a = e[kind];
    if (!a) continue;
    if (e.dead) return;
    a.tick -= dt;
    if (a.tick <= 0) {
      a.tick += AFFLICTIONS.tick;
      // Under the floor nothing reaches it, but the clock keeps running.
      if (!e.hidden) damageEnemy(world, e, a.dps * a.stacks * AFFLICTIONS.tick, a.source, AFFLICTIONS.color[kind], 0, 0, e.x, e.y, true);
    }
    if (world.time >= a.until) e[kind] = null;
  }
}
