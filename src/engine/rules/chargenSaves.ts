/** The creature methods the character panels read saving throws from. */
export interface SavingThrowSource {
  getFortitudeSave(): number;
  getReflexSave(): number;
  getWillSave(): number;
}

/**
 * Saving throws shown on the character generation and level-up panels: the
 * creature's full saves, so a class's base save counts along with the
 * ability modifier (a level 1 Soldier with 8 Constitution has +1 Fortitude).
 */
export function chargenSaves(creature: SavingThrowSource): { fort: number; refl: number; will: number } {
  return {
    fort: creature.getFortitudeSave() | 0,
    refl: creature.getReflexSave() | 0,
    will: creature.getWillSave() | 0,
  };
}
