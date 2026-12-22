/**
 * @jest-environment node
 *
 * A project's game is the engine's name for it, whatever an older project
 * saved (the number the launcher uses: 1 KotOR, 2 TSL).
 */
import { describe, expect, it } from "@jest/globals";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { newProjectSettings, resolveProjectGame } from "@apps/forge/helpers/projectCreateOptions";

describe("resolveProjectGame", () => {
  it("keeps the engine's names", () => {
    expect(resolveProjectGame(GameEngineType.KOTOR)).toBe(GameEngineType.KOTOR);
    expect(resolveProjectGame(GameEngineType.TSL)).toBe(GameEngineType.TSL);
    expect(resolveProjectGame("tsl")).toBe(GameEngineType.TSL);
  });

  it("reads the numbers older projects saved", () => {
    expect(resolveProjectGame(1)).toBe(GameEngineType.KOTOR);
    expect(resolveProjectGame(2)).toBe(GameEngineType.TSL);
    expect(resolveProjectGame("2")).toBe(GameEngineType.TSL);
  });

  it("falls back to KotOR", () => {
    expect(resolveProjectGame(undefined)).toBe(GameEngineType.KOTOR);
    expect(newProjectSettings("x").game).toBe(GameEngineType.KOTOR);
  });
});
