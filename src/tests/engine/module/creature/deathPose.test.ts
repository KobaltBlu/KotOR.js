/**
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import { ModuleCreatureAmbientState as Ambient } from "@core/enums/module/ModuleCreatureAmbientState";
import { ModuleCreatureAnimState as Anim } from "@core/enums/module/ModuleCreatureAnimState";
import { chooseCorpsePose, heldCorpsePose, proneDeathRows, proneGetUpRow, releaseCorpsePose } from "@engine/module/creature/deathPose";

const creature = (index: Anim, ambientAnimState = Ambient.IDLE) => ({ ambientAnimState, animationState: { index } });

describe("the pose a creature dies into", () => {
  it("is one of two falls for someone standing", () => {
    expect(chooseCorpsePose(creature(Anim.READY), 0.2)).toBe(Anim.DEAD);
    expect(chooseCorpsePose(creature(Anim.READY), 0.7)).toBe(Anim.DEAD1);
  });

  it("is the prone one for someone lying down, thrown back or whirled about", () => {
    expect(chooseCorpsePose(creature(Anim.PRONE))).toBe(Anim.DEAD_PRONE);
    expect(chooseCorpsePose(creature(Anim.WHIRLWIND))).toBe(Anim.DEAD_PRONE);
    for (const state of [Ambient.WHIRLWIND, Ambient.PRONE_FORCE_PUSHED, Ambient.KNOCKDOWN]) {
      expect(chooseCorpsePose(creature(Anim.PAUSE, state))).toBe(Anim.DEAD_PRONE);
    }
  });

  it("is kept for as long as the creature is dead, and let go when it rises", () => {
    const c = creature(Anim.PAUSE, Ambient.WHIRLWIND);
    chooseCorpsePose(c);
    expect(c.ambientAnimState).toBe(Ambient.PRONE_DEAD);
    expect(heldCorpsePose(c)).toBe(Anim.DEAD_PRONE);
    releaseCorpsePose(c);
    expect(c.ambientAnimState).toBe(Ambient.IDLE);
  });

  it("does not change for a creature already lying dead", () => {
    expect(chooseCorpsePose(creature(Anim.DEAD), 0.9)).toBe(Anim.DEAD);
    expect(chooseCorpsePose(creature(Anim.DIE1), 0.1)).toBe(Anim.DIE1);
  });

  it("knocks someone down first unless they lie down already", () => {
    expect(proneDeathRows(Anim.PRONE, false)).toEqual([374, 375]);
    expect(proneDeathRows(Anim.WHIRLWIND, false)).toEqual([85, 374, 375]);
    expect(proneDeathRows(Anim.PRONE, true)).toEqual([275]);
    expect(proneDeathRows(Anim.PAUSE, true)).toEqual([272, 275]);
    expect([proneGetUpRow(false), proneGetUpRow(true)]).toEqual([86, 273]);
  });
});
