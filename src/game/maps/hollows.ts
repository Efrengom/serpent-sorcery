import type { GroundKind, GroundPatch, Hazard, MapDef, Piece, Prop, Solid, SolidName } from './types';

/**
 * The Mycelium Hollows: glowing fungal caverns under the ruins. The serpent arrives in the Glowcap
 * Ring, a circle of giant mushroom stalks in the middle of the cavern. North, the Spore Grotto is
 * a hollow walled in shrubbery against the cavern's wall, its mouth open to the south, breathing
 * spores; east
 * grows the Heartroot, a great trunk whose roots sprawl across the floor; west lies the Fallen
 * Giant, a toppled mushroom; south, the Bramble Thicket, clumps of thorns round a glade. In the
 * north-east court a still pool glows: the Luminous Pool. Thickets of dense shrubbery stand out of
 * the floor between them; a court in each corner and the Ring are the boss clearings. Brambles sting,
 * and spore vents burst where a circle glows.
 *
 * Each grid character is 100×100 world units (76×42 cells, 7600×4200). The grid holds only the
 * clearings, the start and the landmarks: the walls (dense shrubbery) are placed on top as masses
 * with wandering edges, like the brambles, so the cavern has no straight lines.
 */
const GRID = [
  '............................................................................',
  '............................................................................',
  '............................................................................',
  '.....bbbbbbbbbbbb..........................................bbbbbbbbbbbb.....',
  '.....bbbbbbbbbbbb....................55....................bbbbbbbbbbbb.....',
  '.....bbbbbbbbbbbb..........................................bbbbbbbbbbbb.....',
  '.....bbbbbbbbbbbb..........................................bbbbb66bbbbb.....',
  '.....bbbbbbbbbbbb..........................................bbbbb66bbbbb.....',
  '.....bbbbbbbbbbbb..........................................bbbbbbbbbbbb.....',
  '.....bbbbbbbbbbbb..........................................bbbbbbbbbbbb.....',
  '.....bbbbbbbbbbbb..........................................bbbbbbbbbbbb.....',
  '............................................................................',
  '............................................................................',
  '............................................................................',
  '............................................................................',
  '............................................................................',
  '............................................................................',
  '................................bbbbbbbbbbbb................................',
  '................................bbbbbbbbbbbb................................',
  '................................bbbbbbbbbbbb................................',
  '..............33................bbbbb11bbbbb...............22...............',
  '..............33................bbbbb11bbbbb...............22...............',
  '................................bbbbbbbbbbbb................................',
  '................................bbbbbSSbbbbb................................',
  '................................bbbbbSSbbbbb................................',
  '............................................................................',
  '............................................................................',
  '............................................................................',
  '............................................................................',
  '............................................................................',
  '............................................................................',
  '.....bbbbbbbbbbbb..........................................bbbbbbbbbbbb.....',
  '.....bbbbbbbbbbbb..........................................bbbbbbbbbbbb.....',
  '.....bbbbbbbbbbbb..........................................bbbbbbbbbbbb.....',
  '.....bbbbbbbbbbbb..........................................bbbbbbbbbbbb.....',
  '.....bbbbbbbbbbbb..........................................bbbbbbbbbbbb.....',
  '.....bbbbbbbbbbbb....................44....................bbbbbbbbbbbb.....',
  '.....bbbbbbbbbbbb..........................................bbbbbbbbbbbb.....',
  '.....bbbbbbbbbbbb..........................................bbbbbbbbbbbb.....',
  '............................................................................',
  '............................................................................',
  '............................................................................',
];

const circle = (name: SolidName, x: number, y: number, r: number): Solid => ({ shape: 'circle', name, x, y, r });
const capsule = (name: SolidName, ax: number, ay: number, bx: number, by: number, r: number): Solid => ({
  shape: 'capsule',
  name,
  ax,
  ay,
  bx,
  by,
  r,
});
/** A thicket of dense shrubbery, its edge wandering in and out by up to `rough`. */
const shrubs = (x: number, y: number, r: number, rough = 40): Solid => ({ shape: 'circle', name: 'wall', x, y, r, rough });
/** A clump of brambles, its edge wandering in and out by up to `rough`. */
const thorns = (x: number, y: number, r: number, rough = 40): Hazard => ({ shape: 'circle', name: 'bramble', x, y, r, rough });

const pieces: Piece[] = [];
const add = (solid: Solid, group?: string) => pieces.push({ solid, group });

// The Spore Grotto: a hollow against the north wall, two arms of overlapping thickets (each
// overlapping the next well, so the wandering edges never open a slit) round a mouth to the south.
for (const [x, y, r] of [
  [2850, 100, 240],
  [2830, 500, 220],
  [2980, 820, 200],
  [4750, 100, 240],
  [4770, 520, 220],
  [4580, 820, 200],
  // (Filling the crooks outside each arm, so they leave no pocket.)
  [2880, 720, 160],
  [4700, 720, 160],
  [2770, 310, 170],
  [4830, 320, 170],
]) {
  add(shrubs(x, y, r));
}
add(circle('stalk', 3450, 380, 40));
add(circle('stalk', 4150, 380, 40));

// Thickets of shrubbery standing out of the floor, none alike.
for (const [x, y, r] of [
  // West, north and south of the Fallen Giant.
  [560, 1550, 220],
  [790, 1680, 150],
  [520, 2650, 210],
  [760, 2730, 140],
  // Either side of the way up to the Grotto.
  [2150, 1250, 210],
  [2340, 1360, 160],
  [2040, 1470, 130],
  [2220, 1440, 130],
  [5350, 1200, 180],
  [5560, 1330, 200],
  // Either side of the way down to the Thicket.
  [2200, 2950, 220],
  [1990, 2800, 140],
  [5450, 2950, 200],
  [5250, 3080, 140],
  // East, beyond the Heartroot.
  [6950, 1550, 230],
  [7150, 1760, 160],
  [6900, 2650, 210],
  [7120, 2500, 150],
]) {
  add(shrubs(x, y, r));
}

// The Glowcap Ring: eight giant stalks round the arrival, its ways in open.
for (let i = 0; i < 8; i++) {
  const a = ((22.5 + 45 * i) * Math.PI) / 180;
  add(circle('stalk', 3800 + Math.cos(a) * 760, 2100 + Math.sin(a) * 760, 40));
}

// The Heartroot: a great trunk, five roots sprawling out from it as real roots do, each bending
// as it goes, thinning to its tip, some long and some short. Any two stay at least 58° apart,
// bends included: any closer and the wedge between them would trap the serpent (which is also
// why none puts out a shoot).
const HEART = { x: 6000, y: 2100 };
/** A point `r` out from the trunk's middle, `deg` round from east (clockwise, as y runs down). */
const fromHeart = (r: number, deg: number): [number, number] => [HEART.x + Math.cos((deg * Math.PI) / 180) * r, HEART.y + Math.sin((deg * Math.PI) / 180) * r];
/**
 * A root along a smooth curve through `path` (a Catmull-Rom spline), thinning steadily from r0 at
 * the trunk to r1 at its tip: short capsules, each starting where the last ends.
 */
const root = (path: [number, number][], r0: number, r1: number) => {
  const pts: [number, number][] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const p0 = path[Math.max(0, i - 1)];
    const p1 = path[i];
    const p2 = path[i + 1];
    const p3 = path[Math.min(path.length - 1, i + 2)];
    const steps = Math.max(2, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 60));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const spline = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
      pts.push([spline(p0[0], p1[0], p2[0], p3[0]), spline(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  pts.push(path[path.length - 1]);
  for (let i = 1; i < pts.length; i++) {
    const r = r0 + ((r1 - r0) * (i - 1)) / Math.max(1, pts.length - 2);
    add(capsule('root', Math.round(pts[i - 1][0]), Math.round(pts[i - 1][1]), Math.round(pts[i][0]), Math.round(pts[i][1]), Math.round(r)));
  }
};
// (The trunk flares wide at its foot, filling the narrow bottom of every wedge between two roots.)
add(circle('heartroot', HEART.x, HEART.y, 165));
root([fromHeart(150, 198), fromHeart(300, 192), fromHeart(460, 204), fromHeart(590, 214)], 44, 24);
root([fromHeart(150, 268), fromHeart(270, 262), fromHeart(410, 272)], 40, 26);
root([fromHeart(150, 326), fromHeart(290, 332), fromHeart(470, 322)], 42, 26);
root([fromHeart(150, 44), fromHeart(280, 38), fromHeart(440, 50)], 42, 26);
root([fromHeart(150, 110), fromHeart(300, 104), fromHeart(480, 114)], 44, 26);

// The Fallen Giant: a giant mushroom lying on its side. Its stalk lies along the floor from the
// swollen bulb it grew from to the cap, which lies on its rim, seen side on: wide across, domed
// away from the stalk, its gills facing back along it (a dome on its side, not a ball: a capsule
// across for the rim, flaring out past the dome at both ends, and a circle for the dome).
const BASE = { x: 1000, y: 2300 };
const TOP = { x: 1600, y: 2100 };
const len = Math.hypot(TOP.x - BASE.x, TOP.y - BASE.y);
const along = { x: (TOP.x - BASE.x) / len, y: (TOP.y - BASE.y) / len };
/** A point `a` on past the stalk's top, `b` across it. */
const fromTop = (a: number, b: number): [number, number] => [TOP.x + along.x * a - along.y * b, TOP.y + along.y * a + along.x * b];
add(capsule('stalk', BASE.x, BASE.y, TOP.x, TOP.y, 55));
// (The stalk swells towards its base, then into the bulb.)
add(capsule('stalk', BASE.x, BASE.y, BASE.x + along.x * 150, BASE.y + along.y * 150, 68));
add(capsule('stalk', BASE.x - along.x * 20, BASE.y - along.y * 20, BASE.x + along.x * 20, BASE.y + along.y * 20, 85));
add(capsule('cap', ...fromTop(70, -170), ...fromTop(70, 170), 85));
add(circle('cap', ...fromTop(120, 0), 175));

// The ground, bottom first: moss carpeting the Glowcap Ring, spreading out round the thickets and
// through the Grotto, mats of mycelium under the Heartroot, round the Fallen Giant and over the
// Grotto's floor, and the Luminous Pool in the north-east court (art only: it's all floor).
const gc = (name: GroundKind, x: number, y: number, r: number): GroundPatch => ({ shape: 'circle', name, x, y, r });
const gl = (name: GroundKind, ax: number, ay: number, bx: number, by: number, r: number): GroundPatch => ({ shape: 'capsule', name, ax, ay, bx, by, r });
const ground: GroundPatch[] = [
  gc('moss', 3800, 2100, 500),
  gc('moss', 650, 1620, 400),
  gc('moss', 640, 2700, 360),
  gc('moss', 2200, 1350, 390),
  gc('moss', 2130, 2900, 380),
  gc('moss', 5450, 1250, 360),
  gc('moss', 5370, 3000, 340),
  gc('moss', 7020, 1650, 390),
  gc('moss', 7000, 2600, 360),
  gc('moss', 3800, 420, 640),
  gc('mycelium', 3800, 420, 440),
  gc('mycelium', 6000, 2100, 620),
  gl('mycelium', 900, 2330, 1750, 2060, 300),
  gc('glowpool', 6500, 700, 330),
];

// Things lying about: little glowcaps sprouting by the thickets, the landmarks and the courts,
// puffballs round the Fallen Giant and in the Grotto.
const props: Prop[] = [
  { kind: 'shrooms', x: 900, y: 1450 },
  { kind: 'shrooms', x: 2450, y: 1250 },
  { kind: 'shrooms', x: 1850, y: 3000 },
  { kind: 'shrooms', x: 5150, y: 1350 },
  { kind: 'shrooms', x: 5650, y: 3050 },
  { kind: 'shrooms', x: 6750, y: 1450 },
  { kind: 'shrooms', x: 6720, y: 2750 },
  { kind: 'shrooms', x: 3200, y: 250 },
  { kind: 'shrooms', x: 4420, y: 600 },
  { kind: 'shrooms', x: 6100, y: 450 },
  { kind: 'shrooms', x: 6900, y: 950 },
  { kind: 'shrooms', x: 6250, y: 1750 },
  { kind: 'puffballs', x: 1300, y: 2500 },
  { kind: 'puffballs', x: 1950, y: 1800 },
  { kind: 'puffballs', x: 750, y: 2150 },
  { kind: 'puffballs', x: 3550, y: 700 },
  { kind: 'puffballs', x: 4100, y: 180 },
];

export const HOLLOWS: MapDef = {
  id: 'hollows',
  name: 'Mycelium Hollows',
  cell: 100,
  grid: GRID,
  landmarks: {
    '1': { name: 'The Glowcap Ring', kind: 'glowring' },
    '2': { name: 'The Heartroot', kind: 'heartroot' },
    '3': { name: 'The Fallen Giant', kind: 'fallen' },
    '4': { name: 'The Bramble Thicket', kind: 'thicket' },
    '5': { name: 'The Spore Grotto', kind: 'grotto' },
    '6': { name: 'The Luminous Pool', kind: 'pool' },
  },
  pieces,
  optional: {},
  startHeading: -Math.PI / 2,
  jitter: 10,
  roster: ['sporeling', 'puffcap', 'thornback', 'burrowViper'],
  boss: 'sporemaw',
  tip: 'Brambles sting on touch; spore vents burst where a circle glows',
  wallName: 'shrubs',
  vent: 'spores',
  ground,
  props,
  hazards: [
    // The Bramble Thicket: clumps of thorns round a glade, ways through between them.
    thorns(3150, 3350, 220),
    thorns(3850, 3250, 200),
    thorns(4550, 3400, 220),
    thorns(3450, 3950, 180),
    thorns(4250, 3950, 180),
    // Patches out in the cavern: between the Ring and the Fallen Giant and the Heartroot, either
    // side of the Grotto, and beyond the Thicket.
    thorns(2500, 2330, 130, 30),
    thorns(5120, 1880, 120, 30),
    thorns(2050, 700, 140, 35),
    thorns(5450, 600, 130, 35),
    thorns(2350, 3720, 150, 35),
    thorns(5250, 3650, 120, 35),
  ],
  vents: [
    [3800, 450],
    [2600, 1700],
    [4950, 1500],
    [1100, 1300],
    [6450, 1300],
    [1100, 2950],
    [6450, 2950],
    [2700, 2600],
    [4900, 2600],
    [2700, 3650],
    [4900, 3700],
    [6750, 2100],
  ],
  breakables: {
    small: 'glowcap',
    large: 'seedpod',
    smallCount: 150,
    smallSeed: 4813,
    // Seed pods against the boundary, in the Grotto's corners, by the thickets, by the Fallen
    // Giant, between the Heartroot's roots, in the Thicket's glade and either side of the Ring.
    largeSlots: [
      [2000, 59],
      [3250, 59],
      [4350, 59],
      [5600, 59],
      [1100, 4141],
      [2400, 4141],
      [5200, 4141],
      [6500, 4141],
      [59, 1000],
      [59, 2100],
      [7541, 1100],
      [7541, 2100],
      [7541, 3000],
      [1700, 1250],
      [5850, 1100],
      [1700, 2950],
      [5800, 3000],
      [6600, 1550],
      [6550, 2750],
      [3300, 700],
      [4250, 650],
      [1200, 1900],
      [6150, 1840],
      [5714, 2265],
      [3850, 3650],
      [3000, 2100],
      [4600, 2100],
    ],
  },
};
