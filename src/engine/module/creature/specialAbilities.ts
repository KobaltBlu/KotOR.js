/** Stands for a class when a power comes from the creature's special abilities. */
export const SPECIAL_ABILITY_CLASS = 0xFE;

/** An entry of the creature's SpecAbilityList. */
export interface SpecialAbility {
  spell: number;
  /** 1 while it can still be used. */
  spellFlags: number;
  spellCasterLevel: number;
}
