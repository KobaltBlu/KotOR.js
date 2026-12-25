/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { setMultiplayerRole } from "@engine/multiplayer/multiplayerRole";
import { AreaSubAreaPositionFanout } from "@engine/module/occupancy/AreaSubAreaPositionFanout";

describe("AreaSubAreaPositionFanout", () => {
  it("updates triggers before area effects in list order", () => {
    const calls: string[] = [];
    const creature = {
      area: {
        triggers: [
          { updateObjectInside: jest.fn(() => calls.push("trigger-1")) },
          { updateObjectInside: jest.fn(() => calls.push("trigger-2")) },
        ],
        areaOfEffects: [
          { updateObjectInside: jest.fn(() => calls.push("aoe-1")) },
          { updateObjectInside: jest.fn(() => calls.push("aoe-2")) },
        ],
      },
    } as any;

    AreaSubAreaPositionFanout.update(creature);

    expect(calls).toEqual(["trigger-1", "trigger-2", "aoe-1", "aoe-2"]);
  });

  it("leaves triggers to the host when this machine is a guest", () => {
    const updateObjectInside = jest.fn();
    const creature = { area: { triggers: [{ updateObjectInside }], areaOfEffects: [{ updateObjectInside }] } } as any;
    setMultiplayerRole("guest");
    try{
      AreaSubAreaPositionFanout.update(creature);
    }finally{
      setMultiplayerRole("single");
    }
    expect(updateObjectInside).not.toHaveBeenCalled();
  });
});
