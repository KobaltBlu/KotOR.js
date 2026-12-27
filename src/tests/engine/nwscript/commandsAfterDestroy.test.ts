/**
 * A delayed command outlives the object it was given to. In both games orders
 * to somebody who has been removed are dropped, and the rest still happens.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as Module from '@engine/module';
import { ActionFactory } from '@engine/actions/ActionFactory';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { PartyManager } from '@engine/managers/PartyManager';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { GameState } from '@engine/runtime/GameState';

const CLEAR_ALL_ACTIONS = 9, MOVE_TO_OBJECT = 22, CANCEL_COMBAT = 54, WAIT = 202, START_CONVERSATION = 204;

describe.each([
  ['KotOR', GameEngineType.KOTOR, NWScriptDefK1],
  ['TSL', GameEngineType.TSL, NWScriptDefK2],
])('%s', (_name, game, def) => {
  let leader: any;
  const run = (caller: any, id: number, ...args: any[]) => (def.Actions as any)[id].action.call({ caller }, args);

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    leader = new (Module as any).Creature();
    leader.getHP = () => 10;
    leader.isDead = () => false;
    PartyManager.party = [leader];
    Object.assign(GameState as any, {
      GameKey: game, Mode: EngineMode.INGAME, PartyManager, GameObjectManager, ActionFactory, module: undefined,
      CursorManager: { notifyObjectDestroyed: () => {} },
      FactionManager: { RemoveCreatureFromFaction: () => {}, AddCreatureToFaction: () => {} },
      CutsceneManager: { active: false, onObjectDestroyed: () => {}, releaseWorldFadeHold: () => {} },
    });
  });

  it.each(['Creature', 'Placeable'])('orders to a removed %s do not stop the script', (kind) => {
    const gone = new (Module as any)[kind]();
    gone.destroy();
    expect(() => run(gone, CLEAR_ALL_ACTIONS)).not.toThrow();
    expect(() => run(gone, WAIT, 1)).not.toThrow();
    expect(() => run(gone, MOVE_TO_OBJECT, leader, 0, 1)).not.toThrow();
    expect(() => run(gone, START_CONVERSATION, leader, '', 0, 0, 0, '', '', '', '', '', '', 0, -1, -1, 0)).not.toThrow();
    expect(() => run(leader, CANCEL_COMBAT, gone)).not.toThrow();
  });
});
