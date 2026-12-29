/**
 * Enemy Sighted / ValidNearest alignment (save-load rising edge).
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockSignalAutoPause = jest.fn();
const mockShowTutorial = jest.fn();
let clientCombatMode = false;
let selectedObject: any = undefined;

jest.mock('@engine/managers/PartyManager', () => ({
  PartyManager: { party: [] as any[], Player: undefined as any },
}));
jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    CursorManager: {
      isClientCombatMode: () => clientCombatMode,
      get selectedObject(){ return selectedObject; },
      setReticleSelectedObject: jest.fn(),
    },
    AutoPauseManager: {
      SignalAutoPauseEvent: (...args: unknown[]) => mockSignalAutoPause(...args),
    },
    State: 0,
    TutorialManager: { showWindow: (id: number) => mockShowTutorial(id) },
    module: undefined as any,
  },
}));
jest.mock('@engine/render/FollowerCamera', () => ({
  FollowerCamera: {
    setFocusObject: jest.fn(),
    clearFocusObject: jest.fn(),
  },
}));
jest.mock('@engine/managers/ResolutionManager', () => ({
  ResolutionManager: { addResolution: () => {} },
}));
jest.mock('@engine/pathfinding/visualLos', () => ({
  hasVisualLos: () => true,
}));

import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { PerceptionMask } from '@engine/enums/engine/PerceptionMask';
import { AutoPauseState } from '@engine/enums/engine/AutoPauseState';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';

/** Mirrors Creature.hasSeenObject (object || objectId + SEEN). */
function hasSeenObject(
  perceptionList: { object?: unknown; objectId?: number; data: number }[],
  object: { id: number }
): boolean {
  const entry = perceptionList.find(
    (o) => o.object === object || o.objectId === object.id
  );
  return !!(entry && (entry.data & PerceptionMask.SEEN));
}

function makeCreature(partial: Record<string, unknown> = {}) {
  return {
    id: 43,
    objectType: GameObjectType.Creature,
    area: {},
    isDead: () => false,
    isRetainedCorpse: false,
    isHostile: () => true,
    hasLineOfSight: () => false,
    hasSeenObject: undefined as ((o: unknown) => boolean) | undefined,
    doSpotDetection: undefined as ((o: unknown) => boolean) | undefined,
    ...partial,
  };
}

function stubPassiveSelectionPool(around: any[]) {
  const origGet = GameObjectManager.GetSelectableObjectsInRange;
  const origHostile = GameObjectManager.isNearestHostile;
  const origCanSee = GameObjectManager.canSeeObject;
  const origShow = GameObjectManager.showObject;
  const shown: { obj: any; lookAt: boolean; cam: boolean }[] = [];

  GameObjectManager.GetSelectableObjectsInRange = (() => {
    (GameObjectManager as any).playerSelectableObjects = around;
    return around;
  }) as any;
  GameObjectManager.isNearestHostile = ((obj: any) => around.includes(obj)) as any;
  GameObjectManager.canSeeObject = ((_: any, obj: any) => around.includes(obj)) as any;
  GameObjectManager.showObject = ((obj: any, lookAt: boolean, cam: boolean) => {
    shown.push({ obj, lookAt, cam });
    selectedObject = obj;
  }) as any;

  return {
    shown,
    restore(){
      GameObjectManager.GetSelectableObjectsInRange = origGet;
      GameObjectManager.isNearestHostile = origHostile;
      GameObjectManager.canSeeObject = origCanSee;
      GameObjectManager.showObject = origShow;
    },
  };
}

describe('hasSeenObject objectId match (save PerceptionList)', () => {
  it('treats unresolved SEEN ObjectId as seen (oid 43)', () => {
    const enemy = { id: 43 };
    const list = [
      { object: undefined as any, objectId: 43, data: PerceptionMask.SEEN },
    ];
    expect(hasSeenObject(list, enemy)).toBe(true);
  });

  it('does not treat HEARD-only ObjectId as seen', () => {
    const enemy = { id: 43 };
    const list = [
      { object: undefined as any, objectId: 43, data: PerceptionMask.HEARD },
    ];
    expect(hasSeenObject(list, enemy)).toBe(false);
  });
});

describe('GameObjectManager.canSeeObject', () => {
  beforeEach(() => {
    GameObjectManager.Reset();
  });

  it('looks at a placeable from the height of its appearance', () => {
    const los = jest.fn((..._args: any[]) => true);
    const player = makeCreature({ id: 1, hasLineOfSight: los });
    const thing = (appearance: any) => ({ objectType: GameObjectType.Placeable, getAppearance: () => appearance });
    GameObjectManager.canSeeObject(player as any, thing({ canseeheight: 0.5 }) as any);
    GameObjectManager.canSeeObject(player as any, thing(undefined) as any);
    expect(los.mock.calls.map((call) => call[2].eyeHeight)).toEqual([0.5, 1.5]);
  });

  it('queries LOS from player to target with ignorePerceptionRange', () => {
    const playerLos = jest.fn((..._args: any[]) => true);
    const enemyLos = jest.fn(() => false);
    const player = makeCreature({
      id: 1,
      hasLineOfSight: playerLos,
    });
    const enemy = makeCreature({
      id: 43,
      hasLineOfSight: enemyLos,
      perceptionRange: { primaryRange: 5, secondaryRange: 10 },
    });

    const result = GameObjectManager.canSeeObject(player as any, enemy as any);

    expect(result).toBe(true);
    expect(playerLos).toHaveBeenCalledWith(
      enemy,
      30,
      { ignorePerceptionRange: true, eyeHeight: 1.5, seePastPlaceables: true, everySurface: true },
    );
    expect(enemyLos).not.toHaveBeenCalled();
  });

  it('returns false when player LOS fails even if enemy LOS would succeed', () => {
    const player = makeCreature({
      id: 1,
      hasLineOfSight: () => false,
    });
    const enemy = makeCreature({
      id: 43,
      hasLineOfSight: () => true,
    });

    expect(GameObjectManager.canSeeObject(player as any, enemy as any)).toBe(false);
  });
});

describe('GameObjectManager.validNearestObjectType', () => {
  beforeEach(() => {
    GameObjectManager.Reset();
  });

  it('includes creature when SEEN via hasSeenObject even without LOS', () => {
    const player = makeCreature({
      id: 1,
      isHostile: () => false,
      hasSeenObject: () => true,
      doSpotDetection: () => false,
      hasLineOfSight: () => false,
    });
    const enemy = makeCreature({
      id: 43,
      hasLineOfSight: () => false,
    });
    const result = GameObjectManager.validNearestObjectType(player as any, enemy as any);
    expect(result.ok).toBe(true);
    expect(result.hostile).toBe(true);
  });

  it('includes creature via doSpotDetection without LOS when not SEEN', () => {
    const player = makeCreature({
      id: 1,
      isHostile: () => false,
      hasSeenObject: () => false,
      doSpotDetection: () => true,
      hasLineOfSight: () => false,
    });
    const enemy = makeCreature({ id: 43, hasLineOfSight: () => false });
    const result = GameObjectManager.validNearestObjectType(player as any, enemy as any);
    expect(result.ok).toBe(true);
    expect(result.hostile).toBe(true);
  });

  it('excludes creature when neither SEEN nor DoSpotDetection', () => {
    const player = makeCreature({
      id: 1,
      isHostile: () => false,
      hasSeenObject: () => false,
      doSpotDetection: () => false,
      hasLineOfSight: () => true,
    });
    const enemy = makeCreature({ id: 43, hasLineOfSight: () => true });
    const result = GameObjectManager.validNearestObjectType(player as any, enemy as any);
    expect(result.ok).toBe(false);
  });
});

describe('DoPassiveSelection Enemy Sighted rising edge', () => {
  beforeEach(() => {
    GameObjectManager.Reset();
    mockSignalAutoPause.mockClear();
    clientCombatMode = false;
    selectedObject = undefined;
  });

  it('force-picks first CanSee hostile on rising edge even in combat with sticky', () => {
    const enemy43 = makeCreature({ id: 43 });
    const stickyOther = makeCreature({ id: 99 });
    // oid 43 first in around list — must steal sticky 99 on rising edge
    const stub = stubPassiveSelectionPool([enemy43, stickyOther]);

    selectedObject = stickyOther;
    clientCombatMode = true;

    GameObjectManager.doPassiveSelection(makeCreature({ id: 1 }) as any, 0.016);
    stub.restore();

    expect(stub.shown.length).toBeGreaterThan(0);
    expect(stub.shown[stub.shown.length - 1].obj).toBe(enemy43);
    expect(stub.shown[stub.shown.length - 1].lookAt).toBe(true);
    expect(stub.shown[stub.shown.length - 1].cam).toBe(true);
    expect(mockSignalAutoPause).not.toHaveBeenCalled();
  });

  it('signals EnemySighted auto-pause when not in combat mode', () => {
    const enemy43 = makeCreature({ id: 43 });
    const stub = stubPassiveSelectionPool([enemy43]);

    clientCombatMode = false;
    selectedObject = undefined;

    GameObjectManager.doPassiveSelection(makeCreature({ id: 1 }) as any, 0.016);
    stub.restore();

    expect(mockSignalAutoPause).toHaveBeenCalledWith(AutoPauseState.EnemySighted);
    expect(stub.shown[stub.shown.length - 1].obj).toBe(enemy43);
  });
});

describe('GameObjectManager.validNearestObjectType doors', () => {
  const player = makeCreature({ id: 1 });
  function makeDoor(openState: number, useable = true) {
    return { id: 50, objectType: GameObjectType.Door, area: {}, openState, isUseable: () => useable };
  }

  it('takes a closed, useable door', () => {
    expect(GameObjectManager.validNearestObjectType(player as any, makeDoor(0) as any).ok).toBe(true);
  });

  it.each([
    ['open on side 1', 1],
    ['open on side 2', 2],
    ['destroyed', 3],
  ])('skips a door that is %s', (_label, openState) => {
    expect(GameObjectManager.validNearestObjectType(player as any, makeDoor(openState) as any).ok).toBe(false);
  });

  it('skips a closed door that is not useable', () => {
    expect(GameObjectManager.validNearestObjectType(player as any, makeDoor(0, false) as any).ok).toBe(false);
  });
});

describe('mines as targets', () => {
  const mine = (extra: Record<string, unknown>) => ({
    id: 60, objectType: GameObjectType.GameObject | GameObjectType.Trigger, area: {}, type: ModuleTriggerType.TRAP,
    trapDetected: false, isFriendlyMine: () => false, ...extra,
  }) as any;
  const player = makeCreature({ id: 1 }) as any;

  it('takes detected and friendly mines, never as hostile for the range', () => {
    const check = (extra: Record<string, unknown>) => GameObjectManager.validNearestObjectType(player, mine(extra));
    expect(check({ trapDetected: true })).toEqual({ ok: true, hostile: false });
    expect(check({ isFriendlyMine: () => true })).toEqual({ ok: true, hostile: false });
    expect(check({}).ok).toBe(false);
  });
});

describe('the target keys', () => {
  const enemy = makeCreature({ id: 43 }) as any;
  const door = { id: 50, objectType: GameObjectType.Door } as any;
  const press = (combat: boolean, list: any[], hostile: any[]) => {
    const stub = stubPassiveSelectionPool(list);
    (GameObjectManager as any).playerSelectableObjects = list;
    GameObjectManager.isNearestHostile = ((obj: any) => hostile.includes(obj)) as any;
    const parties = jest.requireMock<any>('@engine/managers/PartyManager');
    parties.PartyManager.party = [makeCreature({ id: 1 })];
    clientCombatMode = combat;
    mockSignalAutoPause.mockClear();
    const picked = GameObjectManager.selectNearestObject(false);
    parties.PartyManager.party = [];
    stub.restore();
    return picked;
  };

  beforeEach(() => { selectedObject = enemy; });

  it('go through everything out of combat', () => {
    expect(press(false, [enemy, door], [enemy])).toBe(door);
  });

  it('keep to enemies in combat, and pause even when the target stays', () => {
    expect(press(true, [enemy, door], [enemy])).toBe(enemy);
    expect(mockSignalAutoPause).toHaveBeenCalledWith(AutoPauseState.NewTargetSelected);
  });

  it('go through everything in combat when no enemy is in sight', () => {
    selectedObject = undefined;
    expect(press(true, [door], [])).toBe(door);
  });

  it('show the tips for targets and for the first enemy', () => {
    mockShowTutorial.mockClear();
    press(false, [enemy, door], [enemy]);
    expect(mockShowTutorial).toHaveBeenCalledWith(8);
    GameObjectManager.Reset();
    const stub = stubPassiveSelectionPool([enemy]);
    GameObjectManager.doPassiveSelection(makeCreature({ id: 1 }) as any, 0.016);
    stub.restore();
    expect(mockShowTutorial).toHaveBeenCalledWith(0x15);
  });
});

describe('walking away from the target', () => {
  const walker = (axis: number) => ({ playerControl: { active: true, axisForward: axis, axisRight: 0 } }) as any;
  const letGo = (pc: any, seconds: number) => {
    const stub = stubPassiveSelectionPool([]);
    selectedObject = { id: 9 };
    GameObjectManager.releaseTargetWhenWalking(walker(0), 0.1);
    for(let t = 0; t < seconds; t += 0.1) GameObjectManager.releaseTargetWhenWalking(pc, 0.1);
    stub.restore();
    return selectedObject === undefined;
  };

  it('lets go after half a second of movement', () => {
    clientCombatMode = false;
    expect(letGo(walker(1), 0.3)).toBe(false);
    expect(letGo(walker(1), 0.7)).toBe(true);
    expect(letGo(walker(0.2), 2)).toBe(false);
  });

  it('keeps the target in combat', () => {
    clientCombatMode = true;
    expect(letGo(walker(1), 2)).toBe(false);
    clientCombatMode = false;
  });
});
