/**
 * @jest-environment node
 */
import { queueEvent } from "@engine/events/queueEvent";
import { describe, expect, it, beforeEach, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    module: {
      readyToProcessEvents: true,
      eventQueue: [] as any[],
      timeManager: {
        pauseDay: 0,
        pauseTime: 0,
        getMilisecondsElapsed: () => -1,
      },
      area: {},
    },
    PartyManager: { party: [] as any[] },
    timeStopActive: false,
    timeStopExclusions: new Set(),
  },
}));

jest.mock("@core/utility/BitWise", () => ({
  BitWise: {
    InstanceOfObject: (o: any, type: number) => o?.objectType === type,
    InstanceOf: () => false,
  },
}));

import { AILevel } from "@core/enums/module/AILevel";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import { AIScheduler } from "@engine/runtime/AIScheduler";
import type { GameObject } from "@engine/module/game-object/GameObject";

function makeObj(id: number): GameObject {
  return {
    id,
    aiLevel: AILevel.INVALID,
    tag: `obj${id}`,
    _lastAIUpdateWorldMs: 0,
    _creatureLocoThisFrame: false,
    _aiHeartbeatElapsedMs: 0,
    aiUpdate: jest.fn(),
    actionQueue: [],
    action: undefined,
    destroyed: false,
    willDestroy: false,
    animationState: { index: 0 },
  } as unknown as GameObject;
}

describe("AIScheduler", () => {
  let scheduler: AIScheduler;

  beforeEach(() => {
    scheduler = new AIScheduler();
  });

  it("addObject registers at VERY_LOW by default", () => {
    const a = makeObj(1);
    expect(scheduler.addObject(a)).toBe(true);
    expect(a.aiLevel).toBe(AILevel.VERY_LOW);
    expect(scheduler.lists[AILevel.VERY_LOW]).toContain(a);
  });

  it("setAILevel moves between lists without duplicating", () => {
    const a = makeObj(1);
    scheduler.addObject(a, AILevel.VERY_LOW);
    scheduler.setAILevel(a, AILevel.VERY_HIGH);
    expect(a.aiLevel).toBe(AILevel.VERY_HIGH);
    expect(scheduler.lists[AILevel.VERY_LOW]).not.toContain(a);
    expect(scheduler.lists[AILevel.VERY_HIGH]).toContain(a);
    expect(scheduler.lists[AILevel.VERY_HIGH].length).toBe(1);
  });

  it("setAILevel is a no-op when already at that level", () => {
    const a = makeObj(1);
    scheduler.addObject(a, AILevel.LOW);
    expect(scheduler.setAILevel(a, AILevel.LOW)).toBe(true);
    expect(scheduler.lists[AILevel.LOW].length).toBe(1);
  });

  it("removeObject clears aiLevel", () => {
    const a = makeObj(1);
    scheduler.addObject(a, AILevel.NORMAL);
    scheduler.removeObject(a);
    expect(a.aiLevel).toBe(AILevel.INVALID);
    expect(scheduler.lists[AILevel.NORMAL]).not.toContain(a);
  });

  it("increaseAILevelPriority promotes eligible VERY_LOW objects", () => {
    const creature = makeObj(1);
    const spy = jest.spyOn(scheduler, "shouldPromoteOnAreaEntry").mockReturnValue(true);
    scheduler.addObject(creature, AILevel.VERY_LOW);
    scheduler.increaseAILevelPriority([creature]);
    expect(creature.aiLevel).toBe(AILevel.LOW);
    spy.mockRestore();
  });

  it("reset clears lists and cursors", () => {
    const a = makeObj(1);
    scheduler.addObject(a, AILevel.HIGH);
    scheduler.reset();
    expect(scheduler.lists[AILevel.HIGH]).toHaveLength(0);
    expect(scheduler.listIndex.every((i) => i === 0)).toBe(true);
  });

  it("a slow creature loco pass cannot starve a level's aiUpdates", () => {
    const objs = [makeObj(1), makeObj(2), makeObj(3)];
    objs.forEach((o) => scheduler.addObject(o, AILevel.LOW));
    // Simulate a loco pass that burns far more than the whole frame budget.
    (scheduler as any).creatureLocoPass = () => {
      const end = performance.now() + 15;
      while(performance.now() < end){ /* busy */ }
    };
    for(let frame = 0; frame < 3; frame++) scheduler.update(1 / 60);
    for(const o of objs){
      expect((o.aiUpdate as jest.Mock).mock.calls.length).toBeGreaterThan(0);
    }
  });

  it("every non-empty level advances at least one object per frame even over budget", () => {
    const high = makeObj(10);
    const low = makeObj(11);
    scheduler.addObject(high, AILevel.VERY_HIGH);
    scheduler.addObject(low, AILevel.VERY_LOW);
    // High-level aiUpdate eats the entire frame budget.
    (high.aiUpdate as jest.Mock).mockImplementation(() => {
      const end = performance.now() + 15;
      while(performance.now() < end){ /* busy */ }
    });
    scheduler.update(1 / 60);
    expect((low.aiUpdate as jest.Mock).mock.calls.length).toBe(1);
  });

  it("an object that changes level during its aiUpdate does not make the level run twice", () => {
    const objs = [makeObj(1), makeObj(2), makeObj(3), makeObj(4)];
    objs.forEach((o) => scheduler.addObject(o, AILevel.LOW));
    // Whoever runs first in LOW enters combat and is promoted to NORMAL
    // (adjustAILevel at the end of a creature's aiUpdate).
    let promoted = false;
    for(const o of objs){
      (o.aiUpdate as jest.Mock).mockImplementation(() => {
        if(!promoted){
          promoted = true;
          scheduler.setAILevel(o, AILevel.NORMAL);
        }
      });
    }
    scheduler.update(1 / 60);
    for(const o of objs){
      expect((o.aiUpdate as jest.Mock).mock.calls.length).toBe(1);
    }
  });

  it("removing the object just run does not skip the next one", () => {
    const objs = [makeObj(1), makeObj(2), makeObj(3)];
    objs.forEach((o) => scheduler.addObject(o, AILevel.LOW));
    // The second object to run leaves the level mid-pass.
    let runs = 0;
    for(const o of objs){
      (o.aiUpdate as jest.Mock).mockImplementation(() => {
        if(++runs === 2) scheduler.setAILevel(o, AILevel.NORMAL);
      });
    }
    scheduler.update(1 / 60);
    for(const o of objs){
      expect((o.aiUpdate as jest.Mock).mock.calls.length).toBe(1);
    }
  });

  it("an object moved down to a later level runs once that frame", () => {
    const a = makeObj(1);
    const b = makeObj(2);
    scheduler.addObject(a, AILevel.NORMAL);
    scheduler.addObject(b, AILevel.LOW);
    // Combat ends: NORMAL drops back to LOW, which runs after NORMAL.
    (a.aiUpdate as jest.Mock).mockImplementation(() => {
      scheduler.setAILevel(a, AILevel.LOW);
    });
    scheduler.update(1 / 60);
    expect((a.aiUpdate as jest.Mock).mock.calls.length).toBe(1);
    expect((b.aiUpdate as jest.Mock).mock.calls.length).toBe(1);
    scheduler.update(1 / 60);
    expect((a.aiUpdate as jest.Mock).mock.calls.length).toBe(2);
  });
});

describe("AIScheduler.drainDueEvents", () => {
  const { GameState } = jest.requireMock("@engine/runtime/GameState") as any;
  const tm = GameState.module.timeManager;
  const event = (time: number, log: string[], name: string, onRun?: () => void, removed = false) => ({
    day: 0, time, execute: jest.fn(() => { log.push(name); onRun?.(); }), isObjectRemoved: () => removed,
  });

  beforeEach(() => {
    tm.pauseTime = 100;
    tm.getMilisecondsElapsed = (day: number, time: number) => tm.pauseTime - time;
    GameState.module.eventQueue = [];
  });

  it("runs due events oldest first and keeps the rest", () => {
    const log: string[] = [];
    const later = event(500, log, "later");
    for(const e of [event(100, log, "first"), later, event(100, log, "second"), event(40, log, "earliest")]){
      queueEvent(GameState.module.eventQueue, e as any);
    }
    new AIScheduler().drainDueEvents();
    expect(log).toEqual(["earliest", "first", "second"]);
    expect(GameState.module.eventQueue).toEqual([later]);
  });

  it("runs what a running event queues without a delay straight after the events already due", () => {
    const log: string[] = [];
    const queue = GameState.module.eventQueue;
    const outer = event(100, log, "outer", () => {
      queueEvent(queue, event(130, log, "delayed") as any);
      queueEvent(queue, event(100, log, "queued") as any);
    });
    queue.push(outer, event(100, log, "second"));
    new AIScheduler().drainDueEvents();
    expect(log).toEqual(["outer", "second", "queued"]);
    expect(queue).toHaveLength(1);
  });

  it("drops a due event whose object has been removed, without running it", () => {
    const log: string[] = [];
    const gone = event(100, log, "removed creature", undefined, true);
    GameState.module.eventQueue.push(gone, event(100, log, "still here"));
    new AIScheduler().drainDueEvents();
    expect(log).toEqual(["still here"]);
    expect(gone.execute).not.toHaveBeenCalled();
    expect(GameState.module.eventQueue).toEqual([]);
  });
});

describe("time since an object last ran", () => {
  it("goes on over midnight when the module's day is shorter than a real one", () => {
    const { GameState } = jest.requireMock("@engine/runtime/GameState") as any;
    const time = GameState.module.timeManager;
    const kept = { ...time };
    Object.assign(time, { MAX_DAY_TIME: 7200000, pauseDay: 3, pauseTime: 7199800 });
    const scheduler = new AIScheduler() as any;
    const obj = makeObj(1);
    scheduler.computeObjectAIDelta(obj, 0.05);
    Object.assign(time, { pauseDay: 4, pauseTime: 100 });
    expect(scheduler.computeObjectAIDelta(obj, 0.05)).toBeCloseTo(0.3);
    Object.assign(time, kept);
  });
});

describe("doors woken when the party enters", () => {
  const door = (over: any) => ({ objectType: GameObjectType.Door, scripts: {}, static: false, ...over }) as any;

  it("takes only doors with a heartbeat script that are not static", () => {
    const scheduler = new AIScheduler();
    const scripts = { [ScriptHook.DoorOnHeartbeat]: {} };
    expect(scheduler.shouldPromoteOnAreaEntry(door({ scripts }))).toBe(true);
    expect(scheduler.shouldPromoteOnAreaEntry(door({ scripts, static: true }))).toBe(false);
    expect(scheduler.shouldPromoteOnAreaEntry(door({ linkedToModule: "tar_m02aa" }))).toBe(false);
  });
});
