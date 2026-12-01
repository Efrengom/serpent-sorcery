import type { GroundKind, GroundPatch, MapDef, Piece, Prop, Solid, SolidName } from './types';

/**
 * The Sunken Ruins: a temple city half sunk into the marsh. The serpent starts in the Rune Plaza
 * at its heart, a round court ringed by broken pillars, with a way out on every side:
 * - north, an avenue of pillars climbs to the Temple Steps and the temple's open doorway, between
 *   two ruined houses;
 * - west, under a fallen archway, the Collapsed Hall, its walls half fallen, pillars and rubble
 *   still inside;
 * - east, past an obelisk, the Fallen Colossus lies across its courtyard, its head broken off and
 *   rolled away;
 * - south-west, the Drowned Garden's flooded terraces round a broken fountain; south, the Broken
 *   Gate's two towers; south-east, the cistern's sunken pool between two broken colonnades.
 * Four walled courts in the corners and the plaza are the boss clearings. No hazards: this is
 * where players learn that stone hurts.
 *
 * Each grid character is 100×100 world units (64×36 cells, 6400×3600). `#` walls stand; `x`
 * walls have fallen to rubble-topped stumps (as solid, drawn lower).
 */
const GRID = [
  '..............x.........################.........x..............',
  '.bbbbbbbbbbbb.x.........######....######.........x.bbbbbbbbbbbb.',
  '.bbbbbbbbbbbb.x.........######....######.........x.bbbbbbbbbbbb.',
  '.bbbbbbbbbbbb.x.........######....######.........x.bbbbbbbbbbbb.',
  '.bbbbbbbbbbbb..................22..................bbbbbbbbbbbb.',
  '.bbbbbbbbbbbb..................22..................bbbbbbbbbbbb.',
  '.bbbbbbbbbbbb.....xxxxx..................xxxxx.....bbbbbbbbbbbb.',
  '.bbbbbbbbbbbb.x...x...x..................x...x...x.bbbbbbbbbbbb.',
  '.bbbbbbbbbbbb.x...x...x..................x...x...x.bbbbbbbbbbbb.',
  '..............x...x...x..................x...x...x..............',
  'xxxxx....xxxxxx...x...x..................x...x...xxxxxx....xxxxx',
  '................................................................',
  '................................................................',
  '................................................................',
  '...#####...xxxxxx#...#....bbbbbbbbbbbb..........................',
  '...#.............#...#....bbbbbbbbbbbb..........................',
  '...#......................bbbbbbbbbbbb..........................',
  '..........................bbbbb11bbbbb..............44..........',
  '..........3...............bbbbb11bbbbb..........................',
  '.................#........bbbbbbbbbbbb..........................',
  '...#.............#...#....bbbbbSSbbbbb..........................',
  '...#.............#...#....bbbbbSSbbbbb..........................',
  '...#xxx...########..............................................',
  '................................................................',
  '................................................................',
  '....................xxxxx.......................................',
  'xxxxx....xxxxxx..................................xxxxxx....xxxxx',
  '..............x...x.55...........................x..............',
  '.bbbbbbbbbbbb.x...x.55...........................x.bbbbbbbbbbbb.',
  '.bbbbbbbbbbbb.....x.........###66.###..............bbbbbbbbbbbb.',
  '.bbbbbbbbbbbb............xxx###66.###xxx...........bbbbbbbbbbbb.',
  '.bbbbbbbbbbbb...............###...###..............bbbbbbbbbbbb.',
  '.bbbbbbbbbbbb.x..................................x.bbbbbbbbbbbb.',
  '.bbbbbbbbbbbb.x...x..............................x.bbbbbbbbbbbb.',
  '.bbbbbbbbbbbb.x...x..............................x.bbbbbbbbbbbb.',
  '..............x...x..............................x..............',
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

const pieces: Piece[] = [];
const add = (solid: Solid, group?: string) => pieces.push({ solid, group });

// The Rune Plaza: eight broken pillars ring the summoning circle, the causeways running out between them.
for (let i = 0; i < 8; i++) {
  const a = ((22.5 + 45 * i) * Math.PI) / 180;
  add(circle('pillar', 3200 + Math.cos(a) * 820, 1800 + Math.sin(a) * 820, 34));
}

// The avenue up to the Temple Steps: two rows of pillars.
for (const x of [2600, 3800]) for (const y of [650, 870]) add(circle('pillar', x, y, 32));

// The Collapsed Hall: two pillars still stand, rubble heaped in the corners where the roof came down.
add(circle('pillar', 750, 1850, 30));
add(circle('pillar', 1350, 1850, 30));
add(circle('rubble', 1640, 1570, 70));
add(circle('rubble', 440, 2150, 60));

// The west street runs under an archway: its two piers are grid walls, its arch lies fallen.

// The east street: an obelisk, still standing.
add(circle('obelisk', 4250, 1800, 55));

// The Fallen Colossus, broken at the ankles: its feet still stand on their plinth, and the rest
// lies face down across the courtyard, legs together and arms at its sides, its head broken off
// at the neck and rolled away east. Its pieces touch along their length, so it leaves no slits.
add(rect('colossus', 4500, 1540, 4700, 1870));
add(capsule('colossus', 4740, 1645, 5130, 1650, 60));
add(capsule('colossus', 4740, 1765, 5130, 1760, 60));
add(capsule('colossus', 5130, 1705, 5470, 1705, 125));
add(capsule('colossus', 5470, 1585, 5470, 1825, 72));
add(capsule('colossus', 5440, 1530, 5110, 1545, 48));
add(capsule('colossus', 5440, 1880, 5110, 1865, 48));
add(circle('colossus', 6060, 2120, 120));

// The Drowned Garden: its fountain, broken.
add(circle('fountain', 2200, 2930, 90));

// The cistern: a sunken pool between two colonnades, one pillar of each fallen (which, varies).
for (const y of [2480, 3200]) {
  for (const x of [4100, 4400, 4700]) add(circle('pillar', x, y, 32), x === 4400 ? undefined : `cistern${y}${x > 4400 ? 'E' : 'W'}`);
}

// The ground, bottom first: silt the marsh left, broken flagstones, moss, the worn causeways, the
// mosaics and the temple steps, then standing water over everything (art only: it's all floor).
const gc = (name: GroundKind, x: number, y: number, r: number): GroundPatch => ({ shape: 'circle', name, x, y, r });
const gr = (name: GroundKind, x0: number, y0: number, x1: number, y1: number): GroundPatch => ({ shape: 'rect', name, x0, y0, x1, y1 });
const gl = (name: GroundKind, ax: number, ay: number, bx: number, by: number, r: number): GroundPatch => ({ shape: 'capsule', name, ax, ay, bx, by, r });
const ground: GroundPatch[] = [
  gl('silt', 400, 3470, 1700, 3430, 170),
  gl('silt', 4750, 3460, 6150, 3500, 160),
  gc('silt', 1500, 2620, 230),
  gc('silt', 5900, 1300, 260),
  gc('cracked', 700, 520, 400),
  gc('cracked', 5700, 520, 400),
  gr('cracked', 5150, 2850, 6250, 3450),
  gc('cracked', 4800, 1250, 220),
  gc('moss', 330, 260, 230),
  gc('moss', 6080, 300, 200),
  gr('moss', 1900, 700, 2200, 1100),
  gr('moss', 4200, 700, 4500, 1100),
  gc('moss', 480, 2120, 170),
  gc('moss', 5300, 1760, 520),
  gr('moss', 1850, 2600, 2750, 3550),
  gc('moss', 4400, 2850, 420),
  gl('worn', 3200, 1020, 3200, 600, 250),
  gl('worn', 3250, 2580, 3250, 3600, 170),
  gl('worn', 2420, 1800, 1760, 1750, 170),
  gl('worn', 3980, 1800, 4520, 1760, 150),
  gc('mosaic', 3200, 1800, 720),
  gr('mosaic', 400, 1500, 1700, 2200),
  gr('mosaic', 3000, 100, 3400, 400),
  gr('steps', 2700, 400, 3700, 540),
  gc('water', 2200, 2930, 240),
  gr('water', 1950, 3080, 2650, 3420),
  gr('water', 4180, 2600, 4620, 3080),
  gc('water', 1380, 3280, 120),
  gc('water', 900, 1170, 90),
  gc('water', 5650, 2560, 100),
  gc('water', 3880, 2360, 80),
];

// Things lying about: the arch's fallen stones, masonry, broken pots.
const props: Prop[] = [
  { kind: 'archStones', x: 2160, y: 1790 },
  { kind: 'archStones', x: 2290, y: 1700, a: Math.PI },
  { kind: 'blocks', x: 2050, y: 1160 },
  { kind: 'blocks', x: 4350, y: 1160, a: Math.PI },
  { kind: 'blocks', x: 2950, y: 2760 },
  { kind: 'blocks', x: 3600, y: 3380, a: Math.PI },
  { kind: 'blocks', x: 900, y: 2140 },
  { kind: 'blocks', x: 4640, y: 2120, a: Math.PI },
  { kind: 'shards', x: 1960, y: 820 },
  { kind: 'shards', x: 4440, y: 920 },
  { kind: 'shards', x: 1860, y: 2660 },
  { kind: 'shards', x: 3060, y: 260 },
  { kind: 'blocks', x: 5820, y: 1960, a: Math.PI },
];

// Optional clusters, varied per run.
add(circle('pillar', 4400, 1350, 32), 'eastPillars');
add(circle('pillar', 4400, 2250, 32), 'eastPillars');

export const RUINS: MapDef = {
  id: 'ruins',
  name: 'Sunken Ruins',
  cell: 100,
  grid: GRID,
  landmarks: {
    '1': { name: 'Rune Plaza', kind: 'plaza' },
    '2': { name: 'The Temple Steps', kind: 'steps' },
    '3': { name: 'The Collapsed Hall', kind: 'hall' },
    '4': { name: 'The Fallen Colossus', kind: 'colossus' },
    '5': { name: 'The Drowned Garden', kind: 'garden' },
    '6': { name: 'The Broken Gate', kind: 'gate' },
  },
  pieces,
  optional: { eastPillars: 0.5, cistern2480W: 0.75, cistern2480E: 0.75, cistern3200W: 0.75, cistern3200E: 0.75 },
  startHeading: -Math.PI / 2,
  jitter: 10,
  roster: ['chaser', 'caster', 'brute', 'rival'],
  boss: 'ouroboros',
  tip: 'Stone hurts to run into, but it stops enemy shots',
  wallName: 'wall',
  vent: 'vent',
  hazards: [],
  vents: [],
  ground,
  props,
  breakables: {
    small: 'urn',
    large: 'reliquary',
    smallCount: 140,
    smallSeed: 1729,
    // Reliquaries stand flush against walls (no gap to get stuck in) or in open ground: in the
    // hall, the houses and the temple's doorway, by the gate towers, the archway's piers, the
    // colossus, the obelisk and the cistern, in the garden, and along the boundary beside the courts.
    largeSlots: [
      [460, 1560],
      [1050, 1540],
      [1050, 2160],
      [1640, 2140],
      [2050, 760],
      [4350, 760],
      [3060, 160],
      [3340, 160],
      [59, 1250],
      [59, 1850],
      [59, 2450],
      [6341, 1300],
      [6341, 2400],
      [1650, 59],
      [4750, 59],
      [2000, 3541],
      [4400, 3541],
      [2760, 3050],
      [3640, 3050],
      [4460, 1470],
      [6060, 2272],
      [2150, 1372],
      [2150, 2228],
      [4250, 1890],
      [1900, 3150],
      [2450, 2700],
      [4872, 2750],
    ],
  },
};
