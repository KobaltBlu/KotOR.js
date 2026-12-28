import { GameEngineType } from "@core/enums/engine/GameEngineType";
import {
  forceMasteryStrRef,
  formatCharacterModifier,
  nextLevelExperience,
  statBonusColour,
} from "@engine/games/characterMenu";
import { TwoDAObject } from "@core/resource/TwoDAObject";
import { K1_TEXT_PALETTE, TSL_TEXT_PALETTE } from "@engine/gui/guiTextPalette";

describe("character screen helpers", () => {
  it("writes modifiers with a plus only when positive", () => {
    expect(formatCharacterModifier(3)).toBe("+3");
    expect(formatCharacterModifier(0)).toBe("0");
    expect(formatCharacterModifier(-1)).toBe("-1");
  });

  it("colours KotOR stats green for a bonus, red for a penalty, blue otherwise", () => {
    expect(statBonusColour(2, GameEngineType.KOTOR)).toEqual({ r: 0, g: 1, b: 0 });
    expect(statBonusColour(-2, GameEngineType.KOTOR)).toEqual({ r: 1, g: 0, b: 0 });
    expect(statBonusColour(0, GameEngineType.KOTOR)).toBe(K1_TEXT_PALETTE.standard);
  });

  it("colours TSL stats orange for a bonus, dark red for a penalty, teal otherwise", () => {
    expect(statBonusColour(1, GameEngineType.TSL)).toEqual({ r: 0.95, g: 0.66, b: 0.3 });
    expect(statBonusColour(-1, GameEngineType.TSL)).toEqual({ r: 0.74, g: 0.11, b: 0 });
    expect(statBonusColour(0, GameEngineType.TSL)).toBe(TSL_TEXT_PALETTE.standard);
  });

  it("has no next level to show at the cap", () => {
    const xp = ["171000", "190000", "0xFFFFFFFF"].map((v) => TwoDAObject.normalizeValue(v, "number", 0));
    expect(nextLevelExperience(1, xp)).toBe(190000);
    expect(nextLevelExperience(2, xp)).toBe(-1);
    expect(nextLevelExperience(3, xp)).toBe(-1);
    expect(nextLevelExperience(1, undefined)).toBe(-1);
  });

  it("picks the mastery text by Jedi class and side", () => {
    expect(forceMasteryStrRef(3, false)).toBe(114161);
    expect(forceMasteryStrRef(4, true)).toBe(114166);
    expect(forceMasteryStrRef(16, false)).toBe(114162);
    expect(forceMasteryStrRef(1, false)).toBeUndefined();
    expect(forceMasteryStrRef(8, true)).toBeUndefined();
  });
});
