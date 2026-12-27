/**
 * Small rules of single actions: who a lock's key is taken from, what ends a
 * use of an item, how mines on doors are recovered, and where jumps land.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionType } from '@core/enums/actions/ActionType';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { SignalEventType } from '@core/enums';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameObjectConstant } from '@core/enums/module/GameObjectConstant';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';
import { SSFType } from '@core/enums/resource/SSFType';
import { ActionCastSpell } from '@engine/actions/ActionCastSpell';
import { ActionCombat } from '@engine/actions/ActionCombat';
import { ActionCounterSpell } from '@engine/actions/ActionCounterSpell';
import { ActionDisarmMine } from '@engine/actions/ActionDisarmMine';
import { ActionEncounterCreatureDestroySelf } from '@engine/actions/ActionEncounterCreatureDestroySelf';
import { ActionItemCastSpell } from '@engine/actions/ActionItemCastSpell';
import { ActionJumpToObject } from '@engine/actions/ActionJumpToObject';
import { ActionJumpToPoint } from '@engine/actions/ActionJumpToPoint';
import { ActionLockObject } from '@engine/actions/ActionLockObject';
import { ActionMoveToPoint } from '@engine/actions/ActionMoveToPoint';
import { ActionQueue } from '@engine/actions/ActionQueue';
import { ActionRecoverMine } from '@engine/actions/ActionRecoverMine';
import { ActionStanceTotalDefense } from '@engine/actions/ActionStanceTotalDefense';
import { ActionWait } from '@engine/actions/ActionWait';
import { ActionFactory } from '@engine/actions/ActionFactory';
import * as useRange from '@engine/actions/useRange';
import { reachTransition } from '@engine/actions/reachTransition';
import { SpellCastInstance } from '@engine/combat/SpellCastInstance';
import * as nearestActionPoint from '@engine/combat/nearestActionPoint';
import { EffectForcePushed } from '@engine/effects/EffectForcePushed';
import { EffectSetAIState } from '@engine/effects/EffectSetAIState';
import { GameEventFactory } from '@engine/events/GameEventFactory';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { FeedbackMessageManager } from '@engine/managers/FeedbackMessageManager';
import { Creature } from '@engine/module/creature/Creature';
import { ensureMovementState } from '@engine/movement/creatureMovementState';
import { jumpFacingFromOrientation } from '@engine/movement/jumpDestination';
import { PartyManager } from '@engine/managers/PartyManager';
import * as safeStanding from '@engine/pathfinding/safeStanding';
import * as walkLineClear from '@engine/pathfinding/walkLineClear';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { GameState } from '@engine/runtime/GameState';
import { Vector3 } from '@math';

const G = GameState as any;
const EAST = -Math.PI / 2;

function thing(type: GameObjectType, over: any = {}): any {
  return { id: 50, objectType: GameObjectType.GameObject | type, position: new Vector3(), rotation: { z: 0 }, ...over };
}

function creature(over: any = {}): any {
  return thing(GameObjectType.Creature, {
    id: 1,
    isDead: () => false,
    getDeadTemp: () => false,
    isDebilitated: () => false,
    isPartyMember: () => false,
    setAnimationState: jest.fn(),
    setFacingLock: jest.fn(),
    actionQueue: { addFront: jest.fn() },
    ...over,
  });
}

Object.assign(G, { ActionFactory, GameEventFactory, GameObjectManager, FeedbackMessageManager, PartyManager });

let events: any[];
let savedModule: any;
let savedParty: any;
let savedKey: any;
let savedMode: any;

beforeEach(() => {
  events = [];
  savedModule = G.module;
  savedParty = PartyManager.party;
  savedKey = G.GameKey;
  savedMode = G.Mode;
  G.GameKey = GameEngineType.KOTOR;
  G.module = {
    areas: [],
    isObjectInLimbo: () => false,
    addEvent: (event: any) => events.push(event),
    timeManager: { pauseDay: 1, pauseTime: 100, getFutureTimeFromSeconds: (s: number) => ({ pauseDay: 1, pauseTime: 100 + s * 1000 }) },
  };
  PartyManager.party = [];
});

afterEach(() => {
  jest.restoreAllMocks();
  G.module = savedModule;
  PartyManager.party = savedParty;
  G.GameKey = savedKey;
  G.Mode = savedMode;
});

it('locks with a key found by its tag and uses it up', () => {
  const key = { getTag: () => 'My_Key', getStackSize: () => 2 };
  const owner = creature({ inventory: [key], removeItem: jest.fn() });
  const door = thing(GameObjectType.Door, { keyName: 'my_key', autoRemoveKey: true, setLocked: jest.fn() });
  expect((new ActionLockObject() as any).tryLockWithKey(owner, door)).toBe(true);
  expect(door.setLocked).toHaveBeenCalledWith(true);
  expect(owner.removeItem).toHaveBeenCalledWith(key);
});

it('an encounter creature leaves five seconds later by the game clock', () => {
  const owner = creature({ unlinkFromEncounter: jest.fn(), setCommandable: jest.fn() });
  const action = new ActionEncounterCreatureDestroySelf();
  action.owner = owner;
  expect(action.update()).toBe(ActionStatus.COMPLETE);
  expect(events).toHaveLength(1);
  expect(events[0].time).toBe(5100);
});

describe('using an item on someone', () => {
  const use = (target: any, targetId = 9): any => {
    const action = new ActionItemCastSpell() as any;
    action.target = target;
    return action.hasLostTarget(targetId);
  };

  it('stops when they have died or gone down', () => {
    expect(use(creature())).toBe(false);
    expect(use(creature({ isDead: () => true }))).toBe(true);
    expect(use(creature({ getDeadTemp: () => true }))).toBe(true);
  });

  it('stops when the target is gone, in TSL only', () => {
    expect(use(undefined)).toBe(false);
    G.GameKey = GameEngineType.TSL;
    expect(use(undefined)).toBe(true);
  });
});

it('a counterspell from too far walks up even outside combat', () => {
  const owner = creature({ area: {}, getAIState: () => 0xffff, combatData: {} });
  const target = creature({ id: 2, position: new Vector3(500, 0, 0), area: owner.area });
  const action = new ActionCounterSpell() as any;
  action.owner = owner;
  action.getParameter = () => target;
  expect(action.update()).toBe(ActionStatus.COMPLETE);
  expect(owner.actionQueue.addFront.mock.calls.map(([queued]: any) => queued.type)).toEqual([
    ActionType.ActionCounterSpell, ActionType.ActionCheckMoveToObjectRadius, ActionType.ActionMoveToPoint,
  ]);
});

describe('mines', () => {
  const worker = (skill: number) => creature({ getSkillLevel: () => skill, combatData: {}, playSoundSet: jest.fn(), addItem: jest.fn() });
  const work = (action: any, owner: any, target: any): any => {
    action.owner = owner;
    action.animQueued = true;
    action.getParameter = () => target;
    jest.spyOn(useRange, 'queueMoveIntoUseRange').mockReturnValue(false);
    return action.update();
  };

  beforeEach(() => {
    G.SWRuleSet = { ...G.SWRuleSet, traps: [] };
    jest.spyOn(G.FeedbackMessageManager, 'BroadcastSkillData').mockImplementation((() => {}) as never);
  });

  it('one on a door is recovered by disarming the door', () => {
    const door = thing(GameObjectType.Door, { trapFlag: true, trapType: 0, trapDisarmDC: 15, trapDisarmable: true });
    expect(work(new ActionRecoverMine(), worker(10), door)).toBe(ActionStatus.COMPLETE);
    expect(events.map((event) => event.eventType)).toEqual([SignalEventType.OnDisarm]);
  });

  it('one on the ground is taken without running its disarm script', () => {
    const mine = thing(GameObjectType.Trigger, { type: ModuleTriggerType.TRAP, trapDisarmDC: 15, trapDisarmable: true, shutDown: jest.fn() });
    expect(work(new ActionRecoverMine(), worker(10), mine)).toBe(ActionStatus.COMPLETE);
    expect(mine.shutDown).toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it('a failed disarm gets a remark', () => {
    const owner = worker(0);
    const mine = thing(GameObjectType.Trigger, { type: ModuleTriggerType.TRAP, trapDisarmDC: 25, trapDisarmable: true });
    expect(work(new ActionDisarmMine(), owner, mine)).toBe(ActionStatus.FAILED);
    expect(owner.playSoundSet).toHaveBeenCalledWith(SSFType.UNLOCK_FAIL);
  });

  it('marked as impossible to disarm are left alone, by recovering too', () => {
    const mine = { type: ModuleTriggerType.TRAP, trapDisarmDC: 0, trapDisarmable: false, shutDown: jest.fn() };
    for(const target of [thing(GameObjectType.Trigger, mine), thing(GameObjectType.Door, { trapFlag: true, trapDisarmDC: 0, trapDisarmable: false })]){
      for(const Order of [ActionDisarmMine, ActionRecoverMine]) expect(work(new Order(), worker(20), target)).toBe(ActionStatus.FAILED);
    }
    expect(mine.shutDown).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });
});

describe('a combat order', () => {
  const order = (over: any): any => {
    const owner = creature({
      getCommadable: () => true, setActivity: jest.fn(),
      combatRound: { scheduledActionList: [over], actionsBegun: 0, roundStarted: false, pauseRound: jest.fn() },
      actionQueue: { unshift: jest.fn() },
    });
    const action = new ActionCombat();
    action.owner = owner;
    return { owner, status: action.update() };
  };

  it('to use an item on the dead is dropped', () => {
    const { owner, status } = order({ actionType: CombatActionType.ITEM_CAST_SPELL, target: creature({ isDead: () => true }) });
    expect(status).toBe(ActionStatus.IN_PROGRESS);
    expect(owner.actionQueue.unshift).not.toHaveBeenCalled();
  });

  it('to change equipment ends stealth', () => {
    expect(order({ actionType: CombatActionType.ITEM_EQUIP }).owner.setActivity).toHaveBeenCalledWith(1, false, 0);
  });

  it('to cast ends stealth, but for a few powers in TSL', () => {
    const cast = { actionType: CombatActionType.CAST_SPELL, spell: { id: 200 } };
    expect(order(cast).owner.setActivity).toHaveBeenCalled();
    G.GameKey = GameEngineType.TSL;
    expect(order(cast).owner.setActivity).not.toHaveBeenCalled();
  });
});

describe('jumps', () => {
  const place = (target: any) => {
    const out = new Vector3();
    const facing = (new ActionJumpToObject() as any).placeAtTarget(target, 0.5, out);
    return { facing, x: out.x, y: out.y };
  };

  it('to a door land in front of it, facing away from it', () => {
    jest.spyOn(nearestActionPoint, 'getDoorNearestActionPoint').mockImplementation((_door, from) => from.clone());
    const { facing, x, y } = place(thing(GameObjectType.Door));
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(-2);
    expect(Math.abs(facing)).toBeCloseTo(Math.PI);
  });

  it('to a waypoint take its direction, to anything else face east', () => {
    expect(place(thing(GameObjectType.Waypoint, { rotation: { z: 1.5 } })).facing).toBe(1.5);
    expect(place(thing(GameObjectType.Placeable, { rotation: { z: 1.5 } })).facing).toBeCloseTo(EAST);
    expect(jumpFacingFromOrientation(0, 0)).toBeCloseTo(EAST);
  });

  it('to a point in no known area fail', () => {
    const action = new ActionJumpToPoint();
    action.owner = creature({ area: {} });
    action.setParameter(0, ActionParameterType.FLOAT, 1);
    action.setParameter(1, ActionParameterType.FLOAT, 1);
    action.setParameter(2, ActionParameterType.FLOAT, 0);
    action.setParameter(3, ActionParameterType.DWORD, GameObjectConstant.OBJECT_INVALID);
    expect(action.update()).toBe(ActionStatus.FAILED);
  });
});

describe('someone outside the party reaching a linked door', () => {
  const door = (open: boolean) => thing(GameObjectType.Door, { isLinked: () => true, isOpen: () => open });

  it('is blocked by a closed one and clicks an open one', () => {
    const walker = creature({ onBlocked: jest.fn() });
    const closed = door(false);
    reachTransition(walker, closed);
    expect(walker.onBlocked).toHaveBeenCalledTimes(1);
    expect(ensureMovementState(walker).blockingObject).toBe(closed);
    expect(events).toEqual([]);

    reachTransition(walker, door(true));
    expect(events.map((event) => event.eventType)).toEqual([SignalEventType.OnClicked]);
  });

  it('does nothing for a party member', () => {
    reachTransition(creature({ isPartyMember: () => true }), door(true));
    expect(events).toEqual([]);
  });
});

it('total defense waits for a paused round, then starts one', () => {
  const round = { roundPaused: true, roundStarted: false, startCombatRound: jest.fn() };
  const owner = creature({ combatRound: round });
  const target = creature({ id: 2 });
  const action = new ActionStanceTotalDefense() as any;
  action.owner = owner;
  action.getParameter = () => target;
  expect(action.update(2)).toBe(ActionStatus.IN_PROGRESS);
  expect(round.startCombatRound).not.toHaveBeenCalled();
  round.roundPaused = false;
  expect(action.update(0.1)).toBe(ActionStatus.IN_PROGRESS);
  expect(round.startCombatRound).toHaveBeenCalledWith(target, false, true, 0);
});

describe('casting a power', () => {
  const conjure = (entangled: boolean) => {
    const caster = creature({
      unreadySpell: jest.fn(() => true), isEntangled: () => entangled,
      statsService: { getForceBodyLevel: () => 0 }, getAdjustedForcePointCost: () => 10,
    });
    const action = new ActionCastSpell() as any;
    action.owner = caster;
    action.getParameter = () => 0;
    return { caster, done: action.finishConjuring(caster, { id: 5, forcepoints: 10 }) };
  };

  it('costs Force points once conjured, even when being held fast then stops it', () => {
    const free = conjure(false);
    expect(free.done).toBe(true);
    expect(free.caster.unreadySpell).toHaveBeenCalledTimes(1);
    const held = conjure(true);
    expect(held.done).toBe(false);
    expect(held.caster.unreadySpell).toHaveBeenCalledTimes(1);
    expect(held.caster.setAnimationState).toHaveBeenCalledWith(ModuleCreatureAnimState.READY);
  });

  it('asks once, and only when the conjuring is over', () => {
    const cast = Object.create(SpellCastInstance.prototype) as any;
    const onConjured = jest.fn(() => false);
    cast.onConjured = onConjured;
    expect(cast.fizzles()).toBe(true);
    expect(cast.fizzles()).toBe(false);
    expect(onConjured).toHaveBeenCalledTimes(1);
  });

  it('reaches out to catch a thrown saber at the end', () => {
    const owner = creature();
    const action = new ActionCastSpell() as any;
    action.getParameter = () => 0;
    action.spell = { catchanim: 'CATCH', catchtime: 500 };
    expect(action.catchThrown(owner, 0.3)).toBe(true);
    expect(owner.setAnimationState).toHaveBeenCalledWith(ModuleCreatureAnimState.CATCH_SABER);
    expect(action.catchThrown(owner, 0.3)).toBe(true);
    expect(action.catchThrown(owner, 0.3)).toBe(false);
  });
});

describe('keeping an opponent in view', () => {
  const fighter = () => {
    const self = Object.create(Creature.prototype) as any;
    self.isDead = () => false;
    self.getDeadTemp = () => false;
    self.setFacingObject = jest.fn();
    self.animationState = { index: ModuleCreatureAnimState.READY };
    return self;
  };

  it('turns with the opponent while standing ready', () => {
    G.Mode = EngineMode.INGAME;
    const self = fighter();
    const opponent = creature();
    self.setFacingLock(opponent);
    self.keepFacingLock();
    expect(self.setFacingObject).toHaveBeenCalledTimes(2);
    self.animationState.index = ModuleCreatureAnimState.RUNNING;
    self.keepFacingLock();
    expect(self.setFacingObject).toHaveBeenCalledTimes(2);
  });

  it('ends with a Force Push, after one last turn', () => {
    G.Mode = EngineMode.INGAME;
    const factory = G.GameEffectFactory;
    G.GameEffectFactory = { EffectSetAIState };
    const self = fighter();
    self.objectType = GameObjectType.Creature;
    self.addEffect = jest.fn();
    const opponent = creature();
    self.setFacingLock(opponent);
    const push = new EffectForcePushed();
    push.object = self;
    push.onRemove();
    G.GameEffectFactory = factory;
    expect(self.setFacingObject.mock.calls).toEqual([[opponent], [opponent]]);
    self.keepFacingLock();
    expect(self.setFacingObject).toHaveBeenCalledTimes(2);
    expect(self.addEffect).toHaveBeenCalledTimes(1);
  });

  it('ends on setting off or finishing something else, but not after an attack', () => {
    const owner = { releaseFacingLock: jest.fn() };
    const queue = new ActionQueue();
    queue.setOwner(owner as any);
    const attack = { type: ActionType.ActionPhysicalAttacks, groupId: 1, update: () => ActionStatus.COMPLETE, dispose: jest.fn() } as any;
    queue.add(attack);
    queue.process(0);
    expect(owner.releaseFacingLock).not.toHaveBeenCalled();
    queue.add(new ActionMoveToPoint());
    expect(owner.releaseFacingLock).toHaveBeenCalledTimes(1);
    queue.length = 0;
    queue.add(Object.assign(new ActionWait(), { update: () => ActionStatus.COMPLETE }));
    queue.process(0);
    expect(owner.releaseFacingLock).toHaveBeenCalledTimes(2);
  });
});

it('a companion outside every room is put back near where it follows', () => {
  G.Mode = EngineMode.INGAME;
  const leader = creature({ position: new Vector3(3, 0, 0) });
  const lost = creature({ id: 2, area: {}, position: new Vector3(99, 0, 0) });
  PartyManager.party = [leader, lost];
  jest.spyOn(walkLineClear, 'getRoomAtPoint').mockReturnValue(undefined);
  const move = jest.spyOn(safeStanding, 'moveToSafeSpotNear').mockReturnValue(true);
  PartyManager.RecoverStrayCompanions(0.3);
  expect(move).not.toHaveBeenCalled();
  PartyManager.RecoverStrayCompanions(0.3);
  expect(move).toHaveBeenCalledWith(lost, leader.position, 5);
});

it('a companion on the floor is not looked for in every room, frame after frame', () => {
  G.Mode = EngineMode.INGAME;
  const leader = creature();
  const area = { findWalkFaceAt: (at: Vector3) => at.x < 10 ? {} : undefined };
  const companion = creature({ id: 2, area, position: new Vector3(3, 0, 0) });
  PartyManager.party = [leader, companion];
  const search = jest.spyOn(walkLineClear, 'getRoomAtPoint').mockReturnValue(undefined);
  const move = jest.spyOn(safeStanding, 'moveToSafeSpotNear').mockReturnValue(true);
  for(let i = 0; i < 60; i++) PartyManager.RecoverStrayCompanions(0.3);
  expect(search).not.toHaveBeenCalled();
  expect(move).not.toHaveBeenCalled();
  companion.position.x = 99;
  PartyManager.RecoverStrayCompanions(0.3);
  PartyManager.RecoverStrayCompanions(0.3);
  expect(move).toHaveBeenCalledTimes(1);
});
