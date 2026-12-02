import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";


export interface CharGenClassInterface {
  id: number;
  /** The sound set the character starts with. */
  soundset: number;
  strings: {
    name: number,
    gender: number,
    description: number,
  },
  /** Fallback appearance ids; portrait UI prefers portraits.2da via buildCharGenPortraitList. */
  appearances: number[]
}

/** KotOR's six class choices: Scoundrel, Scout and Soldier, men then women. */
export const CharGenClasses: {[key: number]: CharGenClassInterface} = {
  0: {
    id: 2,
    soundset: 85,
    strings: {
      name: 135,
      gender: 358,
      description: 32109
    },
    appearances: [136, 139, 142, 145, 148, 151, 154, 157, 160, 163, 166, 169, 172, 175, 178]
  },
  1: {
    id: 1,
    soundset: 85,
    strings: {
      name: 133,
      gender: 358,
      description: 32110
    },
    appearances: [137, 140, 143, 146, 149, 152, 155, 158, 161, 164, 167, 170, 173, 176, 179]
  },
  2: {
    id: 0,
    soundset: 85,
    strings: {
      name: 134,
      gender: 358,
      description: 32111
    },
    appearances: [138, 141, 144, 147, 150, 153, 156, 159, 162, 165, 168, 171, 174, 177, 180]
  },
  3: {
    id: 0,
    soundset: 83,
    strings: {
      name: 134,
      gender: 359,
      description: 32111
    },
    appearances: [93, 96, 99, 102, 105, 108, 111, 114, 117, 120, 123, 126, 129, 132, 135]
  },
  4: {
    id: 1,
    soundset: 83,
    strings: {
      name: 133,
      gender: 359,
      description: 32110
    },
    appearances: [92, 95, 98, 101, 104, 107, 110, 113, 116, 119, 122, 125, 128, 131, 134]
  },
  5: {
    id: 2,
    soundset: 83,
    strings: {
      name: 135,
      gender: 359,
      description: 32109
    },
    appearances: [91, 94, 97, 100, 103, 106, 109, 112, 115, 118, 121, 124, 127, 130, 133]
  }
};
/**
 * TSL's six class choices: Consular, Sentinel and Guardian, men then women.
 * Each one's look is a random player portrait of that sex.
 */
export const TSLCharGenClasses: {[key: number]: CharGenClassInterface} = {
  0: { id: 4, soundset: 85, strings: { name: 354, gender: 358, description: 48031 }, appearances: [] },
  1: { id: 5, soundset: 85, strings: { name: 355, gender: 358, description: 48032 }, appearances: [] },
  2: { id: 3, soundset: 85, strings: { name: 353, gender: 358, description: 48033 }, appearances: [] },
  3: { id: 3, soundset: 83, strings: { name: 353, gender: 359, description: 48033 }, appearances: [] },
  4: { id: 5, soundset: 83, strings: { name: 355, gender: 359, description: 48032 }, appearances: [] },
  5: { id: 4, soundset: 83, strings: { name: 354, gender: 359, description: 48031 }, appearances: [] },
};

/** The class choices of `gameKey` (the running game by default). */
export function charGenClasses(gameKey: unknown = GameState.GameKey): {[key: number]: CharGenClassInterface} {
  return gameKey === GameEngineType.TSL ? TSLCharGenClasses : CharGenClasses;
}
