/**
 * How a store arranges its stock, what an item is when its template leaves
 * things out, keys, lock orders, effect order and what a saved order keeps.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { SkillType } from '@core/enums/nwscript/SkillType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { CExoLocString } from '@core/resource/CExoLocString';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { ActionDialogObject } from '@engine/actions/ActionDialogObject';
import { ActionLockObject } from '@engine/actions/ActionLockObject';
import { ActionUnlockObject } from '@engine/actions/ActionUnlockObject';
import { EffectVisualEffect } from '@engine/effects/EffectVisualEffect';
import { GameEffect } from '@engine/effects/GameEffect';
import { Creature } from '@engine/module/creature/Creature';
import { Door } from '@engine/module/door/Door';
import { Item } from '@engine/module/Item';
import { Placeable } from '@engine/module/Placeable';
import { Store } from '@engine/module/Store';
import { itemSerializer } from '@engine/module/serialization/ItemSerializer';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { GameState } from '@engine/runtime/GameState';
import { TalentSkill } from '@engine/talents/TalentSkill';

const state = GameState as any;
const KEYS = ['GameKey', 'TwoDAManager', 'SWRuleSet', 'PartyManager', 'InventoryManager', 'FeedbackMessageManager', 'ActionFactory', 'CameraShakeManager'];
let before: any;
let feedback: jest.Mock;

beforeEach(() => {
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
  jest.spyOn(console, 'log').mockImplementation(() => {});
  feedback = jest.fn();
  Object.assign(state, {
    GameKey: GameEngineType.KOTOR,
    TwoDAManager: { datatables: new Map() },
    SWRuleSet: { itemPropsDef: [], costTables: [], weaponSounds: [], baseItems: [] },
    PartyManager: { party: [], getCurrentPlayer: (): undefined => undefined },
    InventoryManager: { inventory: [] },
    FeedbackMessageManager: { SendFeedbackMessage: feedback },
    ActionFactory: { ActionUnlockObject, ActionLockObject },
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  Object.assign(state, before);
});

const template = (...fields: [number, string, any][]): GFFObject => {
  const gff = new GFFObject();
  for(const [type, label, value] of fields) gff.RootNode.addField(new GFFField(type, label)).setValue(value);
  return gff;
};
const item = (tag: string, cost: number, over: any = {}): Item => {
  const it = new Item(template([GFFDataType.INT, 'BaseItem', 1]));
  return Object.assign(it, { tag, addCost: cost, loaded: true, stackSize: 1 }, over);
};
const costs = (store: Store) => store.inventory.map((it) => it.getGoldPieceValue());

describe('store stock', () => {
  it('opens with the dearest first, equal prices as listed', () => {
    const utm = new GFFObject();
    const list = utm.RootNode.addField(new GFFField(GFFDataType.LIST, 'ItemList'));
    for(const [tag, cost] of [['a', 20], ['b', 100], ['c', 20], ['d', 50]] as const){
      list.addChildStruct(template([GFFDataType.INT, 'BaseItem', 1], [GFFDataType.CEXOSTRING, 'Tag', tag], [GFFDataType.INT, 'AddCost', cost]).RootNode);
    }
    const store = new Store(utm);
    store.initProperties();
    expect(store.inventory.map((it) => it.getTag())).toEqual(['b', 'd', 'a', 'c']);
    expect(store.inventory.every((it) => it.possessor === store)).toBe(true);
  });

  it('puts a sold item in front when it is the dearest, else just ahead of the last dearer one', () => {
    const store = new Store();
    store.inventory = [item('a', 100), item('b', 50), item('c', 20)];
    store.addItem(item('d', 30));
    expect(costs(store)).toEqual([100, 30, 50, 20]);
    store.addItem(item('e', 100));
    expect(store.inventory[0].getTag()).toBe('e');
  });

  it('adds a sold item to one the store has, unless that never runs out', () => {
    const store = new Store();
    const medpac = item('medpac', 10), endless = item('mine', 10, { infinite: 1 });
    store.inventory = [medpac, endless];
    expect(store.addItem(item('medpac', 10))).toBe(medpac);
    expect(store.addItem(item('mine', 10))).toBe(endless);
    expect([medpac.getStackSize(), endless.getStackSize(), store.inventory.length]).toEqual([2, 1, 2]);
  });

  it('buys and sells when its template does not say', () => {
    expect(new Store().buySellFlag).toBe(3);
  });
});

describe('an item whose template leaves things out', () => {
  it('has 50 charges, is identified and shares its one description', () => {
    const text = new CExoLocString(-1);
    const it = new Item(template(
      [GFFDataType.INT, 'BaseItem', 1], [GFFDataType.CEXOLOCSTRING, 'Description', text], [GFFDataType.BYTE, 'ModelPart1', 4]
    ));
    expect([it.charges, it.maxCharges, it.identified, it.getModelVariation()]).toEqual([50, 50, 1, 4]);
    expect(it.descIdentified).toBe(it.description);
  });

  it('does not take the 50 charges for its limit before its template is read', () => {
    const it = new Item(template([GFFDataType.RESREF, 'InventoryRes', 'g_i_shield']));
    expect(it.maxCharges).toBeUndefined();
    itemSerializer.deserialize(it, template([GFFDataType.INT, 'BaseItem', 1], [GFFDataType.BYTE, 'Charges', 5]));
    expect([it.charges, it.maxCharges]).toEqual([5, 5]);
  });

  it('is saved as identified', () => {
    const it = item('a', 1, { identified: 0 });
    expect(itemSerializer.serialize(it).getFieldByLabel('Identified').getValue()).toBe(1);
  });
});

it('an upgrade passes on what works by itself, not what has to be used', () => {
  state.SWRuleSet.costTables = [{ name: 'iprp_base1' }];
  const prop = (propertyName: number) => template([GFFDataType.WORD, 'PropertyName', propertyName], [GFFDataType.BYTE, 'CostTable', 0]).RootNode;
  const crystal = new Item(template([GFFDataType.INT, 'BaseItem', 1]));
  const list = crystal.template.RootNode.addField(new GFFField(GFFDataType.LIST, 'PropertiesList'));
  list.addChildStruct(prop(ModuleItemProperty.CastSpell));
  list.addChildStruct(prop(ModuleItemProperty.Damage));
  crystal.initProperties();
  expect(crystal.properties).toHaveLength(2);
  const saber = item('saber', 1);
  saber.addUpgradeProperties(crystal, 2);
  expect(saber.properties.map((p) => [p.propertyName, p.propUpgrade])).toEqual([[ModuleItemProperty.Damage, 3]]);
});

describe.each([['door', () => new Door()], ['container', () => new Placeable()]] as const)('a key in a %s', (_name, make) => {
  const useKey = (hasKey: boolean) => {
    const lock: any = make();
    Object.assign(lock, { locked: true, keyName: 'card', keyRequired: true, openDoor: jest.fn(), failToOpen: jest.fn() });
    lock.unlock = jest.fn();
    const user: any = new Creature();
    user.inventory = hasKey ? [item('card', 1)] : [];
    user.playSoundSet = jest.fn();
    if(lock.attemptUnlockWithKey) lock.attemptUnlockWithKey(user);
    else lock.use(user);
    expect(lock.unlock).not.toHaveBeenCalled();
    expect(user.playSoundSet).not.toHaveBeenCalled();
    return lock.isLocked();
  };

  it('opens the lock without the unlock script or a word', () => { expect(useKey(true)).toBe(false); });
  it('that is missing is not remarked on', () => { expect(useKey(false)).toBe(true); });
});

describe('orders to work a lock', () => {
  const order = (id: number, worker: any, target: any) => (NWScriptDefK1 as any).Actions[id].action.call({ caller: worker }, [target]);
  const thief = (skilled: boolean): any => {
    const worker: any = new Creature();
    worker.getCanUseSkill = (skill: number) => skilled && skill === SkillType.SECURITY;
    state.PartyManager.party = [worker];
    state.PartyManager.getCurrentPlayer = () => worker;
    return worker;
  };

  it('need the Security skill, which only unlocking mentions', () => {
    const worker = thief(false);
    order(484, worker, new Door());
    expect(feedback).not.toHaveBeenCalled();
    order(483, worker, new Door());
    expect(feedback).toHaveBeenCalledTimes(1);
    expect(feedback.mock.calls[0][0]).toBe(0);
    new TalentSkill(SkillType.SECURITY).useTalentOnObject(new Door(), worker);
    expect(feedback).toHaveBeenCalledTimes(2);
    expect(worker.actionQueue).toHaveLength(0);
  });

  it('are taken by the skilled, and by doors themselves', () => {
    const worker = thief(true), door = new Door();
    for(const who of [worker, door]){
      order(483, who, door);
      order(484, who, door);
      expect(who.actionQueue).toHaveLength(2);
    }
  });
});

describe('effects', () => {
  const effect = (type: number, over: any = {}): any => Object.assign(new GameEffect(), {
    type, applied: true, onApply: jest.fn(), loadModel: jest.fn(), update: jest.fn(), ...over,
  });

  it('are kept in order of type, the newest last among its own kind', () => {
    const box = new Placeable();
    const list = [30, 10, 30, 20].map((type) => effect(type));
    for(const one of list) box.addEffect(one, GameEffectDurationType.PERMANENT);
    expect(box.effects).toEqual([list[1], list[3], list[0], list[2]]);
  });

  it('run once a tick even when one puts another ahead of itself', () => {
    const box = new Placeable();
    const late = effect(10), last = effect(50);
    const adder = effect(30, { update: jest.fn(() => { if(!box.effects.includes(late)) box.addEffect(late); }) });
    box.addEffect(adder);
    box.addEffect(last);
    (box as any).updateEffects(0.1);
    expect([adder, last, late].map((one) => one.update.mock.calls.length)).toEqual([1, 1, 0]);
  });

  it('a visual played as a miss shows nothing on its target and does not stay', () => {
    const box = new Placeable();
    const visual = new EffectVisualEffect();
    visual.setInt(2, 1);
    visual.visualEffect = {};
    visual.initialized = true;
    const impact = jest.spyOn(visual, 'impact').mockImplementation(() => {});
    box.addEffect(visual, GameEffectDurationType.TEMPORARY, 5);
    expect(impact).not.toHaveBeenCalled();
    expect(box.effects.some((one) => one.type === GameEffectType.EffectVisualEffect)).toBe(false);
  });
});

it('a saved order to talk keeps only what both games have room for', () => {
  const action = new ActionDialogObject();
  for(let i = 0; i < 15; i++) action.setParameter(i, ActionParameterType.INT, i);
  const saved = action.toStruct();
  expect(saved.getFieldByLabel('NumParams').getValue()).toBe(6);
  expect(saved.getFieldByLabel('Paramaters').getChildStructs()).toHaveLength(6);
});

it.each([[GameEngineType.KOTOR, 95, 96, false], [GameEngineType.TSL, 159, 160, true]] as const)(
  '%s: local booleans past the last are ignored, and a new object can be raised only in TSL', (key, last, past, raisable) => {
    state.GameKey = key;
    const box = new Placeable();
    box.setLocalBoolean(last, true);
    box.setLocalBoolean(past, true);
    box.setLocalBoolean(-1, true);
    expect([last, past, -1].map((index) => box.getLocalBoolean(index))).toEqual([true, false, false]);
    expect(box.isRaisable).toBe(raisable);
  }
);
