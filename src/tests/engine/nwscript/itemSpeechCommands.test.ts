/**
 * Stack sizes, copied heads, tutorial windows, the first add-on package,
 * placeable lights, spoken orders, taking items off, and a failed force power.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { ActionFactory } from '@engine/actions/ActionFactory';
import { GameEffectFactory } from '@engine/effects/GameEffectFactory';
import { Creature } from '@engine/module/creature/Creature';
import { Item } from '@engine/module/Item';
import { Placeable } from '@engine/module/Placeable';
import { FeedbackMessageManager } from '@engine/managers/FeedbackMessageManager';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { InventoryManager } from '@engine/managers/InventoryManager';
import { PartyManager } from '@engine/managers/PartyManager';
import { StatusSummaryManager } from '@engine/managers/StatusSummaryManager';
import { SWCreatureAppearance } from '@engine/rules/SWCreatureAppearance';
import { SWPlaceableAppearance } from '@engine/rules/SWPlaceableAppearance';
import { StatusUpdate } from '@engine/rules/StatusSummary';
import { GameState } from '@engine/runtime/GameState';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionType } from '@core/enums/actions/ActionType';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GFFObject } from '@core/resource/GFFObject';

const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;
const state: any = GameState;
const KEYS = ['ActionFactory', 'GameEffectFactory', 'PartyManager', 'GameObjectManager', 'InventoryManager', 'FeedbackMessageManager', 'StatusSummaryManager', 'TutorialManager', 'TwoDAManager', 'UINotificationManager', 'MenuManager', 'module', 'GameKey'];
let before: any;
let partyBefore: any;
let nextId = 7000;

beforeEach(() => {
  // There is no sound device here, and every object made says so.
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
  partyBefore = [PartyManager.party, PartyManager.Player, InventoryManager.inventory];
  state.ActionFactory = ActionFactory;
  state.GameEffectFactory = GameEffectFactory;
  state.PartyManager = PartyManager;
  state.GameObjectManager = GameObjectManager;
  state.InventoryManager = InventoryManager;
  state.FeedbackMessageManager = FeedbackMessageManager;
  state.StatusSummaryManager = StatusSummaryManager;
  state.UINotificationManager = { EnableUINotificationIconType: jest.fn() };
  state.TwoDAManager = { datatables: new Map() };
  state.GameKey = GameEngineType.KOTOR;
  PartyManager.party = [];
  InventoryManager.inventory = [];
});
afterEach(() => {
  jest.restoreAllMocks();
  for(const key of KEYS) state[key] = before[key];
  [PartyManager.party, PartyManager.Player, InventoryManager.inventory] = partyBefore;
});

const run = (id: number, caller: any, ...args: any[]) => K1[id].action.call({ caller, getSpellId: () => -1 }, args);
const register = <T>(object: T): T => {
  (object as any).id = nextId++;
  GameObjectManager.RegisterObject(object as any);
  return object;
};
const creature = (): any => register(new Creature(new GFFObject()));
const item = (): any => register(new Item(new GFFObject()));

it.each([33, 150, 221, 500, 544, 545, 731, 748])('command %i is shared by both games', (id) => {
  expect((K2[id].action ?? K1[id].action)).toBe(K1[id].action);
});

describe('SetItemStackSize', () => {
  const stack = (size: number, holder?: any): any => {
    const medpacs = item();
    medpacs.baseItem = { stacking: 99 };
    medpacs.getName = () => 'Medpac';
    medpacs.setStackSize(size);
    if(holder){ medpacs.possessor = holder; holder.inventory.push(medpacs); }
    return medpacs;
  };
  let shown: any, listed: any, logged: any, player: any;
  beforeEach(() => {
    shown = jest.spyOn(StatusSummaryManager, 'UpdateStatus').mockImplementation(() => undefined);
    listed = jest.spyOn(StatusSummaryManager, 'AddItemReceived').mockImplementation(() => undefined);
    logged = jest.spyOn(FeedbackMessageManager, 'AddStrRef').mockImplementation(() => undefined);
    player = creature();
    player.isPM = true;
    PartyManager.party = [player];
    PartyManager.Player = player;
  });
  const inParty = (size: number) => {
    const medpacs = stack(size);
    medpacs.possessor = player;
    InventoryManager.inventory.push(medpacs);
    return medpacs;
  };

  it.each([[500, 99], [0, 1], [-5, 1], [40, 40]])('asked for %i it holds %i', (asked, held) => {
    const medpacs = stack(10);
    run(150, undefined, medpacs, asked);
    expect(medpacs.getStackSize()).toBe(held);
  });

  it('tells the player what was gained or lost, and nothing when nothing changed', () => {
    const medpacs = inParty(3);
    run(150, undefined, medpacs, 3);
    expect(shown).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
    run(150, undefined, medpacs, 5);
    expect(shown).toHaveBeenLastCalledWith(StatusUpdate.ITEM_RECEIVED);
    expect(logged).toHaveBeenLastCalledWith(1449, ['Medpac']);
    run(150, undefined, medpacs, 4);
    expect(shown).toHaveBeenLastCalledWith(StatusUpdate.ITEM_LOST);
    expect(logged).toHaveBeenLastCalledWith(1450, ['Medpac']);
  });

  it('TSL names what was gained', () => {
    state.GameKey = GameEngineType.TSL;
    run(150, undefined, inParty(3), 5);
    expect(listed).toHaveBeenCalledWith('Medpac');
  });

  it('somebody else\'s stack is announced in K1 only, and never logged', () => {
    const medpacs = stack(3, creature());
    run(150, undefined, medpacs, 5);
    expect(shown).toHaveBeenCalledTimes(1);
    state.GameKey = GameEngineType.TSL;
    run(150, undefined, medpacs, 2);
    expect(shown).toHaveBeenCalledTimes(1);
    expect(logged).not.toHaveBeenCalled();
  });
});

describe('DuplicateHeadAppearance', () => {
  const looks = (row: any): SWCreatureAppearance => SWCreatureAppearance.From2DA(row);
  const pair = () => {
    const revan = creature(), player = creature();
    revan.appearance = 371;
    revan.creatureAppearance = looks({ __index: 371, modeltype: 'B', normalhead: '66', backuphead: '****' });
    player.appearance = 136;
    player.creatureAppearance = looks({ __index: 136, modeltype: 'B', normalhead: '41', backuphead: '45' });
    return { revan, player };
  };

  it('puts the head on the other body and leaves the body alone', () => {
    const { revan, player } = pair();
    revan.model = {};
    const redraw = jest.spyOn(revan, 'loadModel').mockResolvedValue(undefined as never);
    expect(revan.resolveAppearanceHeadId()).toBe(66);
    run(500, undefined, revan, player);
    expect(revan.resolveAppearanceHeadId()).toBe(41);
    expect(revan.appearance).toBe(371);
    expect(revan.creatureAppearance.id).toBe(371);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it('takes the spare head when that is the one being worn', () => {
    const { revan, player } = pair();
    player.useBackupHead = 1;
    run(500, undefined, revan, player);
    expect(revan.resolveAppearanceHeadId()).toBe(45);
  });

  it('copying from somebody without a separate head changes nothing', () => {
    const { revan, player } = pair();
    player.creatureAppearance = looks({ __index: 22, modeltype: 'F', normalhead: '****', backuphead: '****' });
    run(500, undefined, revan, player);
    expect(revan.resolveAppearanceHeadId()).toBe(66);
  });
});

it('ShowTutorialWindow: K1 has its own three numbers, TSL uses the table row', () => {
  const showWindow = jest.fn();
  state.TutorialManager = { showWindow, showToEveryone: showWindow };
  for(const id of [0, 1, 2, 3, 18]) run(517, undefined, id);
  expect(showWindow.mock.calls).toEqual([[9], [40], [42]]);
  showWindow.mockClear();
  K2[517].action.call({}, [1]);
  expect(showWindow.mock.calls).toEqual([[1]]);
});

it('GetIsLiveContentAvailable: only the first package, only in K1', () => {
  expect([0, 1, 2, 3, 4, 5, 6, 7].map((id) => run(748, undefined, id))).toEqual([0, 1, 0, 0, 0, 0, 0, 0]);
  state.GameKey = GameEngineType.TSL;
  expect(run(748, undefined, 1)).toBe(0);
});

it('placeable illumination needs a light colour in the table', () => {
  const lamp: any = register(new Placeable(new GFFObject()));
  lamp.placeableAppearance = SWPlaceableAppearance.From2DA({ __index: 1, lightcolor: '****' });
  run(544, undefined, lamp, 1);
  expect(run(545, undefined, lamp)).toBe(0);
  lamp.placeableAppearance = SWPlaceableAppearance.From2DA({ __index: 1, lightcolor: '4' });
  expect(run(545, undefined, lamp)).toBe(1);
  run(544, undefined, lamp, 0);
  expect(run(545, undefined, lamp)).toBe(0);
});

describe('spoken orders', () => {
  const speak = (id: number, ...args: any[]) => {
    const who = creature();
    const barkFromString = jest.fn(), barkFromStringRef = jest.fn();
    state.MenuManager = { InGameBark: { barkFromString, barkFromStringRef } };
    // No animation table here.
    jest.spyOn(who, 'setAnimationState').mockImplementation(() => undefined);
    who.setActivity(1, true, 0);
    who.setStealthMode(true);
    const heard = jest.spyOn(who, 'speakString').mockImplementation(() => undefined);
    run(id, who, ...args);
    expect(who.stealthMode).toBe(true);
    const order = who.actionQueue[0];
    order.owner = who;
    expect(order.update(0)).toBe(ActionStatus.COMPLETE);
    expect(barkFromString).not.toHaveBeenCalled();
    expect(barkFromStringRef).not.toHaveBeenCalled();
    return { who, heard };
  };

  it('a line of text ends stealth and reaches listeners', () => {
    const { who, heard } = speak(39, 'attack', 0);
    expect(who.stealthMode).toBe(false);
    expect(heard).toHaveBeenCalledWith('attack', 0);
  });

  it('a line given by number ends stealth and reaches nobody', () => {
    const { who, heard } = speak(240, 1449, 0);
    expect(who.stealthMode).toBe(false);
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('ActionUnequipItem', () => {
  const orders = (who: any) => Array.from(who.actionQueue, (action: any) => [action.type, action.getParameter(0)]);
  const planned = (who: any) => who.combatRound.scheduledActionList
    .filter((action: any) => action.actionType === CombatActionType.ITEM_UNEQUIP).map((action: any) => action.item);

  it('orders run in the order they were given, once per item', () => {
    const who = creature(), sword = item(), belt = item();
    who.actionQueue.add(new ActionFactory.ActionWait());
    run(33, who, sword, 0);
    run(33, who, belt, 0);
    run(33, who, sword, 1);
    expect(orders(who).slice(1)).toEqual([[ActionType.ActionUnequipItem, sword], [ActionType.ActionUnequipItem, belt]]);
    expect(who.actionQueue[1].getParameter(2)).toBe(1);
  });

  it('in a fight it joins the round even when instant, and worn armour stays on', () => {
    const who = creature(), sword = item(), armour = item();
    const said = jest.spyOn(FeedbackMessageManager, 'SendFeedbackMessage').mockImplementation(() => undefined);
    who.isPM = true;
    who.combatData.combatState = true;
    who.equipment.RIGHTHAND = sword;
    who.equipment.ARMOR = armour;
    run(33, who, armour, 1);
    expect(said).toHaveBeenCalledWith(0xc2);
    run(33, who, sword, 1);
    run(33, who, sword, 1);
    expect(planned(who)).toEqual([sword]);
    expect(who.actionQueue).toHaveLength(0);
  });

  it('a creature that can\'t be commanded keeps its things on', () => {
    const who = creature();
    who.setCommadable(false);
    run(33, who, item(), 0);
    expect(who.actionQueue).toHaveLength(0);
  });
});

it('SetForcePowerUnsuccessful stops the script and leaves the last attack alone', () => {
  const who = creature();
  who.combatData.lastAttackResult = 1;
  const script = { caller: who, running: true };
  K1[731].action.call(script, [4, who]);
  expect(who.combatData.lastAttackResult).toBe(1);
  expect(script.running).toBe(false);
});
