import type { WizardId } from './wizards';

/**
 * The ultimates' names, descriptions and tuning, apart from the code that casts them, so the menus
 * can name them without loading the run (ultimates.ts re-exports all of this).
 */

export type UltimateId = 'starfall' | 'absoluteZero' | 'bastion' | 'maelstrom' | 'pandemic' | 'wildfire';

export const ULTIMATES = {
  starfall: {
    wizard: 'arcanist',
    name: 'Starfall',
    description: 'For 3 s, 36 stars fall on foes in view (elites and the boss first), each bursting for heavy damage.',
    color: '#ffd45e',
    cooldown: 75,
    duration: 3,
    stars: 36,
    /** Seconds a star takes to fall, its burst radius, and its damage: flat plus a share of a foe's max health. */
    fall: 0.4,
    radius: 75,
    damage: 60,
    share: 0.12,
  },
  absoluteZero: {
    wizard: 'frostcoil',
    name: 'Absolute Zero',
    description: 'Every foe in view freezes solid for 4 s (a boss slows to 40%), takes heavy damage, and frozen foes take 50% more. Shots in view shatter.',
    color: '#bfe6ff',
    cooldown: 80,
    duration: 4,
    damage: 40,
    share: 0.1,
    brittle: 1.5,
    bossSlow: 0.4,
  },
  bastion: {
    wizard: 'wardscale',
    name: 'Bastion',
    description: 'For 6 s nothing can hurt you, not even stone. Heals 35% of max health, and foes touching your body are burned and shoved away.',
    color: '#ffe08a',
    cooldown: 75,
    duration: 6,
    heal: 0.35,
    /** Seconds between burns, and each burn's damage: flat plus a share of a foe's max health. */
    tick: 0.4,
    damage: 30,
    share: 0.03,
    shove: 320,
  },
  maelstrom: {
    wizard: 'stormtongue',
    name: 'Maelstrom',
    description: 'For 6 s a storm around your head strikes a foe every 0.2 s, chaining to 2 more.',
    color: '#8cff6a',
    cooldown: 70,
    duration: 6,
    radius: 420,
    every: 0.2,
    damage: 45,
    share: 0.04,
    chains: 2,
  },
  pandemic: {
    wizard: 'sporefang',
    name: 'Pandemic',
    description: 'Every foe in view is infected with heavy poison for 3 s, chokes (stunned for 1.5 s, which interrupts shooters) and is slowed while it lasts. Infected foes that die infect others nearby.',
    color: '#b4e04a',
    cooldown: 60,
    duration: 3,
    /** Poison a second: flat plus a share of a non-boss foe's max health. */
    dps: 30,
    share: 0.06,
    /** Seconds each infected foe is stunned, then the share of its speed it keeps while infected. */
    stun: 1.5,
    slow: 0.6,
    /** How far an infected foe's death spreads it, its share of the rate, and for how long. */
    spreadRadius: 160,
    spreadShare: 0.85,
    spreadTime: 4,
  },
  wildfire: {
    wizard: 'cinderscale',
    name: 'Wildfire',
    description: 'A wave of flame sweeps the view, throwing foes back, stunning them for 1.5 s and setting them alight (the burning are slowed), and your body trails fire for 6 s.',
    color: '#ff8a3c',
    cooldown: 60,
    duration: 6,
    /** Seconds the wave takes to cross the view; foes catch fire as it reaches them, taking a blow and then burning. */
    sweep: 0.9,
    damage: 60,
    share: 0.12,
    /** The wave's shove, the stun it gives, and the share of its speed a burning foe keeps. */
    shove: 320,
    stun: 1.5,
    slow: 0.6,
    dps: 8,
    burnShare: 0.01,
    burnTime: 5,
    /** The fire the body leaves: every so often, a patch of this radius, lasting this long, burning this much a second. */
    every: 0.1,
    trailRadius: 36,
    trailLife: 2.5,
    trailDps: 14,
  },
} as const satisfies Record<UltimateId, { wizard: WizardId; name: string; description: string; color: string; cooldown: number; duration: number; [tuning: string]: unknown }>;

export const ULTIMATE_IDS = Object.keys(ULTIMATES) as UltimateId[];

export function ultimateFor(wizard: WizardId): UltimateId {
  return ULTIMATE_IDS.find((id) => ULTIMATES[id].wizard === wizard)!;
}
