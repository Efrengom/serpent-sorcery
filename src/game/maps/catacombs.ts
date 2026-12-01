import type { GroundKind, GroundPatch, Hazard, MapDef, Piece, Prop, Solid, SolidName } from './types';

/**
 * The Rimefrost Catacombs: frozen crypts below the hollows. The serpent arrives in the Bell Court,
 * ringed by pillars of ice. North, against the crypt's wall, stands the Ossuary, a hall of bones
 * with a door to each side; south, the Crypt of Kings, where the kings lie in a row of sarcophagi.
 * West, the Galleries: burial stacks standing free, broad aisles between them. East lies the
 * Frozen Lake, statues on its shore, and in the north-east corner the glacier has burst through
 * the wall at the Breach, its ice spilling out. A court in each quarter and the Bell Court are the
 * boss clearings. Ice sheets widen the serpent's turns, and icicles fall where a circle is marked.
 *
 * Each grid character is 100×100 world units (80×44 cells, 8000×4400). The ice is placed in
 * natural shapes on top (circles with wandering edges), not in grid cells.
 */
const GRID = [
  '............................##....................##............................',
  '............................##....................##............................',
  '............................##....................##............................',
  '......bbbbbbbbbbbb......................................bbbbbbbbbbbb............',
  '......bbbbbbbbbbbb.....................22...............bbbbbbbbbbbb............',
  '......bbbbbbbbbbbb......................................bbbbbbbbbbbb............',
  '......bbbbbbbbbbbb......................................bbbbbbbbbbbb............',
  '......bbbbbbbbbbbb..........##....................##....bbbbbbbbbbbb............',
  '......bbbbbbbbbbbb..........##....................##....bbbbbbbbbbbb............',
  '......bbbbbbbbbbbb..........########........########....bbbbbbbbbbbb............',
  '......bbbbbbbbbbbb..........########........########....bbbbbbbbbbbb............',
  '........................................................................66......',
  '................................................................................',
  '................................................................................',
  '.........##...##...##...........................................................',
  '.........##...##...##...........................................................',
  '.........##...##...##...........................................................',
  '.........##...##...##...........................................................',
  '.........##...##...##.............bbbbbbbbbbbb..................................',
  '##................................bbbbbbbbbbbb..................................',
  '##................................bbbbbbbbbbbb..................................',
  '##.............55.................bbbbb11bbbbb...................44.............',
  '##.............55.................bbbbb11bbbbb...................44.............',
  '##................................bbbbbbbbbbbb..................................',
  '##................................bbbbbSSbbbbb..................................',
  '.........##...##...##.............bbbbbSSbbbbb..................................',
  '.........##...##...##...........................................................',
  '.........##...##...##...........................................................',
  '.........##...##...##...........................................................',
  '.........##...##...##...........................................................',
  '................................................................................',
  '................................................................................',
  '................................................................................',
  '......bbbbbbbbbbbb..........########........########........bbbbbbbbbbbb........',
  '......bbbbbbbbbbbb..........########........########........bbbbbbbbbbbb........',
  '......bbbbbbbbbbbb..........##....................##........bbbbbbbbbbbb........',
  '......bbbbbbbbbbbb..........##....................##........bbbbbbbbbbbb........',
  '......bbbbbbbbbbbb..........................................bbbbbbbbbbbb........',
  '......bbbbbbbbbbbb..........................................bbbbbbbbbbbb........',
  '......bbbbbbbbbbbb..........................................bbbbbbbbbbbb........',
  '......bbbbbbbbbbbb..........................................bbbbbbbbbbbb........',
  '............................##.........33.........##............................',
  '............................##....................##............................',
  '............................##....................##............................',
];

const circle = (name: SolidName, x: number, y: number, r: number): Solid => ({ shape: 'circle', name, x, y, r });
const rect = (name: SolidName, x0: number, y0: number, x1: number, y1: number): Solid => ({ shape: 'rect', name, x0, y0, x1, y1 });
/** A sheet of ice, its edge wandering in and out by up to `rough`. */
const ice = (x: number, y: number, r: number, rough = 40): Hazard => ({ shape: 'circle', name: 'ice', x, y, r, rough });

const pieces: Piece[] = [];
const add = (solid: Solid, group?: string) => pieces.push({ solid, group });

// The Bell Court: eight pillars of ice round the arrival, its ways in open between them.
for (let i = 0; i < 8; i++) {
  const a = ((22.5 + 45 * i) * Math.PI) / 180;
  add(circle('icePillar', 4000 + Math.cos(a) * 780, 2200 + Math.sin(a) * 780, i % 2 === 0 ? 38 : 32));
}

// The crypt's arms: colonnades lining the way from the Galleries to the Bell Court, and on to the lake.
for (const x of [2450, 2850, 5150, 5550]) for (const y of [1800, 2600]) add(circle('column', x, y, 40));

// The Ossuary's row of columns down its middle.
for (const x of [3400, 3800, 4200, 4600]) add(circle('column', x, 450, 40));

// The Crypt of Kings: four sarcophagi, two either side of the aisle from its north door.
for (const x of [3300, 3700, 4300, 4700]) add(rect('sarcophagus', x - 70, 3780, x + 70, 4060));

// The Breach: the glacier, burst in through the north-east corner.
add(circle('glacier', 7900, 200, 450));
add(circle('glacier', 7500, 100, 320));
add(circle('glacier', 7800, 750, 330));
add(circle('glacier', 7350, 450, 230));
// (Filling the crook between the last two, so it leaves no slit.)
add(circle('glacier', 7550, 650, 190));

// Statues frozen on the lake's shore (optional).
add(circle('statue', 5880, 1650, 50), 'statues');
add(circle('statue', 7450, 2950, 50), 'statues');

// The ground, bottom first: snow blown in through the Breach, worn causeways down the arms and to
// the halls' doors, ledger stones over the dead in the halls and the Galleries, the Ossuary's drifts
// of bones, the Bell Court's ringed paving and the royal runner down the Crypt of Kings (art only:
// it's all floor).
const gc = (name: GroundKind, x: number, y: number, r: number): GroundPatch => ({ shape: 'circle', name, x, y, r });
const gr = (name: GroundKind, x0: number, y0: number, x1: number, y1: number): GroundPatch => ({ shape: 'rect', name, x0, y0, x1, y1 });
const gl = (name: GroundKind, ax: number, ay: number, bx: number, by: number, r: number): GroundPatch => ({ shape: 'capsule', name, ax, ay, bx, by, r });
const ground: GroundPatch[] = [
  gc('snow', 7050, 850, 560),
  gc('snow', 7650, 1350, 360),
  gl('snow', 6150, 120, 6950, 260, 230),
  gc('snow', 7850, 1750, 260),
  gl('worn', 2350, 2200, 3300, 2200, 240),
  gl('worn', 4700, 2200, 5650, 2200, 240),
  gl('worn', 4000, 1150, 4000, 1600, 230),
  gl('worn', 4000, 2800, 4000, 3250, 230),
  gr('graves', 3000, 0, 5000, 900),
  gr('graves', 3000, 3500, 5000, 4400),
  gr('graves', 650, 1250, 2350, 3150),
  gl('bones', 3100, 90, 4900, 90, 120),
  gc('bones', 3130, 780, 140),
  gc('bones', 4870, 780, 140),
  gc('bones', 3130, 330, 110),
  gc('bones', 4870, 330, 110),
  gc('rings', 4000, 2200, 640),
  gr('carpet', 3880, 3330, 4120, 4370),
];

// Things lying about: skulls heaped along the Ossuary's walls, bones at the feet of the Galleries'
// stacks, broken ice and fallen masonry where the glacier burst in, ice broken on the lake's shore.
const props: Prop[] = [
  { kind: 'skulls', x: 3300, y: 70 },
  { kind: 'skulls', x: 3700, y: 70 },
  { kind: 'skulls', x: 4300, y: 70 },
  { kind: 'skulls', x: 4700, y: 70 },
  { kind: 'skulls', x: 3070, y: 600 },
  { kind: 'skulls', x: 4930, y: 600 },
  { kind: 'bones', x: 1000, y: 1960 },
  { kind: 'bones', x: 2000, y: 1960 },
  { kind: 'bones', x: 1500, y: 2440 },
  { kind: 'bones', x: 1000, y: 3060 },
  { kind: 'bones', x: 2000, y: 1340 },
  { kind: 'skulls', x: 1500, y: 1370 },
  { kind: 'skulls', x: 2000, y: 3070 },
  { kind: 'bones', x: 3200, y: 3600 },
  { kind: 'bones', x: 4800, y: 4300 },
  { kind: 'iceChunks', x: 6950, y: 650 },
  { kind: 'iceChunks', x: 7100, y: 1050 },
  { kind: 'iceChunks', x: 6750, y: 300 },
  { kind: 'iceChunks', x: 7650, y: 1150 },
  { kind: 'iceChunks', x: 7500, y: 1600 },
  { kind: 'blocks', x: 6900, y: 900 },
  { kind: 'blocks', x: 7300, y: 1500, a: Math.PI },
  { kind: 'blocks', x: 7050, y: 300, a: Math.PI },
  { kind: 'iceChunks', x: 6000, y: 2400 },
  { kind: 'iceChunks', x: 7400, y: 2600 },
];

export const CATACOMBS: MapDef = {
  id: 'catacombs',
  name: 'Rimefrost Catacombs',
  cell: 100,
  grid: GRID,
  landmarks: {
    '1': { name: 'The Bell Court', kind: 'bellcourt' },
    '2': { name: 'The Ossuary', kind: 'ossuary' },
    '3': { name: 'The Crypt of Kings', kind: 'kings' },
    '4': { name: 'The Frozen Lake', kind: 'lake' },
    '5': { name: 'The Galleries', kind: 'galleries' },
    '6': { name: 'The Breach', kind: 'breach' },
  },
  pieces,
  optional: { statues: 0.7 },
  startHeading: -Math.PI / 2,
  jitter: 10,
  roster: ['rattler', 'frostArcher', 'golem', 'wraith'],
  boss: 'rimecoil',
  tip: 'Ice sheets widen your turns; icicles fall where a circle is marked',
  wallName: 'crypt',
  vent: 'icicle',
  ground,
  props,
  hazards: [
    // The Frozen Lake, in four lobes.
    ice(6500, 2100, 420, 50),
    ice(6950, 2450, 360, 45),
    ice(6550, 2650, 300),
    ice(6950, 1800, 280),
    // Ice spilling out of the Breach.
    ice(7250, 1250, 200),
    // Frost across the Galleries' middle aisle, down the Crypt's aisle, and out in the open north-west and south-west.
    ice(1550, 2200, 170, 35),
    ice(4000, 4150, 150, 30),
    ice(2350, 550, 180),
    ice(2350, 3850, 180),
  ],
  vents: [
    [2400, 1300],
    [5600, 1300],
    [2400, 3100],
    [5600, 3100],
    [3500, 1250],
    [4500, 3150],
    [700, 2200],
    [1550, 1250],
    [1550, 3150],
    [5700, 2200],
    [7650, 2200],
    [6500, 3150],
  ],
  breakables: {
    small: 'frostUrn',
    large: 'coffin',
    smallCount: 150,
    smallSeed: 6011,
    // Coffins against the boundary, in the halls' corners, either side of the Bell Court and on the lake's shore.
    largeSlots: [
      [1200, 59],
      [2400, 59],
      [5600, 59],
      [6800, 59],
      [1200, 4341],
      [2400, 4341],
      [5600, 4341],
      [6800, 4341],
      [59, 1400],
      [59, 3000],
      [7941, 1700],
      [7941, 3000],
      [3033, 59],
      [4967, 59],
      [3033, 867],
      [4967, 867],
      [3033, 3533],
      [4967, 3533],
      [3033, 4341],
      [4967, 4341],
      [2900, 2200],
      [5100, 2200],
      [5900, 2600],
      [7600, 1600],
    ],
  },
};
