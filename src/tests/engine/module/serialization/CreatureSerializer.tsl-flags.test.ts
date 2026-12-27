/**
 * TSL saves keep holograms, unseen creatures and ones that walk through others.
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
import { createEmptyLevelStatRecord } from '@engine/rules/levelUp';

function save(gameKey: 'k1' | 'k2', flags: Record<string, unknown>){
  const follow = createDefaultPartyFollowInfoDto();
  const level = createEmptyLevelStatRecord();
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
      GetItemInSlot: (): undefined => undefined,
      ...flags,
    };
    const source = new Proxy(values, {
      get(target, property: string | symbol) {
        if (property in target) return target[property as string];
        if (typeof property === 'symbol') return undefined;
        if (/^(get|is|has|sync)/.test(property)) return () => 0;
        return 0;
      },
    });
  return creatureSerializer.serialize(source as any, { gameKey });
}

function load(gff: any){
  const target: any = {
    scriptResRefs: {}, position: new Vector3(), rotation: new Euler(), listeningPatterns: [], levelStats: [], skills: [], perceptionList: [],
    scriptVarTable: { loadFromListField: (): void => undefined },
    combatInformation: { fromStruct: () => false }, combatRound: { fromStruct: () => false },
    setLocalBoolean: (): void => undefined, setLocalNumber: (): void => undefined,
    setListening: (): void => undefined, setCommadable: (): void => undefined,
    enableRendering: true, ignoresCreatures: false, isHologram: false,
  };
  creatureSerializer.deserialize(target, gff);
  return { portraitId: target.portraitId, portraitResRef: target.portraitResRef, isHologram: target.isHologram, enableRendering: target.enableRendering, ignoresCreatures: target.ignoresCreatures };
}

describe('CreatureSerializer TSL creature flags', () => {
  it.each([
    { isHologram: true, enableRendering: false, ignoresCreatures: true },
    { isHologram: false, enableRendering: true, ignoresCreatures: false },
  ])('come back from a save: %j', (flags) => {
    expect(load(save('k2', flags))).toMatchObject(flags);
  });

  it('are left out of a K1 save', () => {
    const { RootNode } = save('k1', { isHologram: true, enableRendering: false, ignoresCreatures: true });
    expect(['Hologram', 'WillNotRender', 'IgnoreCrePath'].filter((label) => RootNode.hasField(label))).toEqual([]);
  });
});

describe('CreatureSerializer portrait', () => {
  it('keeps a portrait the creature names itself', () => {
    const saved = save('k1', { portraitId: 0xFFFF, portraitResRef: 'po_mark1_' });
    expect(saved.RootNode.hasField('PortraitId')).toBe(false);
    expect(load(saved)).toMatchObject({ portraitId: 0xFFFF, portraitResRef: 'po_mark1_' });
  });

  it('saves the portrait id otherwise', () => {
    const saved = save('k1', { portraitId: 12, portraitResRef: '' });
    expect(saved.RootNode.hasField('Portrait')).toBe(false);
    expect(load(saved).portraitId).toBe(12);
  });
});
