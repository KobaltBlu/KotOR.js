/**
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const openMock = jest.fn<(...args: any[]) => any>();
const hiddenMock = jest.fn<(...args: any[]) => any>();

const gameState: any = {
  GameKey: "KOTOR",
  module: { area: { creatures: [] as any[] } },
  PartyManager: { party: [] as any[] },
  SWRuleSet: { encounterDifficulties: [0, 1, 2, 5, 9].map((value) => ({ value })) },
};
jest.mock("@engine/runtime/GameState", () => ({ GameState: gameState }));
jest.mock("@engine/pathfinding/openWalkLocation", () => ({
  findOpenWalkLocation: (...args: unknown[]) => openMock(...args),
  findHiddenWalkLocation: (...args: unknown[]) => hiddenMock(...args),
}));
jest.mock("@engine/loaders", () => ({ ResourceLoader: {} }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/nwscript/NWScriptInstance", () => ({ NWScriptInstance: class {} }));
jest.mock("@engine/render/odyssey", () => ({ OdysseyFace3: class {}, OdysseyModel3D: class {}, OdysseyObject3D: class {} }));

import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import { Encounter } from "@engine/module/encounter/Encounter";
import { EncounterCreatureEntry } from "@engine/module/encounter/EncounterCreatureEntry";
import { EncounterSpawnPointEntry } from "@engine/module/encounter/EncounterSpawnPointEntry";

function creature(x: number, y: number, level: number, options: any = {}): any {
  return {
    id: options.id ?? 1,
    position: new Vector3(x, y, 0),
    isPC: options.isPC ? 1 : 0,
    isDead: () => !!options.dead,
    isHostile: () => options.hostile ?? true,
    isPartyMember: () => !!options.party,
    getTotalClassLevel: () => level,
  };
}

function tableEntry(resref: string, cr: number, singleSpawn = 0){
  const entry = new EncounterCreatureEntry();
  Object.assign(entry, { resref, cr, singleSpawn });
  return entry;
}

function spawnPoint(x: number, y: number, orientation = 0){
  const point = new EncounterSpawnPointEntry();
  point.position.set(x, y, 0);
  point.orientation = orientation;
  return point;
}

/** A square of 10 m around 100, 100. */
function makeEncounter(): Encounter {
  const encounter = new Encounter();
  encounter.position.set(100, 100, 0);
  encounter.vertices = [[95, 95], [105, 95], [105, 105], [95, 105]].map(([x, y]) => new Vector3(x, y, 0));
  encounter.creatureList = [tableEntry("rat", 1)];
  encounter.recCreatures = 2;
  encounter.maxCreatures = 4;
  encounter.playerOnly = 1;
  encounter.getCurrentRoom = jest.fn() as any;
  encounter.buildGeometry();
  return encounter;
}

beforeEach(() => {
  gameState.GameKey = GameEngineType.KOTOR;
  gameState.module.area.creatures = [];
  gameState.PartyManager.party = [];
  openMock.mockReset().mockReturnValue(false);
  hiddenMock.mockReset().mockReturnValue(false);
});

describe.each([["K1", GameEngineType.KOTOR], ["TSL", GameEngineType.TSL]])("starting a wave in %s", (_name, key) => {
  beforeEach(() => { gameState.GameKey = key; });

  it("starts for the party, which is not in the area's creature list", () => {
    const encounter = makeEncounter();
    const player = creature(100, 100, 8, { isPC: true, party: true });
    gameState.PartyManager.party = [player];

    encounter.updateObjectInside(player);

    expect(encounter.started).toBe(1);
    expect(encounter.spawnList.length).toBeGreaterThanOrEqual(2);
  });

  it("needs somebody inside the outline, not just its bounding box", () => {
    const encounter = makeEncounter();
    encounter.vertices = [[95, 95], [105, 95], [95, 105]].map(([x, y]) => new Vector3(x, y, 0));
    encounter.buildGeometry();
    const player = creature(104, 104, 8, { isPC: true, party: true });
    gameState.PartyManager.party = [player];
    expect(encounter.isInsideBoundingBox(player)).toBe(true);

    encounter.updateObjectInside(player);

    expect(encounter.objectsInside).toEqual([]);
    expect(encounter.started).toBe(0);
  });

  it("runs the entered script for anyone but only starts for hostile creatures", () => {
    const encounter = makeEncounter();
    const friend = creature(100, 100, 8, { hostile: false });
    gameState.module.area.creatures = [friend];
    encounter.playerOnly = 0;
    encounter.onEnter = jest.fn() as any;

    encounter.updateObjectInside(friend);

    expect(encounter.onEnter).toHaveBeenCalledWith(friend);
    expect(encounter.started).toBe(0);
  });

  it("leaves a player-only encounter alone when another creature walks in", () => {
    const encounter = makeEncounter();
    const stranger = creature(100, 100, 8);
    gameState.module.area.creatures = [stranger];
    encounter.updateObjectInside(stranger);
    expect(encounter.started).toBe(0);
  });

  it("starts at once when a script switches it on with somebody inside", () => {
    const encounter = makeEncounter();
    const player = creature(100, 100, 8, { isPC: true, party: true });
    gameState.PartyManager.party = [player];
    encounter.active = 0;
    encounter.updateObjectInside(player);
    expect(encounter.started).toBe(0);

    encounter.setActive(1);

    expect(encounter.started).toBe(1);
  });

  it("does not start when it is switched on with nobody inside", () => {
    const encounter = makeEncounter();
    gameState.PartyManager.party = [creature(0, 0, 8, { isPC: true, party: true })];
    encounter.setActive(1);
    expect(encounter.started).toBe(0);
  });

  it("is already off when its exhausted script runs, so the script can switch it on", () => {
    const encounter = makeEncounter();
    encounter.numberSpawned = 1;
    encounter.started = 1;
    encounter.onExhausted = jest.fn(() => {
      expect(encounter.active).toBe(0);
      encounter.setActive(1);
    }) as any;

    encounter.removeFromActiveCreatureCount(1, 0);

    expect(encounter.onExhausted).toHaveBeenCalledTimes(1);
    expect(encounter.active).toBe(1);
    expect(encounter.started).toBe(0);
  });

  it("only runs its heartbeat while it is on", () => {
    const encounter = makeEncounter();
    const run = jest.fn();
    encounter.scripts[ScriptHook.EncounterOnHeartbeat] = { run } as any;
    (encounter as any).canProcessHeartbeat = () => true;
    encounter.active = 0;
    encounter.triggerHeartbeat();
    expect(run).not.toHaveBeenCalled();
    encounter.active = 1;
    encounter.triggerHeartbeat();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("takes its difficulty from the table and ignores unknown rows", () => {
    const encounter = makeEncounter();
    encounter.setDifficulty(3);
    expect(encounter.difficulty).toBe(5);
    encounter.setDifficulty(7);
    encounter.setDifficulty(-1);
    expect(encounter.difficulty).toBe(5);
  });
});

describe("K1 strength", () => {
  it("counts living hostile creatures in a 30 m square, all but the player at half level", () => {
    const encounter = makeEncounter();
    const player = creature(100, 100, 3, { isPC: true, party: true });
    gameState.PartyManager.party = [player, creature(101, 100, 7, { party: true })];
    gameState.module.area.creatures = [
      creature(129, 129, 2),
      creature(131, 100, 20),
      creature(100, 100, 20, { dead: true }),
      creature(100, 100, 20, { hostile: false }),
    ];
    encounter.lastEntered = player;

    expect(Encounter.tallyEnemyRadiusPoints(encounter)).toBeCloseTo(3.375 + 3.375 + 1.5);
  });

  it("adds the wave's points for the group and the difficulty", () => {
    const encounter = makeEncounter();
    const player = creature(100, 100, 5, { isPC: true, party: true });
    gameState.PartyManager.party = [player];
    encounter.lastEntered = player;
    encounter.difficulty = 2;

    Encounter.calculateSpawnPool(encounter);

    // 1.5^5 / 4 rounds to 1.5^2, plus 2, less 1.
    expect(encounter.spawnPoolRecovered).toBeCloseTo(Math.pow(1.5, 3));
  });
});

describe("where creatures appear", () => {
  const withPoints = () => {
    const encounter = makeEncounter();
    encounter.spawnPointList = [spawnPoint(110, 100, 0.5), spawnPoint(140, 100, 2)];
    encounter.lastEntered = creature(100, 100, 5);
    openMock.mockImplementation((_area: unknown, at: Vector3, out: Vector3) => { out.copy(at); return true; });
    return encounter;
  };

  it("K1 always uses the point farthest from whoever entered", () => {
    const encounter = withPoints();
    for(let i = 0; i < 3; i++){
      const spot = Encounter.pickSpawnPosition(encounter)!;
      expect(spot.pos.x).toBe(140);
      expect(spot.facing).toBe(-2);
    }
  });

  it("TSL shares the wave out over the points", () => {
    gameState.GameKey = GameEngineType.TSL;
    const encounter = withPoints();
    encounter.recCreatures = encounter.maxCreatures = 4;
    Encounter.buildSpawnList(encounter);
    const seen = [];
    while(encounter.spawnList.length){
      seen.push(Encounter.pickSpawnPosition(encounter)!.pos.x);
      encounter.spawnList.shift();
    }
    expect(seen).toEqual([110, 110, 140, 140]);
  });

  it("looks for room for the creature that is about to appear", () => {
    const encounter = withPoints();
    const owner = creature(0, 0, 5) as any;
    Encounter.pickSpawnPosition(encounter, owner);
    expect((openMock.mock.calls[openMock.mock.calls.length - 1] as any[])[3].owner).toBe(owner);
  });

  it("falls back to a hidden spot when the point is blocked", () => {
    const encounter = withPoints();
    openMock.mockReset().mockReturnValue(false);
    hiddenMock.mockImplementation((_area: unknown, _at: unknown, out: Vector3) => { out.set(11, 22, 0); return true; });
    const spot = Encounter.pickSpawnPosition(encounter)!;
    expect([spot.pos.x, spot.pos.y]).toEqual([11, 22]);
  });

  it("waits when there is no spot at all", () => {
    const encounter = makeEncounter();
    hiddenMock.mockImplementation((_area: unknown, _at: unknown, out: Vector3) => { out.set(-1, -1, -1); return false; });
    expect(Encounter.pickSpawnPosition(encounter)).toBeUndefined();
  });

  it("keeps sending out a wave after the encounter is switched off", () => {
    const encounter = makeEncounter();
    encounter.deferEventUpdate = true;
    encounter.active = 0;
    encounter.spawnList = [{ spawnResref: "" } as any];
    encounter.aiUpdate(0);
    expect(encounter.spawnList).toEqual([]);
  });
});
