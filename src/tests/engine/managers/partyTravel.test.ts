/**
 * When the party can leave for another module: together in KotOR, nobody down in TSL.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { PartyManager } from '@engine/managers/PartyManager';
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';
import { ModuleDoorOpenState } from '@core/enums/module/ModuleDoorOpenState';
import { Area } from '@engine/module/area/Area';
import { Trigger } from '@engine/module/Trigger';
import { Door } from '@engine/module/door/Door';
import { Creature } from '@engine/module/creature/Creature';
import { MenuPartySelection } from '@engine/games/tsl/menu/MenuPartySelection';
import { Vector3 } from '@math';

function member(x: number, hp = 20): any {
  const creature: any = Object.create(Creature.prototype);
  Object.defineProperty(creature, 'position', { value: new Vector3(x, 0, 0) });
  creature.getHP = () => hp;
  creature.combatData = { combatState: false };
  creature.isHostileCombatEngaged = () => creature.combatData.combatState;
  creature.setActivity = jest.fn();
  creature.setStealthMode = jest.fn();
  return creature;
}

const kept: any = {};
let clock = 1e6;
let refusal: { run: jest.Mock };
let load: jest.SpiedFunction<typeof ModuleLoadCoordinator.LoadModuleWithAreaTransitionFade>;

function party(game: GameEngineType, ...members: any[]){
  GameState.GameKey = game;
  PartyManager.party = members;
  PartyManager.Player = members[0];
}

beforeEach(() => {
  for(const key of ['GameKey', 'Mode', 'module', 'NWScript', 'PartyManager', 'loadingModule']) kept[key] = (GameState as any)[key];
  kept.party = PartyManager.party;
  kept.Player = PartyManager.Player;
  refusal = { run: jest.fn() };
  Object.assign(GameState as any, {
    PartyManager, Mode: EngineMode.INGAME, loadingModule: false, module: { area: {} },
    NWScript: { Load: jest.fn((name: string) => name === 'k_trg_transfail' ? refusal : undefined) },
  });
  clock += 10000;
  jest.spyOn(performance, 'now').mockImplementation(() => clock);
  load = jest.spyOn(ModuleLoadCoordinator, 'LoadModuleWithAreaTransitionFade').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  PartyManager.party = kept.party;
  PartyManager.Player = kept.Player;
  for(const key of ['GameKey', 'Mode', 'module', 'NWScript', 'PartyManager', 'loadingModule']) (GameState as any)[key] = kept[key];
});

function door(): any {
  const it: any = Object.create(Door.prototype);
  it.openState = ModuleDoorOpenState.OPEN1;
  it.alsoOpenState = ModuleDoorOpenState.OPEN1;
  it.getLinkedToModule = () => 'DANM14AA';
  it.getLinkedTo = () => 'From_13';
  return it;
}

function trigger(): any {
  const it: any = Object.create(Trigger.prototype);
  it.type = ModuleTriggerType.TRANSITION;
  it.linkedToModule = 'DANM14AA';
  it.linkedTo = 'From_13';
  it.getTag = () => 'exit';
  return it;
}

describe('leaving for another module', () => {
  it('KotOR: anyone more than 30m away holds the party back, hurt or not', () => {
    party(GameEngineType.KOTOR, member(0), member(30, 0));
    expect(PartyManager.CanPartyTravel()).toBe(true);
    party(GameEngineType.KOTOR, member(0), member(30.1));
    expect(PartyManager.CanPartyTravel()).toBe(false);
  });

  it('TSL: anyone down holds the party back, however near', () => {
    party(GameEngineType.TSL, member(0), member(500));
    expect(PartyManager.CanPartyTravel()).toBe(true);
    party(GameEngineType.TSL, member(0), member(1, 0));
    expect(PartyManager.CanPartyTravel()).toBe(false);
  });

  it.each([
    ['door', (leader: any) => door().transitNPC(leader)],
    ['trigger', (leader: any) => trigger().onEnter(leader)],
  ])('a %s takes a gathered party on', (_what, enter) => {
    const leader = member(0);
    party(GameEngineType.KOTOR, leader, member(2));
    enter(leader);
    expect(load).toHaveBeenCalledWith('danm14aa', 'from_13', expect.anything());
    expect(refusal.run).not.toHaveBeenCalled();
  });

  it.each([
    ['door', (leader: any) => door().transitNPC(leader)],
    ['trigger', (leader: any) => trigger().onEnter(leader)],
  ])('a %s refuses a split party, running the refusal script on the leader', (_what, enter) => {
    const leader = member(0);
    party(GameEngineType.KOTOR, leader, member(40));
    enter(leader);
    expect(load).not.toHaveBeenCalled();
    expect(refusal.run).toHaveBeenCalledWith(leader);
  });

  it('refuses once while the leader keeps pushing, and again later', () => {
    const leader = member(0);
    party(GameEngineType.KOTOR, leader, member(40));
    const doorway = door();
    for(let frame = 0; frame < 5; frame++){ doorway.transitNPC(leader); clock += 16; }
    expect(refusal.run).toHaveBeenCalledTimes(1);
    clock += 2000;
    doorway.transitNPC(leader);
    expect(refusal.run).toHaveBeenCalledTimes(2);
  });
});

describe('TSL party selection', () => {
  function opened(over: object = {}){
    const menu: any = Object.create(MenuPartySelection.prototype);
    Object.assign(menu, { readOnlyWhenUnescapable: true, ignoreUnescapable: false, requireAccept: false }, over);
    menu.updateCanModify();
    return [menu.canModify, menu.denyModifyStrRef];
  }

  it('is read-only while someone is down or fighting, and says which', () => {
    party(GameEngineType.TSL, member(0), member(1));
    expect(opened()[0]).toBe(true);
    PartyManager.party[1].combatData.combatState = true;
    expect(opened()).toEqual([false, 126692]);
    party(GameEngineType.TSL, member(0), member(1, 0));
    expect(opened()).toEqual([false, 126693]);
    (GameState.module as any).area.unescapable = true;
    expect(opened()).toEqual([false, 108426]);
  });

  it('can always be changed when a script opened it', () => {
    party(GameEngineType.TSL, member(0), member(1, 0));
    expect(opened({ requireAccept: true })[0]).toBe(true);
  });
});

describe('restricted mode', () => {
  it('ends stealth for the whole party when it is turned on, and only then', () => {
    const members = [member(0), member(1)];
    party(GameEngineType.KOTOR, ...members);
    const area: any = Object.create(Area.prototype);
    area.setRestrictMode(0);
    expect(members[0].setStealthMode).not.toHaveBeenCalled();
    area.setRestrictMode(1);
    area.setRestrictMode(1);
    for(const each of members){
      expect(each.setStealthMode).toHaveBeenCalledTimes(1);
      expect(each.setStealthMode).toHaveBeenCalledWith(false);
    }
    area.setRestrictMode(0);
    expect(members[0].setStealthMode).toHaveBeenCalledTimes(1);
    expect(area.restrictMode).toBe(0);
  });
});
