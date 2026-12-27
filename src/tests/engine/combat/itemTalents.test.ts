/**
 * A creature that picks a power one of its items gives really uses the item,
 * on someone or on a spot, and uses it up.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { Vector3 } from '@math';
import { GameState } from '@engine/runtime/GameState';
import { Item } from '@engine/module/Item';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { ActionType } from '@core/enums/actions/ActionType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { CreatureCombatService } from '@engine/module/creature/CreatureCombatService';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { TalentSkill } from '@engine/talents/TalentSkill';
import { TalentSpell } from '@engine/talents/TalentSpell';
import { ActionCombat } from '@engine/actions/ActionCombat';
import { ActionItemCastSpell } from '@engine/actions/ActionItemCastSpell';

const G = GameState as any;
const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;
const FRAG = 87;
const GRENADES = 0x1111;

const kept: Record<string, any> = {};
const FIELDS = ['PartyManager', 'InventoryManager', 'SWRuleSet', 'ActionFactory', 'GameKey', 'GameObjectManager', 'TalentSpell'];

function grenade(stack = 2): any {
  const item = Object.create(Item.prototype);
  return Object.assign(item, {
    id: 900, objectType: GameObjectType.GameObject | GameObjectType.Item, charges: 0, upgrades: 0,
    baseItem: { equipableSlots: 0, itemType: 0 }, getIcon: () => 'grenade',
    getStackSize: () => stack, setStackSize: (n: number) => { stack = n; },
    properties: [{ propertyName: ModuleItemProperty.CastSpell, subType: FRAG, useable: 1, upgradeType: 255, costValue: 1, isUseable: () => true, is: (n: number) => n === ModuleItemProperty.CastSpell }],
  });
}

function fighter(x: number, inventory: any[], extra: any = {}): any {
  const creature: any = {
    id: 100 + x, objectType: GameObjectType.GameObject | GameObjectType.Creature,
    position: new Vector3(x, 0, 0), area: { id: 1 }, equipment: {}, inventory, feats: [], skills: [],
    classes: [{ id: 0, getSpells: (): any[] => [] }], perceptionList: [], combatData: {}, commandable: true,
    isDead: () => false, isPartyMember: () => false, getInventory: () => inventory, getHasFeat: () => false,
    getCommadable: () => creature.commandable, clearAllActions: jest.fn(), hasEffect: () => false,
    getForceSpellClassIndex: () => 0, getSpellClassIndex: () => 0,
    combatRound: { scheduled: [] as any[], getActionPending: () => false, addAction: (a: any) => { creature.combatRound.scheduled.push(a); } },
    ...extra,
  };
  creature.actionQueue = Object.assign([] as any[], {
    add: (a: any) => { creature.actionQueue.push(a); },
    actionTypeExists: (type: number) => creature.actionQueue.some((a: any) => a.type === type),
  });
  creature.useTalent = (talent: any, target: any) => new CreatureCombatService(creature).useTalent(talent, target);
  creature.pick = () => {
    const talent = new CreatureStatsService(creature).getRandomTalent(GRENADES);
    return talent;
  };
  return creature;
}

beforeEach(() => {
  for(const field of FIELDS) kept[field] = G[field];
  G.GameKey = GameEngineType.KOTOR;
  G.PartyManager = { party: [], getCurrentPlayer: (): any => undefined };
  G.SWRuleSet = { spells: { [FRAG]: Object.assign(new TalentSpell(FRAG, false), { category: GRENADES, forcehostile: 1, hostilesetting: 1 }) } };
  G.ActionFactory = { ActionCombat, ActionItemCastSpell };
  G.TalentSpell = TalentSpell;
});
afterEach(() => {
  for(const field of FIELDS) G[field] = kept[field];
});

describe('a power picked from an item', () => {
  it('names the item, and is thrown at the target', () => {
    const item = grenade();
    const target = fighter(8, []);
    const thrower = fighter(0, [item], { perceptionList: [{ object: target, objectId: target.id, data: 3 }] });
    const talent = thrower.pick();
    expect(talent).toMatchObject({ id: FRAG, itemPropertyIndex: 0 });
    expect(talent.item).toBe(item);

    K1[309].action.call({ caller: thrower }, [talent, target]);
    expect(thrower.combatRound.scheduled).toHaveLength(1);
    expect(thrower.combatRound.scheduled[0]).toMatchObject({ actionType: CombatActionType.ITEM_CAST_SPELL, item, target });
    expect(thrower.actionQueue.map((a: any) => a.type)).toEqual([ActionType.ActionCombat]);
  });

  it('is thrown at a spot after dropping all other orders, in both games', () => {
    expect(K2[310].action).toBe(K1[310].action);
    const item = grenade();
    const thrower = fighter(0, [item]);
    K1[310].action.call({ caller: thrower }, [thrower.pick(), { position: new Vector3(6, 7, 0) }]);
    expect(thrower.clearAllActions).toHaveBeenCalledWith(true);
    const [order] = thrower.combatRound.scheduled;
    expect(order).toMatchObject({ actionType: CombatActionType.ITEM_CAST_SPELL, item, targetPosition: { x: 6, y: 7, z: 0 } });
    expect(order.target).toBeUndefined();
    expect(thrower.actionQueue.map((a: any) => a.type)).toEqual([ActionType.ActionCombat]);
  });

  it('comes from the item even when the talent was made by a script', () => {
    const item = grenade();
    const thrower = fighter(0, [item]);
    K1[310].action.call({ caller: thrower }, [new TalentSpell(FRAG), { position: new Vector3(6, 7, 0) }]);
    expect(thrower.combatRound.scheduled[0].item).toBe(item);
  });

  it('is not used by someone who takes no orders', () => {
    const thrower = fighter(0, [grenade()], { commandable: false });
    const talent = thrower.pick();
    K1[310].action.call({ caller: thrower }, [talent, { position: new Vector3(6, 7, 0) }]);
    K1[309].action.call({ caller: thrower }, [talent, thrower]);
    expect(thrower.combatRound.scheduled).toEqual([]);
    expect(thrower.clearAllActions).not.toHaveBeenCalled();
  });

  it('goes to the spot once the round reaches it, and uses one up', () => {
    const item = grenade(2);
    const thrower = fighter(0, [item]);
    K1[310].action.call({ caller: thrower }, [thrower.pick(), { position: new Vector3(6, 7, 0) }]);
    const front: any[] = [];
    const action = new ActionCombat();
    (action as any).owner = Object.assign(thrower, {
      actionQueue: { unshift: (a: any) => front.push(a) }, setActivity: jest.fn(), effects: [],
      setCombatState: jest.fn(), activityManager: jest.fn(), broadcastCombatStateToParty: jest.fn(), setExcitedState: jest.fn(),
      removeCombatInvisibilityEffects: jest.fn(), setAnimationState: jest.fn(), setFacing: jest.fn(), getDeadTemp: () => false, getAppearance: () => ({}),
      combatRound: {
        roundPaused: false, roundStarted: true, actionsBegun: 0, scheduledActionList: thrower.combatRound.scheduled,
        beginCombatRound: jest.fn(), startCombatRound: jest.fn(), setSpellCastRound: jest.fn(), pauseRound: jest.fn(),
        decrementRoundLength: jest.fn(), removeSpellAction: jest.fn(),
      },
    });
    action.update(0.1);
    expect(front).toHaveLength(1);
    expect(front[0].type).toBe(ActionType.ActionItemCastSpell);
    expect([2, 3, 5].map((i) => front[0].getParameter(i))).toEqual([6, 7, FRAG]);

    const cast = front[0];
    cast.owner = thrower;
    G.GameObjectManager = { GetObjectById: (id: number) => id === item.id ? item : undefined };
    G.SWRuleSet.spells[FRAG].range = 'L';
    const thrown = jest.spyOn(cast, 'startSpellInstance').mockImplementation(() => undefined);
    for(let i = 0; i < 100 && !thrown.mock.calls.length; i++) cast.update(0.1);
    expect(thrown).toHaveBeenCalledTimes(1);
    expect(thrown).toHaveBeenCalledWith(undefined, item);
    expect(item.getStackSize()).toBe(1);
  });
});

it('a companion shares the party\'s bag, everyone else has their own', () => {
  const shared = grenade();
  const companion = fighter(0, [shared], { isPartyMember: () => true });
  expect(companion.pick()?.item).toBe(shared);
  expect(fighter(1, []).pick()).toBeUndefined();
});

it('Awareness used as a talent turns searching on and off, in TSL only', () => {
  const creature = fighter(0, [], { detectMode: false, getCanUseSkill: () => true, setActivity: jest.fn() });
  new TalentSkill(3).useTalentOnObject(creature, creature);
  expect(creature.setActivity).not.toHaveBeenCalled();
  G.GameKey = GameEngineType.TSL;
  new TalentSkill(3).useTalentOnObject(creature, creature);
  expect(creature.setActivity).toHaveBeenLastCalledWith(2, true);
  creature.detectMode = true;
  new TalentSkill(3).useTalentOnObject(creature, creature);
  expect(creature.setActivity).toHaveBeenLastCalledWith(2, false);
});
