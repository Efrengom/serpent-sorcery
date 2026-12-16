import { describe, expect, it } from 'vitest';
import { afflict, isAfflicted, updateAfflictions } from '../afflictions';
import { AFFLICTIONS } from '../config';
import { spawnEnemy } from '../enemies';
import { emptyMetaLevels } from '../progression';
import { createWorld, type World } from '../world';

const DT = 1 / 120;
const newWorld = (): World => createWorld(emptyMetaLevels(), () => undefined, 7);

/** A sturdy foe that holds still, with no elite tricks. */
function foe(w: World) {
  const e = spawnEnemy(w, 'brute', w.snake.x + 300, w.snake.y);
  e.elite = null;
  e.shield = 0;
  e.hp = e.maxHp = 10_000;
  return e;
}

/** Runs the afflictions alone for `seconds`, advancing the world's clock. */
function run(w: World, seconds: number, ...foes: ReturnType<typeof foe>[]) {
  for (let t = 0; t < seconds; t += DT) {
    w.time += DT;
    for (const e of foes) updateAfflictions(w, e, DT);
  }
}

describe('afflictions: poison and burning on foes', () => {
  it('deal their rate for their duration, credited to their source', () => {
    const w = newWorld();
    const e = foe(w);
    afflict(w, e, 'poison', 10, 3, 'venom');
    run(w, 4, e);
    expect(10_000 - e.hp).toBeCloseTo(30, 0);
    expect(w.recap.spells.venom.damage).toBeCloseTo(30, 0);
    expect(e.poison).toBeNull();
    expect(isAfflicted(w, e, 'poison')).toBe(false);
  });

  it('tick every half second, quietly (no hit sound)', () => {
    const sounds: string[] = [];
    const w = createWorld(emptyMetaLevels(), (s) => void sounds.push(s), 7);
    const e = foe(w);
    afflict(w, e, 'burning', 8, 2, 'fireball');
    run(w, AFFLICTIONS.tick + 0.01, e);
    expect(10_000 - e.hp).toBeCloseTo(8 * AFFLICTIONS.tick, 5);
    expect(sounds).not.toContain('hit');
  });

  it('refresh rather than stack, keeping the stronger rate', () => {
    const w = newWorld();
    const e = foe(w);
    afflict(w, e, 'poison', 4, 3, 'venom');
    run(w, 2, e);
    afflict(w, e, 'poison', 10, 3, 'sporeburst');
    expect(e.poison?.stacks).toBe(1);
    expect(e.poison?.dps).toBe(10);
    expect(e.poison?.source).toBe('sporeburst');
    expect(e.poison!.until).toBeCloseTo(w.time + 3, 5);
    // A weaker one only stretches the time.
    afflict(w, e, 'poison', 2, 5, 'venom');
    expect(e.poison?.dps).toBe(10);
    expect(e.poison!.until).toBeCloseTo(w.time + 5, 5);
  });

  it('stack when the source allows it, up to its limit', () => {
    const w = newWorld();
    const e = foe(w);
    for (let i = 0; i < 5; i++) afflict(w, e, 'poison', 5, 3, 'sporeburst', { maxStacks: 3 });
    expect(e.poison?.stacks).toBe(3);
    run(w, 1.01, e);
    expect(10_000 - e.hp).toBeCloseTo(5 * 3 * 1, 0);
  });

  it('keep poison and burning apart, and kill like any other damage', () => {
    const w = newWorld();
    const e = foe(w);
    e.hp = 12;
    afflict(w, e, 'poison', 10, 3, 'venom');
    afflict(w, e, 'burning', 10, 3, 'fireball');
    run(w, 1.01, e);
    expect(e.dead).toBe(true);
    expect(w.recap.spells.venom.kills + w.recap.spells.fireball.kills).toBe(1);
  });

  it("can't reach a foe under the floor, and skip the dead", () => {
    const w = newWorld();
    const e = foe(w);
    e.hidden = true;
    afflict(w, e, 'poison', 10, 3, 'venom');
    expect(e.poison).toBeNull();
    e.hidden = false;
    afflict(w, e, 'poison', 10, 3, 'venom');
    e.hidden = true;
    run(w, 1.01, e);
    expect(e.hp).toBe(10_000);
  });
});
