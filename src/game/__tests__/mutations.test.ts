import { describe, expect, it } from 'vitest';
import { updateAfflictions, isAfflicted } from '../afflictions';
import { damageEnemy, updateShots } from '../combat';
import { MUTATION_FROM_LEVEL, MUTATION_IDS, MUTATION_MAX_RANK, MUTATIONS, SPELLS } from '../config';
import { spawnEnemy } from '../enemies';
import { hazardAt } from '../hazards';
import { applyChoice, banishFromOffer, rollOffer } from '../levelup';
import { mulberry32 } from '../math';
import { mirrorReady, updateMutations } from '../mutations';
import { emptyMetaLevels, mutationChoice, rollUpgradeChoices, type ChoiceContext } from '../progression';
import { updateBolts } from '../spells';
import { createWorld, type World } from '../world';

const DT = 1 / 120;
const newWorld = (): World => createWorld(emptyMetaLevels(), () => undefined, 7);
const ctx = (level: number, more: Partial<ChoiceContext> = {}): ChoiceContext => ({ known: ['bolt', 'lightning', 'nova'], evolved: {}, level, ...more });

/** A foe that holds still where it's put, with no elite tricks or shield. */
function foe(w: World, x: number, y: number) {
  const e = spawnEnemy(w, 'brute', x, y);
  e.elite = null;
  e.shield = 0;
  e.hp = e.maxHp = 1e6;
  return e;
}

/** A serpent lying straight along +x from the head, 12 apart, with room to spare. */
function lay(w: World, n = 12): void {
  const s = w.snake;
  s.segments.length = 0;
  for (let i = 0; i < n; i++) s.segments.push({ x: s.x - 12 * (i + 1), y: s.y });
}

describe('mutation cards', () => {
  it('only appear from the mutation level, and not at all before it', () => {
    const rng = mulberry32(3);
    const up = newWorld().upgrades;
    const seen = (level: number) => {
      const ids = new Set<string>();
      for (let i = 0; i < 200; i++) for (const c of rollUpgradeChoices(up, emptyMetaLevels(), rng, 3, ctx(level))) ids.add(c.kind);
      return ids;
    };
    expect(seen(MUTATION_FROM_LEVEL - 1).has('mutation')).toBe(false);
    expect(seen(MUTATION_FROM_LEVEL).has('mutation')).toBe(true);
  });

  it('stop at the top rank and when banished, and name the rank they would give', () => {
    const rng = mulberry32(5);
    const up = newWorld().upgrades;
    const all = (more: Partial<ChoiceContext>) => {
      const ids = new Set<string>();
      for (let i = 0; i < 300; i++) for (const c of rollUpgradeChoices(up, emptyMetaLevels(), rng, 4, ctx(8, more))) ids.add(c.id);
      return ids;
    };
    expect(all({ mutations: { barbs: MUTATION_MAX_RANK } }).has('mutation-barbs')).toBe(false);
    expect(all({ mutations: { barbs: 2 } }).has('mutation-barbs')).toBe(true);
    expect(all({ banished: ['mutation-venom'] }).has('mutation-venom')).toBe(false);
    const card = mutationChoice('venom', 1);
    expect(card).toMatchObject({ id: 'mutation-venom', kind: 'mutation', nextLevel: 2, maxLevel: MUTATION_MAX_RANK });
    expect(card.description).toContain(String(MUTATIONS.venom.dps[1]));
  });

  it('are applied rank by rank and can be banished from an offer', () => {
    const w = newWorld();
    for (let i = 0; i < 5; i++) applyChoice(w, mutationChoice('mirror', w.mutations.mirror));
    expect(w.mutations.mirror).toBe(MUTATION_MAX_RANK);
    const v = newWorld();
    v.banishes = 1;
    const offer = rollOffer(v, 9, mulberry32(2));
    const mut = mutationChoice('barbs', 0);
    const next = banishFromOffer(v, [mut, ...offer.slice(1)], mut, 9, mulberry32(4));
    expect(v.banished).toContain('mutation-barbs');
    expect(next?.some((c) => c.id === 'mutation-barbs')).toBe(false);
    expect(MUTATION_IDS).toHaveLength(3);
  });
});

describe('Barbed Scales', () => {
  it('cut a foe on the body once every interval, shove it off, and credit the recap', () => {
    const w = newWorld();
    w.mutations.barbs = 1;
    lay(w);
    const seg = w.snake.segments[5];
    const e = foe(w, seg.x, seg.y + 20);
    updateMutations(w, DT);
    const dmg = MUTATIONS.barbs.damage[0] * w.stats.damageMult;
    expect(e.maxHp - e.hp).toBeCloseTo(dmg, 6);
    expect(e.ky).toBeGreaterThan(0);
    expect(w.recap.spells.barbs.damage).toBeCloseTo(dmg, 6);
    // Not again until the interval has passed.
    for (let i = 0; i < 30; i++) {
      w.time += DT;
      updateMutations(w, DT);
    }
    expect(e.maxHp - e.hp).toBeCloseTo(dmg, 6);
    w.time += MUTATIONS.barbs.interval;
    updateMutations(w, DT);
    expect(e.maxHp - e.hp).toBeCloseTo(dmg * 2, 6);
  });

  it('leave the head to bite, and a foe far from the body alone', () => {
    const w = newWorld();
    w.mutations.barbs = 3;
    lay(w);
    const ahead = foe(w, w.snake.x + 40, w.snake.y);
    const away = foe(w, w.snake.x, w.snake.y + 900);
    updateMutations(w, DT);
    expect(ahead.hp).toBe(ahead.maxHp);
    expect(away.hp).toBe(away.maxHp);
  });

  it('do nothing without the mutation, and are not strengthened by Empower', () => {
    const w = newWorld();
    lay(w);
    const e = foe(w, w.snake.segments[4].x, w.snake.segments[4].y);
    updateMutations(w, DT);
    expect(e.hp).toBe(e.maxHp);
    w.buffs.empower = 5;
    damageEnemy(w, e, 10, 'barbs', '#fff');
    expect(e.maxHp - e.hp).toBeCloseTo(10, 6);
    damageEnemy(w, e, 10, 'bolt', '#fff');
    expect(e.maxHp - e.hp).toBeGreaterThan(20);
  });
});

describe('Venom Trail', () => {
  it('drops a puddle each spacing the tail travels, and they fade away', () => {
    const w = newWorld();
    w.mutations.venom = 2;
    lay(w);
    updateMutations(w, DT);
    expect(w.puddles).toHaveLength(0);
    for (let i = 0; i < 6; i++) {
      for (const seg of w.snake.segments) seg.x += 10;
      updateMutations(w, DT);
    }
    // 60 units of travel at 30 apiece.
    expect(w.puddles).toHaveLength(2);
    expect(w.puddles[0].life).toBe(MUTATIONS.venom.life[1]);
    expect(w.puddles[0].dps).toBe(MUTATIONS.venom.dps[1]);
    updateMutations(w, MUTATIONS.venom.life[1] + 0.1);
    expect(w.puddles.filter((p) => p.t < p.life)).toHaveLength(0);
  });

  it('do not draw a line across the map when the body jumps', () => {
    const w = newWorld();
    w.mutations.venom = 1;
    lay(w);
    updateMutations(w, DT);
    for (const seg of w.snake.segments) seg.x += 3000;
    updateMutations(w, DT);
    expect(w.puddles).toHaveLength(0);
  });

  it('poison a foe standing in one, bosses included, and never sting the serpent', () => {
    const w = newWorld();
    w.mutations.venom = 3;
    lay(w);
    const tail = w.snake.segments[w.snake.segments.length - 1];
    w.puddles.push({ x: tail.x - 200, y: tail.y - 200, r: 24, t: 0, life: 3, dps: MUTATIONS.venom.dps[2] });
    const e = foe(w, tail.x - 200, tail.y - 200);
    const boss = spawnEnemy(w, 'boss', tail.x - 205, tail.y - 200);
    updateMutations(w, DT);
    expect(isAfflicted(w, e, 'poison')).toBe(true);
    expect(isAfflicted(w, boss, 'poison')).toBe(true);
    for (let i = 0; i < 120; i++) {
      w.time += DT;
      updateAfflictions(w, e, DT);
    }
    expect(w.recap.spells.venom.damage).toBeGreaterThan(0);
    // Standing on it hurts nothing of the serpent's.
    w.snake.x = tail.x - 200;
    w.snake.y = tail.y - 200;
    expect(hazardAt(w, w.snake.x, w.snake.y, 10)).toBeNull();
  });
});

describe('Mirror Scales', () => {
  const shotAt = (w: World, x: number, y: number, shooter?: number) =>
    w.shots.push({ x, y, vx: 0, vy: 0, r: 8, damage: 20, life: 3, spin: 0, source: { kind: 'caster', attack: 'shot' }, look: 'orb', shooter });

  it('send a shot that strikes the body back at its shooter as a bolt, then recharge', () => {
    const w = newWorld();
    w.mutations.mirror = 2;
    lay(w);
    const shooter = foe(w, w.snake.x - 300, w.snake.y - 400);
    const seg = w.snake.segments[6];
    shotAt(w, seg.x, seg.y + 3, shooter.id);
    const hp = w.hp;
    expect(mirrorReady(w)).toBe(true);
    updateShots(w, DT);
    expect(w.shots).toHaveLength(0);
    expect(w.hp).toBe(hp);
    expect(w.bolts).toHaveLength(1);
    const b = w.bolts[0];
    expect(b.mirror).toBe(true);
    expect(Math.atan2(b.vy, b.vx)).toBeCloseTo(Math.atan2(shooter.y - seg.y, shooter.x - seg.x), 1);
    expect(b.damage).toBeCloseTo(SPELLS.bolt.damage * w.stats.damageMult * MUTATIONS.mirror.damage[1], 6);
    expect(mirrorReady(w)).toBe(false);
    // While recharging a second shot passes through the body.
    shotAt(w, seg.x, seg.y, shooter.id);
    updateShots(w, DT);
    expect(w.shots).toHaveLength(1);
    w.time += MUTATIONS.mirror.cooldown[1] + 0.1;
    expect(mirrorReady(w)).toBe(true);
  });

  it('fly straight back when the shooter is gone, and credit the reflected bolt to the mirror', () => {
    const w = newWorld();
    w.mutations.mirror = 1;
    lay(w);
    const seg = w.snake.segments[6];
    w.shots.push({ x: seg.x, y: seg.y, vx: 100, vy: 0, r: 8, damage: 20, life: 3, spin: 0, source: { kind: 'caster', attack: 'shot' }, look: 'orb', shooter: 9999 });
    updateShots(w, DT);
    expect(w.bolts[0].vx).toBeLessThan(0);
    const target = foe(w, seg.x - 200, seg.y);
    w.bolts[0].x = target.x + 10;
    w.bolts[0].y = target.y;
    updateBolts(w, DT);
    expect(w.recap.spells.mirror.damage).toBeGreaterThan(0);
    expect(w.recap.spells.bolt.damage).toBe(0);
  });

  it('do nothing without the mutation, or for a shot nowhere near the body', () => {
    const w = newWorld();
    lay(w);
    const seg = w.snake.segments[6];
    shotAt(w, seg.x, seg.y);
    updateShots(w, DT);
    expect(w.shots).toHaveLength(1);
    expect(w.bolts).toHaveLength(0);
    w.mutations.mirror = 3;
    w.shots.length = 0;
    shotAt(w, w.snake.x + 700, w.snake.y);
    updateShots(w, DT);
    expect(w.shots).toHaveLength(1);
    expect(w.bolts).toHaveLength(0);
  });
});
