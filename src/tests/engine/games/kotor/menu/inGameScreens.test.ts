/**
 * The in-game screens of both games: opening tabs, the TSL quest rows and
 * target menu, equipping the Ebon Hawk's crew, and the workbench.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { MDLLoader, TextureLoader } from '@engine/loaders';
import { GameModels } from '@engine/render/gpu/GameModels';
import { GameMenu } from '@engine/gui/GameMenu';
import { GUIProtoItem } from '@engine/gui';
import { GUIListBox } from '@engine/gui/GUIListBox';
import { Item } from '@engine/module/Item';
import { PartyManager } from '@engine/managers/PartyManager';
import { UpgradeCategory } from '@engine/games/itemUpgrade';
import { MenuTop } from '@engine/games/kotor/menu/MenuTop';
import { MenuUpgrade } from '@engine/games/kotor/menu/MenuUpgrade';
import { MenuTop as TSLMenuTop } from '@engine/games/tsl/menu/MenuTop';
import { MenuUpgrade as TSLMenuUpgrade } from '@engine/games/tsl/menu/MenuUpgrade';
import { MenuEquipment as TSLMenuEquipment } from '@engine/games/tsl/menu/MenuEquipment';
import { MenuComponent } from '@engine/games/tsl/menu/MenuComponent';
import { MenuCharacter as TSLMenuCharacter } from '@engine/games/tsl/menu/MenuCharacter';
import { InGameOverlay as TSLInGameOverlay } from '@engine/games/tsl/menu/InGameOverlay';
import { GUIJournalItem } from '@engine/games/tsl/gui/GUIJournalItem';

const gs = GameState as any;

const control = (extent: any = {}) => ({
  extent: { left: 0, top: 0, width: 10, height: 10, ...extent },
  shown: true,
  text: '',
  clicks: [] as any[],
  widget: { add(){} },
  show(){ this.shown = true; },
  hide(){ this.shown = false; },
  isVisible(){ return this.shown; },
  setText(text: string){ this.text = text; },
  setTextOutline(){},
  setKeymapAction(){ return this; },
  setTooltipText(){ return this; },
  setTooltipVisible(){ return this; },
  addEventListener(type: string, fn: any){ if(type === 'click') this.clicks.push(fn); return this; },
  click(){ for(const fn of this.clicks) fn({ stopPropagation(){} }); },
});

/** A menu whose controls exist as soon as they are asked for. */
const withControls = (menu: any) => new Proxy(menu, {
  get(target, key){
    if(typeof key === 'string' && target[key] === undefined && /^(BTN|LBL|LBLH|LB|PB|TB|_3D)_/.test(key)) target[key] = control();
    return Reflect.get(target, key);
  },
});

beforeEach(() => {
  gs.GameKey = GameEngineType.KOTOR;
  gs.module = { filename: 'danm13', area: { creatures: [] } };
  gs.TLKManager = { GetStringById: (id: number) => ({ Value: 'text' + id }) };
  gs.PartyManager = PartyManager;
  PartyManager.party = [];
  PartyManager.equippingCrew = undefined;
  jest.spyOn(GameMenu.prototype, 'menuControlInitializer').mockResolvedValue(undefined as never);
});
afterEach(() => { jest.restoreAllMocks(); });

describe('menu tabs', () => {
  const run = jest.fn();
  let Load: jest.Mock<(name: string) => { run: any } | undefined>;
  const setup = async (Top: any) => {
    run.mockClear();
    Load = jest.fn((name: string) => name === 'k_pend_screenchg' ? { run } : undefined);
    gs.NWScript = { Load };
    const top = withControls(new Top());
    top.bindTopHighlight = () => {};
    top.recalculatePosition = () => {};
    top.tGuiPanel = { offset: {} };
    const manager: any = { MenuTop: top, current: {}, Add(menu: any){ this.current = menu; }, GetCurrentMenu(){ return this.current; } };
    top.manager = manager;
    for(const name of ['MenuMessages', 'MenuPartySelection', 'MenuJournal', 'MenuMap', 'MenuOptions', 'MenuCharacter', 'MenuAbilities', 'MenuInventory', 'MenuEquipment']){
      const menu = new GameMenu() as any;
      menu.manager = manager;
      menu.childMenu = top;
      menu.show = jest.fn();
      menu.close = jest.fn();
      manager[name] = menu;
    }
    await top.menuControlInitializer();
    return { top, manager };
  };

  it('KotOR: the Endar Spire\'s lesson script runs on opening a tab and on each change', async () => {
    const { top, manager } = await setup(MenuTop);
    manager.MenuInventory.open();
    expect(run).toHaveBeenCalledTimes(1);
    top.BTN_EQU.click();
    expect(manager.current).toBe(manager.MenuEquipment);
    expect(manager.MenuInventory.close).toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('has no lesson script for other screens, or where the module has none', async () => {
    const { manager } = await setup(MenuTop);
    const store = manager.MenuInventory;
    store.childMenu = undefined;
    store.open();
    expect(Load).not.toHaveBeenCalledWith('k_pend_screenchg');
    Load.mockReturnValue(undefined);
    expect(() => manager.MenuEquipment.open()).not.toThrow();
  });

  it('TSL has no lesson script', async () => {
    gs.GameKey = GameEngineType.TSL;
    const { manager } = await setup(TSLMenuTop);
    manager.MenuInventory.open();
    expect(Load).not.toHaveBeenCalledWith('k_pend_screenchg');
  });

  it.each([['KotOR', MenuTop], ['TSL', TSLMenuTop]])('%s: the way back to the Ebon Hawk is worked out before the first screen shows, not on each change', async (_name, Top) => {
    const { top, manager } = await setup(Top);
    const order: string[] = [];
    Load.mockImplementation((name: string) => ({ run: () => { order.push(name); } }));
    manager.MenuInventory.show = () => { order.push('show'); };
    gs.GameKey = GameEngineType.TSL;
    manager.MenuInventory.open();
    top.BTN_EQU.click();
    expect(order).toEqual(['k_sup_guiopen', 'show']);
  });

  it.each([['KotOR', MenuTop], ['TSL', TSLMenuTop]])('%s: a press on the tab already open does nothing', async (name, Top) => {
    if(name === 'TSL') gs.GameKey = GameEngineType.TSL;
    const { top, manager } = await setup(Top);
    for(const [button, menu] of [['BTN_EQU', 'MenuEquipment'], ['BTN_MAP', 'MenuMap']]){
      top[button].click();
      expect(manager[menu].show).toHaveBeenCalledTimes(1);
      top[button].click();
      expect(manager[menu].show).toHaveBeenCalledTimes(1);
      expect(manager[menu].close).not.toHaveBeenCalled();
    }
  });
});

describe('TSL screens', () => {
  beforeEach(() => { gs.GameKey = GameEngineType.TSL; });

  it('quest rows hold the quest\'s name alone', () => {
    jest.spyOn(GUIProtoItem.prototype, 'createControl').mockReturnValue(undefined as never);
    const row = Object.create(GUIJournalItem.prototype) as any;
    row.setText = jest.fn();
    row.node = { getName: () => 'Escape Peragus', getReceivedDateLabel: () => 'Day 1, 10:00' };
    row.createControl();
    expect(row.setText).toHaveBeenCalledWith('Escape Peragus');
  });

  it('the target menu takes its gaps from the layout', async () => {
    // Any control the setup touches, answering whatever it is asked.
    const anything = (known: any = {}): any => {
      const self: any = new Proxy(function(){} as any, {
        get: (_t, key) => key === 'then' || typeof key === 'symbol' ? undefined : key in known ? known[key] : (known[key] = anything()),
        set: (_t, key, value) => { known[key] = value; return true; },
        apply: () => self,
      });
      return self;
    };
    const controls: Record<string, any> = {
      // mipc28x6_p.gui
      LBL_NAME: anything({ extent: { left: 0, top: 1, width: 200, height: 26 } }),
      PB_HEALTH: anything({ extent: { left: 0, top: 27, width: 200, height: 6 } }),
      BTN_TARGET0: anything({ extent: { left: 0, top: 35, width: 35, height: 60 } }),
    };
    const byName = (name: string) => controls[name] ??= anything();
    jest.spyOn(TextureLoader, 'Load').mockResolvedValue(undefined as never);
    const hud: any = new Proxy(new TSLInGameOverlay() as any, {
      get: (target, key) => typeof key === 'string' && target[key] === undefined && /^(BTN|LBL|TB|PB)_/.test(key) ? byName(key) : Reflect.get(target, key),
    });
    hud.getControlByName = byName;
    hud.tGuiPanel = anything();
    hud.xboxHud = anything();
    hud.recalculatePosition = () => {};
    hud.hideCombatUI = () => {};
    await hud.menuControlInitializer();
    expect(hud.targetMenuLayout).toMatchObject({ healthGap: 0, actionGap: 8, healthHeight: 6, actionButtonHeight: 60 });
  });

  it('the character screen stands in the room that shows alignment', async () => {
    const load = jest.fn(async (_name: string): Promise<any> => { throw new Error('no models here'); });
    jest.replaceProperty(MDLLoader, 'loader', { load } as any);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const menu = withControls(new TSLMenuCharacter());
    menu.manager = {};
    await menu.menuControlInitializer();
    expect(load).toHaveBeenCalledWith('charrec_light');
  });

  it('the workbench opens its create list on the Other filter every time', () => {
    jest.spyOn(GameMenu.prototype, 'open').mockImplementation(() => {});
    const menu = new MenuComponent() as any;
    menu.getSkillRank = () => 0;
    menu.createGroup = 0;
    menu.open({ character: {} as any });
    expect(menu.createGroup).toBe(4);
  });
});

describe('TSL equipment screen', () => {
  const person = (npcId: number, name: string): any => ({ npcId, name });
  let menu: any;
  let companion: any;

  beforeEach(() => {
    gs.GameKey = GameEngineType.TSL;
    gs.module = { filename: '003EBO', area: { creatures: [person(8, 'Visas'), person(3, 'Handmaiden'), person(5, 'locked')] } };
    PartyManager.party = [person(-1, 'Exile'), person(6, 'Kreia')];
    jest.spyOn(PartyManager, 'IsAvailable').mockImplementation((id = 0) => [1, 3, 6, 8].includes(id));
    companion = undefined;
    menu = new TSLMenuEquipment();
    for(const name of ['BTN_PREVNPC', 'BTN_NEXTNPC', 'BTN_SWAPWEAPONS']) menu[name] = control();
    menu.manager = { MenuTop: { showChangeButtons(){}, showCompanion(c: any){ companion = c; } } };
    menu.updateCharacterStats = jest.fn();
  });

  const shown = () => {
    menu.updatePartyMemberButtons();
    return [menu.BTN_PREVNPC, menu.BTN_NEXTNPC, menu.BTN_SWAPWEAPONS].map((b) => b.shown);
  };

  it('has the companion arrows on the Ebon Hawk and the weapon swap elsewhere', () => {
    expect(shown()).toEqual([true, true, false]);
    expect([menu._button_x, menu._button_y]).toEqual([undefined, menu.BTN_NEXTNPC]);
    menu.equipmentSelectionActive = true;
    expect(shown()).toEqual([false, false, false]);
    menu.equipmentSelectionActive = false;
    gs.module.filename = '301NAR';
    expect(shown()).toEqual([false, false, true]);
    expect([menu._button_x, menu._button_y]).toEqual([menu.BTN_SWAPWEAPONS, undefined]);
  });

  it('goes through everyone aboard, then the leader, without changing the leader', () => {
    const names: string[] = [];
    for(let i = 0; i < 4; i++){
      menu.stepCrew(1);
      names.push(menu.getActiveCreature().name);
      expect(PartyManager.equippingCrew).toBe(companion);
    }
    expect(names).toEqual(['Handmaiden', 'Kreia', 'Visas', 'Exile']);
    expect(companion).toBeUndefined();
    menu.stepCrew(-1);
    expect(companion.name).toBe('Visas');
    menu.stepCrew(-1);
    expect(companion.name).toBe('Kreia');
    expect(PartyManager.party[0].npcId).toBe(-1);
  });

  it('the change-character key does the same there, and is left to the party elsewhere', () => {
    expect(menu.nextCrewMember()).toBe(true);
    expect(companion.name).toBe('Handmaiden');
    gs.module.filename = '301NAR';
    expect(menu.nextCrewMember()).toBe(false);
  });

  it('the menu bar shows the companion in the leader\'s place', () => {
    const top = new TSLMenuTop() as any;
    top.UpdatePartyUI = jest.fn();
    top.showCompanion(gs.module.area.creatures[0]);
    expect(top.UpdatePartyUI).toHaveBeenCalled();
    expect([top.characterAt(0).name, top.characterAt(1).name]).toEqual(['Visas', 'Kreia']);
    top.showCompanion(undefined);
    expect(top.characterAt(0).name).toBe('Exile');
  });
});

describe('workbench', () => {
  const component = (tag: string, extra: any = {}): any => ({
    properties: [], getTag: () => tag, getName: () => tag, getDescription: () => 'about ' + tag,
    getPropertyDescription: () => 'properties of ' + tag, getStackSize: () => 1, ...extra,
  });
  const saber = (tag: string, base: any = {}): any => {
    const it = Object.create(Item.prototype);
    Object.defineProperty(it, 'baseItem', { value: { itemType: 4, ...base } });
    return Object.assign(it, { properties: [], upgrades: 0, upgradeSlots: [], getTag: () => tag, getName: () => tag, getPropertyDescription: () => 'saber ' + tag });
  };
  const table = (rows: any[]) => {
    const byIndex: any = {};
    rows.forEach((row, i) => { byIndex[i] = { ...row, __index: i }; });
    return { rows: byIndex, getRowByIndex: (i: number) => byIndex[i] };
  };
  const inventory: any[] = [];

  const open = async (Menu: any, tag: string, category = UpgradeCategory.LIGHTSABER) => {
    const menu = withControls(new Menu());
    menu.manager = {};
    menu.LB_ITEMS = Object.create(GUIListBox.prototype);
    Object.assign(menu.LB_ITEMS, { bitFlags: {}, children: [], setItems(){}, show(){}, hide(){}, setSelectedControl(){} });
    menu.LB_DESC = { ...control(), setItem: jest.fn() };
    menu.LB_DESC_LS = { ...control(), setItem: jest.fn() };
    menu.init3DPreview = async () => {};
    menu.bind3DViewControl = () => {};
    menu.updateSlotIcons = () => {};
    menu.update3DView = jest.fn(async () => {});
    menu.finishUpgrading = jest.fn();
    await menu.menuControlInitializer();
    const item = saber(tag);
    menu.category = category;
    menu.source = { item };
    menu.workingItem = item;
    return menu;
  };

  beforeEach(() => {
    inventory.length = 0;
    gs.InventoryManager = {
      inventory,
      getInventory: () => inventory,
      getItemByTag: (tag: string) => inventory.find((it) => it.getTag() === tag),
      removeItem: (it: any) => { inventory.splice(inventory.indexOf(it), 1); },
      addItem: (it: any) => { inventory.push(it); return it; },
    };
    gs.Module = { Area: { Item: { FromResRef: (resRef: string) => saber(resRef) } } };
    gs.TwoDAManager = { datatables: new Map<string, any>([
      ['upgrade', table([])],
      ['upcrystals', table([
        { template: 'crystal_blue', longmdlvar: 'saber_blue', shortmdlvar: 'saber_blue', doublemdlvar: 'saber_blue' },
        { template: 'crystal_red', longmdlvar: 'saber_red', shortmdlvar: 'saber_red', doublemdlvar: 'saber_red' },
      ])],
    ]) };
  });

  it.each([['KotOR', MenuUpgrade], ['TSL', TSLMenuUpgrade]])('%s: a colour crystal makes the new saber at once, and Cancel keeps the old one', async (name, Menu) => {
    if(name === 'TSL') gs.GameKey = GameEngineType.TSL;
    const menu = await open(Menu, 'saber_blue');
    const original = menu.workingItem;
    original.upgrades = 6;
    const [blue, red] = [component('crystal_blue'), component('crystal_red')];
    inventory.push(red);
    menu.selectedSlotIndex = 1;
    menu.slots = [
      { info: {}, upgradeRow: -1, templateTag: '' },
      { info: { isCrystal: true }, upgradeRow: 0, templateTag: '', component: blue },
    ];
    menu.componentChoices = [{ item: blue, rowIndex: 0 }, { item: red, rowIndex: 1 }];
    menu.originalUpgrades = 6;
    menu.originalSlots = [];
    menu.onComponentSelected({ __upgradeChoiceIndex: 1 });

    expect(menu.workingItem.getTag()).toBe('saber_red');
    expect(menu.workingItem.upgrades).toBe(6);
    expect(menu.update3DView).toHaveBeenCalled();
    expect(inventory).toEqual([blue]);
    const box = name === 'TSL' ? menu.LB_DESC : menu.LB_DESC_LS;
    expect(box.setItem).toHaveBeenLastCalledWith('saber saber_red');

    menu.cancelPanel();
    expect(menu.finishUpgrading).toHaveBeenCalledWith(original);
    expect(original.upgrades).toBe(6);
    expect(inventory).toEqual([red]);
  });

  it('Assemble hands over the new saber', async () => {
    const menu = await open(MenuUpgrade, 'saber_blue');
    menu.replaceSaber('saber_red');
    menu.assemble();
    expect(menu.finishUpgrading.mock.calls[0][0].getTag()).toBe('saber_red');
    expect(menu.source.item.getTag()).toBe('saber_red');
  });

  it('pointing at a component describes it, and only a click fits it', async () => {
    const menu = await open(MenuUpgrade, 'saber_blue');
    menu.workingItem.getKeyedPropertyString = (row: number) => `adds row ${row}\n`;
    menu.selectedSlotIndex = 0;
    menu.slots = [{ info: {}, upgradeRow: -1 }, { info: { isCrystal: true }, upgradeRow: 0 }];
    menu.componentChoices = [{ rowIndex: -1, isRemove: true }, { item: component('crystal'), rowIndex: 7 }, { item: component('plain', { getDescription: () => '' }), rowIndex: 8 }];
    menu.onComponentSelected = jest.fn();
    expect(menu.LB_ITEMS.shouldHoverSelect()).toBe(true);

    const point = (index: number) => {
      menu.LB_ITEMS.onSelected({ __upgradeChoiceIndex: index });
      return menu.LB_DESC_LS.setItem.mock.calls.pop()[0];
    };
    expect(point(1)).toBe('adds row 7\nabout crystal');
    expect(point(2)).toBe('adds row 8\ntext32172');
    expect(point(0)).toBeFalsy();
    menu.selectedSlotIndex = 1;
    expect(point(1)).toBe('about crystal');
    expect(menu.onComponentSelected).not.toHaveBeenCalled();
    menu.LB_ITEMS.onClicked({ __upgradeChoiceIndex: 1 });
    expect(menu.onComponentSelected).toHaveBeenCalledTimes(1);
  });

  it('TSL: shows the component\'s properties, and OK fits the row pointed at', async () => {
    gs.GameKey = GameEngineType.TSL;
    const menu = await open(TSLMenuUpgrade, 'saber_blue');
    menu.componentChoices = [{ item: component('lens'), rowIndex: 3 }];
    menu.LB_ITEMS.onSelected({ __upgradeChoiceIndex: 0 });
    expect(menu.LB_DESC.setItem).toHaveBeenLastCalledWith('properties of lens');
    menu.onComponentSelected = jest.fn();
    const node = { __upgradeChoiceIndex: 0 };
    menu.LB_ITEMS.selectedItem = { node };
    menu.BTN_OK.click();
    expect(menu.onComponentSelected).toHaveBeenCalledWith(node);
  });

  it('dresses the armour preview by body letter, with the body\'s first texture when the number has none', async () => {
    gs.TwoDAManager.datatables.set('appearance', { getRowByIndex: (i: number) => i === 137
      ? { modelb: 'PMBBM', texb: 'PMBBM', modelj: 'PMBJM', texj: 'PMBJ', modeln: 'PMBNM', texn: 'PFBN' } : undefined });
    jest.spyOn(TextureLoader, 'LoadQueue').mockResolvedValue(undefined as never);
    jest.spyOn(TextureLoader, 'Load').mockImplementation(async (name: string) => (name === 'PMBJ03' ? {} : undefined) as any);
    const load = jest.fn(async (_name: string): Promise<any> => ({}));
    jest.replaceProperty(MDLLoader, 'loader', { load } as any);
    const create = jest.spyOn(GameModels, 'create').mockResolvedValue({} as never);
    const preview = async (bodyVar: string, texture: number) => {
      const menu = await open(MenuUpgrade, 'armour', UpgradeCategory.ARMOR);
      delete menu.update3DView;
      menu._3dView = { camera: {}, addModel(){}, removeModel(){} };
      menu.workingItem = Object.assign(saber('armour', { itemType: 36, bodyVar }), { textureVariation: texture });
      await menu.update3DView();
      return [load.mock.calls.pop()![0], (create.mock.calls.pop() as any)[1].textureVar];
    };
    expect(await preview('J', 3)).toEqual(['PMBJM', 'PMBJ03']);
    expect(await preview('J', 9)).toEqual(['PMBJM', 'PMBJM01']);
    expect(await preview('N', 3)).toEqual(['PMBJM', 'PMBJ03']);
    gs.GameKey = GameEngineType.TSL;
    expect((await preview('N', 1))[0]).toBe('PMBNM');
  });
});
