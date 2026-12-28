import { describe, expect, jest, test } from "@jest/globals";

jest.mock("@apps/forge/KotOR", () => ({
  GFFObject: (jest.requireActual("@core/resource/GFFObject") as any).GFFObject,
}));

import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { LoadedObjects } from "@apps/forge/module-editor/LoadedObjects";
import { Vector3 } from "@math";

const placeable = (tag: string, x: number) => ({ tag, x });
type Placed = ReturnType<typeof placeable>;

function gitOf(placed: Placed[]): Uint8Array {
  const git = new GFFObject();
  git.FileType = "GIT ";
  const list = new GFFField(GFFDataType.LIST, "Placeable List");
  for(const { tag, x } of placed){
    const struct = new GFFStruct(9);
    struct.addField(new GFFField(GFFDataType.RESREF, "TemplateResRef", tag));
    struct.addField(new GFFField(GFFDataType.FLOAT, "X", x));
    list.addChildStruct(struct);
  }
  git.RootNode.addField(list);
  return git.getExportBuffer();
}
const area = (placed: Placed[], rooms: unknown[] = []) => ({
  cameras: [], creatures: [], doors: [], encounters: [], items: [], placeables: placed,
  sounds: [], stores: [], triggers: [], waypoints: [], rooms,
}) as any;
/** What each entry of the next area takes over, in order. */
function taken(now: Placed[], next: Placed[]): unknown[] {
  const loaded = new LoadedObjects(area(now), { git: gitOf(now) }, { git: gitOf(next) });
  const entries = new GFFObject(gitOf(next)).RootNode.getFieldByLabel("Placeable List")!.childStructs;
  return entries.map((entry, i) => loaded.take("Placeable List", i, entry));
}

describe("what undo keeps loaded", () => {
  const [a, b, c] = [placeable("chair", 0.1), placeable("table", 1), placeable("chair", 2)];

  test("everything that did not change", () => {
    expect(taken([a, b, c], [placeable("chair", 0.1), placeable("table", 5), placeable("chair", 2)])).toEqual([a, undefined, c]);
  });

  test("objects that moved up or down the list", () => {
    expect(taken([a, c], [a, b, c])).toEqual([a, undefined, c]);
    expect(taken([a, b, c], [b, c])).toEqual([b, c]);
  });

  test("twins once each", () => {
    const [one, two] = [placeable("chair", 1), placeable("chair", 1)];
    const got = taken([one, two], [one, two, one]);
    expect(got[0]).toBe(one);
    expect(got[1]).toBe(two);
    expect(got[2]).toBeUndefined();
  });
});

describe("rooms", () => {
  const room = (roomName: string, x = 0) => ({
    roomName, position: new Vector3(x, 0, 0), ambientScale: 1, envAudio: 0, linkedRoomData: [] as unknown[], linkedRooms: new Map([["old", {}]]),
    setAmbientScale(value: number){ this.ambientScale = value; },
    setEnvAudio(value: number){ this.envAudio = value; },
    setLinkedRooms(rooms: unknown[]){ this.linkedRoomData = rooms; },
  }) as any;
  const file = (n: number) => new Uint8Array([n]);
  const git = gitOf([]);

  test("keep their model where it is the same, and stand where the next area puts them", () => {
    const [hall, lab, yard] = [room("hall"), room("lab"), room("yard")];
    const loaded = new LoadedObjects(area([], [hall, lab, yard]),
      { git, models: { lab: { mdl: file(1), mdx: file(1) } }, woks: { hall: file(1), yard: file(1) } },
      { git, models: { lab: { mdl: file(2), mdx: file(1) } }, woks: { hall: file(2) } });
    const weather = [new GFFField(GFFDataType.BYTE, "DisableWeather", 1)];
    expect(loaded.takeRoom({ ...room("HALL", 4), ambientScale: 0.5, tslFields: weather })).toBe(hall);
    expect(hall.tslFields).toBe(weather);
    expect([hall.position.x, hall.ambientScale, hall.linkedRooms.size]).toEqual([4, 0.5, 0]);
    expect(loaded.has(hall)).toBe(true);
    // Turned meanwhile; and back to the game's own walkmesh.
    expect(loaded.takeRoom(room("lab"))).toBeUndefined();
    expect(loaded.takeRoom(room("yard"))).toBeUndefined();
  });
});
