/**
 * A creature's displayed name.
 */
import { afterEach, describe, expect, it } from "@jest/globals";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { CExoLocString } from "@core/resource/CExoLocString";
import { GameState } from "@engine/runtime/GameState";
import { CreatureStatsService } from "@engine/module/creature/CreatureStatsService";

const loc = (text: string) => { const s = new CExoLocString(); s.addSubString(text, 0); return s; };
const nameOf = (firstName: unknown, lastName: unknown) =>
  new CreatureStatsService({ firstName, lastName } as any).getName();

describe("creature names", () => {
  const gameBefore = GameState.GameKey;
  afterEach(() => { GameState.GameKey = gameBefore; });

  it("shows only the first name in TSL, while scripts still get both", () => {
    GameState.GameKey = GameEngineType.TSL;
    const stats = new CreatureStatsService({ firstName: loc("Azanti"), lastName: loc("Zhug") } as any);
    expect(stats.getName()).toBe("Azanti");
    expect(stats.getFullName()).toBe("Azanti Zhug");
  });

  it("joins first and last name", () => {
    GameState.GameKey = GameEngineType.KOTOR;
    expect(nameOf(loc("Yuthura"), loc("Ban"))).toBe("Yuthura Ban");
  });

  it("uses whichever one is set", () => {
    expect(nameOf(loc("Carth"), new CExoLocString())).toBe("Carth");
    expect(nameOf(new CExoLocString(), loc("Sandral"))).toBe("Sandral");
    expect(nameOf(undefined, undefined)).toBe("");
  });
});
