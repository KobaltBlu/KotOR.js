/**
 * The saving throw bonuses a creature file carries, and the totals written beside them.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { PartyManager: { ControlledNPC: -1 } },
}));

import { Euler, Vector3 } from '@math';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { creatureSerializer } from '@engine/module/serialization/CreatureSerializer';

type Three = [number, number, number];

function load(bonuses?: Three, totals?: Three): Three {
  const gff = new GFFObject();
  const add = (type: GFFDataType, labels: string[], values?: Three) => values?.forEach((value, i) => {
    gff.RootNode.addField(new GFFField(type, labels[i])).setValue(value);
  });
  add(GFFDataType.SHORT, ['fortbonus', 'refbonus', 'willbonus'], bonuses);
  add(GFFDataType.CHAR, ['FortSaveThrow', 'RefSaveThrow', 'WillSaveThrow'], totals);
  const target: any = {
    fortbonus: 0, refbonus: 0, willbonus: 0,
    scriptResRefs: {}, position: new Vector3(), rotation: new Euler(), listeningPatterns: [], levelStats: [], skills: [], perceptionList: [],
    scriptVarTable: { loadFromListField: (): void => undefined },
    combatInformation: { fromStruct: () => false, arcaneSpellFail: 0 },
    combatRound: { fromStruct: () => false },
    setListening: (): void => undefined, setCommadable: (): void => undefined,
    setLocalBoolean: (): void => undefined, setLocalNumber: (): void => undefined,
  };
  creatureSerializer.deserialize(target, gff, {} as any);
  return [target.fortbonus, target.refbonus, target.willbonus];
}

describe('saving throw bonuses in creature files', () => {
  it('reads a blueprint\'s own bonuses, which can be negative', () => {
    expect(load([4, 4, 4])).toEqual([4, 4, 4]);
    expect(load([-2, 0, 3])).toEqual([-2, 0, 3]);
  });

  it('never takes the saved totals for bonuses', () => {
    expect(load([0, 0, 0], [9, 6, 12])).toEqual([0, 0, 0]);
    expect(load([4, 0, 0], [13, 6, 12])).toEqual([4, 0, 0]);
  });

  it('drops the level 1 class saves that older saves of ours kept as bonuses', () => {
    expect(load([2, 0, 0], [0, 0, 0])).toEqual([0, 0, 0]);
  });
});
