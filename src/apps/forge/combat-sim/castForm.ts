import * as KotOR from "@apps/forge/KotOR";

/** What the Cast button does, as it is filled in. */
export interface CastForm {
  /** Object ids. */
  by?: number;
  at?: number;
  kind: 'power' | 'script';
  /** Row of the power, or -1. */
  power: number;
  script: string;
  call: string;
  /** Metres, as typed. */
  apart: string;
  saves: KotOR.CastOrder['saves'];
  quiet: boolean;
}

type Spell = (typeof KotOR.GameState.SWRuleSet.spells)[number];

const powerName = (spell: Spell): string =>
  String(KotOR.TLKManager.GetStringById(Number(spell.name))?.Value || spell.label || '').trim();

/** Every power that runs a script, in the order of their names. */
export function castablePowers(): { id: number; name: string }[] {
  return KotOR.GameState.SWRuleSet.spells
    .map((spell, id) => ({ id, name: spell ? powerName(spell) : '', script: spell?.impactscript }))
    .filter(({ name, script }) => name && script && script !== '****')
    .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
}

export function nameOfPower(id: number): string {
  const spell = KotOR.GameState.SWRuleSet.spells[id];
  return (spell && powerName(spell)) || `Power ${id}`;
}

/** One of a scenario's casts as a form, for the people there are. "hero" and "hero2" are its heroes. */
export function findCast(
  cast: KotOR.ScenarioCast, people: readonly KotOR.CombatSimPerson[],
): { form?: Omit<CastForm, 'saves' | 'quiet'>; problem?: string } {
  const heroes: Record<string, number> = { hero: 1, hero1: 1, hero2: 2 };
  const find = (tag: string) => {
    const wanted = tag.toLowerCase();
    return people.find((person) => (heroes[wanted] ? person.hero === heroes[wanted] : person.tag.toLowerCase() === wanted))?.id;
  };
  const by = find(cast.by);
  const at = find(cast.at);
  const missing = [by === undefined && cast.by, at === undefined && cast.at].filter(Boolean);
  if (missing.some((tag) => String(tag).toLowerCase() === 'hero2')) return { problem: 'This one needs the second hero, who is not in the fight.' };
  if (missing.length) return { problem: `Nobody near the hero has the tag ${missing.map((tag) => `"${tag}"`).join(' or ')}.` };
  const power = cast.power === undefined ? -1 : KotOR.findTalentRow(
    KotOR.GameState.SWRuleSet.spells.map((spell) => spell && { label: spell.label, getName: () => powerName(spell) }), cast.power,
  );
  if (cast.power !== undefined && power < 0) return { problem: `The game has no power "${cast.power}".` };
  return {
    form: {
      by, at, power,
      kind: cast.script ? 'script' : 'power',
      script: cast.script?.toLowerCase() ?? '',
      call: cast.call ?? '',
      apart: cast.apart === undefined ? '' : String(cast.apart),
    },
  };
}
