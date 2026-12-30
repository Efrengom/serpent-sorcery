import { SPELL_INFO, type SpellId } from '../game/config';
import type { SigilKind } from '../game/gesture';
import { SIGIL_TO_SPELL } from '../game/spells';
import { PixelSigil } from './art';

const SPELL_COLOR: Record<SpellId, string> = {
  bolt: 'var(--cyan)',
  lightning: 'var(--green)',
  nova: 'var(--gold)',
  ward: 'var(--ward)',
  frost: 'var(--ice)',
  sporeburst: 'var(--spore)',
  fireball: 'var(--fire)',
};

export const SPELL_UI: Record<SpellId, { color: string; shape: string; blurb: string }> = Object.fromEntries(
  (Object.keys(SPELL_COLOR) as SpellId[]).map((id) => [id, { color: SPELL_COLOR[id], ...SPELL_INFO[id] }]),
) as Record<SpellId, { color: string; shape: string; blurb: string }>;

/** The UI colour of a sigil: its spell's. */
export function sigilColor(kind: SigilKind): string {
  return SPELL_UI[SIGIL_TO_SPELL[kind]].color;
}

/** Sample drawing of a sigil by its shape, for the practice room. */
export function SigilKindIcon({ kind, size = 40 }: { kind: SigilKind; size?: number }) {
  return <SigilIcon spell={SIGIL_TO_SPELL[kind]} size={size} />;
}

/** Sample sigil drawing. `animate` replays the stroke like a hand drawing it. */
export function SigilIcon({ spell, size = 40, animate = false }: { spell: SpellId; size?: number; animate?: boolean }) {
  return (
    <span className="sigil-px" style={{ color: SPELL_UI[spell].color }}>
      <PixelSigil spell={spell} size={size} animate={animate} />
    </span>
  );
}
