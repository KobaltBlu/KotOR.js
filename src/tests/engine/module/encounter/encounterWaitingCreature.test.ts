/**
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const hiddenMock = jest.fn<(...args: any[]) => any>();
const registered = new Set<any>();
const built: any[] = [];

class WaitingCreature {
  position = new Vector3();
  constructor(){ built.push(this); }
  load(){ registered.add(this); }
  getTag(){ return "rat"; }
}

const area: any = { creatures: [] as any[], attachObject: (object: any) => { area.creatures.push(object); } };
const gameState: any = {
  GameKey: "KOTOR",
  module: { area },
  Module: { Area: { Creature: WaitingCreature } },
  PartyManager: { party: [] as any[] },
  GameObjectManager: {
    GetObjectById: (): undefined => undefined,
    RegisterObject: (object: any) => { registered.add(object); },
    RemoveObject: (object: any) => { registered.delete(object); },
  },
};
jest.mock("@engine/runtime/GameState", () => ({ GameState: gameState }));
jest.mock("@engine/pathfinding/openWalkLocation", () => ({
  findOpenWalkLocation: () => false,
  findHiddenWalkLocation: (...args: unknown[]) => hiddenMock(...args),
}));
jest.mock("@engine/loaders", () => ({ ResourceLoader: { loadCachedResource: () => new Uint8Array(1) } }));
jest.mock("@core/resource/GFFObject", () => ({ GFFObject: class {} }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/nwscript/NWScriptInstance", () => ({ NWScriptInstance: class {} }));
jest.mock("@engine/render/odyssey", () => ({ OdysseyFace3: class {}, OdysseyModel3D: class {}, OdysseyObject3D: class {} }));

import { Encounter } from "@engine/module/encounter/Encounter";

function makeEncounter(): Encounter {
  const encounter = new Encounter();
  encounter.deferEventUpdate = true;
  encounter.active = 0;
  encounter.spawnList = [{ spawnResref: "rat" } as any];
  encounter.registerSpawnedCreature = jest.fn() as any;
  return encounter;
}

describe("a creature with no room to appear", () => {
  beforeEach(() => {
    registered.clear();
    built.length = 0;
    area.creatures = [];
  });

  it("can't be found until it is placed", () => {
    const encounter = makeEncounter();
    hiddenMock.mockImplementation((_area: unknown, _at: unknown, out: Vector3) => { out.set(-1, -1, -1); return false; });
    encounter.aiUpdate(0);
    encounter.aiUpdate(0);
    expect(built).toHaveLength(1);
    expect(encounter.spawnList).toHaveLength(1);
    expect(registered.size).toBe(0);

    hiddenMock.mockImplementation((_area: unknown, _at: unknown, out: Vector3) => { out.set(11, 22, 0); return true; });
    encounter.aiUpdate(0);
    expect(built).toHaveLength(1);
    expect(encounter.spawnList).toEqual([]);
    expect([...registered]).toEqual(area.creatures);
    expect(area.creatures[0].position).toMatchObject({ x: 11, y: 22 });
  });
});
