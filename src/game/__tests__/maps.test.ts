import { describe, expect, it } from 'vitest';
import { clampCamera, createCamera, inView, updateCamera } from '../camera';
import { ARENA, CAMERA, ENEMIES, SNAKE, SPELLS } from '../config';
import { buildLayout, validateLayout } from '../maps';
import { CATACOMBS } from '../maps/catacombs';
import { EMBER } from '../maps/ember';
import { HOLLOWS } from '../maps/hollows';
import { wallRects } from '../maps/layout';
import { RUINS } from '../maps/ruins';
import type { MapDef, Solid, SolidName } from '../maps/types';
import { describeHurt, hurtKey } from '../recap';
import { Snake } from '../snake';
import { bounceOffSolids, buildSolidIndex, castRay, clearanceAt, clearPath, pushOut, solidDistance } from '../terrain';

const circle: Solid = { shape: 'circle', name: 'pillar', x: 500, y: 500, r: 30 };
const rect: Solid = { shape: 'rect', name: 'wall', x0: 400, y0: 400, x1: 600, y1: 450 };
const capsule: Solid = { shape: 'capsule', name: 'column', ax: 300, ay: 300, bx: 500, by: 300, r: 28 };

describe('terrain distances', () => {
  it('lets a rough edge wander in and out by up to its roughness, the same for every shape over a point', () => {
    const pool = { shape: 'circle', name: 'lava', x: 1000, y: 1000, r: 200, rough: 40 } as const;
    const smooth = { ...pool, rough: undefined };
    let inward = 0;
    let outward = 0;
    for (let a = 0; a < Math.PI * 2; a += 0.05) {
      const x = 1000 + Math.cos(a) * 200;
      const y = 1000 + Math.sin(a) * 200;
      const d = solidDistance(pool, x, y);
      expect(solidDistance(smooth, x, y)).toBeCloseTo(0, 6);
      expect(Math.abs(d)).toBeLessThanOrEqual(40);
      if (d > 8) inward++;
      if (d < -8) outward++;
    }
    // It does wander, both ways, so a pool isn't a drawn circle.
    expect(inward).toBeGreaterThan(0);
    expect(outward).toBeGreaterThan(0);
    // The index finds the edge wherever it wandered to.
    const index = buildSolidIndex([pool], 3000, 3000);
    for (let a = 0; a < Math.PI * 2; a += 0.3) {
      const x = 1000 + Math.cos(a) * 230;
      const y = 1000 + Math.sin(a) * 230;
      expect(clearanceAt(index, x, y)).toBeCloseTo(solidDistance(pool, x, y), 6);
    }
  });

  it("takes an index's cuts out of its shapes: inside one a point is clear, measured to the cut's edge", () => {
    const river = { shape: 'capsule', name: 'lava', ax: 1000, ay: 0, bx: 1000, by: 2000, r: 150 } as const;
    const index = buildSolidIndex([river], 3000, 3000);
    index.cuts = [{ shape: 'rect', name: 'lava', x0: 800, y0: 900, x1: 1200, y1: 1100 }];
    expect(clearanceAt(index, 1000, 1000)).toBeCloseTo(100, 6);
    expect(clearanceAt(index, 1000, 1000, false)).toBeCloseTo(-150, 6);
    expect(clearanceAt(index, 1000, 800)).toBeCloseTo(-100, 6);
    expect(clearanceAt(index, 1000, 1500)).toBeCloseTo(-150, 6);
  });

  it('measures signed distance and the outward normal for every shape', () => {
    const out = { d: 0, nx: 0, ny: 0, solid: null };
    expect(solidDistance(circle, 560, 500, out)).toBeCloseTo(30, 6);
    expect([out.nx, out.ny]).toEqual([1, 0]);
    expect(solidDistance(circle, 500, 490, out)).toBeCloseTo(-20, 6);
    expect(out.ny).toBeCloseTo(-1, 6);

    expect(solidDistance(rect, 500, 380, out)).toBeCloseTo(20, 6);
    expect([out.nx, out.ny]).toEqual([0, -1]);
    // Inside: the nearest face wins.
    expect(solidDistance(rect, 595, 425, out)).toBeCloseTo(-5, 6);
    expect([out.nx, out.ny]).toEqual([1, 0]);
    // Outside a corner: straight out from it.
    expect(solidDistance(rect, 630, 490, out)).toBeCloseTo(50, 6);
    expect(out.nx).toBeCloseTo(0.6, 6);
    expect(out.ny).toBeCloseTo(0.8, 6);

    expect(solidDistance(capsule, 400, 350, out)).toBeCloseTo(22, 6);
    expect(out.ny).toBeCloseTo(1, 6);
    expect(solidDistance(capsule, 540, 300, out)).toBeCloseTo(12, 6);
    expect(out.nx).toBeCloseTo(1, 6);
  });

  it('finds the nearest solid through the lookup cells, exactly up to the margin', () => {
    const index = buildSolidIndex([circle, rect, capsule], 1000, 1000);
    for (let i = 0; i < 400; i++) {
      const x = (i * 37) % 1000;
      const y = (i * 91) % 1000;
      const exact = Math.min(...[circle, rect, capsule].map((s) => solidDistance(s, x, y)));
      expect(clearanceAt(index, x, y)).toBeCloseTo(Math.min(exact, index.margin), 6);
    }
  });

  it('casts rays and checks clear paths', () => {
    const index = buildSolidIndex([circle], 1000, 1000);
    expect(castRay(index, 300, 500, 700, 500)).toBeCloseTo(170, 0);
    expect(castRay(index, 300, 500, 700, 500, 10)).toBeCloseTo(160, 0);
    expect(clearPath(index, 300, 400, 700, 400)).toBe(true);
    expect(clearPath(index, 300, 450, 700, 450, 25)).toBe(false);
  });
});

describe('bouncing off solids', () => {
  it('pushes the head out of a pillar and sends it off at a clear angle', () => {
    const index = buildSolidIndex([circle], 1000, 1000);
    const head = { x: 460, y: 496, heading: 0 };
    expect(bounceOffSolids(index, head, SNAKE.headRadius)?.name).toBe('pillar');
    expect(Math.hypot(head.x - 500, head.y - 500)).toBeGreaterThanOrEqual(30 + SNAKE.headRadius - 1e-6);
    // Heading back away from the pillar's centre by at least the minimum outward share.
    const nx = (head.x - 500) / Math.hypot(head.x - 500, head.y - 500);
    const ny = (head.y - 500) / Math.hypot(head.x - 500, head.y - 500);
    const out = Math.cos(head.heading) * nx + Math.sin(head.heading) * ny;
    expect(out).toBeGreaterThanOrEqual(ARENA.wallMinInward * 0.8);
  });

  it('never lets the head, a charge or a bolt pass through the thinnest solid', () => {
    const thin: Solid = { shape: 'capsule', name: 'column', ax: 500, ay: 300, bx: 500, by: 700, r: 28 };
    const index = buildSolidIndex([thin], 1000, 1000);
    const dt = 1 / 120;
    for (const [speed, r] of [
      [SNAKE.speed, SNAKE.headRadius],
      [ENEMIES.brute.chargeSpeed, ENEMIES.brute.radius],
      [ENEMIES.boss.chargeSpeed, ENEMIES.boss.radius],
    ]) {
      const body = { x: 300, y: 500 };
      for (let i = 0; i < 2 / dt; i++) {
        body.x += speed * dt;
        pushOut(index, body, r);
      }
      expect(body.x, `speed ${speed}`).toBeLessThan(500);
    }
    // A bolt is removed on the first step whose centre is within half its radius of a solid.
    let x = 300;
    let stopped = false;
    while (x < 700 && !stopped) {
      x += SPELLS.bolt.speed * dt;
      stopped = clearanceAt(index, x, 500) < SPELLS.bolt.radius * 0.5;
    }
    expect(stopped).toBe(true);
    expect(x).toBeLessThan(500);
  });

  it('names what the serpent ran into, on a map', () => {
    const map = buildLayout(RUINS, 1);
    // Straight up into one of the Rune Plaza's pillars, from open ground below it.
    const p = map.solids.find((s) => s.name === 'pillar' && s.shape === 'circle')!;
    if (p.shape !== 'circle') throw new Error('no pillar');
    const s = new Snake(p.x, p.y + p.r + 200, -Math.PI / 2);
    let hit: SolidName | null = null;
    for (let i = 0; i < 120 * 10 && !hit; i++) hit = s.update(1 / 120, 0, 0, map);
    expect(hit).toBe('pillar');
    expect(s.steerLock).toBeGreaterThan(0);
  });
});

describe('the Sunken Ruins layout', () => {
  it('meets every layout rule for 50 seeds', { timeout: 60_000 }, () => {
    for (let seed = 1; seed <= 50; seed++) {
      const report = validateLayout(buildLayout(RUINS, seed));
      expect(report.issues, `seed ${seed}`).toEqual([]);
    }
  });

  it('is 4 to 5 views each way, with its clearings, landmarks and torches', () => {
    const map = buildLayout(RUINS, 7);
    expect(map.width).toBe(6400);
    expect(map.height).toBe(3600);
    expect(map.width / CAMERA.wideViewWidth).toBeGreaterThanOrEqual(4);
    expect(map.height / CAMERA.viewHeight).toBeGreaterThanOrEqual(4.5);
    expect(map.clearings.length).toBeGreaterThanOrEqual(3);
    expect(map.landmarks.map((l) => l.kind).sort()).toEqual(['colossus', 'garden', 'gate', 'hall', 'plaza', 'steps']);
    expect(map.torches.length).toBeGreaterThan(20);
    expect(map.start).toEqual({ x: 3200, y: 2100 });
  });

  it('varies from run to run: optional clusters come and go, round pieces jitter', () => {
    const counts = new Set<number>();
    const pillarX = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) {
      const map = buildLayout(RUINS, seed);
      counts.add(map.solids.length);
      const p = map.solids.find((s) => s.name === 'pillar');
      if (p?.shape === 'circle') pillarX.add(Math.round(p.x));
    }
    expect(counts.size).toBeGreaterThan(1);
    expect(pillarX.size).toBeGreaterThan(5);
    // The same seed always builds the same map.
    expect(buildLayout(RUINS, 3).solids).toEqual(buildLayout(RUINS, 3).solids);
  });

  it('merges wall cells into as few rectangles as it can', () => {
    const def: MapDef = { ...RUINS, cell: 200, grid: ['....', '.##.', '.##.', '.#..', 'S...'], landmarks: {}, pieces: [], optional: {} };
    expect(wallRects(def)).toEqual([
      { x0: 200, y0: 200, x1: 600, y1: 600 },
      { x0: 200, y0: 600, x1: 400, y1: 800 },
    ]);
  });

  it('builds ruined walls from their own cells: as solid as walls, named apart', () => {
    const def: MapDef = { ...RUINS, cell: 100, grid: ['......', '.##xx.', '......', 'S.....'], landmarks: {}, pieces: [], optional: {} };
    const inner = buildLayout(def, 1).solids.slice(4);
    expect(inner).toEqual([
      { shape: 'rect', name: 'wall', x0: 100, y0: 100, x1: 300, y1: 200 },
      { shape: 'rect', name: 'ruin', x0: 300, y0: 100, x1: 500, y1: 200 },
    ]);
  });

  it('names every solid in the death recap', () => {
    for (const name of ['wall', 'ruin', 'pillar', 'column', 'statue', 'colossus', 'obelisk', 'fountain', 'rubble'] as SolidName[]) {
      const key = hurtKey({ kind: 'wall', attack: name });
      expect(describeHurt(key), name).not.toBe(key);
    }
  });
});

describe('the Ember Depths layout', () => {
  it('meets every layout rule for 50 seeds, lava and vents included', { timeout: 60_000 }, () => {
    for (let seed = 1; seed <= 50; seed++) {
      const report = validateLayout(buildLayout(EMBER, seed));
      expect(report.issues, `seed ${seed}`).toEqual([]);
    }
  });

  it('is bigger than the Ruins, with its landmarks, a lava river and vents', () => {
    const map = buildLayout(EMBER, 7);
    expect(map.width).toBe(7200);
    expect(map.height).toBe(4000);
    expect(map.width).toBeLessThanOrEqual(8000);
    expect(map.height).toBeLessThanOrEqual(4400);
    expect(map.clearings.length).toBeGreaterThanOrEqual(3);
    expect(map.landmarks.map((l) => l.kind).sort()).toEqual(['caldera', 'falls', 'forge', 'lavaLake', 'spires']);
    expect(map.hazards.length).toBeGreaterThan(3);
    expect(map.hazardIndex).not.toBeNull();
    expect(map.vents.length).toBeGreaterThanOrEqual(8);
    // The river winds down the map, but its bridges keep both banks on dry ground (and the layout rules check every dry spot is reached).
    expect(clearanceAt(map.hazardIndex!, 3490, 1675)).toBeLessThan(0);
    expect(clearanceAt(map.hazardIndex!, 3445, 1225)).toBeGreaterThan(0);
  });

  it('runs its river unbroken from under the falls to the far edge, dry only on its three bridges', () => {
    const map = buildLayout(EMBER, 7);
    const lava = map.zones.lava!;
    expect(map.bridges).toHaveLength(3);
    const river = map.hazards.filter((h) => h.shape === 'capsule');
    // Its stretches share their ends, from the top edge to the bottom one.
    for (let i = 1; i < river.length; i++) {
      const [a, b] = [river[i - 1], river[i]];
      if (a.shape !== 'capsule' || b.shape !== 'capsule') throw new Error('capsules');
      expect([b.ax, b.ay]).toEqual([a.bx, a.by]);
    }
    const [head, tail] = [river[0], river[river.length - 1]];
    if (head.shape !== 'capsule' || tail.shape !== 'capsule') throw new Error('capsules');
    expect(head.ay).toBeLessThanOrEqual(0);
    expect(tail.by).toBeGreaterThanOrEqual(map.height);
    // Down its middle it's lava all the way, except on a bridge, where the lava runs on underneath.
    const onBridge = (x: number, y: number) => map.bridges.some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1);
    let bridged = 0;
    for (const s of river) {
      if (s.shape !== 'capsule') continue;
      for (let t = 0; t <= 1; t += 0.05) {
        const x = s.ax + (s.bx - s.ax) * t;
        const y = Math.max(5, Math.min(map.height - 5, s.ay + (s.by - s.ay) * t));
        expect(clearanceAt(lava, x, y, false), `(${x | 0}, ${y | 0})`).toBeLessThan(0);
        if (onBridge(x, y)) {
          bridged++;
          expect(clearanceAt(lava, x, y), `bridge at (${x | 0}, ${y | 0})`).toBeGreaterThan(0);
        } else expect(clearanceAt(lava, x, y), `(${x | 0}, ${y | 0})`).toBeLessThan(0);
      }
    }
    expect(bridged).toBeGreaterThan(0);
    // Each bridge spans it: both ends of every deck stand on dry ground.
    for (const b of map.bridges) {
      const y = (b.y0 + b.y1) / 2;
      expect(clearanceAt(lava, b.x0 - 5, y)).toBeGreaterThan(0);
      expect(clearanceAt(lava, b.x1 + 5, y)).toBeGreaterThan(0);
    }
  });

  it('names every solid and hazard in the death recap', () => {
    for (const name of ['basalt', 'spire', 'ridge', 'anvil', 'lava', 'fire'] as const) {
      const key = hurtKey({ kind: 'wall', attack: name });
      expect(describeHurt(key), name).not.toBe(key);
    }
    expect(describeHurt(hurtKey({ kind: 'hazard', attack: 'vent' }))).toBe('an eruption vent');
  });
});

describe('the Mycelium Hollows and the Rimefrost Catacombs', () => {
  it('meet every layout rule for 50 seeds, brambles, ice and vents included', { timeout: 120_000 }, () => {
    for (const def of [HOLLOWS, CATACOMBS]) {
      for (let seed = 1; seed <= 50; seed++) {
        const report = validateLayout(buildLayout(def, seed));
        expect(report.issues, `${def.id} seed ${seed}`).toEqual([]);
      }
    }
  });

  it('are 4 to 5 views each way, with their landmarks, hazards and vents', () => {
    const hollows = buildLayout(HOLLOWS, 3);
    expect([hollows.width, hollows.height]).toEqual([7600, 4200]);
    expect(hollows.landmarks.map((l) => l.kind).sort()).toEqual(['fallen', 'glowring', 'grotto', 'heartroot', 'pool', 'thicket']);
    expect(hollows.zones.bramble).toBeDefined();
    expect(hollows.zones.lava).toBeUndefined();
    expect(hollows.harmIndex).not.toBeNull();
    expect(hollows.vents.length).toBeGreaterThanOrEqual(8);

    const crypts = buildLayout(CATACOMBS, 3);
    expect([crypts.width, crypts.height]).toEqual([8000, 4400]);
    expect(crypts.landmarks.map((l) => l.kind).sort()).toEqual(['bellcourt', 'breach', 'galleries', 'kings', 'lake', 'ossuary']);
    // Ice is all the Catacombs have, and it doesn't sting.
    expect(crypts.zones.ice).toBeDefined();
    expect(crypts.harmIndex).toBeNull();
    expect(clearanceAt(crypts.zones.ice!, 6700, 2300)).toBeLessThan(0);
    for (const map of [hollows, crypts]) {
      expect(map.width / CAMERA.wideViewWidth).toBeGreaterThanOrEqual(4);
      expect(map.height / CAMERA.viewHeight).toBeGreaterThanOrEqual(4.5);
      expect(map.width).toBeLessThanOrEqual(8000);
    }
  });

  it('name every solid, wall, hazard and vent in the death recap', () => {
    for (const name of ['stalk', 'heartroot', 'root', 'cap', 'icePillar', 'sarcophagus', 'glacier', 'column', 'statue', 'shrubs', 'crypt', 'cliff', 'bramble'] as const) {
      const key = hurtKey({ kind: 'wall', attack: name });
      expect(describeHurt(key), name).not.toBe(key);
    }
    expect(describeHurt(hurtKey({ kind: 'hazard', attack: 'spores' }))).toBe('a spore vent');
    expect(describeHurt(hurtKey({ kind: 'hazard', attack: 'icicle' }))).toBe('falling icicles');
  });
});

describe('the camera', () => {
  const head = { x: 3000, y: 1800, heading: 0 };

  it('looks ahead of the head and eases after it', () => {
    const cam = createCamera(3000, 1800);
    updateCamera(cam, head, 6400, 3600, 1 / 120, false);
    expect(cam.x).toBeGreaterThan(3000);
    expect(cam.x).toBeLessThan(3000 + CAMERA.lookahead);
    for (let i = 0; i < 240; i++) updateCamera(cam, head, 6400, 3600, 1 / 120, false);
    expect(cam.x).toBeCloseTo(3000 + CAMERA.lookahead, 0);
    expect(cam.y).toBeCloseTo(1800, 6);
  });

  it('stays centred with Steady camera, and snaps after a teleport', () => {
    const cam = createCamera(3000, 1800);
    updateCamera(cam, head, 6400, 3600, 1 / 120, true);
    expect([cam.x, cam.y]).toEqual([3000, 1800]);
    updateCamera(cam, { x: 1000, y: 900, heading: Math.PI / 2 }, 6400, 3600, 1 / 120, false);
    expect(cam.x).toBeCloseTo(1000, 6);
    expect(cam.y).toBeCloseTo(900 + CAMERA.lookahead, 6);
  });

  it('eases, not snaps, through a U-turn by a side edge, where the view stops short of the head', () => {
    // By a side edge the view stops half its width in, far from the head. A U-turn there once
    // read as a teleport partway round, so the camera jumped 100 units in a frame and jittered.
    const map = buildLayout(RUINS, 7);
    const dt = 1 / 60;
    for (const [side, x] of [
      ['left', map.bounds.minX + 80],
      ['right', map.bounds.maxX - 80],
    ] as const) {
      for (const viewW of [1600, 2400]) {
        const s = new Snake(x, map.height / 2, -Math.PI / 2);
        const cam = createCamera(s.x, s.y);
        cam.viewW = viewW;
        // Up for a second, so the camera settles; then hold down to turn.
        for (let i = 0; i < 60; i++) {
          s.update(dt, 0, -1, map);
          updateCamera(cam, s, map.width, map.height, dt, false);
        }
        let worst = 0;
        for (let i = 0; i < 70; i++) {
          const [cx, cy] = [cam.x, cam.y];
          s.update(dt, 0, 1, map);
          updateCamera(cam, s, map.width, map.height, dt, false);
          worst = Math.max(worst, Math.hypot(cam.x - cx, cam.y - cy));
        }
        expect(worst, `${side} edge, view ${viewW} wide`).toBeLessThan(10);
      }
    }
  });

  it('never shows past the map edge', () => {
    const cam = createCamera(0, 0);
    clampCamera(cam, 6400, 3600);
    expect(cam.x).toBe(cam.viewW / 2);
    expect(cam.y).toBe(cam.viewH / 2);
    expect(inView(cam, 10, 10)).toBe(true);
    expect(inView(cam, cam.viewW + 50, 10)).toBe(false);
    expect(inView(cam, cam.viewW + 50, 10, 60)).toBe(true);
  });
});
