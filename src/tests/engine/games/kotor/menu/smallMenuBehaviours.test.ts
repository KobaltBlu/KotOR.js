/**
 * Smaller things the in-game menus and the HUD do: the map and minimap, tab
 * help, filter colours, the weapon switch, the workbench screens and the
 * tutorial about action arrows.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { MapMode } from '@core/enums/engine/MapMode';
import { ModuleCreatureArmorSlot as Slot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { ApplicationProfile } from '@core/utility/ApplicationProfile';
import { GameMenu } from '@engine/gui/GameMenu';
import { MenuManager } from '@engine/managers/MenuManager';
import { LBL_MapView } from '@engine/gui';
import { AreaMap } from '@engine/module/area/AreaMap';
import { UpgradeCategory } from '@engine/games/itemUpgrade';
import { MenuTop } from '@engine/games/kotor/menu/MenuTop';
import { InGameOverlay } from '@engine/games/kotor/menu/InGameOverlay';
import { MenuUpgrade } from '@engine/games/kotor/menu/MenuUpgrade';
import { MenuUpgradeSelect } from '@engine/games/kotor/menu/MenuUpgradeSelect';
import { MenuTop as TSLMenuTop } from '@engine/games/tsl/menu/MenuTop';
import { MainMenu as TSLMainMenu } from '@engine/games/tsl/menu/MainMenu';
import { MenuMessages as TSLMenuMessages } from '@engine/games/tsl/menu/MenuMessages';
import { MenuInventory as TSLMenuInventory } from '@engine/games/tsl/menu/MenuInventory';
import { MenuStore as TSLMenuStore } from '@engine/games/tsl/menu/MenuStore';
import { MenuEquipment as TSLMenuEquipment } from '@engine/games/tsl/menu/MenuEquipment';
import { MenuUpgrade as TSLMenuUpgrade } from '@engine/games/tsl/menu/MenuUpgrade';
import { MenuUpgradeSelect as TSLMenuUpgradeSelect } from '@engine/games/tsl/menu/MenuUpgradeSelect';
import { MenuComponent } from '@engine/games/tsl/menu/MenuComponent';

const gs = GameState as any;
let sounds: string[];
const saved: Record<string, any> = {};
const KEPT = ['GameKey', 'guiAudioEmitter', 'TLKManager', 'PartyManager', 'MenuManager', 'InventoryManager', 'JournalManager', 'TwoDAManager', 'TutorialManager', 'TutorialWindowTracker', 'CharGenManager', 'ActionMenuManager', 'Module', 'cheatRevealMap'];

const control = (): any => ({
  shown: true, words: '', colour: undefined, frame: undefined, tip: '', tipShown: false, mouseOver: false,
  on: {} as Record<string, any[]>,
  border: { color: { clone: () => ({}), copy(){} } },
  show(){ this.shown = true; },
  hide(){ this.shown = false; },
  isVisible(){ return this.shown; },
  setText(text: any){ this.words = String(text); },
  setTextColor(...c: number[]){ this.colour = c; },
  setBorderColor(...c: number[]){ this.frame = c; },
  setKeymapAction(){ return this; },
  setTooltipText(text: string){ this.tip = text; return this; },
  setTooltipVisible(shown: boolean){ this.tipShown = shown; return this; },
  setProtoBuilder(){},
  setPulsingAlpha(){},
  setItems(){},
  update: jest.fn(),
  addEventListener(type: string, fn: any){ (this.on[type] ??= []).push(fn); return this; },
  fire(type: string){ for(const fn of this.on[type] ?? []) fn({ stopPropagation(){} }); },
  click(){ this.fire('click'); },
});

const withControls = (menu: any): any => new Proxy(menu, {
  get(target, key){
    if(typeof key === 'string' && target[key] === undefined && /^(BTN|LBL|LBLH|LB|PB)_/.test(key)) target[key] = control();
    return Reflect.get(target, key);
  },
});

const useGame = (key: GameEngineType) => {
  gs.GameKey = key;
  ApplicationProfile.GameKey = key;
};

beforeEach(() => {
  for(const key of KEPT) saved[key] = gs[key];
  saved.profile = ApplicationProfile.GameKey;
  sounds = [];
  useGame(GameEngineType.KOTOR);
  gs.guiAudioEmitter = { playSoundFireAndForget: (name: string) => { sounds.push(name); } };
  gs.TLKManager = { GetStringById: (id: number) => ({ Value: 'text' + id }) };
  gs.PartyManager = { party: [] };
  gs.MenuManager = { pulseOpacity: 1 };
  gs.cheatRevealMap = false;
  jest.spyOn(GameMenu.prototype, 'menuControlInitializer').mockResolvedValue(undefined as never);
  jest.spyOn(GameMenu.prototype, 'show').mockImplementation(() => {});
  jest.spyOn(GameMenu.prototype, 'hide').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  for(const key of KEPT) gs[key] = saved[key];
  ApplicationProfile.GameKey = saved.profile;
});

describe('the map', () => {
  it.each([GameEngineType.KOTOR, GameEngineType.TSL])('marks companions with orange dots in game %s', (key) => {
    useGame(key);
    const dots = (new LBL_MapView({} as any) as any).partyGroup.children;
    expect(dots).toHaveLength(2);
    for(const dot of dots){
      const { r, g, b } = dot.userData.guiSprite.color;
      expect([r, g, b].map((v) => Math.round(v * 100) / 100)).toEqual([0.98, 0.45, 0]);
    }
  });

  const openMap = (mode: MapMode) => {
    const view = new LBL_MapView({} as any) as any;
    view.control = {};
    view.ensureFillBound = () => {};
    view.mapTexture = { name: 'map', image: { width: 512, height: 256 } };
    const places = [{ x: 0.01, y: 0.98 }, { x: 0.5, y: 0.5 }];
    const map = Object.create(AreaMap.prototype) as any;
    Object.defineProperty(map, 'available', { value: true });
    Object.assign(map, {
      mapZoom: 1, mapResX: 4, mapResY: 2, fogAlphaPixelData: new Uint8Array(15).fill(255), mapNotes: [], eventListeners: {},
      updateParty(){}, getPartyMapCoordinates: (i: number) => places[i], isMapPositionExplored: (x: number) => x < 100,
      toMapCoordinates: (x: number, y: number) => ({ x: x / 440, y: y / 256 }), addEventListener(){},
    });
    gs.PartyManager.party = [{ position: { x: 0, y: 0 } }, { position: { x: 0, y: 0 } }];
    view.setMode(mode);
    view.setSize(120, 120);
    view.setAreaMap(map);
    return view;
  };
  const pin = (view: any, x: number, mapNoteEnabled = true) => {
    const gameObject = { mapNoteEnabled, position: { x, y: 50 } };
    const node = new (view.arrowPlane.constructor)();
    node.position.set(x, 50, 10);
    node.userData = { gameObject, guiSprite: { color: { set: [] as number[], setRGB(...c: number[]){ this.set = c; } } } };
    view.mapNotes.push(node);
    view.areaMap.mapNotes.push(gameObject);
    return node;
  };

  it('keeps the leader in the middle of the minimap, even at the edge, without the companions', () => {
    const view = openMap(MapMode.MINIMAP);
    view.render();
    expect([view.camera.position.x, view.camera.position.y]).toEqual([view.arrowPlane.position.x, view.arrowPlane.position.y]);
    expect(view.camera.position.x).toBeLessThan(60);
    expect(view.partyGroup.visible).toBe(false);
  });

  it('holds the full map inside its frame, companions and all', () => {
    const view = openMap(MapMode.FULLMAP);
    view.render();
    expect([view.camera.position.x, view.camera.position.y]).toEqual([60, 196]);
    expect(view.partyGroup.visible).toBe(true);
  });

  it('lays a dot four cells wide on each spot not explored; the cheat clears them from the full map alone', () => {
    for(const [mode, foggy] of [[MapMode.MINIMAP, true], [MapMode.FULLMAP, false]] as const){
      const view = openMap(mode);
      const { cells } = view.fogPlane.userData.guiSprite;
      expect([cells.columns, cells.rows, cells.span]).toEqual([5, 3, 4]);
      expect(cells.data).toBe(view.areaMap.fogAlphaPixelData);
      gs.cheatRevealMap = false;
      view.render();
      expect(view.fogPlane.visible).toBe(true);
      gs.cheatRevealMap = true;
      view.render();
      expect(view.fogPlane.visible).toBe(foggy);
    }
  });

  it.each([
    [GameEngineType.KOTOR, [0, 0.658824, 0.980392], [0.980392, 1, 0]],
    [GameEngineType.TSL, [0.1, 0.7, 0.55], [0.95, 0.66, 0.3]],
  ])('%s: draws the picked pin larger, and it and the one pointed at in the highlight colour', (game, plain, lit) => {
    useGame(game);
    const view = openMap(MapMode.FULLMAP);
    const [picked, pointed, other] = [pin(view, 20), pin(view, 50), pin(view, 80)];
    view.mapNoteSelected = picked.userData.gameObject;
    view.updateMousePosition(57, 50);
    view.render();
    expect([picked, pointed, other].map((node) => node.scale.x)).toEqual([20, 14, 14]);
    expect([picked, pointed, other].map((node) => node.userData.guiSprite.color.set)).toEqual([lit, lit, plain]);
    view.updateMousePosition(58, 50);
    expect(view.onClick()).toBeUndefined();
  });

  it('shows every pin in TSL with the map revealed, and steps through those switched on', () => {
    for(const [game, shown, steps] of [[GameEngineType.KOTOR, [true, false, false], 1], [GameEngineType.TSL, [true, true, true], 2]] as const){
      useGame(game);
      gs.cheatRevealMap = true;
      const view = openMap(MapMode.FULLMAP);
      const pins = [pin(view, 20), pin(view, 150), pin(view, 50, false)];
      view.render();
      expect(pins.map((node) => node.visible)).toEqual(shown);
      expect(view.areaMap.getRevealedMapNotes(view.revealsEveryNote())).toHaveLength(steps);
    }
  });
});

describe('the menu bar', () => {
  const build = async (Top: any) => {
    const top = withControls(new Top());
    top.bindTopHighlight = () => {};
    top.recalculatePosition = () => {};
    top.tGuiPanel = { offset: {} };
    gs.PartyManager.AddEventListener = () => {};
    await top.menuControlInitializer();
    return top;
  };
  const NAMES = ['BTN_EQU', 'BTN_INV', 'BTN_CHAR', 'BTN_ABI', 'BTN_MSG', 'BTN_JOU', 'BTN_MAP', 'BTN_OPT'];

  it.each([
    [GameEngineType.KOTOR, MenuTop, [48219, 48220, 48225, 48224, 48223, 48218, 48221, 48222]],
    [GameEngineType.TSL, TSLMenuTop, [31387, 48621, 48782, 48623, 48625, 48627, 32181, 1584]],
  ])('%s: each tab has its help, which goes away with the bar', async (game, Top, refs) => {
    useGame(game);
    const top = await build(Top);
    expect(NAMES.map((name) => top[name].tip)).toEqual(refs.map((ref) => 'text' + ref));
    top.manager = { GetCurrentMenu(){} };
    gs.JournalManager = { HasNewEntries: () => false };
    gs.InventoryManager = { inventory: [], getInventory: (): any[] => [] };
    top.BTN_MAP.hide();
    top.BTN_EQU.update.mockClear();
    top.BTN_MAP.update.mockClear();
    MenuTop.prototype.onTabUpdate.call(top, 0.5);
    expect(top.BTN_EQU.update).toHaveBeenCalledWith(0.5);
    expect(top.BTN_MAP.update).not.toHaveBeenCalled();
    Object.assign(top.BTN_EQU, { mouseOver: true, tipShown: true });
    top.hide();
    expect([top.BTN_EQU.mouseOver, top.BTN_EQU.tipShown]).toEqual([false, false]);
  });

  it('has its help drawn over whichever screen is up', () => {
    const layered = () => ({ bias: 0, setRenderOrderBias(bias: number){ this.bias = bias; } });
    const [hud, screen, help] = [layered(), layered(), layered()];
    const was = MenuManager.MenuToolTip;
    const menus = MenuManager.activeMenus;
    try{
      MenuManager.activeMenus = [hud, screen] as any;
      MenuManager.MenuToolTip = help as any;
      MenuManager.syncGuiRenderOrderLayers();
      expect(help.bias).toBeGreaterThan(screen.bias);
    }finally{
      MenuManager.activeMenus = menus;
      MenuManager.MenuToolTip = was;
    }
  });

  it('TSL: messages lie silently over the journal, and changing tab closes both', () => {
    useGame(GameEngineType.TSL);
    const top = new TSLMenuTop() as any;
    const messages = new TSLMenuMessages() as any;
    const journal: any = { close(){ manager.activeMenus.pop(); } };
    const manager: any = { MenuTop: top, MenuMessages: messages, MenuJournal: journal, activeMenus: [messages], GetCurrentMenu(){ return this.activeMenus[this.activeMenus.length - 1]; } };
    top.manager = messages.manager = manager;
    messages.childMenu = top;
    expect(messages.hasMenuSounds()).toBe(true);
    manager.activeMenus = [journal, messages];
    expect(messages.hasMenuSounds()).toBe(false);
    messages.close = () => { manager.activeMenus.pop(); };
    top.CloseAllOtherMenus();
    expect(manager.activeMenus).toEqual([]);
  });
});

it('explains the arrows of the action slots as they are clicked, and still steps the action', () => {
  const stepSlot = jest.fn();
  const showWindow = jest.fn();
  gs.ActionMenuManager = { stepSlot };
  gs.TutorialManager = { showWindow };
  (InGameOverlay.prototype as any).stepArrow.call({}, true, 2, -1);
  expect(stepSlot).toHaveBeenCalledWith(true, 2, -1);
  expect(showWindow).toHaveBeenCalledWith(5);
});

it('TSL: a new game shows the tutorials again', async () => {
  useGame(GameEngineType.TSL);
  gs.TutorialWindowTracker = [1, 1];
  gs.CharGenManager = { Start: jest.fn() };
  const menu = withControls(new TSLMainMenu());
  menu.manager = {};
  menu.tGuiPanel = { hideFill(){} };
  Object.assign(menu.LBL_3DVIEW, { extent: { width: 1, height: 1 }, setFillTarget(){}, setFillOpaque(){}, setFillColor(){} });
  menu.fadeEdgesOverVoid = () => {};
  menu.prepareScene = async () => {};
  await menu.menuControlInitializer();
  menu.BTN_NEWGAME.click();
  expect(gs.TutorialWindowTracker).toEqual([]);
  expect(gs.CharGenManager.Start).toHaveBeenCalled();
});

describe('TSL filters', () => {
  beforeEach(() => useGame(GameEngineType.TSL));

  it('are steady, with the picked one yellow', () => {
    const inventory = withControls(new TSLMenuInventory());
    inventory.updateFilterButton();
    expect([inventory.BTN_ALL.colour, inventory.BTN_ALL.pulsing]).toEqual([[1, 1, 0], false]);
    expect(inventory.BTN_WEAPONS.colour).toEqual([0.1, 0.7, 0.55]);

    const store = withControls(new TSLMenuStore());
    store.updateFilterButtons();
    expect([store.BTN_ALL.colour, store.BTN_ALL.pulsing]).toEqual([[1, 1, 0], false]);
    expect(store.BTN_WEAPONS.colour).toEqual([0.64, 0.53, 0.18]);
  });

  it('start on All each time the workbench is opened', () => {
    const bench = withControls(new TSLMenuUpgradeSelect());
    bench.manager = { Add(){}, activeMenus: [] };
    bench.populateItemList = () => {};
    bench.onFilterPicked('MELEE');
    bench.show();
    expect(bench.filterCategory).toBe('MELEE');
    bench.open();
    expect(bench.filterCategory).toBe('ALL');
  });
});

describe('TSL equipment screen', () => {
  it('rests the weapon switch for a second after each use', async () => {
    useGame(GameEngineType.TSL);
    const menu = withControls(new TSLMenuEquipment());
    const creature = { GetItemInSlot(){}, unequipSlot: jest.fn(), equipItem: jest.fn() };
    menu.getActiveCreature = () => creature;
    menu.updateInventoryDisplay = () => {};
    jest.spyOn(GameMenu.prototype, 'update').mockImplementation(() => {});
    await menu.swapWeaponConfigs();
    expect(creature.unequipSlot).toHaveBeenCalledTimes(4);
    menu.update(0.9);
    await menu.swapWeaponConfigs();
    expect([menu.BTN_SWAPWEAPONS.disableSelection, creature.unequipSlot.mock.calls.length]).toEqual([true, 4]);
    menu.update(0.2);
    await menu.swapWeaponConfigs();
    expect(creature.unequipSlot).toHaveBeenCalledTimes(8);
  });

  it('frames a locked slot in dark red and the rest in dark teal', () => {
    const menu = withControls(new TSLMenuEquipment());
    menu.isSlotLocked = (slot: number) => slot === Slot.HEAD;
    menu.updateSlotLock();
    expect(menu.BTN_INV_HEAD.frame).toEqual([0.74, 0.11, 0]);
    expect(menu.BTN_INV_BODY.frame).toEqual([0.05, 0.35, 0.27]);
    expect(menu.LBL_INV_HEAD.frame).toBeUndefined();
  });
});

describe('the upgrade screen', () => {
  it('turns an item that has no turntable', () => {
    jest.spyOn(GameMenu.prototype, 'update').mockImplementation(() => {});
    const menu = new MenuUpgrade() as any;
    menu._3dViewItem = { rotation: { z: 0 } };
    menu.previewTurns = true;
    menu.update(0.5);
    expect(menu._3dViewItem.rotation.z).toBeCloseTo(-35 * Math.PI / 180);
    menu.previewTurns = false;
    menu.update(0.5);
    expect(menu._3dViewItem.rotation.z).toBeCloseTo(-35 * Math.PI / 180);
  });

  it('opens on its first slot, and assembles with a sound of its own', async () => {
    const menu = withControls(new MenuUpgrade());
    for(const name of ['showItems', 'updateSlotIcons', 'setDescription', 'shareDescriptionRow']) menu[name] = () => {};
    menu.update3DView = menu.init3DPreview = async () => {};
    menu.showSlotInfo = jest.fn();
    await menu.menuControlInitializer();
    menu.show();
    expect(menu.showSlotInfo).toHaveBeenCalledWith(0);
    expect(menu.BTN_ASSEMBLE.clickSound).toBe('gui_upgrade');
  });

  it('moves the other weapon to the main hand when the upgraded one can no longer go back there', () => {
    const upgraded = { nonEquippable: true };
    const other = { name: 'other' };
    const bag: any[] = [];
    gs.InventoryManager = { inventory: bag, addItem: (item: any) => bag.push(item), removeItem: (item: any) => bag.splice(bag.indexOf(item), 1) };
    const worn: Record<number, any> = { [Slot.LEFTHAND]: other };
    const wearer = {
      GetItemInSlot: (slot: number) => worn[slot],
      unequipSlot: (slot: number) => { bag.push(worn[slot]); delete worn[slot]; },
      equipItem: async (slot: number, item: any) => { worn[slot] = item; },
    };
    gs.PartyManager.party = [wearer];
    const menu = new MenuUpgrade() as any;
    menu.close = menu.onUpgradeFinished = () => {};
    menu.source = { equipped: true, creature: wearer, equipSlot: Slot.RIGHTHAND };
    menu.finishUpgrading(upgraded);
    expect(worn).toEqual({ [Slot.RIGHTHAND]: other });
    expect(bag).toEqual([upgraded]);
  });

  it('TSL: lights the slots something on hand fits, a saber\'s two crystal slots together', () => {
    useGame(GameEngineType.TSL);
    const rows: any = { 0: { __index: 0, template: 'crystal', upgradetype: 0 }, 1: { __index: 1, template: 'lens', upgradetype: 1 }, 2: { __index: 2, template: 'cell', upgradetype: 3 } };
    gs.TwoDAManager = { datatables: new Map([['upgrade', { rows, getRowByIndex: (i: number) => rows[i] }]]) };
    const held = (tag: string, upgradeLevel: number) => ({ getTag: () => tag, upgradeLevel });
    gs.InventoryManager = { getInventory: () => [held('crystal', 2), held('lens', 9)] };
    const menu = new TSLMenuUpgrade() as any;
    menu.category = UpgradeCategory.LIGHTSABER;
    menu.workingItem = { upgradeLevel: 5 };
    const slot = (upgradeType: number, isCrystal = false) => ({ info: { upgradeType, isCrystal } });
    menu.slots = [slot(0), slot(-1, true), slot(0), slot(1), slot(3)];
    expect([...menu.slotsWithUpgradeOnHand()].sort()).toEqual([0, 1, 2]);
  });
});

describe('KotOR upgrade categories', () => {
  it('start on lightsabers; an empty one can be pointed at but greys Upgrade Items', async () => {
    const menu = withControls(new MenuUpgradeSelect());
    await menu.menuControlInitializer();
    const open = jest.fn();
    gs.MenuManager.MenuUpgradeItems = { open };
    menu.setCategoryEnabled('LIGHTSABER', false);
    menu.setCategoryEnabled('RANGED', true);
    expect([menu.LBL_LSABER.shown, menu.LBL_RANGED.shown]).toEqual([false, true]);
    menu.select('LIGHTSABER');
    expect([menu.BTN_LIGHTSABER.selected, menu.selected]).toEqual([true, 'NONE']);
    expect(menu.BTN_UPGRADEITEMS.colour).toEqual([0, 0.33, 0.49]);
    menu.BTN_UPGRADEITEMS.click();
    menu.BTN_LIGHTSABER.click();
    expect(open).not.toHaveBeenCalled();
    menu.BTN_RANGED.fire('hover');
    expect(menu.BTN_UPGRADEITEMS.frame).toEqual([1, 1, 1]);
    menu.BTN_UPGRADEITEMS.click();
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('TSL item creation', () => {
  it('goes by the leader for recipes and by the workbench\'s user for Repair alone, with item sounds', () => {
    useGame(GameEngineType.TSL);
    const person = (rank: number, level: number) => ({ getSkillRank: () => rank, getTotalClassLevel: () => level });
    gs.PartyManager = { party: [person(4, 12)], ComponentCount: 10 };
    gs.InventoryManager = { addItem: jest.fn(), removeItem: jest.fn() };
    gs.Module = { Area: { Item: class { static FromResRef(): any {} }, Creature: class {} } };
    const menu = withControls(new MenuComponent());
    menu.manager = { Add(){}, activeMenus: [], syncGuiRenderOrderLayers(){} };
    menu.show = () => {};
    menu.open({ character: person(20, 3) });
    expect([menu.skillFactor, menu.getSkillRank(0), menu.getCharacterLevel()]).toEqual([1, 4, 12]);
    menu.onShopEntered = menu.populateInventory = () => {};
    menu.getSellValue = () => 2;
    menu.createItem({ item: {}, recipe: { label: 'x' } });
    menu.breakdownItem({});
    expect(sounds).toEqual(['gui_invadd', 'gui_invdrop']);
  });
});
