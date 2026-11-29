/**
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import { Box3, Quaternion, Vector3 } from "@math";
import { AreaRoom } from "@engine/module/area/AreaRoom";
import { AreaRoomModel } from "@engine/module/area/AreaRoomModel";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";

const source = (clipNames: string[], rootNode?: unknown): OdysseyModel => ({
  animations: clipNames.map((name) => ({ name })),
  geometryHeader: { modelName: 'm01aa_01a' },
  rootNode,
} as unknown as OdysseyModel);

describe("AreaRoomModel", () => {
  it("collects the room's animloop clips", () => {
    const model = new AreaRoomModel(source(["animloop01", "scriptloop01", "animloop02"]), new Box3());
    expect(model.animLoops.map((clip) => clip.name)).toEqual(["animloop01", "animloop02"]);
    expect(model.name).toBe("m01aa_01a");
  });

  it("bounds the MDL's mesh vertices in world space", () => {
    const mesh = {
      position: new Vector3(1, 0, 0),
      quaternion: new Quaternion(),
      vertices: new Float32Array([0, 0, 0, 2, 3, 4]),
      children: [] as unknown[],
    };
    const root = { position: new Vector3(), quaternion: new Quaternion(), children: [mesh] as unknown[] };
    const box = new Box3();
    const model = new AreaRoomModel(source([], root), box);
    const container = new AreaRoomModel(source([]), new Box3());
    container.position.set(10, 20, 30);
    container.add(model);
    model.computeWorldBounds(box);
    expect(box.min.toArray()).toEqual([11, 20, 30]);
    expect(box.max.toArray()).toEqual([13, 23, 34]);
  });
});

describe("AreaRoom.playScriptAnimation (PlayRoomAnimation)", () => {
  const makeRoom = (clipNames: string[]) => {
    const room = Object.create(AreaRoom.prototype) as AreaRoom;
    room.scriptAnimation = '';
    room.model = new AreaRoomModel(source(clipNames), new Box3());
    return room;
  };

  it("starts scriptloopNN for the area view to loop", () => {
    const room = makeRoom(["scriptloop03"]);
    expect(room.playScriptAnimation(3)).toBe(true);
    expect(room.scriptAnimation).toBe("scriptloop03");
  });

  it("formats two-digit and three-digit indices like retail", () => {
    const room = makeRoom(["scriptloop10", "scriptloop123"]);
    expect(room.playScriptAnimation(10)).toBe(true);
    expect(room.scriptAnimation).toBe("scriptloop10");
    expect(room.playScriptAnimation(123)).toBe(true);
    expect(room.scriptAnimation).toBe("scriptloop123");
  });

  it("returns false when the clip does not exist", () => {
    const room = makeRoom(["scriptloop01"]);
    expect(room.playScriptAnimation(7)).toBe(false);
    expect(room.scriptAnimation).toBe("");
  });
});
