/**
 * ActionAttack on doors and placeables, talents on objects and places,
 * GetHasSpell, GetGold and TSL's GetObjectPersonalSpace.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { CreatureCombatService } from '@engine/module/creature/CreatureCombatService';
import { GameObjectInventoryService } from '@engine/module/game-object/GameObjectInventoryService';
import { TalentSpell } from '@engine/talents/TalentSpell';
import { TalentSkill } from '@engine/talents/TalentSkill';
import { TalentFeat } from '@engine/talents/TalentFeat';
import { GameObjectType } from '@core/enums/module/GameObjectType';

const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;

const object = (type: number, extra: any = {}): any => ({ objectType: GameObjectType.GameObject | type, ...extra });

it.each([37, 309, 310, 377, 418])('command %i is shared by both games', (id) => {
  expect(K2[id].action).toBe(K1[id].action);
});

describe('ActionAttack', () => {
  it.each([GameObjectType.Creature, GameObjectType.Door, GameObjectType.Placeable])('orders the attack on type %i', (type) => {
    const caller = object(GameObjectType.Creature, { attackCreature: jest.fn() });
    const target = object(type);
    K1[37].action.call({ caller }, [target, 0]);
    expect(caller.attackCreature).toHaveBeenCalledWith(target);
  });

  it('does nothing without a target', () => {
    const caller = object(GameObjectType.Creature, { attackCreature: jest.fn() });
    K1[37].action.call({ caller }, [undefined, 0]);
    expect(caller.attackCreature).not.toHaveBeenCalled();
  });
});

describe('ActionUseTalentOnObject', () => {
  it('only accepts a creature', () => {
    const caller = object(GameObjectType.Creature, { useTalent: jest.fn() });
    const talent = new TalentSpell(1);
    K1[309].action.call({ caller }, [talent, object(GameObjectType.Door)]);
    expect(caller.useTalent).not.toHaveBeenCalled();
    const target = object(GameObjectType.Creature);
    K1[309].action.call({ caller }, [talent, target]);
    expect(caller.useTalent).toHaveBeenCalledWith(talent, target);
  });

  it('uses the item the talent names before looking for another', () => {
    const chosen = { properties: [] as any[], scheduleItemCastSpell: jest.fn() };
    const host: any = { equipment: {}, inventory: [] };
    const talent = new TalentSpell(83);
    talent.setItem(chosen as any);
    talent.setItemPropertyIndex(2);
    const target: any = {};
    new CreatureCombatService(host).useTalent(talent, target);
    expect(chosen.scheduleItemCastSpell).toHaveBeenCalledWith(host, target, 83, { activePropertyIndex: 2 });
  });

  it('uses any skill, not just Security', () => {
    const host: any = {};
    const target: any = {};
    const talent = new TalentSkill(7);
    const use = jest.spyOn(talent, 'useTalentOnObject').mockImplementation(() => undefined);
    new CreatureCombatService(host).useTalent(talent, target);
    expect(use).toHaveBeenCalledWith(target, host);
  });
});

it('a feat or skill used at a location does nothing', () => {
  const caller = object(GameObjectType.Creature, { useTalent: jest.fn(), actionQueue: { add: jest.fn() } });
  for(const talent of [new TalentFeat(8), new TalentSkill(2)]){
    K1[310].action.call({ caller }, [talent, { position: { x: 1, y: 2, z: 0 } }]);
  }
  expect(caller.actionQueue.add).not.toHaveBeenCalled();
  expect(caller.useTalent).not.toHaveBeenCalled();
});

describe('GetHasSpell', () => {
  function makeCaster(force: number): any {
    const spell = Object.assign(new TalentSpell(8), { forcepoints: 20 });
    const host = object(GameObjectType.Creature, {
      classes: [{ getSpells: () => [spell] }], equipment: {}, effects: [],
      getFP: () => force, isPartyMember: () => false, isPC: false, getHasFeat: () => false,
    });
    const stats = new CreatureStatsService(host);
    host.getSpell = (id: number) => stats.getSpell(id);
    host.getHasSpell = (id: number) => stats.getHasSpell(id);
    host.canCastKnownSpell = (id: number) => stats.canCastKnownSpell(id);
    host.getAdjustedForcePointCost = (s: any) => stats.getAdjustedForcePointCost(s);
    return host;
  }

  it('needs the Force points for the power', () => {
    expect(K1[377].action.call({}, [8, makeCaster(20)])).toBe(1);
    expect(K1[377].action.call({}, [8, makeCaster(19)])).toBe(0);
    expect(K1[377].action.call({}, [9, makeCaster(99)])).toBe(0);
  });

  it('TSL GetSpellAcquired asks only whether the power is known', () => {
    expect(K2[784].action.call({}, [8, makeCaster(0)])).toBe(1);
  });
});

describe('GetGold', () => {
  const gold = (host: any) => {
    const service = new GameObjectInventoryService(host, { getGold: () => 500 } as any);
    host.getGold = () => service.getGold();
    return K1[418].action.call({}, [host]);
  };
  it('gives the party purse, a creature\'s own credits, or nothing', () => {
    expect(gold(object(GameObjectType.Creature, { isPartyMember: () => true, gold: 3 }))).toBe(500);
    expect(gold(object(GameObjectType.Creature, { isPartyMember: () => false, gold: 75 }))).toBe(75);
    expect(gold(object(GameObjectType.Placeable, { isPartyMember: () => false }))).toBe(0);
    expect(K1[418].action.call({}, [undefined])).toBe(0);
  });
});

it('GetObjectPersonalSpace is the spacing between creatures, 0 for anything else', () => {
  const stats = new CreatureStatsService({ creatureAppearance: { perspace: 0.35, creperspace: 0.4 } } as any);
  const creature = object(GameObjectType.Creature, {
    getPersonalSpace: () => 0.35,
    getCreaturePersonalSpace: () => stats.getCreaturePersonalSpace(),
  });
  expect(K2[832].action.call({}, [creature])).toBe(0.4);
  expect(K2[832].action.call({}, [object(GameObjectType.Door)])).toBe(0);
});
