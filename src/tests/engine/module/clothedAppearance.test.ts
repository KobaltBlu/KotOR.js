/**
 * TSL clothing that switches the wearer's appearance row.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockGameState = { GameKey: "TSL" };
jest.mock("@engine/runtime/GameState", () => ({ GameState: mockGameState }));

import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { applyClothedAppearance } from "@engine/module/creature/clothedAppearance";
import { SWCreatureAppearance } from "@engine/rules/SWCreatureAppearance";

const ROWS: Record<number, SWCreatureAppearance> = {
  454: SWCreatureAppearance.From2DA({ __index: "454", modeltype: "F", race: "P_HandmaidenBB", modela: "&638", modele: "&638", modell: "&638", modeln: "P_HandmaidenBB" }),
  638: SWCreatureAppearance.From2DA({ __index: "638", modeltype: "B", modela: "P_HandmaidenBA", modelb: "&454", modele: "PFBEM" }),
  669: SWCreatureAppearance.From2DA({ __index: "669", modeltype: "F", modela: "&638" }),
};

function wearer(row: number, tag: string, goodEvil = 50): any {
  return {
    appearance: row, creatureAppearance: ROWS[row], pm_IsDisguised: false,
    getTag: () => tag, getGoodEvil: () => goodEvil,
    setAppearance(id: number){ this.appearance = id; this.creatureAppearance = ROWS[id]; },
  };
}
const armor = (body: string): any => ({ getBodyVariation: () => body });

beforeEach(() => { mockGameState.GameKey = GameEngineType.TSL; });

describe("clothes that switch the appearance row", () => {
  it("follows the &N of the body letter, and of column A when nothing is worn", () => {
    const c = wearer(454, "someone");
    expect(applyClothedAppearance(c, armor("E"))).toBe(true);
    expect(c.appearance).toBe(638);
    expect(applyClothedAppearance(c, armor("E"))).toBe(false);
    expect(applyClothedAppearance(c, armor("B"))).toBe(true);
    expect(c.appearance).toBe(454);
    expect(applyClothedAppearance(c, undefined)).toBe(true);
    expect(c.appearance).toBe(638);
  });

  it("reads column L for the letters after it", () => {
    const c = wearer(454, "someone");
    applyClothedAppearance(c, armor("N"));
    expect(c.appearance).toBe(638);
  });

  it("picks the Handmaiden's row by clothes and alignment", () => {
    const c = wearer(638, "Handmaiden", 41);
    applyClothedAppearance(c, armor("B"));
    expect(c.appearance).toBe(454);
    c.getGoodEvil = () => 40;
    applyClothedAppearance(c, armor("B"));
    expect(c.appearance).toBe(669);
    applyClothedAppearance(c, armor("I"));
    expect(c.appearance).toBe(638);
    applyClothedAppearance(c, undefined);
    expect(c.appearance).toBe(638);
  });

  it("leaves a disguised creature and K1 alone", () => {
    const c = wearer(454, "someone");
    c.pm_IsDisguised = true;
    expect(applyClothedAppearance(c, armor("E"))).toBe(false);
    c.pm_IsDisguised = false;
    mockGameState.GameKey = GameEngineType.KOTOR;
    expect(applyClothedAppearance(c, armor("E"))).toBe(false);
  });
});
