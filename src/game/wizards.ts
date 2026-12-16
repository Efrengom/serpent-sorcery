import { SPELL_IDS, SPELL_WIZARD, type SpellId } from './config';
import type { RunMods } from './progression';
import type { UltimateId } from './ultimate-info';

export type WizardId = 'arcanist' | 'frostcoil' | 'wardscale' | 'stormtongue' | 'sporefang' | 'cinderscale';
export const WIZARD_IDS: WizardId[] = ['arcanist', 'frostcoil', 'wardscale', 'stormtongue', 'sporefang', 'cinderscale'];

/** The four wizards the game began with: the "Four Crowns" achievement asks for a win with each of these. */
export const ORIGINAL_WIZARD_IDS: WizardId[] = ['arcanist', 'frostcoil', 'wardscale', 'stormtongue'];

/** Lifetime records that unlock wizards. */
export interface UnlockRecords {
  bestTime: number;
  bestLevel: number;
  bossKills: number;
  /** Lifetime foes defeated by kind (the bestiary), where a wizard unlocks on one Archmage in particular. */
  bestiary?: Record<string, number>;
}

/** [base, lit, shade] colours for the pixel sprites. */
export type Ramp = readonly [string, string, string];

export interface WizardLook {
  /** The body's colour, for the minimap's marker and the flash of a loop crushing foes. */
  body: string;
  /** Pixel sprite ramps. */
  px: { body: Ramp; stripe: Ramp; hat: Ramp; brim: Ramp; band: Ramp };
}

export interface WizardDef {
  id: WizardId;
  name: string;
  title: string;
  /** The three sigils known at the start of a run; the others can be learned at level-up. */
  spells: SpellId[];
  /** The wizard's own ultimate (U1). */
  ultimate: UltimateId;
  perks: string[];
  mods: Partial<RunMods>;
  look: WizardLook;
  unlock: { text: string; isMet(r: UnlockRecords): boolean; progress(r: UnlockRecords): string };
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export const WIZARDS: Record<WizardId, WizardDef> = {
  arcanist: {
    id: 'arcanist',
    name: 'Arcanist',
    title: 'Balanced sorcerer',
    spells: ['bolt', 'lightning', 'nova'],
    ultimate: 'starfall',
    perks: ['The classic trio of sigils', 'No weaknesses'],
    mods: {},
    look: {
      body: '#2fd3b5',
      px: {
        body: ['#2fd3b5', '#a8ffe2', '#16907d'],
        stripe: ['#16907d', '#2fd3b5', '#0d5a52'],
        hat: ['#7d45dc', '#b48cff', '#4d2496'],
        brim: ['#4d2496', '#7d45dc', '#2a1058'],
        band: ['#ffd45e', '#fff3c4', '#b9761a'],
      },
    },
    unlock: { text: 'Always available', isMet: () => true, progress: () => '' },
  },
  frostcoil: {
    id: 'frostcoil',
    name: 'Frostcoil',
    title: 'Patient hunter of the cold',
    spells: ['bolt', 'frost', 'nova'],
    ultimate: 'absoluteZero',
    perks: ['Starts with Frost Field instead of Lightning', '+20% Frost Field radius'],
    mods: { frostRadiusMult: 1.2 },
    look: {
      body: '#8fd8ff',
      px: {
        body: ['#8fd8ff', '#e2f6ff', '#3a7fb8'],
        stripe: ['#3a7fb8', '#8fd8ff', '#1d3f6e'],
        hat: ['#2c4fa8', '#5f86e0', '#172a66'],
        brim: ['#172a66', '#2c4fa8', '#0c1538'],
        band: ['#e8f6ff', '#ffffff', '#8fb8d8'],
      },
    },
    unlock: {
      text: 'Survive 3:00 in a run',
      isMet: (r) => r.bestTime >= 180,
      progress: (r) => `Best: ${mmss(r.bestTime)}`,
    },
  },
  wardscale: {
    id: 'wardscale',
    name: 'Wardscale',
    title: 'Armoured warden',
    spells: ['bolt', 'ward', 'lightning'],
    ultimate: 'bastion',
    perks: ['Starts with Arcane Ward instead of Nova', '+25 max health', 'Ward blocks one extra hit'],
    mods: { maxHp: 25, wardCharges: 1 },
    look: {
      body: '#a6d65a',
      px: {
        body: ['#a6d65a', '#e4ffb0', '#4f7a22'],
        stripe: ['#4f7a22', '#a6d65a', '#2c4a12'],
        hat: ['#a8742c', '#e0a858', '#5c3c14'],
        brim: ['#5c3c14', '#a8742c', '#2e1e0a'],
        band: ['#fff3c4', '#ffffff', '#c8b078'],
      },
    },
    unlock: {
      text: 'Reach level 10 in a run',
      isMet: (r) => r.bestLevel >= 10,
      progress: (r) => `Best: level ${r.bestLevel}`,
    },
  },
  stormtongue: {
    id: 'stormtongue',
    name: 'Stormtongue',
    title: 'Reckless tempest',
    spells: ['lightning', 'bolt', 'frost'],
    ultimate: 'maelstrom',
    perks: ['Lightning, Bolt and Frost Field', '+20% spell damage, lightning chains once more', '−25 max health'],
    mods: { damageMult: 1.2, chains: 1, maxHp: -25 },
    look: {
      body: '#7d88b0',
      px: {
        body: ['#7d88b0', '#c8d0f0', '#3a4262'],
        stripe: ['#3a4262', '#7d88b0', '#1e2238'],
        hat: ['#c02a4a', '#ff6a86', '#6a1024'],
        brim: ['#6a1024', '#c02a4a', '#380814'],
        band: ['#8cff6a', '#f2ffe2', '#1f6a2a'],
      },
    },
    unlock: {
      text: 'Defeat Archmage Ouroboros',
      isMet: (r) => r.bossKills >= 1,
      progress: (r) => (r.bossKills > 0 ? '' : 'Not yet defeated'),
    },
  },
  sporefang: {
    id: 'sporefang',
    name: 'Sporefang',
    title: 'Patient poisoner of the Hollows',
    spells: ['sporeburst', 'bolt', 'nova'],
    ultimate: 'pandemic',
    perks: ['Starts with Sporeburst instead of Lightning', 'Poison and fire deal 25% more', '+10 max health, poisoned foes move and attack 25% slower'],
    mods: { afflictionMult: 1.25, maxHp: 10, poisonSlow: 0.75 },
    look: {
      body: '#b07ae0',
      px: {
        body: ['#b07ae0', '#e6ccff', '#6a3a9e'],
        stripe: ['#6a3a9e', '#b07ae0', '#3a1c62'],
        hat: ['#d8884a', '#ffbe86', '#8c4a1a'],
        brim: ['#8c4a1a', '#d8884a', '#4a2208'],
        band: ['#9be04a', '#e4ffb0', '#4a7a14'],
      },
    },
    unlock: {
      text: 'Defeat Archmage Sporemaw',
      isMet: (r) => (r.bestiary?.sporemaw ?? 0) >= 1,
      progress: (r) => ((r.bestiary?.sporemaw ?? 0) > 0 ? '' : 'Not yet defeated'),
    },
  },
  cinderscale: {
    id: 'cinderscale',
    name: 'Cinderscale',
    title: 'Scorched pyre-caller',
    spells: ['fireball', 'bolt', 'lightning'],
    ultimate: 'wildfire',
    perks: ['Starts with Fireball instead of Nova', 'Poison and fire deal 25% more', '+10% spell damage, −10 max health, burning foes are staggered'],
    mods: { afflictionMult: 1.25, damageMult: 1.1, maxHp: -10, burnStagger: 0.4 },
    look: {
      body: '#ff7a3a',
      px: {
        body: ['#ff7a3a', '#ffc08a', '#b0301a'],
        stripe: ['#b0301a', '#ff7a3a', '#5e1408'],
        hat: ['#3a3440', '#6c6478', '#1a161e'],
        brim: ['#1a161e', '#3a3440', '#0a080c'],
        band: ['#ffd45e', '#fff3c4', '#b9761a'],
      },
    },
    unlock: {
      text: 'Defeat Archmage Pyrecoil',
      isMet: (r) => (r.bestiary?.pyrecoil ?? 0) >= 1,
      progress: (r) => ((r.bestiary?.pyrecoil ?? 0) > 0 ? '' : 'Not yet defeated'),
    },
  },
};

export function isWizardUnlocked(id: WizardId, records: UnlockRecords): boolean {
  return WIZARDS[id].unlock.isMet(records);
}

/** The wizards a save has unlocked. */
export function unlockedWizards(records: UnlockRecords): WizardId[] {
  return WIZARD_IDS.filter((id) => isWizardUnlocked(id, records));
}

/** The spells a save may be offered as new sigils: all but a wizard's own, until that wizard is unlocked. */
export function learnableSpells(unlocked: readonly WizardId[] = []): SpellId[] {
  return SPELL_IDS.filter((s) => {
    const owner = SPELL_WIZARD[s];
    return !owner || unlocked.includes(owner);
  });
}

/** The wizard a run will actually use: the chosen one if unlocked, otherwise the Arcanist. */
export function playableWizard(id: WizardId, records: UnlockRecords): WizardId {
  return isWizardUnlocked(id, records) ? id : 'arcanist';
}
