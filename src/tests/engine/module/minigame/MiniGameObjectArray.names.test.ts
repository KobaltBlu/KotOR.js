/**
 * @jest-environment node
 *
 * Looking a minigame object up by name: K1 wants the exact letter case, TSL
 * does not.
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: { GameKey: "KOTOR" } }));

import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { MiniGameObjectArray } from "@engine/module/minigame/MiniGameObjectArray";

describe("SWMG_GetObjectByName", () => {
  afterEach(() => { MiniGameObjectArray.clear(); });

  it("matches letter case in K1 and ignores it in TSL", () => {
    const mine = { name: "211TEL_MGM01" } as any;
    MiniGameObjectArray.register({ name: "" } as any);
    MiniGameObjectArray.register(mine);

    GameState.GameKey = GameEngineType.KOTOR;
    expect(MiniGameObjectArray.getByName("211TEL_MGM01")).toBe(mine);
    expect(MiniGameObjectArray.getByName("211tel_mgm01")).toBeUndefined();

    GameState.GameKey = GameEngineType.TSL;
    expect(MiniGameObjectArray.getByName("211tel_mgm01")).toBe(mine);
    expect(MiniGameObjectArray.getByName("")).toBeUndefined();
  });
});
