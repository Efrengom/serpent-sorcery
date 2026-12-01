import type { GroundKind, GroundPatch, Hazard, MapDef, Piece, Solid, SolidName } from './types';

/**
 * The Ember Depths: a volcanic cavern below the ruins, its basalt cliffs stepping in from every
 * side. The serpent arrives in the Caldera, a crater ringed by basalt columns. Lava pours from
 * the Lava Falls at the top of the cavern into a river that winds south to the far edge under
 * three stone bridges; east of it stand the walls of an old Forge and a field of Obsidian
 * Spires, and in the south-west the Molten Lake lies in two lobes either side of a causeway. Pools
 * of lava and eruption vents dot the floor. The Caldera, a court by the falls, the Forge's yard,
 * a court beside the Spires and one south of the middle bridge are the boss clearings.
 *
 * Each grid character is 100×100 world units (72×40 cells, 7200×4000). The lava is placed in
 * natural shapes on top (circles and capsules), not in grid cells.
 */
const GRID = [
  '####.......................................###....................######',
  '####.......................................###....................######',
  '####.......................................###....................######',
  '####..............................................................######',
  '........................................................................',
  '...................bbbbbbbbbbb..........................................',
  '...................bbbbbbbbbbb.....22...........xxxxxxxxxxxx............',
  '...................bbbbbbbbbbb..................x..........xbbbbbbbbbb..',
  '.....###...........bbbbbbbbbbb..................x..........xbbbbbbbbbb..',
  '.....###...........bbbbbbbbbbb..............................bbbbbbbbbb..',
  '.....###...........bbbbbbbbbbb.......................33.....bbbbbbbbbb..',
  '......###..........bbbbbbbbbbb.......................33.....bbbbbbbbbb..',
  '................................................x..........xbbbbbbbbbb..',
  '................................................x..........xbbbbbbbbbb..',
  '..........................###...................xxxxx...xxxx............',
  '..........................###...........................................',
  '.........bbbbbbbbbbbb.....###...........................................',
  '.........bbbbbbbbbbbb....###..........................................##',
  '.........bbbbbbbbbbbb.................................................##',
  '##.......bbbbb11bbbbb.......................###.......................##',
  '##.......bbbbb11bbbbb.......................###.......................##',
  '##.......bbbbbbbbbbbb.......................###.......................##',
  '.........bbbbbSSbbbbb........................###........................',
  '.........bbbbbSSbbbbb...................................................',
  '........................................................................',
  '............................................................bbbbbbbbbbb.',
  '.....................###....................................bbbbbbbbbbb.',
  '.....................###....................................bbbbbbbbbbb.',
  '.....................###....................................bbbbbbbbbbb.',
  '........................bbbbbbbbbbb.........................bbbbbbbbbbb.',
  '........................bbbbbbbbbbb.........................bbbbbbbbbbb.',
  '........................bbbbbbbbbbb.................44......bbbbbbbbbbb.',
  '........................bbbbbbbbbbb.....................................',
  '..............55........bbbbbbbbbbb.....................................',
  '........................bbbbbbbbbbb.....................................',
  '........................bbbbbbbbbbb.....................................',
  '####...............................................................#####',
  '####...............................................................#####',
  '####...........................................#####...............#####',
  '####...........................................#####...............#####',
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
const rect = (name: SolidName, x0: number, y0: number, x1: number, y1: number): Solid => ({ shape: 'rect', name, x0, y0, x1, y1 });
/** A pool of lava, its shore wandering in and out by up to `rough`. */
const pool = (x: number, y: number, r: number, rough = 40): Hazard => ({ shape: 'circle', name: 'lava', x, y, r, rough });

/**
 * The river of lava, from under the falls' lip to the south edge: each point and the width of the
 * stretch from it to the next. Its stretches share their ends, so it runs unbroken (and the live
 * art carries its crust down the whole length). It narrows under the three bridges.
 */
const RIVER: [x: number, y: number, r: number][] = [
  [3600, -40, 200],
  [3600, 360, 150],
  [3470, 950, 140],
  [3445, 1225, 140],
  [3420, 1500, 155],
  [3560, 1850, 140],
  [3560, 2135, 140],
  [3560, 2420, 155],
  [3760, 2780, 140],
  [3795, 3055, 140],
  [3820, 3330, 150],
  [3720, 3650, 150],
  [3780, 4040, 0],
];
const river = (pad: number, rough: number): { ax: number; ay: number; bx: number; by: number; r: number; rough: number }[] =>
  RIVER.slice(0, -1).map(([ax, ay, r], i) => ({ ax, ay, bx: RIVER[i + 1][0], by: RIVER[i + 1][1], r: r + pad, rough }));

const pieces: Piece[] = [];
const add = (solid: Solid, group?: string) => pieces.push({ solid, group });

// The Caldera: eight basalt columns ring the crater, the ways in open between them.
for (let i = 0; i < 8; i++) {
  const a = ((22.5 + 45 * i) * Math.PI) / 180;
  add(circle('basalt', 1500 + Math.cos(a) * 820, 2000 + Math.sin(a) * 820, i % 2 === 0 ? 40 : 34));
}

// The Obsidian Spires: three staggered rows, each spire its own girth.
for (let row = 0; row < 3; row++) {
  for (let col = 0; col < 4; col++) {
    const x = 4650 + col * 340 + (row % 2) * 170;
    add(circle('spire', x, 2760 + row * 320, [40, 50, 36, 46][(row + col) % 4]));
  }
}

// The lip of rock the Lava Falls pour over, at the head of the cavern: the river starts under it.
add(rect('falls', 3380, 0, 3820, 110));

// The Forge's furnace against its north wall, and its anvil before it.
add(rect('furnace', 5300, 700, 5600, 800));
add(rect('anvil', 5320, 1020, 5480, 1100));

// Columns standing alone, and optional ridges of cooled lava and outlying columns.
add(circle('basalt', 4300, 1400, 38));
add(capsule('ridge', 5200, 2100, 5450, 2300, 34), 'ridges');
add(capsule('ridge', 4150, 3000, 4380, 3220, 34), 'ridges');
add(circle('basalt', 6240, 1530, 40), 'eastColumns');
add(circle('basalt', 6300, 2350, 34), 'eastColumns');

// The ground, bottom first: ash in drifts, cinder banks along the river and round the pools and
// Spires, the Caldera's crater floor of basalt columns, and the Forge's floor and yard (art only:
// it's all floor).
const gc = (name: GroundKind, x: number, y: number, r: number): GroundPatch => ({ shape: 'circle', name, x, y, r });
const gr = (name: GroundKind, x0: number, y0: number, x1: number, y1: number): GroundPatch => ({ shape: 'rect', name, x0, y0, x1, y1 });
const gl = (name: GroundKind, ax: number, ay: number, bx: number, by: number, r: number): GroundPatch => ({ shape: 'capsule', name, ax, ay, bx, by, r });
const ground: GroundPatch[] = [
  gc('ash', 1500, 3200, 650),
  gc('ash', 700, 650, 420),
  gc('ash', 6350, 2050, 380),
  gc('ash', 5200, 380, 300),
  ...river(170, 0).map((s) => gl('cinder', s.ax, s.ay, s.bx, s.by, s.r)),
  gc('cinder', 4450, 3620, 300),
  gc('cinder', 2900, 2300, 280),
  gc('cinder', 1150, 700, 260),
  gr('cinder', 4550, 2600, 5850, 3550),
  gc('basalt', 1500, 2000, 640),
  gr('worn', 4900, 700, 5900, 1400),
  gr('cracked', 6000, 700, 7000, 1400),
];

export const EMBER: MapDef = {
  id: 'ember',
  name: 'Ember Depths',
  cell: 100,
  grid: GRID,
  landmarks: {
    '1': { name: 'The Caldera', kind: 'caldera' },
    '2': { name: 'The Lava Falls', kind: 'falls' },
    '3': { name: 'The Forge', kind: 'forge' },
    '4': { name: 'The Obsidian Spires', kind: 'spires' },
    '5': { name: 'The Molten Lake', kind: 'lavaLake' },
  },
  pieces,
  optional: { ridges: 0.6, eastColumns: 0.5 },
  startHeading: -Math.PI / 2,
  jitter: 10,
  roster: ['imp', 'pyromancer', 'magmaBrute', 'salamander'],
  boss: 'pyrecoil',
  tip: 'Lava burns on touch; vents erupt where a circle glows',
  wallName: 'cliff',
  vent: 'vent',
  ground,
  hazards: [
    // The falls' pool, and the river winding south from under the falls to the far edge.
    pool(3600, 380, 250, 45),
    ...river(0, 40).map((s): Hazard => ({ shape: 'capsule', name: 'lava', ...s })),
    // The Molten Lake's two lobes, the causeway between them.
    pool(950, 3250, 230, 50),
    pool(1200, 3380, 180, 45),
    pool(1850, 3250, 230, 50),
    pool(2100, 3370, 180, 45),
    // Pools about the floor, most with a smaller one run into them.
    pool(2850, 2250, 150),
    pool(2960, 2380, 110, 35),
    pool(6500, 1800, 160),
    pool(6420, 1930, 90, 30),
    pool(4400, 3600, 140),
    pool(4560, 3700, 100, 35),
    pool(1150, 700, 150),
    pool(1255, 805, 85, 30),
  ],
  // The three bridges over the river.
  bridges: [
    { x0: 3220, y0: 1113, x1: 3680, y1: 1337 },
    { x0: 3320, y0: 2015, x1: 3800, y1: 2255 },
    { x0: 3560, y0: 2943, x1: 4030, y1: 3167 },
  ],
  vents: [
    [500, 1550],
    [2350, 1400],
    [2050, 2470],
    [4150, 1650],
    [4350, 800],
    [6450, 400],
    [6650, 2350],
    [6200, 3550],
    [4500, 2450],
    [3050, 3800],
    [1000, 2650],
    [2300, 300],
  ],
  breakables: {
    small: 'geode',
    large: 'brazier',
    smallCount: 150,
    smallSeed: 2718,
    // Braziers in the Forge's corners, flush against the boundary, and in open ground by the Caldera, the river and the Spires.
    largeSlots: [
      [4928, 728],
      [5872, 728],
      [4928, 1372],
      [5872, 1372],
      [2300, 59],
      [3150, 59],
      [4800, 59],
      [5600, 59],
      [1800, 3941],
      [2800, 3941],
      [4300, 3941],
      [5500, 3941],
      [59, 1700],
      [59, 2400],
      [59, 3200],
      [7141, 1300],
      [7141, 2700],
      [2700, 1300],
      [600, 2100],
      [4200, 3300],
      [3250, 2200],
      [5300, 1700],
      [6200, 1700],
      [700, 2900],
    ],
  },
};
