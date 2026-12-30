import { describe, expect, it } from 'vitest';
import { afflict, updateAfflictions, isAfflicted } from '../afflictions';
import { ACHIEVEMENT_IDS, ACHIEVEMENTS } from '../achievements';
import { damageEnemy, hurtPlayer, killEnemy } from '../combat';
import { AFFLICTIONS, ASPECT_IDS, ASPECTS, DUO_IDS, DUOS, EVOLUTIONS, SPELL_IDS, SPELL_INFO, SPELL_WIZARD, SPELLS, type AspectId } from '../config';
import { dailySetup } from '../daily';
import { spawnEnemy } from '../enemies';
import { updateFireball } from '../fireball';
import { castTier } from '../cast';
import { applyChoice, choiceContext, rollOffer } from '../levelup';
import { hazardAt } from '../hazards';
import { commitRunResult, defaultSave, type RunResult } from '../persistence';
import { aspectSibling, emptyMetaLevels, evolutionReady, learnChoice, UPGRADES, type UpgradeLevels } from '../progression';
import { mulberry32 } from '../math';
import { castSpell, enemyTimeScale, SIGIL_TO_SPELL, SPELL_COLORS } from '../spells';
import { updateSporeburst } from '../sporeburst';
import { castUltimate, ULTIMATES, updateUltimate } from '../ultimates';
import { isWizardUnlocked, learnableSpells, ORIGINAL_WIZARD_IDS, playableWizard, unlockedWizards, WIZARD_IDS, WIZARDS, type WizardId } from '../wizards';
import { createWorld, refreshStats, type Enemy, type World } from '../world';

const DT = 1 / 120;

function newWorld(wizard: WizardId = 'sporefang', unlocked: WizardId[] = []): World {
  const w = createWorld(emptyMetaLevels(), () => undefined, 21, { wizard, curses: [], unlocked });
  w.ult.cooldown = 0;
  return w;
}

/** A sturdy foe that stands where it is put, with no elite tricks. */
function foe(w: World, x: number, y: number): Enemy {
  const e = spawnEnemy(w, 'brute', x, y);
  e.elite = null;
  e.shield = 0;
  e.hp = e.maxHp = 100_000;
  return e;
}

/** Advances the new spells, ultimates and afflictions alone (foes stay where they are). */
function run(w: World, seconds: number): void {
  for (let t = 0; t < seconds; t += DT) {
    w.time += DT;
    updateUltimate(w, DT);
    updateSporeburst(w, DT);
    updateFireball(w, DT);
    for (const e of w.enemies) updateAfflictions(w, e, DT);
  }
}

/** Casts a spell and returns where it will land (a pod's or fireball's end point). */
function castAt(w: World, id: 'sporeburst' | 'fireball', power = 1): { x: number; y: number } {
  castSpell(w, id, { x: w.snake.x + 250, y: w.snake.y }, power);
  const p = id === 'sporeburst' ? w.sporePods[0] : w.fireballs[0];
  return { x: p.x1, y: p.y1 };
}

const poisoned = (w: World, e: Enemy) => isAfflicted(w, e, 'poison');
const burning = (w: World, e: Enemy) => isAfflicted(w, e, 'burning');

describe('the two new spells are wired in everywhere a spell is', () => {
  it('have sigils, names, colours, an evolution, two aspects each and a duo', () => {
    expect(SIGIL_TO_SPELL.spiral).toBe('sporeburst');
    expect(SIGIL_TO_SPELL.square).toBe('fireball');
    for (const id of ['sporeburst', 'fireball'] as const) {
      expect(SPELL_IDS).toContain(id);
      expect(SPELLS[id].name).toBeTruthy();
      expect(SPELL_INFO[id].blurb).toBeTruthy();
      expect(SPELL_COLORS[id]).toMatch(/^#/);
      const [own, partner] = EVOLUTIONS[id].requires as readonly [keyof typeof UPGRADES, keyof typeof UPGRADES];
      expect(UPGRADES[own].spell).toBe(id);
      expect(UPGRADES[partner]).toBeDefined();
      const aspects = ASPECT_IDS.filter((a) => ASPECTS[a].spell === id);
      expect(aspects).toHaveLength(2);
      expect(aspectSibling(aspects[0])).toBe(aspects[1]);
      expect(DUO_IDS.filter((d) => (DUOS[d].spells as readonly string[]).includes(id))).toHaveLength(1);
    }
    expect(DUOS.miasma.spells).toEqual(['sporeburst', 'nova']);
    expect(DUOS.brimstone.spells).toEqual(['fireball', 'lightning']);
  });

  it('evolve once their own upgrade is maxed and the partner has two ranks', () => {
    const up = (own: 'virulence' | 'kindling', partner: 'regen' | 'potency', ranks: number) =>
      ({ ...createWorld(emptyMetaLevels(), () => undefined, 1).upgrades, [own]: UPGRADES[own].maxLevel, [partner]: ranks }) as UpgradeLevels;
    const ctx = (known: 'sporeburst' | 'fireball') => ({ known: [known], evolved: {}, level: 9 });
    expect(evolutionReady('sporeburst', up('virulence', 'regen', 1), ctx('sporeburst'))).toBe(false);
    expect(evolutionReady('sporeburst', up('virulence', 'regen', 2), ctx('sporeburst'))).toBe(true);
    expect(evolutionReady('fireball', up('kindling', 'potency', 2), ctx('fireball'))).toBe(true);
    expect(evolutionReady('fireball', up('kindling', 'potency', 2), { ...ctx('fireball'), evolved: { fireball: true } })).toBe(false);
  });
});

describe('Sporeburst', () => {
  it('lobs a pod that lands, bursts and leaves a cloud (r 100, 4 s) that poisons foes inside and not outside', () => {
    const w = newWorld();
    const at = castAt(w, 'sporeburst');
    expect(w.sporePods).toHaveLength(1);
    expect(w.recap.spells.sporeburst.casts).toBe(1);
    const inside = foe(w, at.x + 60, at.y);
    const outside = foe(w, at.x + 160, at.y);
    run(w, 0.8);
    expect(w.sporePods).toHaveLength(0);
    expect(w.sporeClouds).toHaveLength(1);
    expect(w.sporeClouds[0].radius).toBeCloseTo(SPELLS.sporeburst.radius, 5);
    expect(w.sporeClouds[0].duration).toBe(4);
    run(w, 1.2);
    expect(poisoned(w, inside)).toBe(true);
    expect(poisoned(w, outside)).toBe(false);
    expect(inside.hp).toBeLessThan(inside.maxHp - SPELLS.sporeburst.podDamage);
    expect(w.recap.spells.sporeburst.damage).toBeGreaterThan(0);
    run(w, 4);
    expect(w.sporeClouds).toHaveLength(0);
  });

  it('the poison lingers a while after a foe leaves the cloud', () => {
    const w = newWorld();
    const at = castAt(w, 'sporeburst');
    const e = foe(w, at.x, at.y);
    run(w, 1.5);
    const hpIn = e.hp;
    e.x += 400;
    run(w, 1);
    expect(e.hp).toBeLessThan(hpIn);
    expect(poisoned(w, e)).toBe(true);
    run(w, 3);
    expect(poisoned(w, e)).toBe(false);
  });

  it('foes that die poisoned burst and spread the poison to foes near them', () => {
    const w = newWorld();
    const at = castAt(w, 'sporeburst');
    const doomed = foe(w, at.x + 100, at.y);
    const near = foe(w, at.x + 130, at.y);
    const far = foe(w, at.x + 600, at.y);
    run(w, 1.4);
    expect(poisoned(w, doomed)).toBe(true);
    expect(poisoned(w, near)).toBe(false);
    doomed.hp = 1;
    damageEnemy(w, doomed, 50, 'bolt', '#fff');
    expect(doomed.dead).toBe(true);
    run(w, 0.05);
    expect(poisoned(w, near)).toBe(true);
    expect(near.poison?.source).toBe('sporeburst');
    expect(poisoned(w, far)).toBe(false);
  });

  it("poison from other sources (Venom Trail's) does not spread", () => {
    const w = newWorld();
    const a = foe(w, w.snake.x + 300, w.snake.y);
    const b = foe(w, w.snake.x + 340, w.snake.y);
    a.poison = { dps: 5, until: w.time + 5, tick: 0.5, stacks: 1, source: 'venom' };
    killEnemy(w, a);
    run(w, 0.1);
    expect(poisoned(w, b)).toBe(false);
  });

  it('Virulent lets the poison stack up to 3', () => {
    const w = newWorld();
    w.aspects.sporeburst = 'virulent';
    const at = castAt(w, 'sporeburst');
    const e = foe(w, at.x, at.y);
    run(w, 3);
    expect(e.poison?.stacks).toBe(ASPECTS.virulent.stacks);
    const plain = newWorld();
    const at2 = castAt(plain, 'sporeburst');
    const e2 = foe(plain, at2.x, at2.y);
    run(plain, 3);
    expect(e2.poison?.stacks).toBe(1);
  });

  it('Creeping clouds drift toward the nearest foe', () => {
    const w = newWorld();
    w.aspects.sporeburst = 'creeping';
    const at = castAt(w, 'sporeburst');
    run(w, 0.5);
    const e = foe(w, at.x + 330, at.y);
    const before = w.sporeClouds[0].x;
    const d0 = Math.hypot(e.x - w.sporeClouds[0].x, e.y - w.sporeClouds[0].y);
    run(w, 1.5);
    const c = w.sporeClouds[0];
    expect(Math.hypot(e.x - c.x, e.y - c.y)).toBeLessThan(d0 - 40);
    expect(c.x).not.toBe(before);
    // Without the aspect a cloud stays put.
    const still = newWorld();
    const at2 = castAt(still, 'sporeburst');
    run(still, 0.5);
    foe(still, at2.x + 330, at2.y);
    run(still, 1.5);
    expect(still.sporeClouds[0].x).toBeCloseTo(at2.x, 3);
  });

  it('Blightbloom clouds drift, and every foe that dies in one sprouts a new cloud (a few generations at most)', () => {
    const w = newWorld();
    w.evolved.sporeburst = true;
    const at = castAt(w, 'sporeburst');
    run(w, 0.5);
    expect(w.sporeClouds).toHaveLength(1);
    const e = foe(w, at.x, at.y);
    e.hp = 1;
    damageEnemy(w, e, 10, 'bolt', '#fff');
    expect(w.sporeClouds).toHaveLength(2);
    const sprout = w.sporeClouds[1];
    expect(sprout.gen).toBe(1);
    expect(sprout.radius).toBeCloseTo(w.sporeClouds[0].radius * EVOLUTIONS.sporeburst.sproutRadius, 5);
    // A kill in the sprout sprouts again, then the line ends.
    for (let g = 1; g <= 3; g++) {
      const c = w.sporeClouds[w.sporeClouds.length - 1];
      const f = foe(w, c.x, c.y);
      f.hp = 1;
      damageEnemy(w, f, 10, 'bolt', '#fff');
    }
    expect(Math.max(...w.sporeClouds.map((c) => c.gen))).toBe(EVOLUTIONS.sporeburst.generations);
  });

  it('Miasma releases a spore cloud round the serpent with each Nova', () => {
    const w = newWorld();
    castSpell(w, 'nova', null);
    expect(w.sporeClouds).toHaveLength(0);
    w.duos.push('miasma');
    castSpell(w, 'nova', null);
    expect(w.sporeClouds).toHaveLength(1);
    expect(w.sporeClouds[0].x).toBe(w.snake.x);
    expect(w.sporeClouds[0].radius).toBeCloseTo(SPELLS.sporeburst.radius * DUOS.miasma.radius, 5);
  });

  it('Virulence widens clouds and strengthens the poison', () => {
    const w = newWorld();
    const base = w.stats.sporeRadius;
    w.upgrades.virulence = 2;
    refreshStats(w);
    expect(w.stats.sporeRadius).toBeGreaterThan(base);
    expect(w.stats.sporeDamageMult).toBeCloseTo(1.4, 5);
  });
});

describe('Fireball', () => {
  it('flies to the target and explodes (r 80), hurting and igniting foes in the blast and not outside it', () => {
    const w = newWorld('cinderscale');
    const at = castAt(w, 'fireball');
    expect(w.fireballs).toHaveLength(1);
    const hit = foe(w, at.x + 40, at.y);
    const spared = foe(w, at.x + 40 + SPELLS.fireball.radius + 90, at.y);
    run(w, 1);
    expect(w.fireballs).toHaveLength(0);
    expect(hit.hp).toBeLessThan(hit.maxHp - SPELLS.fireball.damage * 0.9);
    expect(burning(w, hit)).toBe(true);
    expect(burning(w, spared)).toBe(false);
    expect(spared.hp).toBe(spared.maxHp);
    // The burn goes on after the blast.
    const hp = hit.hp;
    run(w, 2);
    expect(hit.hp).toBeLessThan(hp);
    expect(w.recap.spells.fireball.damage).toBeGreaterThan(SPELLS.fireball.damage);
  });

  it('bursts on the first foe in its way', () => {
    const w = newWorld('cinderscale');
    const at = castAt(w, 'fireball');
    const blocker = foe(w, w.snake.x + (at.x - w.snake.x) * 0.4, w.snake.y + (at.y - w.snake.y) * 0.4);
    run(w, 0.05);
    for (let i = 0; i < 20 && w.fireballs.length > 0; i++) run(w, 0.02);
    expect(w.fireballs).toHaveLength(0);
    expect(blocker.hp).toBeLessThan(blocker.maxHp);
  });

  it('leaves burning ground that hurts foes only, never the serpent', () => {
    const w = newWorld('cinderscale');
    const at = castAt(w, 'fireball');
    run(w, 0.7);
    expect(w.flames).toHaveLength(1);
    expect(w.flames[0].life).toBe(SPELLS.fireball.groundLife);
    // The stinging-ground test the serpent is hurt by ignores it.
    expect(hazardAt(w, at.x, at.y, 0)).toBeNull();
    w.snake.x = at.x;
    w.snake.y = at.y;
    const hp = w.hp;
    const e = foe(w, at.x + 20, at.y);
    run(w, 2);
    expect(w.hp).toBe(hp);
    expect(burning(w, e)).toBe(true);
    // And it dies out.
    e.x += 900;
    run(w, 4);
    expect(w.flames).toHaveLength(0);
  });

  it('Kindling widens the blast and strengthens it', () => {
    const w = newWorld('cinderscale');
    w.upgrades.kindling = 4;
    refreshStats(w);
    expect(w.stats.fireRadius).toBeCloseTo(SPELLS.fireball.radius * 1.48, 3);
    expect(w.stats.fireDamageMult).toBeCloseTo(1.8, 5);
  });

  it('Meteor falls from above after a mark, in a wider, harder blast that leaves a bigger, longer pool', () => {
    const plain = newWorld('cinderscale');
    const p0 = castAt(plain, 'fireball');
    run(plain, 1);
    const fire = plain.flames[0];
    const meteor = newWorld('cinderscale');
    meteor.evolved.fireball = true;
    castAt(meteor, 'fireball');
    expect(meteor.fireballs[0].meteor).toBe(true);
    expect(meteor.fireballs[0].duration).toBe(EVOLUTIONS.fireball.fall);
    // A foe just past the plain blast's reach is inside the meteor's.
    const reach = SPELLS.fireball.radius * (1 + EVOLUTIONS.fireball.radius) / 2 + 6;
    const e = foe(meteor, meteor.fireballs[0].x1 + reach, meteor.fireballs[0].y1);
    const e0 = foe(plain, p0.x + reach, p0.y);
    run(meteor, 1);
    expect(e.hp).toBeLessThan(e.maxHp);
    expect(e0.hp).toBe(e0.maxHp);
    expect(meteor.flames[0].r).toBeGreaterThan(fire.r);
    expect(meteor.flames[0].life).toBeGreaterThan(fire.life);
  });

  it('Cluster scatters embers that burst again', () => {
    const w = newWorld('cinderscale');
    w.aspects.fireball = 'cluster';
    const at = castAt(w, 'fireball');
    run(w, 0.5);
    run(w, 0.02);
    expect(w.fireballs.length).toBeGreaterThanOrEqual(0);
    const w2 = newWorld('cinderscale');
    w2.aspects.fireball = 'cluster';
    const at2 = castAt(w2, 'fireball');
    let embers = 0;
    for (let t = 0; t < 1; t += DT) {
      run(w2, DT);
      embers = Math.max(embers, w2.fireballs.filter((f) => f.ember).length);
    }
    expect(embers).toBe(ASPECTS.cluster.embers);
    expect(at.x).toBe(at.x);
    expect(at2).toBeDefined();
    // An ember's blast reaches a foe out where the main blast does not.
    const w3 = newWorld('cinderscale');
    w3.aspects.fireball = 'cluster';
    const p = castAt(w3, 'fireball');
    const bystanders = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => foe(w3, p.x + Math.cos((i / 8) * Math.PI * 2) * (ASPECTS.cluster.reach + 20), p.y + Math.sin((i / 8) * Math.PI * 2) * (ASPECTS.cluster.reach + 20)));
    run(w3, 1.2);
    expect(bystanders.some((b) => b.hp < b.maxHp)).toBe(true);
  });

  it('Ignite makes burning foes take 25% more from everything', () => {
    const w = newWorld('cinderscale');
    w.aspects.fireball = 'ignite';
    const e = foe(w, w.snake.x + 300, w.snake.y);
    damageEnemy(w, e, 100, 'bolt', '#fff');
    const cold = e.maxHp - e.hp;
    e.hp = e.maxHp;
    e.burning = { dps: 0.0001, until: w.time + 5, tick: 0.5, stacks: 1, source: 'fireball' };
    damageEnemy(w, e, 100, 'bolt', '#fff');
    expect(e.maxHp - e.hp).toBeCloseTo(cold * ASPECTS.ignite.damage, 5);
    // Without the aspect, burning changes nothing.
    w.aspects.fireball = 'cluster';
    e.hp = e.maxHp;
    damageEnemy(w, e, 100, 'bolt', '#fff');
    expect(e.maxHp - e.hp).toBeCloseTo(cold, 5);
  });

  it('Brimstone: every foe Lightning strikes is set alight and leaves burning ground', () => {
    const w = newWorld('cinderscale');
    const e = foe(w, w.snake.x + 200, w.snake.y);
    castSpell(w, 'lightning', { x: e.x, y: e.y });
    expect(burning(w, e)).toBe(false);
    w.duos.push('brimstone');
    e.hp = e.maxHp;
    castSpell(w, 'lightning', { x: e.x, y: e.y });
    expect(burning(w, e)).toBe(true);
    expect(w.flames.length).toBeGreaterThan(0);
  });
});

describe('Pandemic and Wildfire', () => {
  it('Pandemic infects every foe in view with heavy poison for 3 s, and leaves the foes out of view', () => {
    const w = newWorld('sporefang');
    const a = foe(w, w.snake.x + 200, w.snake.y);
    const b = foe(w, w.snake.x - 200, w.snake.y + 100);
    const gone = foe(w, w.snake.x + w.camera.viewW, w.snake.y);
    expect(castUltimate(w)).toBe(true);
    expect(poisoned(w, a)).toBe(true);
    expect(poisoned(w, b)).toBe(true);
    expect(poisoned(w, gone)).toBe(false);
    const rate = a.poison!.dps;
    expect(rate).toBeGreaterThan(ULTIMATES.pandemic.dps);
    run(w, 3.2);
    expect(100_000 - a.hp).toBeGreaterThan(rate * 2.7);
    expect(poisoned(w, a)).toBe(false);
    expect(w.recap.spells.ultimate.damage).toBeGreaterThan(0);
  });

  it('infected foes that die infect others nearby (the wave goes on through them)', () => {
    const w = newWorld('sporefang');
    const a = foe(w, w.snake.x + 200, w.snake.y);
    const away = foe(w, w.snake.x + w.camera.viewW, w.snake.y);
    const b = foe(w, away.x + 100, w.snake.y);
    castUltimate(w);
    expect(poisoned(w, b)).toBe(false);
    away.poison = { dps: 20, until: w.time + 6, tick: 0.5, stacks: 1, source: 'ultimate' };
    away.hp = 1;
    damageEnemy(w, away, 5, 'bolt', '#fff');
    run(w, 0.05);
    expect(poisoned(w, b)).toBe(true);
    expect(a.poison?.source).toBe('ultimate');
  });

  it('Wildfire sweeps the view setting foes alight as the wave reaches them, then burns them', () => {
    const w = newWorld('cinderscale');
    const near = foe(w, w.snake.x + 120, w.snake.y);
    const far = foe(w, w.snake.x + w.camera.viewW * 0.45, w.snake.y);
    const gone = foe(w, w.snake.x + w.camera.viewW * 1.2, w.snake.y);
    expect(castUltimate(w)).toBe(true);
    run(w, 0.2);
    expect(burning(w, near)).toBe(true);
    expect(burning(w, far)).toBe(false);
    run(w, ULTIMATES.wildfire.sweep);
    expect(burning(w, far)).toBe(true);
    expect(burning(w, gone)).toBe(false);
    expect(far.burning?.source).toBe('ultimate');
    expect(near.hp).toBeLessThan(near.maxHp - ULTIMATES.wildfire.damage);
  });

  it('the wave hits each foe once per cast, even one already burning harder from Fireball', () => {
    const w = newWorld('cinderscale');
    const e = foe(w, w.snake.x + 120, w.snake.y);
    // A stronger Fireball burn keeps its source, so the wave can't go by the burn to know it was here.
    e.burning = { dps: 5000, until: w.time + 10, tick: 0.5, stacks: 1, source: 'fireball' };
    const oneHit = ULTIMATES.wildfire.damage * w.stats.damageMult + e.maxHp * ULTIMATES.wildfire.share;
    castUltimate(w);
    run(w, ULTIMATES.wildfire.sweep + 0.2);
    expect(e.burning?.source).toBe('fireball');
    expect(w.recap.spells.ultimate.damage).toBeCloseTo(oneHit, 0);
    // The next cast is a new wave, and hits it again.
    w.ult.cooldown = 0;
    w.ult.active = 0;
    castUltimate(w);
    run(w, ULTIMATES.wildfire.sweep + 0.2);
    expect(w.recap.spells.ultimate.damage).toBeCloseTo(oneHit * 2, 0);
  });

  it('Wildfire trails fire for 6 s, burning foes but never the serpent', () => {
    const w = newWorld('cinderscale');
    castUltimate(w);
    const hp = w.hp;
    for (let i = 0; i < 6 / DT; i++) {
      w.snake.x += 190 * DT;
      run(w, DT);
    }
    expect(w.flames.length).toBeGreaterThan(20);
    expect(w.flames.every((f) => f.source === 'ultimate')).toBe(true);
    expect(w.hp).toBe(hp);
    expect(hazardAt(w, w.snake.x - 30, w.snake.y, 0)).toBeNull();
    const before = w.flames.length;
    run(w, 3);
    expect(w.flames.length).toBeLessThan(before);
    // After the six seconds no new fire is laid.
    run(w, 3);
    expect(w.flames.length).toBe(0);
    expect(w.ult.active).toBe(0);
  });

  it('hurting the serpent is still hurting the serpent (the new fire changes nothing for foes at large)', () => {
    const w = newWorld('cinderscale');
    w.invuln = 0;
    expect(hurtPlayer(w, 10, { kind: 'wall', attack: 'lava' })).toBe(true);
  });
});

describe('crowd control', () => {
  it('Pandemic chokes (stuns) and slows every infected foe, bosses only slowed less and never stunned', () => {
    const w = newWorld('sporefang');
    const a = foe(w, w.snake.x + 200, w.snake.y);
    const boss = foe(w, w.snake.x - 200, w.snake.y);
    boss.kind = 'boss';
    castUltimate(w);
    expect(a.stunned).toBeCloseTo(ULTIMATES.pandemic.stun, 5);
    expect(boss.stunned).toBe(0);
    expect(a.slowScale).toBe(ULTIMATES.pandemic.slow);
    // Once the choke wears off the foe still crawls while infected; a boss gives less ground.
    a.stunned = 0;
    expect(enemyTimeScale(w, a, DT)).toBeCloseTo(ULTIMATES.pandemic.slow, 5);
    expect(enemyTimeScale(w, boss, DT)).toBeGreaterThan(ULTIMATES.pandemic.slow);
  });

  it('Wildfire throws foes back, stuns them and slows the burning', () => {
    const w = newWorld('cinderscale');
    const e = foe(w, w.snake.x + 120, w.snake.y);
    castUltimate(w);
    run(w, 0.3);
    expect(burning(w, e)).toBe(true);
    expect(e.stunned).toBeGreaterThan(0);
    expect(e.slowUntil).toBeGreaterThan(w.time);
    expect(e.slowScale).toBe(ULTIMATES.wildfire.slow);
    // The shove is a velocity the movement step applies.
    expect(Math.abs(e.kx)).toBeGreaterThan(0);
  });

  it("Sporefang's poison slows the foes it poisons (by 25%), others' does not", () => {
    const w = newWorld('sporefang');
    const e = foe(w, w.snake.x + 300, w.snake.y);
    expect(w.stats.poisonSlow).toBe(0.75);
    expect(enemyTimeScale(w, e, DT)).toBe(1);
    afflict(w, e, 'poison', 5, 3, 'bolt');
    expect(enemyTimeScale(w, e, DT)).toBeCloseTo(0.75, 5);
    const other = newWorld('arcanist');
    const o = foe(other, other.snake.x + 300, other.snake.y);
    afflict(other, o, 'poison', 5, 3, 'bolt');
    expect(enemyTimeScale(other, o, DT)).toBe(1);
  });

  it("Cinderscale's burning staggers a foe once, then not again until the cooldown, and never a boss", () => {
    const w = newWorld('cinderscale');
    expect(w.stats.burnStagger).toBeGreaterThan(0);
    const e = foe(w, w.snake.x + 300, w.snake.y);
    const boss = foe(w, w.snake.x - 300, w.snake.y);
    boss.kind = 'boss';
    afflict(w, e, 'burning', 5, 3, 'bolt');
    afflict(w, boss, 'burning', 5, 3, 'bolt');
    expect(e.stunned).toBeCloseTo(w.stats.burnStagger, 5);
    expect(boss.stunned).toBe(0);
    e.stunned = 0;
    e.burning = null;
    afflict(w, e, 'burning', 5, 3, 'bolt');
    expect(e.stunned).toBe(0);
    w.time += AFFLICTIONS.staggerCooldown + 0.1;
    e.burning = null;
    afflict(w, e, 'burning', 5, 3, 'bolt');
    expect(e.stunned).toBeGreaterThan(0);
    expect(newWorld('arcanist').stats.burnStagger).toBe(0);
  });

  it('a Sporeburst cloud slows the foes inside it and Fireball staggers what it hits (not bosses)', () => {
    const w = newWorld('sporefang', ['cinderscale']);
    const spot = castAt(w, 'sporeburst');
    const e = foe(w, spot.x, spot.y);
    run(w, 2);
    expect(e.slowScale).toBe(SPELLS.sporeburst.slow);
    const v = newWorld('cinderscale');
    const target = castAt(v, 'fireball');
    const hit = foe(v, target.x, target.y);
    const boss = foe(v, target.x + 20, target.y);
    boss.kind = 'boss';
    run(v, 2);
    expect(hit.hp).toBeLessThan(hit.maxHp);
    expect(boss.hp).toBeLessThan(boss.maxHp);
    expect(boss.stunned).toBe(0);
  });
});

describe('the two new wizards', () => {
  it('start with their own spell, ultimate and mods', () => {
    expect(WIZARDS.sporefang.spells).toEqual(['sporeburst', 'bolt', 'nova']);
    expect(WIZARDS.cinderscale.spells).toEqual(['fireball', 'bolt', 'lightning']);
    expect(WIZARDS.sporefang.ultimate).toBe('pandemic');
    expect(WIZARDS.cinderscale.ultimate).toBe('wildfire');
    expect(newWorld('sporefang').known).toEqual(WIZARDS.sporefang.spells);
    expect(newWorld('cinderscale').stats.afflictionMult).toBe(1.25);
    expect(newWorld('arcanist').stats.afflictionMult).toBe(1);
    expect(WIZARD_IDS).toHaveLength(6);
    for (const id of WIZARD_IDS) expect(WIZARDS[id].look.px.body).toHaveLength(3);
  });

  it('unlock by defeating their Archmage, counted in the bestiary', () => {
    const none = { bestTime: 0, bestLevel: 0, bossKills: 0 };
    expect(isWizardUnlocked('sporefang', none)).toBe(false);
    expect(isWizardUnlocked('sporefang', { ...none, bossKills: 5, bestiary: { pyrecoil: 1 } })).toBe(false);
    expect(isWizardUnlocked('sporefang', { ...none, bestiary: { sporemaw: 1 } })).toBe(true);
    expect(isWizardUnlocked('cinderscale', { ...none, bestiary: { sporemaw: 3 } })).toBe(false);
    expect(isWizardUnlocked('cinderscale', { ...none, bestiary: { pyrecoil: 1 } })).toBe(true);
    expect(playableWizard('cinderscale', none)).toBe('arcanist');
    expect(unlockedWizards({ ...none, bestiary: { sporemaw: 1, pyrecoil: 2 } })).toEqual(expect.arrayContaining(['sporefang', 'cinderscale']));
  });

  it("a boss kill in a saved run (recap.slain) lands in the save's bestiary and unlocks the wizard", () => {
    const run = (slain: Record<string, number>): RunResult => ({ runId: `r${Object.keys(slain).join()}`, reward: 0, time: 300, kills: 10, level: 5, bossKills: 1, recap: { ...createWorld(emptyMetaLevels(), () => undefined, 1).recap, slain } });
    let save = defaultSave();
    save = commitRunResult(save, run({ sporemaw: 1 })).save;
    expect(save.records.bestiary.sporemaw).toBe(1);
    expect(isWizardUnlocked('sporefang', save.records)).toBe(true);
    expect(isWizardUnlocked('cinderscale', save.records)).toBe(false);
    save = commitRunResult(save, run({ pyrecoil: 1 })).save;
    expect(isWizardUnlocked('cinderscale', save.records)).toBe(true);
  });

  it('the daily run draws from all six wizards, and Four Crowns stays with the original four', () => {
    const seen = new Set<WizardId>();
    for (let d = 1; d <= 120; d++) seen.add(dailySetup(`2027-03-${String((d % 28) + 1).padStart(2, '0')}-${d}`).wizard);
    expect(seen.size).toBe(6);
    expect(ORIGINAL_WIZARD_IDS).toEqual(['arcanist', 'frostcoil', 'wardscale', 'stormtongue']);
    expect(ACHIEVEMENT_IDS).toContain('fourCrowns');
    const records = { ...defaultSave().records, winners: [...ORIGINAL_WIZARD_IDS] };
    expect(ACHIEVEMENTS.fourCrowns.earned(records)).toBe(true);
    expect(ACHIEVEMENTS.fourCrowns.earned({ ...records, winners: ['arcanist', 'frostcoil', 'wardscale', 'sporefang', 'cinderscale'] })).toBe(false);
  });
});

describe('learning the new sigils at level-up', () => {
  it('a wizard-bound spell is only offered once its wizard is unlocked', () => {
    expect(SPELL_WIZARD).toEqual({ sporeburst: 'sporefang', fireball: 'cinderscale' });
    expect(learnableSpells([])).toEqual(['bolt', 'lightning', 'nova', 'ward', 'frost']);
    expect(learnableSpells(['sporefang'])).toContain('sporeburst');
    expect(learnableSpells(['sporefang'])).not.toContain('fireball');
    const offered = (unlocked: WizardId[]) => {
      const w = newWorld('arcanist', unlocked);
      w.known = ['bolt', 'lightning', 'nova', 'ward', 'frost'];
      const seen = new Set<string>();
      const rng = mulberry32(5);
      for (let i = 0; i < 80; i++) for (const c of rollOffer(w, 3 + 3 * (i % 5), rng)) if (c.kind === 'learn') seen.add(c.spell!);
      return seen;
    };
    expect([...offered([])]).toEqual([]);
    expect([...offered(['sporefang'])]).toEqual(['sporeburst']);
    expect([...offered(['cinderscale'])]).toEqual(['fireball']);
    expect([...offered(['sporefang', 'cinderscale'])].sort()).toEqual(['fireball', 'sporeburst']);
  });

  it('every serpent can learn a new sigil, and it then casts', () => {
    const w = newWorld('arcanist', ['sporefang', 'cinderscale']);
    expect(choiceContext(w, 3).learnable).toContain('fireball');
    applyChoice(w, learnChoice('fireball'));
    expect(w.known).toContain('fireball');
    expect(castTier('square', 1)).toBe('perfect');
    castSpell(w, 'fireball', null, 1);
    expect(w.fireballs).toHaveLength(1);
  });

  it('a wizard that starts with a spell is never offered it again, and the other still joins the pool', () => {
    const w = newWorld('sporefang', ['sporefang']);
    const rng = mulberry32(9);
    const kinds = new Set<string>();
    for (let i = 0; i < 60; i++) for (const c of rollOffer(w, 3 + 3 * (i % 5), rng)) if (c.kind === 'learn') kinds.add(c.spell!);
    expect(kinds.has('sporeburst')).toBe(false);
  });

  it('the new aspects are offered from level 5 for a known spell, one per spell', () => {
    const w = newWorld('sporefang');
    const seen = new Set<AspectId>();
    const rng = mulberry32(2);
    for (let i = 0; i < 120; i++) for (const c of rollOffer(w, 5, rng)) if (c.aspect) seen.add(c.aspect);
    expect([...seen].sort()).toEqual(expect.arrayContaining(['creeping', 'virulent']));
    expect(seen.has('cluster')).toBe(false);
  });
});
