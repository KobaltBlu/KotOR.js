/**
 * Equip_ItemList slot count: K1 saves 18 slots, TSL 20 (second weapon set).
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { PartyManager: { ControlledNPC: -1 } },
}));
jest.mock('@engine/module/serialization/ItemSerializer', () => {
  const { GFFStruct } = jest.requireActual('@core/resource/GFFStruct') as any;
  return { itemSerializer: { serialize: () => new GFFStruct(0) } };
});

import { Euler, Vector3 } from "@math";
import { GFFStruct } from '@core/resource/GFFStruct';
import { creatureSerializer } from '@engine/module/serialization/CreatureSerializer';
import { createDefaultPartyFollowInfoDto } from '@engine/module/serialization/PartyFollowInfoSerializer';
import { createEmptyLevelStatRecord } from '@engine/rules/level-up';

const RIGHTHAND = 0x10;
const RIGHTHAND2 = 0x40000;
const LEFTHAND2 = 0x80000;

function serializeWith(gameKey: 'k1' | 'k2'){
  const follow = createDefaultPartyFollowInfoDto();
  const level = createEmptyLevelStatRecord();
  const equipped = new Map<number, any>([
    [RIGHTHAND, { id: 0x300 }],
    [RIGHTHAND2, { id: 0x301 }],
    [LEFTHAND2, { id: 0x302 }],
  ]);
    const skills = Array.from({ length: 8 }, () => ({
      save: () => new GFFStruct(0),
    }));
    const values: Record<string, any> = {
      id: 1,
      position: new Vector3(),
      rotation: new Euler(),
      animationState: { index: 10000 },
      classes: [],
      feats: [],
      skills,
      inventory: [],
      effects: [],
      specialAbilities: [],
      perceptionList: [],
      scripts: {},
      scriptResRefs: {},
      scriptVarTable: { writeToListField: (): void => undefined },
      combatInformation: { toStruct: (type: number) => new GFFStruct(type) },
      combatRound: { roundStarted: false },
      listeningPatterns: [],
      partyFollowInfo: follow,
      levelStats: [level],
      isPM: true,
      isPC: 1,
      playerCreated: true,
      GetItemInSlot: (slot: number) => equipped.get(slot),
    };
    const source = new Proxy(values, {
      get(target, property: string | symbol) {
        if (property in target) return target[property as string];
        if (typeof property === 'symbol') return undefined;
        if (/^(get|is|has|sync)/.test(property)) return () => 0;
        return 0;
      },
    });
  const gff = creatureSerializer.serialize(source as any, { gameKey });
  return gff.RootNode.getFieldByLabel('Equip_ItemList').getChildStructs()
    .map((s: GFFStruct) => s.getType());
}

describe('CreatureSerializer Equip_ItemList slots', () => {
  it('TSL saves the second weapon set', () => {
    expect(serializeWith('k2')).toEqual([RIGHTHAND, RIGHTHAND2, LEFTHAND2]);
  });

  it('K1 saves the first 18 slots only', () => {
    expect(serializeWith('k1')).toEqual([RIGHTHAND]);
  });
});
