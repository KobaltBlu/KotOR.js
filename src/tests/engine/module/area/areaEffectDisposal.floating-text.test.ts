/**
 * Floating combat text ("Miss", damage numbers) and bolts in flight hang off
 * the shared effects group, not the area. Unloading the area has to dispose
 * them, or text from the last fight stays frozen in the next area.
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import { srcPath } from "@/tests/helpers/paths";
import { disposeAreaEffects } from "@engine/module/area/areaEffectDisposal";

describe("disposeAreaEffects", () => {
  it("disposes floating text still showing", () => {
    const sprites = [{ dispose: jest.fn() }, { dispose: jest.fn() }];
    const area = { textSprites: [...sprites], combatProjectiles: [] as any[] };
    disposeAreaEffects(area);
    for(const s of sprites) expect(s.dispose).toHaveBeenCalledTimes(1);
    expect(area.textSprites).toHaveLength(0);
  });

  it("disposes combat projectiles still in flight", () => {
    const bolt = { dispose: jest.fn() };
    const area = { textSprites: [] as any[], combatProjectiles: [bolt] };
    disposeAreaEffects(area);
    expect(bolt.dispose).toHaveBeenCalledTimes(1);
    expect(area.combatProjectiles).toHaveLength(0);
  });

  it("disposes powers still being cast", () => {
    const cast = { dispose: jest.fn() };
    const area = { spellInstances: [cast] };
    disposeAreaEffects(area);
    expect(cast.dispose).toHaveBeenCalledTimes(1);
    expect(area.spellInstances).toHaveLength(0);
  });

  it("runs when the area unloads", () => {
    const src = fs.readFileSync(srcPath("engine", "module", "area", "Area.ts"), "utf8");
    const body = src.match(/\n  dispose\(\)\{[\s\S]*?\n  \}/)?.[0] ?? "";
    expect(body).toMatch(/disposeAreaEffects\(this\);/);
  });
});
