/**
 * A save made in the middle of a combat round restores the round but does not
 * put the creature back into combat.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameKey: 0,
    GameObjectManager: {
      GetClientObjectById: (): undefined => undefined,
      GetObjectById: (): undefined => undefined,
    },
    PartyManager: { ControlledNPC: -1, getCurrentPlayer: (): undefined => undefined },
    TwoDAManager: { datatables: new Map() },
    FeedbackMessageManager: { AddMessage: jest.fn() },
    TLKManager: { GetStringById: () => ({ Value: '' }) },
    AutoPauseManager: { SignalAutoPauseEvent: jest.fn() },
  },
}));

jest.mock('@engine/odyssey', () => ({
  OdysseyModelAnimation: {
    GetAnimation2DA: (): undefined => undefined,
  },
}));

import { Euler, Vector3 } from '@math';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { CombatRound } from '@engine/combat/CombatRound';
import { CombatRoundSerializer } from '@engine/module/serialization/CombatRoundSerializer';
import { creatureSerializer } from '@engine/module/serialization/CreatureSerializer';

function makeTarget(): any {
  const target: any = {
    id: 0x4001,
    initialized: false,
    scriptResRefs: {},
    position: new Vector3(),
    rotation: new Euler(),
    listeningPatterns: [],
    levelStats: [],
    skills: [],
    perceptionList: [],
    combatData: { combatState: false },
    scriptVarTable: { loadFromListField: (): void => undefined },
    combatInformation: { fromStruct: () => false, arcaneSpellFail: 0 },
    setListening(value: number) { this.isListening = value; },
    setCommadable(value: number) { this.commandable = value; },
    setLocalBoolean: (): void => undefined,
    setLocalNumber: (): void => undefined,
    setCombatState: jest.fn(),
    setExcitedState: jest.fn(),
  };
  target.combatRound = new CombatRound(target);
  return target;
}

describe('loading a creature saved mid-round', () => {
  it('restores the round without entering combat', () => {
    const saved = new CombatRound({ id: 0x4001 } as any);
    saved.roundStarted = true;
    saved.timer = 553;
    saved.roundLength = 1500;

    const gff = new GFFObject();
    gff.RootNode.addField(new GFFField(GFFDataType.STRUCT, 'CombatRoundData'))
      .addChildStruct(CombatRoundSerializer.serialize(saved));

    const target = makeTarget();
    creatureSerializer.deserialize(target, gff);

    expect(target.combatRound.roundStarted).toBe(true);
    expect(target.combatRound.timer).toBe(553);
    expect(target.combatData.combatState).toBe(false);
    expect(target.setCombatState).not.toHaveBeenCalled();
    expect(target.setExcitedState).not.toHaveBeenCalled();
    expect(Object.keys(target).some((key) => /combat/i.test(key) && key.startsWith('_pending'))).toBe(false);
  });
});
