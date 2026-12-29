/**
 * Commands given somebody who isn't there (never placed, already destroyed) or
 * something that is no creature do nothing in both games, and the rest of the
 * script goes on.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as Module from '@engine/module';
import { ActionFactory } from '@engine/actions/ActionFactory';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { PartyManager } from '@engine/managers/PartyManager';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { GameState } from '@engine/runtime/GameState';

const START_CONVERSATION = 204, GET_GOOD_EVIL = 125, LAST_ATTACK_RESULT = 725, SET_GOOD_EVIL = 750;

describe.each([
  ['KotOR', GameEngineType.KOTOR, NWScriptDefK1],
  ['TSL', GameEngineType.TSL, NWScriptDefK2],
])('%s', (_name, game, def) => {
  let speaker: any, chest: any;
  const release = jest.fn();
  const run = (id: number, ...args: any[]) => (def.Actions as any)[id].action.call({ caller: speaker }, args);

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    release.mockClear();
    speaker = new (Module as any).Creature();
    speaker.getHP = () => 10;
    speaker.isDead = () => false;
    chest = new (Module as any).Placeable();
    PartyManager.party = [speaker];
    Object.assign(GameState as any, {
      GameKey: game, Mode: EngineMode.INGAME, PartyManager, GameObjectManager, ActionFactory,
      CutsceneManager: { active: false, releaseWorldFadeHold: release },
    });
  });

  it('starts no conversation with somebody who is not there', () => {
    expect(() => run(START_CONVERSATION, undefined, 'talk', 0, 0, 0, '', '', '', '', '', '', 0, -1, -1, 0)).not.toThrow();
    expect(speaker.actionQueue).toHaveLength(1);
    expect(speaker.actionQueue[0].update(0)).toBe(ActionStatus.FAILED);
    // The dark held for the conversation doesn't stay.
    expect(release).toHaveBeenCalled();
  });

  it('has no attack result for somebody who is not there', () => {
    expect(run(LAST_ATTACK_RESULT, undefined)).toBe(0);
  });

  it('gives things no alignment', () => {
    expect(run(GET_GOOD_EVIL, chest)).toBe(-1);
    expect(() => run(SET_GOOD_EVIL, chest, 50)).not.toThrow();
  });
});
