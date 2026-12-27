/**
 * The abilities, character and equipment screens: the Powers view, the
 * auto level-up question, the figures while choosing an item, and the crew.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { Item } from '@engine/module/Item';
import { MenuAbilities } from '@engine/games/kotor/menu/MenuAbilities';
import { MenuCharacter } from '@engine/games/kotor/menu/MenuCharacter';
import { MenuEquipment } from '@engine/games/kotor/menu/MenuEquipment';

const gs = GameState as any;

const control = () => ({
  shown: true,
  show(){ this.shown = true; },
  hide(){ this.shown = false; },
  setText: jest.fn(),
  setTextColor(){},
  setItem(){},
  isVisible(){ return this.shown; },
});

const jedi = { isJedi: () => true };
const soldier = { isJedi: () => false };

beforeEach(() => {
  gs.GameKey = GameEngineType.KOTOR;
  gs.module = { filename: 'danm13' };
  gs.TLKManager = { GetStringById: (id: number) => ({ Value: id === 36811 ? 'from level <CUSTOM0> to level <CUSTOM1>' : 'text' + id }) };
});

describe('Powers view', () => {
  const screen = (classes: any[], filter: number) => {
    gs.PartyManager = { party: [{ classes }] };
    const menu = new MenuAbilities() as any;
    menu.BTN_POWERS = control();
    menu.filter = filter;
    menu.updatePowersTab();
    return [menu.BTN_POWERS.shown, menu.filter];
  };

  it('is there when the newest class is a Jedi one', () => {
    expect(screen([soldier, jedi], 2)).toEqual([true, 2]);
  });

  it('is not there for anyone else, who gets the skills instead', () => {
    expect(screen([soldier], 2)).toEqual([false, 1]);
    expect(screen([soldier], 3)).toEqual([false, 3]);
  });
});

describe('auto level-up', () => {
  it('names the level it leads to and waits for the answer', () => {
    const hero = { canLevelUp: () => true, getTotalClassLevel: () => 3, getEffectiveLevel: () => 6 };
    const autoLevelUp = jest.fn();
    const showConfirmString = jest.fn();
    gs.PartyManager = { party: [hero], getCurrentPlayer: () => hero };
    gs.LevelUpManager = { autoLevelUp };
    const menu = new MenuCharacter() as any;
    menu.manager = { InGameConfirm: { showConfirmString } };
    menu.updateCharacterStats = jest.fn();

    menu.askAutoLevelUp();
    expect(showConfirmString.mock.calls[0][0]).toBe('from level 3 to level 6');
    expect(autoLevelUp).not.toHaveBeenCalled();
    (showConfirmString.mock.calls[0][1] as () => void)();
    expect(autoLevelUp).toHaveBeenCalledWith(hero, false);
    expect(menu.updateCharacterStats).toHaveBeenCalledWith(hero);
  });
});

describe('equipment screen', () => {
  const figures = ['LBL_ATKL', 'LBL_ATKR', 'LBL_TOHITL', 'LBL_TOHITR', 'LBL_DEF', 'LBL_VITALITY'];
  let menu: any;

  beforeEach(() => {
    gs.PartyManager = { party: [{}] };
    menu = new MenuEquipment() as any;
    for(const name of [...figures, 'BTN_EQUIP', 'LBL_CANTEQUIP', 'BTN_CHANGE1', 'LBL_PORTRAIT']) menu[name] = control();
  });

  const shown = () => figures.every((name) => menu[name].shown);

  it('keeps the figures up while an item is chosen, but not under the can\'t-equip message', () => {
    menu.equipmentSelectionActive = true;
    menu.updateList();
    expect(shown()).toBe(true);
    expect(menu.LBL_PORTRAIT.shown).toBe(false);

    menu.showCantEquipMessage(true, 1);
    expect(figures.some((name) => menu[name].shown)).toBe(false);
    menu.showCantEquipMessage(false);
    expect(shown()).toBe(true);
  });

  it('puts the change buttons away while an item is chosen', () => {
    menu.equipmentSelectionActive = true;
    menu.updateList();
    expect(menu.BTN_CHANGE1.shown).toBe(false);
  });

  it('steps to a crew member on the Ebon Hawk, but not while an item is chosen', () => {
    const crewmate = { getPortraitResRef: () => 'po_pcarth' };
    gs.module = { filename: 'ebo_m12aa' };
    gs.PartyManager.IsAvailable = (slot: number) => slot === 2;
    gs.PartyManager.findSpawnedNPC = () => crewmate;
    menu.updateCharacterStats = jest.fn();
    menu.equipmentSelectionActive = true;
    expect(menu.nextCrewMember()).toBe(true);
    expect(menu.getActiveCreature()).toBe(gs.PartyManager.party[0]);

    menu.equipmentSelectionActive = false;
    expect(menu.nextCrewMember()).toBe(true);
    expect(menu.getActiveCreature()).toBe(crewmate);
    expect(gs.PartyManager.equippingCrew).toBe(crewmate);
  });
});

describe('equipping a crew member', () => {
  it('trades with the party\'s items, unlike other creatures outside the party', () => {
    const crewmate: any = { addItem: jest.fn(), removeItem: jest.fn(), addEffect(){}, removeEffectsByCreator(){}, removeEffectsByType(){} };
    gs.PartyManager = { party: [], equippingCrew: crewmate };
    gs.InventoryManager = { addItem: jest.fn(), removeItem: jest.fn() };
    const item = Object.create(Item.prototype) as any;
    Object.assign(item, { getStackSize: () => 1, applyEquippedEffects(){} });

    item.onEquip(crewmate);
    item.onUnEquip(crewmate);
    expect(gs.InventoryManager.removeItem).toHaveBeenCalledWith(item);
    expect(gs.InventoryManager.addItem).toHaveBeenCalledWith(item);

    gs.PartyManager.equippingCrew = undefined;
    item.onUnEquip(crewmate);
    expect(crewmate.addItem).toHaveBeenCalledWith(item);
  });
});
