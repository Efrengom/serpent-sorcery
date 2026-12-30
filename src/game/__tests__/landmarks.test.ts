import { describe, expect, it, vi } from 'vitest';
import { PIXEL_ART } from '../config';
import { drawLandmarks, setDrawBounds } from '../pixel/draw';
import { LANDMARKS, SNAKE } from '../config';
import { damageEnemy } from '../combat';
import { updateConstrict } from '../constrict';
import { enterNextMap } from '../descent';
import { updateHazards } from '../hazards';
import {
  afterCast,
  bellSlow,
  focusCast,
  livingOf,
  LIVING_KINDS,
  sporeAttuned,
  sporeLeft,
  triggerDistance,
  strikeStone,
  temperMult,
  temperSpell,
  updateLandmarks,
  type Living,
  type LivingKind,
} from '../landmarks';
import { spawnEnemy } from '../enemies';
import { castFireball, updateFireball } from '../fireball';
import { castSporeburst, updateSporeburst } from '../sporeburst';
import { emptyMetaLevels } from '../progression';
import { solidBounds, solidDistance } from '../terrain';
import { spawnBolt, updateBolts } from '../spells';
import { createWorld, DEFAULT_SETUP, type World } from '../world';

const DT = 1 / 120;
const newWorld = (depth = 1, seed = 11): World => createWorld(emptyMetaLevels(), () => undefined, seed, { ...DEFAULT_SETUP, startDepth: depth });

/** One step of the landmarks' own clock. */
function run(w: World, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    w.time += DT;
    w.invuln = Math.max(0, w.invuln - DT);
    updateLandmarks(w, DT);
  }
}

const living = (w: World, kind: LivingKind): Living => {
  const l = livingOf(w, kind);
  if (!l) throw new Error(`no ${kind} on this map`);
  return l;
};

/** A point inside a landmark's zone shape that nothing solid stands on. */
function inside(l: Living, k = 0): { x: number; y: number } {
  const b = solidBounds(l.zone[k]);
  return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 + (l.zone[k].shape === 'rect' ? 0 : 150) };
}

function foe(w: World, x: number, y: number, kind: 'brute' | 'chaser' | 'boss' = 'brute') {
  const e = spawnEnemy(w, kind, x, y);
  e.elite = null;
  e.shield = 0;
  e.hp = e.maxHp = 100000;
  return e;
}

describe('living landmarks: which come alive', () => {
  it('two on each map, from the map’s own data', () => {
    const want: Record<number, LivingKind[]> = { 1: ['garden', 'hall'], 2: ['grotto', 'pool'], 3: ['bellcourt', 'lake'], 4: ['forge', 'spires'] };
    for (const depth of [1, 2, 3, 4, 5]) {
      const w = newWorld(depth);
      expect(w.living.map((l) => l.kind).sort()).toEqual([...want[((depth - 1) % 4) + 1]].sort());
      for (const l of w.living) expect(LIVING_KINDS).toContain(l.kind);
    }
  });

  it('keeps each area to its own landmark: the lake only its lobes, the grotto its hollow', () => {
    const lake = living(newWorld(3), 'lake');
    expect(lake.zone.length).toBe(4);
    const grotto = living(newWorld(2), 'grotto');
    expect(grotto.r).toBeGreaterThan(300);
    expect(grotto.r).toBeLessThanOrEqual(560);
    const spires = living(newWorld(4), 'spires');
    expect(spires.box!.x1 - spires.box!.x0).toBeGreaterThan(900);
  });

  it('shows a hint once a run, the first time the head comes near', () => {
    const w = newWorld(3);
    const bell = living(w, 'bellcourt');
    w.snake.reset(bell.x, bell.y + 300, 0);
    run(w, 0.1);
    expect(w.floaters.filter((f) => f.text.includes('loop it with your body'))).toHaveLength(1);
    run(w, 0.1);
    expect(w.floaters.filter((f) => f.text.includes('loop it with your body'))).toHaveLength(1);
    // A later visit to another Catacombs doesn't repeat it.
    w.floaters.length = 0;
    for (let i = 0; i < 4; i++) enterNextMap(w);
    const again = living(w, 'bellcourt');
    w.snake.reset(again.x, again.y + 300, 0);
    run(w, 0.1);
    expect(w.floaters.some((f) => f.text.includes('loop it with your body'))).toBe(false);
  });
});

describe('Drowned Garden: a healing spring', () => {
  it('heals 4% of max health a second in the water, up to 30% a visit, then runs dry', () => {
    const w = newWorld(1);
    const g = living(w, 'garden');
    const max = w.stats.maxHp;
    w.hp = max * 0.2;
    const p = inside(g, g.zone.length - 1);
    w.snake.reset(p.x, p.y, 0);
    run(w, 1);
    expect(w.hp).toBeCloseTo(max * (0.2 + LANDMARKS.garden.rate), 1);
    expect(w.recap.landmarks).toBe(1);
    run(w, 20);
    expect(w.hp).toBeCloseTo(max * (0.2 + LANDMARKS.garden.cap), 1);
    expect(g.spent).toBe(true);
    expect(w.recap.healed).toBeCloseTo(max * LANDMARKS.garden.cap, 1);
    // Dry for the rest of the visit, and it counted once.
    w.hp = max * 0.2;
    run(w, 2);
    expect(w.hp).toBeCloseTo(max * 0.2, 5);
    expect(w.recap.landmarks).toBe(1);
  });

  it('does nothing out of the water or at full health, and refills on a new visit', () => {
    const w = newWorld(1);
    const g = living(w, 'garden');
    w.hp = w.stats.maxHp * 0.5;
    w.snake.reset(g.x - 900, g.y - 900, 0);
    run(w, 1);
    expect(w.hp).toBeCloseTo(w.stats.maxHp * 0.5, 5);
    const p = inside(g, g.zone.length - 1);
    w.snake.reset(p.x, p.y, 0);
    w.hp = w.stats.maxHp;
    run(w, 1);
    expect(g.used).toBe(0);
    g.used = 0.29;
    w.hp = w.stats.maxHp * 0.1;
    run(w, 1);
    expect(g.spent).toBe(true);
    for (let i = 0; i < 4; i++) enterNextMap(w);
    expect(living(w, 'garden').used).toBe(0);
    expect(living(w, 'garden').spent).toBe(false);
  });
});

describe('Collapsed Hall: the roof comes down', () => {
  it('a bolt on the cracked pillar starts a rumble, then foes in the hall take a heavy blow and you a light one', () => {
    const w = newWorld(1);
    const h = living(w, 'hall');
    const pc = solidBounds(h.prop!);
    const px = (pc.x0 + pc.x1) / 2;
    const py = (pc.y0 + pc.y1) / 2;
    const inHall = foe(w, px + 150, py + 100);
    const outside = foe(w, h.x + 2500, h.y + 1200);
    w.snake.reset(px + 300, py + 150, Math.PI);
    w.hp = w.stats.maxHp;
    w.invuln = 0;
    // A bolt flying at the pillar from the east.
    spawnBolt(w, px + 150, py, Math.PI, 10, 0, 8);
    for (let i = 0; i < 120 && !h.working; i++) {
      w.time += DT;
      updateBolts(w, DT);
    }
    expect(h.working).toBe(true);
    expect(w.sfx).toBeDefined();
    const before = inHall.hp;
    run(w, LANDMARKS.hall.rumble * 0.6);
    expect(inHall.hp).toBe(before);
    run(w, LANDMARKS.hall.rumble * 0.6);
    expect(h.spent).toBe(true);
    expect(inHall.hp).toBeLessThan(before - 90);
    expect(outside.hp).toBe(outside.maxHp);
    expect(w.hp).toBeLessThan(w.stats.maxHp);
    expect(w.recap.landmarks).toBe(1);
  });

  it('is once per visit, ignores other stone, and comes back on a new map', () => {
    const w = newWorld(1);
    const h = living(w, 'hall');
    strikeStone(w, h.x, h.y + 400);
    expect(h.working).toBe(false);
    const c = solidBounds(h.prop!);
    strikeStone(w, (c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2);
    expect(h.working).toBe(true);
    w.snake.reset(h.x + 5000, h.y, 0);
    run(w, 1.2);
    expect(h.spent).toBe(true);
    strikeStone(w, (c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2);
    expect(h.working).toBe(false);
    for (let i = 0; i < 4; i++) enterNextMap(w);
    expect(living(w, 'hall').spent).toBe(false);
  });

  it.each([
    ['a Fireball', castFireball, updateFireball],
    ['a Sporeburst pod', castSporeburst, updateSporeburst],
  ] as const)('%s bursting on the pillar sets it off, and one bursting elsewhere does not', (_name, cast, update) => {
    for (const onPillar of [true, false]) {
      const w = newWorld(1);
      const h = living(w, 'hall');
      const c = solidBounds(h.prop!);
      const px = (c.x0 + c.x1) / 2;
      const py = (c.y0 + c.y1) / 2;
      w.snake.reset(px + 150, py, Math.PI);
      cast(w, onPillar ? { x: px, y: py } : { x: px + 400, y: py }, 1);
      for (let i = 0; i < 240 && !h.working; i++) {
        w.time += DT;
        update(w, DT);
      }
      expect(w.fireballs.length + w.sporePods.length).toBe(0);
      expect(h.working).toBe(onPillar);
    }
  });

  it('a nova reaching the pillar sets it off too, and heavier on a foe with more health', () => {
    const w = newWorld(1);
    const h = living(w, 'hall');
    const c = solidBounds(h.prop!);
    w.snake.reset(h.x + 5000, h.y, 0);
    w.novas.push({ id: 1, x: (c.x0 + c.x1) / 2 + 200, y: (c.y0 + c.y1) / 2, radius: 250, maxRadius: 400, damage: 1, t: 0, duration: 1, hits: 0, heal: 0, knock: 1, stun: 0, strikes: 0 });
    run(w, 0.05);
    expect(h.working).toBe(true);
    const small = foe(w, h.x + 100, h.y);
    const big = foe(w, h.x - 100, h.y);
    small.hp = small.maxHp = 100;
    big.hp = big.maxHp = 1000;
    run(w, 1.1);
    const lostSmall = 100 - small.hp;
    const lostBig = 1000 - big.hp;
    expect(lostBig - lostSmall).toBeGreaterThan(0.2 * 900);
  });
});

describe('Spore Grotto: attunement', () => {
  it('entering attunes for 30 s; it recharges 90 s after it was taken', () => {
    const w = newWorld(2);
    const g = living(w, 'grotto');
    w.snake.reset(g.x, g.y + 100, 0);
    run(w, 0.1);
    expect(sporeAttuned(w)).toBe(true);
    expect(w.recap.landmarks).toBe(1);
    run(w, LANDMARKS.grotto.duration);
    expect(sporeAttuned(w)).toBe(false);
    // Still inside, but it hasn't recharged.
    run(w, 30);
    expect(sporeAttuned(w)).toBe(false);
    run(w, 31);
    expect(sporeAttuned(w)).toBe(true);
    expect(w.recap.landmarks).toBe(2);
  });

  it('while attuned the vents spare you, burst under foes at once (with a gap), and hit foes twice as hard', () => {
    const lost = (attune: boolean, due: boolean): { foe: number; you: number; blasts: number } => {
      const w = newWorld(2);
      const g = living(w, 'grotto');
      const vent = w.vents[0];
      expect(Math.hypot(vent.x - g.x, vent.y - g.y)).toBeLessThan(5);
      w.camera.x = vent.x;
      w.camera.y = vent.y;
      const e = foe(w, vent.x, vent.y);
      e.hp = e.maxHp = 100000;
      w.snake.reset(vent.x, vent.y + 20, 0);
      w.invuln = 0;
      w.hp = w.stats.maxHp;
      vent.next = w.time + (due ? 0 : 100);
      if (attune) g.until = w.time + 30;
      if (!attune) g.readyAt = Infinity;
      let blasts = 0;
      for (let i = 0; i < 1.2 * 120; i++) {
        w.time += DT;
        updateLandmarks(w, DT);
        updateHazards(w, DT);
        if (i === 2) blasts = w.blasts.length;
      }
      return { foe: e.maxHp - e.hp, you: w.stats.maxHp - w.hp, blasts };
    };
    // Left to its own clock a vent bursts on its schedule; attuned, it bursts the moment a foe is over it.
    expect(lost(false, false).blasts).toBe(0);
    expect(lost(true, false).blasts).toBe(1);
    const plain = lost(false, true);
    const attuned = lost(true, true);
    expect(plain.you).toBeGreaterThan(0);
    expect(attuned.you).toBe(0);
    expect(attuned.foe / plain.foe).toBeCloseTo(LANDMARKS.grotto.damage, 1);
  });

  it('respects a minimum gap between a vent’s forced bursts', () => {
    const w = newWorld(2);
    const g = living(w, 'grotto');
    const vent = w.vents[0];
    w.camera.x = vent.x;
    w.camera.y = vent.y;
    const target = foe(w, vent.x, vent.y);
    target.speed = 0;
    w.snake.reset(vent.x + 800, vent.y, 0);
    g.until = w.time + 30;
    g.readyAt = Infinity;
    vent.next = w.time + 100;
    let bursts = 0;
    for (let i = 0; i < 4.8 * 120; i++) {
      w.time += DT;
      updateLandmarks(w, DT);
      const before = w.blasts.filter((b) => b.x === vent.x).length;
      updateHazards(w, DT);
      if (w.blasts.filter((b) => b.x === vent.x).length > before) bursts++;
      w.invuln = 5;
    }
    // One at once, one a gap later (2.5 s), and the vent's own clock is not yet due: two, not one a step.
    expect(bursts).toBe(2);
  });
});

describe('Luminous Pool: the moonwell', () => {
  it('gliding across it recharges half the ultimate, once, and only while it is recharging', () => {
    const w = newWorld(2);
    const pool = living(w, 'pool');
    const p = inside(pool);
    w.snake.reset(p.x, p.y, 0);
    w.ult.cooldown = 0;
    run(w, 0.1);
    expect(pool.spent).toBe(false);
    w.ult.total = 80;
    w.ult.cooldown = 70;
    w.ult.ready = false;
    run(w, 0.1);
    expect(w.ult.cooldown).toBeCloseTo(30, 1);
    expect(pool.spent).toBe(true);
    expect(w.recap.landmarks).toBe(1);
    w.ult.cooldown = 70;
    run(w, 0.1);
    expect(w.ult.cooldown).toBeCloseTo(70, 1);
    for (let i = 0; i < 4; i++) enterNextMap(w);
    expect(living(w, 'pool').spent).toBe(false);
  });

  it('never takes the cooldown below zero', () => {
    const w = newWorld(2);
    const pool = living(w, 'pool');
    const p = inside(pool);
    w.snake.reset(p.x, p.y, 0);
    w.ult.total = 80;
    w.ult.cooldown = 10;
    run(w, 0.1);
    expect(w.ult.cooldown).toBeGreaterThan(0);
    expect(w.ult.cooldown).toBeLessThan(0.01);
  });
});

/** A body that has looped once round a point, the head coming back to meet its own tail. */
function loopRound(w: World, cx: number, cy: number, R: number): void {
  const s = w.snake;
  s.reset(cx + R, cy, Math.PI / 2);
  const n = Math.round((2 * Math.PI * R) / SNAKE.segmentSpacing);
  s.segments.length = 0;
  for (let k = 1; k <= n + 2; k++) {
    const a = -(k / n) * 2 * Math.PI;
    s.segments.push({ x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R });
  }
}

describe('Bell Court: toll the bell', () => {
  it('a loop round the bell stuns foes in view and slows a boss; it recharges in 120 s', () => {
    const w = newWorld(3);
    const bell = living(w, 'bellcourt');
    w.camera.x = bell.x;
    w.camera.y = bell.y;
    const near = foe(w, bell.x + 500, bell.y + 300, 'chaser');
    const far = foe(w, bell.x + 6000, bell.y, 'chaser');
    const boss = foe(w, bell.x - 450, bell.y - 200, 'boss');
    loopRound(w, bell.x, bell.y, 130);
    updateConstrict(w, DT);
    expect(near.stunned).toBeCloseTo(LANDMARKS.bell.stun, 5);
    expect(far.stunned).toBe(0);
    expect(boss.stunned).toBe(0);
    expect(bellSlow(w, boss)).toBe(LANDMARKS.bell.bossSlow);
    expect(w.recap.landmarks).toBe(1);
    expect(bell.readyAt - w.time).toBeCloseTo(LANDMARKS.bell.recharge, 5);
    // Ringing again straight away does nothing.
    near.stunned = 0;
    loopRound(w, bell.x, bell.y, 130);
    updateConstrict(w, DT);
    expect(near.stunned).toBe(0);
    // Ready once the time has passed, and the boss's slow wears off first.
    w.time += LANDMARKS.bell.slowTime + 0.1;
    expect(bellSlow(w, boss)).toBe(1);
    w.time += LANDMARKS.bell.recharge;
    loopRound(w, bell.x, bell.y, 130);
    updateConstrict(w, DT);
    expect(near.stunned).toBeCloseTo(LANDMARKS.bell.stun, 5);
  });

  it('a loop that misses the bell does not ring it', () => {
    const w = newWorld(3);
    const bell = living(w, 'bellcourt');
    w.camera.x = bell.x;
    w.camera.y = bell.y;
    const e = foe(w, bell.x + 500, bell.y + 300, 'chaser');
    loopRound(w, bell.x + 600, bell.y + 600, 130);
    updateConstrict(w, DT);
    expect(e.stunned).toBe(0);
    expect(bell.readyAt).toBe(0);
  });
});

describe('Frozen Lake: shatter the lake', () => {
  it('a spell cast on its ice cracks it; after 1.5 s foes on the ice take a blow and freeze, but not a boss or foes on other ground', () => {
    const w = newWorld(3);
    const lake = living(w, 'lake');
    const p = inside(lake, 0);
    w.snake.reset(p.x, p.y, 0);
    const onIce = foe(w, p.x + 60, p.y + 60, 'chaser');
    const bossOn = foe(w, p.x - 60, p.y - 60, 'boss');
    const off = foe(w, lake.x - 1800, lake.y, 'chaser');
    afterCast(w);
    expect(lake.working).toBe(true);
    expect(w.recap.landmarks).toBe(1);
    run(w, LANDMARKS.lake.crack * 0.8);
    expect(onIce.hp).toBe(onIce.maxHp);
    run(w, LANDMARKS.lake.crack * 0.4);
    expect(lake.working).toBe(false);
    expect(onIce.hp).toBeLessThan(onIce.maxHp - 60);
    expect(onIce.frozen).toBeGreaterThan(1);
    expect(bossOn.hp).toBe(bossOn.maxHp);
    expect(off.hp).toBe(off.maxHp);
    // Ready again after 90 s, not before.
    afterCast(w);
    expect(lake.working).toBe(false);
    run(w, LANDMARKS.lake.recharge);
    afterCast(w);
    expect(lake.working).toBe(true);
  });

  it('a spell cast off the lake’s ice does nothing, even on the map’s other ice', () => {
    const w = newWorld(3);
    const lake = living(w, 'lake');
    w.snake.reset(lake.x - 1500, lake.y, 0);
    afterCast(w);
    expect(lake.working).toBe(false);
    for (const h of w.map.hazards.filter((z) => z.name === 'ice' && !lake.zone.includes(z))) {
      const c = solidBounds(h);
      const x = (c.x0 + c.x1) / 2;
      const y = (c.y0 + c.y1) / 2;
      if (lake.zone.some((z) => solidDistance(z, x, y) <= 0)) continue;
      w.snake.reset(x, y, 0);
      afterCast(w);
      expect(lake.working).toBe(false);
    }
  });
});

describe('Forge: temper a spell', () => {
  it('gliding close past the anvil offers the known spells once on each pass; a choice adds 20% damage, stacks, once a visit', () => {
    const w = newWorld(4);
    const f = living(w, 'forge');
    const c = solidBounds(f.prop!);
    w.snake.reset(c.x0 - 400, (c.y0 + c.y1) / 2, 0);
    expect(updateLandmarks(w, DT)).toBeNull();
    w.snake.reset(c.x0 - 90, (c.y0 + c.y1) / 2, 0);
    const offer = updateLandmarks(w, DT);
    expect(offer?.kind).toBe('forge');
    expect(offer?.choices.map((x) => x.id)).toEqual(w.known);
    // Staying near doesn't offer it again; leaving and coming back does, until one is taken.
    expect(updateLandmarks(w, DT)).toBeNull();
    w.snake.reset(c.x0 - 400, (c.y0 + c.y1) / 2, 0);
    updateLandmarks(w, DT);
    w.snake.reset(c.x0 - 90, (c.y0 + c.y1) / 2, 0);
    expect(updateLandmarks(w, DT)).not.toBeNull();
    const e = foe(w, 5000, 5000);
    const base = () => {
      const hp = e.hp;
      damageEnemy(w, e, 100, 'bolt', '#fff');
      return hp - e.hp;
    };
    const plain = base();
    expect(temperSpell(w, 'lightning_nope')).toBe(false);
    expect(temperSpell(w, 'bolt')).toBe(true);
    expect(base()).toBeCloseTo(plain * 1.2, 5);
    const other = (() => {
      const hp = e.hp;
      damageEnemy(w, e, 100, 'nova', '#fff');
      return hp - e.hp;
    })();
    expect(other).toBeCloseTo(plain, 5);
    expect(w.recap.landmarks).toBe(1);
    // Once a visit.
    expect(temperSpell(w, 'bolt')).toBe(false);
    w.snake.reset(c.x0 - 400, (c.y0 + c.y1) / 2, 0);
    updateLandmarks(w, DT);
    w.snake.reset(c.x0 - 90, (c.y0 + c.y1) / 2, 0);
    expect(updateLandmarks(w, DT)).toBeNull();
    // A later visit tempers again, and it stacks.
    for (let i = 0; i < 4; i++) enterNextMap(w);
    expect(w.tempered.bolt).toBe(1);
    expect(temperSpell(w, 'bolt')).toBe(true);
    expect(temperMult(w, 'bolt')).toBeCloseTo(1.4, 5);
  });

  it('never opens while touching the anvil’s ring too far, and offers nothing it does not know', () => {
    const w = newWorld(4);
    const f = living(w, 'forge');
    const c = solidBounds(f.prop!);
    w.snake.reset(c.x0 - LANDMARKS.forge.reach - 60, (c.y0 + c.y1) / 2, 0);
    expect(updateLandmarks(w, DT)).toBeNull();
    expect(temperSpell(w, 'frost')).toBe(w.known.includes('frost'));
  });
});

describe('Obsidian Spires: focusing glass', () => {
  it('every sigil drawn among the spires casts at Perfect; elsewhere none does', () => {
    const w = newWorld(4);
    const s = living(w, 'spires');
    w.snake.reset(s.x, s.y, 0);
    updateLandmarks(w, DT);
    expect(focusCast(w)).toBe(true);
    expect(focusCast(w)).toBe(true);
    expect(w.recap.landmarks).toBe(1);
    w.snake.reset(s.x - 2200, s.y, 0);
    updateLandmarks(w, DT);
    expect(focusCast(w)).toBe(false);
    for (let i = 0; i < 4; i++) enterNextMap(w);
    expect(living(w, 'spires').woke).toBe(false);
  });
});

describe('the tells', () => {
  it('draw in every state on every map without trouble, and count what they paint', () => {
    const calls = { n: 0 };
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => (key in target ? target[key] : key === 'createPattern' ? () => ({}) : () => void calls.n++),
      set: (target, key: string, value) => {
        target[key] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
    try {
      for (const depth of [1, 2, 3, 4]) {
        const w = newWorld(depth);
        for (const l of w.living) {
          const P = PIXEL_ART.worldPerPixel;
          setDrawBounds(w.map.bounds, l.x / P - 700, l.y / P - 500, 1400, 1000);
          const states: ((l: Living) => void)[] = [
            () => undefined,
            (x) => {
              x.spent = true;
            },
            (x) => {
              x.spent = false;
              x.working = true;
              x.t = 0.7;
              x.at = { x: x.x, y: x.y };
              x.used = 0.2;
            },
            (x) => {
              x.working = false;
              x.readyAt = w.time + 50;
              x.until = w.time + 10;
              x.inside = true;
            },
          ];
          for (const set of states) {
            set(l);
            for (const quiet of [false, true]) drawLandmarks(ctx, w, 3.3, quiet);
          }
        }
      }
      expect(calls.n).toBeGreaterThan(50);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('sites and living landmarks', () => {
  it('no site stands in a living landmark’s trigger area, on any map, over many seeds', () => {
    let checked = 0;
    for (const depth of [1, 2, 3, 4]) {
      for (let seed = 1; seed <= 40; seed++) {
        const w = newWorld(depth, seed * 7 + 3);
        for (const site of w.sites) {
          for (const l of w.living) {
            expect(triggerDistance(l, site.x, site.y), `${l.kind} seed ${seed}`).toBeGreaterThanOrEqual(50 + 60);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('the HUD’s attunement clock counts the 30 s attunement, not the 90 s recharge', () => {
    const w = newWorld(2);
    const g = living(w, 'grotto');
    w.snake.reset(g.x, g.y + 100, 0);
    run(w, 2);
    expect(sporeLeft(w)).toBeGreaterThan(27);
    expect(sporeLeft(w)).toBeLessThanOrEqual(28.01);
  });
});
