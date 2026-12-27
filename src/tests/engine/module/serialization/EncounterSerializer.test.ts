/**
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { Encounter } from "@engine/module/encounter/Encounter";
import { encounterSerializer } from "@engine/module/serialization/EncounterSerializer";

function source(){
  const gff = new GFFObject();
  const root = gff.RootNode;
  root.addField(new GFFField(GFFDataType.FLOAT, "XPosition", 100));
  root.addField(new GFFField(GFFDataType.FLOAT, "YPosition", 200));
  root.addField(new GFFField(GFFDataType.FLOAT, "ZPosition", 5));
  root.addField(new GFFField(GFFDataType.DWORD, "LastEntered", 1234));
  const outline = root.addField(new GFFField(GFFDataType.LIST, "Geometry"));
  for(const [x, y, z] of [[0, 0, 0], [4, 0, 1], [4, -8, 0]]){
    const point = new GFFStruct(1);
    point.addField(new GFFField(GFFDataType.FLOAT, "X", x));
    point.addField(new GFFField(GFFDataType.FLOAT, "Y", y));
    point.addField(new GFFField(GFFDataType.FLOAT, "Z", z));
    outline.addChildStruct(point);
  }
  const table = root.addField(new GFFField(GFFDataType.LIST, "CreatureList"));
  const creature = new GFFStruct();
  creature.addField(new GFFField(GFFDataType.RESREF, "ResRef", "c_spider"));
  creature.addField(new GFFField(GFFDataType.FLOAT, "CR", 2));
  creature.addField(new GFFField(GFFDataType.INT, "GuaranteedCount", 2));
  table.addChildStruct(creature);
  return gff;
}

const outlineOf = (encounter: Encounter) => encounter.vertices.map((v: any) => [v.x, v.y, v.z]);
const WORLD = [[100, 200, 5], [104, 200, 6], [104, 192, 5]];

describe("encounter files", () => {
  it("place the outline at the encounter's position", () => {
    const encounter = new Encounter();
    encounterSerializer.deserialize(encounter, source());
    encounter.buildGeometry();
    expect(outlineOf(encounter)).toEqual(WORLD);
    expect(encounter.containsPoint({ x: 103, y: 197 })).toBe(true);
    expect(encounter.containsPoint({ x: 3, y: -3 })).toBe(false);
  });

  it("store the outline relative to the encounter, so a save does not move it", () => {
    const encounter = new Encounter();
    encounterSerializer.deserialize(encounter, source());
    const saved = encounterSerializer.serialize(encounter);
    const points = saved.getFieldByLabel("Geometry").getChildStructs()
      .map((point) => ["X", "Y", "Z"].map((axis) => point.getFieldByLabel(axis).getValue()));
    expect(points).toEqual([[0, 0, 0], [4, 0, 1], [4, -8, 0]]);

    const loaded = new Encounter();
    encounterSerializer.deserialize(loaded, saved);
    expect(outlineOf(loaded)).toEqual(WORLD);
  });

  it("keep the guaranteed count and who entered last", () => {
    const encounter = new Encounter();
    encounterSerializer.deserialize(encounter, source());
    const loaded = new Encounter();
    encounterSerializer.deserialize(loaded, encounterSerializer.serialize(encounter));
    expect(loaded.creatureList[0].guaranteedCount).toBe(2);
    expect(loaded.lastEnteredId).toBe(1234);

    loaded.lastEntered = { id: 77 } as any;
    expect(encounterSerializer.serialize(loaded).getFieldByLabel("LastEntered").getValue()).toBe(77);
  });
});
