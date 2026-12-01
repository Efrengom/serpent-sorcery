/** Each area's floor and stonework colours, and the colours of looks shared between areas. */

import { PX } from '../palette';
import type { SolidName } from '../../maps/types';

/** The themed colours of one area's floor and stonework. */
export interface FloorPalette {
  grout: string;
  void: string;
  stone0: string;
  stone1: string;
  stone2: string;
  stone3: string;
  stoneHi: string;
  wall0: string;
  wall1: string;
  wall2: string;
  wallHi: string;
  /** Carved stone: statues and the colossus. */
  carve0: string;
  carve1: string;
  carve2: string;
  carveHi: string;
  moss0: string;
  moss1: string;
  rune: string;
  runeHi: string;
  mush: string;
  mushDim: string;
  torchGlow: string;
  torchGlow2: string;
  /** Glowing lava in the cracks (the Ember Depths), or null for plain grout. */
  lava: string | null;
  lavaHot: string | null;
  /** What the floor is: flagstones, or bare earth (the Hollows). */
  ground: 'flag' | 'soil';
  /** How the grid's walls are built: brick courses, dense shrubbery, crypt masonry or basalt. */
  walls: 'brick' | 'shrubs' | 'crypt' | 'basalt';
  /** Rime frosting the flagstones (the Catacombs), or null. */
  frost: string | null;
}

export const RUINS: FloorPalette = {
  grout: PX.grout,
  void: PX.void,
  stone0: PX.stone0,
  stone1: PX.stone1,
  stone2: PX.stone2,
  stone3: PX.stone3,
  stoneHi: PX.stoneHi,
  wall0: PX.wall0,
  wall1: PX.wall1,
  wall2: PX.wall2,
  wallHi: PX.wallHi,
  carve0: '#2f2550',
  carve1: '#4a3d75',
  carve2: '#62538e',
  carveHi: '#8f7fc2',
  moss0: PX.moss0,
  moss1: PX.moss1,
  rune: PX.rune,
  runeHi: PX.runeHi,
  mush: PX.mush,
  mushDim: PX.mushDim,
  torchGlow: PX.torchGlow,
  torchGlow2: PX.torchGlow2,
  lava: null,
  lavaHot: null,
  ground: 'flag',
  walls: 'brick',
  frost: null,
};

/** The Ember Depths: scorched red-brown stone, ash instead of moss, embers and lava cracks. */
const EMBER: FloorPalette = {
  grout: '#1a0806',
  void: '#120504',
  stone0: '#2a0f0a',
  stone1: '#3a1610',
  stone2: '#471c14',
  stone3: '#55241a',
  stoneHi: '#6e3524',
  wall0: '#150d0d',
  wall1: '#2c2020',
  wall2: '#423030',
  wallHi: '#76564a',
  carve0: '#4a1e12',
  carve1: '#6a301e',
  carve2: '#86432a',
  carveHi: '#b8683e',
  moss0: '#2e1410',
  moss1: '#45201a',
  rune: '#6a2a16',
  runeHi: '#c0522a',
  mush: '#ffb35c',
  mushDim: '#a8441a',
  torchGlow: '#4a1c12',
  torchGlow2: '#622616',
  lava: '#d8461c',
  lavaHot: '#ffb35c',
  ground: 'flag',
  walls: 'basalt',
  frost: null,
};

/**
 * The Mycelium Hollows: teal-black earth (no flagstones) laced with glowing threads and moss,
 * walls of dense shrubbery (foliage tones, so every rim and edge reads as leaves), magenta
 * glowcaps where floor meets undergrowth.
 */
const HOLLOWS: FloorPalette = {
  grout: '#06100f',
  void: '#040a0a',
  stone0: '#0a1716',
  stone1: '#0e1f1d',
  stone2: '#122724',
  stone3: '#17302c',
  stoneHi: '#22433b',
  wall0: '#06140f',
  wall1: '#0f2c1e',
  wall2: '#1c4c30',
  wallHi: '#4a9a5a',
  carve0: '#1a2a26',
  carve1: '#2a4038',
  carve2: '#3a564c',
  carveHi: '#5a8070',
  moss0: '#123a2c',
  moss1: '#1c5a3e',
  rune: '#1d5e54',
  runeHi: '#5ff0cc',
  mush: '#ff8ad8',
  mushDim: '#8a2a74',
  torchGlow: '#123a36',
  torchGlow2: '#1a524a',
  lava: null,
  lavaHot: null,
  ground: 'soil',
  walls: 'shrubs',
  frost: null,
};

/** The Rimefrost Catacombs: navy flagstones under drifts of rime, crypt masonry, cold blue light. */
const CATACOMBS: FloorPalette = {
  grout: '#080d1a',
  void: '#060a14',
  stone0: '#121a2c',
  stone1: '#19233a',
  stone2: '#1f2b46',
  stone3: '#263452',
  stoneHi: '#33466a',
  wall0: '#0a0f1e',
  wall1: '#1f2840',
  wall2: '#2e3a58',
  wallHi: '#7a96c4',
  carve0: '#26304a',
  carve1: '#3a4664',
  carve2: '#525f82',
  carveHi: '#94a8cc',
  moss0: '#2a3c5e',
  moss1: '#3e5682',
  rune: '#2c4472',
  runeHi: '#7fb2ff',
  mush: '#cfeeff',
  mushDim: '#4a78b0',
  torchGlow: '#1c2a4c',
  torchGlow2: '#25386a',
  lava: null,
  lavaHot: null,
  ground: 'flag',
  walls: 'crypt',
  frost: '#3c5078',
};

/** Indexed by the map's area (see MAP_AREAS): Ruins, Ember Depths, Hollows, Catacombs. */
export const PALETTES = [RUINS, EMBER, HOLLOWS, CATACOMBS];

/** Stone (or wood, fungus and ice) with a look of its own (dark, mid, light, rim-lit), whatever the area. */
export const STONE_LOOKS: Partial<Record<SolidName, [string, string, string, string]>> = {
  basalt: ['#1e1414', '#3a2a28', '#5a4440', '#8a6a60'],
  spire: ['#08040a', '#160e1c', '#2a1e36', '#9a88c0'],
  ridge: ['#180a08', '#2e1610', '#4a2a22', '#7a4a3a'],
  anvil: ['#25222c', '#3a3640', '#55505e', '#8a8494'],
  // The Hollows: glowcap tops, bark, and the Fallen Giant's cap.
  stalk: ['#0a2224', '#163e3c', '#215c56', '#7ef0d6'],
  heartroot: ['#140a0c', '#2e1c1c', '#4a2e28', '#86604a'],
  root: ['#140a0c', '#2e1c1c', '#4a2e28', '#7a5644'],
  cap: ['#2a0828', '#5a1450', '#86286f', '#ff8ad8'],
  // The Catacombs: ice and crypt stone.
  icePillar: ['#16305a', '#3a70b8', '#7fb2ff', '#eaf8ff'],
  sarcophagus: ['#1a2032', '#323c56', '#4e5a78', '#9fb4d8'],
  glacier: ['#0e2450', '#2c5ca4', '#5288cc', '#e2eefa'],
  // The Ruins: the colossus, weathered grey-violet.
  colossus: ['#211936', '#372c52', '#4c416c', '#7568a0'],
};
/** The Fallen Giant's stalk, lying on the floor: pale and fibrous. */
export const FALLEN_STALK: [string, string, string, string] = ['#3a3630', '#6e685a', '#9a9480', '#d8d2b8'];
/** Glowing bits of the Hollows' solids: a glowcap's lip and spots, the Heartroot's heart and veins. */
export const GLOW = { lip: '#5ff0cc', spot: '#c8fff0', capLip: '#ff8ad8', capSpot: '#ffe2f6', capSpotShade: '#d8a8cc', core: '#ffd0f0', heart: '#ff70c8', vein: '#c03c9e' };

/** Molten rock, its crust, and the dark shore round it. */
export const LAVA = {
  shore0: '#120402',
  shore1: '#3a0e06',
  rim: '#ffb35c',
  plate: '#7a1e0c',
  melt: '#d8461c',
  hot: '#ff7a2a',
  white: '#ffd36b',
  // Crust cooling on it: dark plates, lit along their upper edges.
  crust0: '#1c0806',
  crust1: '#33100a',
  crustHi: '#5a1e10',
};
/** Dressed stone for bridges: paler and greyer than the floor round it, so a deck stands out over the lava. */
export const BRIDGE = {
  joint: '#1c1614',
  slab0: '#352d29',
  slab1: '#4c433d',
  slab2: '#675d55',
  hi: '#8c8076',
  lip: '#b0a194',
  face0: '#2a2421',
  face1: '#3a322e',
  faceJoint: '#161110',
  void: '#0e0808',
};
/** Brambles: a bright rim inside a dark outline, light vines and thorn tips over near-black, so they read in greyscale. */
export const BRAMBLE = { edge: '#0e040e', rim: '#c03c9e', base: '#1a0818', vine0: '#4a1442', vine1: '#7a2468', thorn: '#ff8ad8', stray: '#5a1a50', berry: '#d8306e', berryHi: '#ff7aa8' };
/** Ice: a dark edge and a white rim, a pale sheet with sheen and cracks, darker where it's deep. */
export const ICE = {
  edge: '#0a1430',
  frost: '#3a4f78',
  frostHi: '#5a72a0',
  rim: '#eaf8ff',
  lip: '#a8d0ff',
  sheet0: '#5a88c4',
  sheet1: '#6e9ad2',
  deep: '#3e68aa',
  shine: '#d8eeff',
  crack: '#2e5494',
  /** The floor's joints seen through shallow ice. */
  sunk: '#4c78b4',
  /** Snow dusted over it. */
  snow: '#a4c2e6',
};
/** Bones strewn on the Ossuary floor, and the grave dust they lie in. */
export const BONE = { dark: '#2a2620', lo: '#6e6656', mid: '#a89c84', hi: '#ddd4c0', dust0: '#16141c', dust1: '#221e26', socket: '#0c0a10' };

/** The Catacombs' snow: blue-grey drifts (dimmer than ice, so a foe on it still reads), lit ridges and a sparkle. */
export const SNOW = { shade: '#4a5e88', s0: '#5c709a', s1: '#687da6', s2: '#788eb6', hi: '#98aed4', sparkle: '#f0f8ff' };

/** The glacier: snow over its top, blue ice in its cliffs and seracs, near-black in its crevasses. */
export const GLACIER = { crevasse: '#06102a', deep: '#0e2450', dark: '#1a3c78', mid: '#2c5ca4', light: '#5288cc', pale: '#8cbaea', snow: '#b8cce8', snowHi: '#e2eefa' };

/** The royal runner down the Crypt of Kings: faded crimson, a gold hem, worn through to the stone. */
export const CARPET = { deep: '#1e0a16', base: '#331424', mid: '#45192e', hi: '#58243a', gold: '#9a7a42', goldDim: '#5e4a30' };

/** The Luminous Pool: still water lit from within, a glowing shore, lily pads and their flowers. */
export const POOL = {
  shore: '#2a8a78',
  shallow: '#17504c',
  mid: '#0f3d40',
  deep: '#0a2a2e',
  glow: '#1f7a72',
  shine: '#7ef0d6',
  pad0: '#164a34',
  pad1: '#22704a',
  padHi: '#3fa06a',
  bloom: '#ff8ad8',
};

/** The Hollows' moss: deep teal-green, brighter where it tufts up, a glowing tip here and there. */
export const HMOSS = { m0: '#0e2a22', m1: '#13382b', tuft: '#1f5a40', tip: '#5ff0cc' };

/** The Hollows' shrubbery: foliage from its deep shadows to its lit leaves, glowing leaf-tips, pale blooms, stems. */
export const SHRUB = { s0: '#06140f', s1: '#0b2419', s2: '#123623', s3: '#1c4c30', s4: '#2c6a40', hi: '#4a9a5a', tip: '#5ff0cc', bloom: '#d8f0ff', stem: '#2c1c16' };

/** Old bronze gone green: the Bell Court's inlaid bell. */
export const BRONZE = { dark: '#1c2a2a', mid: '#3a5a50', light: '#5e8a74', hi: '#9ac8a8' };

/** Shallow standing water (the Sunken Ruins): sunken flagstones under it, a wet rim, glints, lily pads and their flowers. */
export const WATER = {
  deep: '#0f1c33',
  mid: '#162a45',
  stone: '#1f3a58',
  stoneHi: '#2c4e70',
  rim: '#3d6690',
  shine: '#9fd8ff',
  lily0: '#1f5a3a',
  lily1: '#348a4e',
  lilyHi: '#6ac46a',
  bloom: '#ff9ad8',
  reed: '#4a7a3a',
  reedHi: '#8ab85a',
};

/** The Ruins' mosaics: worn tesserae of old gold, teal and rose round deep violet, a pale border, in grout barely darker. */
export const MOSAIC = { grout: '#1a1030', violet: '#2a1c46', violetHi: '#33235a', gold: '#a8823e', goldDim: '#6e5634', cream: '#6c5c8c', teal: '#25585c', tealDim: '#1c3e48', rose: '#7a3a5c' };

/** Grass and moss over the Ruins' stones, silt the marsh left behind, and the dirt under broken flagstones. */
export const TURF = { moss0: '#1c3328', moss1: '#22412f', grass0: '#2a4f31', grass1: '#37653a', grassHi: '#548a46', flower: '#c8b45a' };
export const SILT = { s0: '#271c30', s1: '#33263c', s2: '#3f3046', sheen: '#55465c', crack: '#1c1424' };
/** The Ember Depths' floors: ash lying in drifts, cinder gravel with embers still glowing in it. */
export const ASH = { a0: '#2e2826', a1: '#3c3532', a2: '#4c4440', hi: '#6a605a', ember: '#c0522a' };
export const CINDER = { c0: '#170c0a', c1: '#241310', c2: '#331b15', hi: '#4f2d22', glow: '#ff7a2a', glowDim: '#a8381a' };
export const DIRT = { d0: '#1a1018', d1: '#2a1c24', d2: '#3a2a30', stone: '#4a3a52' };
