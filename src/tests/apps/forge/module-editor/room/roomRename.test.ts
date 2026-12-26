/**
 * A room pointed at another model lets go of the walkmesh it had: kept, it
 * would be saved under the new name.
 */
import { afterAll, beforeAll, expect, jest, test } from "@jest/globals";
import { Vector3 } from "@math";
import { loadEditors, type Editors } from "@/tests/apps/forge/editors/editorHarness";

let editors: Editors;
let ForgeRoom: typeof import("@apps/forge/module-editor/ForgeRoom").ForgeRoom;
const files = new Map<string, Promise<Uint8Array>>();

let grid: typeof import("@/tests/helpers/gridWalkmesh").makeGridWalkmesh;

/** A walkmesh of `n` by `n` squares (two faces each), as written to disk. */
function walkmesh(n: number): Uint8Array {
  const wok = grid(n);
  Object.assign(wok.header, { fileType: "BWM ", version: "V1.0", position: new Vector3() });
  for(const key of ["relativeUsePosition1", "relativeUsePosition2", "absoluteUsePosition1", "absoluteUsePosition2"]){
    (wok as any)[key] = new Vector3();
  }
  return wok.toExportBuffer();
}

beforeAll(async () => {
  editors = await loadEditors();
  ({ ForgeRoom } = await import("@apps/forge/module-editor/ForgeRoom"));
  ({ makeGridWalkmesh: grid } = await import("@/tests/helpers/gridWalkmesh"));
  const { OdysseyModelUtility } = await import("@engine/odyssey/OdysseyModelUtility");
  const { SurfaceMaterial } = await import("@engine/movement/SurfaceMaterial");
  OdysseyModelUtility.SURFACEMATERIALS = [Object.assign(new SurfaceMaterial(), { label: "Stone", walk: true })];
  editors.ForgeState.hasGameData = true;
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(editors.KotOR.ResourceLoader, "loadResource").mockImplementation(async (type: number, name = "") => {
    const file = type === editors.KotOR.ResourceTypes.wok ? files.get(name.toLowerCase()) : undefined;
    if(!file) throw new Error(`${name} not found`);
    return file;
  });
});
afterAll(() => { editors.ForgeState.hasGameData = false; jest.restoreAllMocks(); });

test("the old walkmesh goes when the new name has none", async () => {
  files.set("rooma", Promise.resolve(walkmesh(2)));
  const room = new ForgeRoom("rooma");
  await room.load();
  expect(room.walkmesh?.faces.length).toBe(8);
  room.walkmeshEdited = true;

  room.setProperty("roomName", "roomb");
  expect(room.walkmesh).toBeUndefined();
  expect(room.walkmeshEdited).toBe(false);
  expect(room.walkmeshBuffer()).toBeUndefined();
});

test("a slow load for an earlier name doesn't land on the later one", async () => {
  let arrive!: (data: Uint8Array) => void;
  files.set("slow", new Promise((resolve) => { arrive = resolve; }));
  files.set("quick", Promise.resolve(walkmesh(3)));
  const room = new ForgeRoom("slow");
  const loading = room.loadWalkmesh("slow");
  room.roomName = "quick";
  await room.loadWalkmesh("quick");
  arrive(walkmesh(1));
  await loading;
  expect(room.walkmesh?.name).toBe("quick");
  expect(room.walkmesh?.faces.length).toBe(18);
});
