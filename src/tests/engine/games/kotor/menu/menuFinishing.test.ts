/**
 * The finer points of the in-game menus of both games: rows and icons of new
 * things, what has the focus, greyed buttons, sounds and pad buttons.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameMenu } from '@engine/gui/GameMenu';
import { GUIControl } from '@engine/gui/GUIControl';
import { StatusRow } from '@engine/rules/StatusSummary';
import { Planetary } from '@engine/world/Planetary';
import { pulseInventoryMark } from '@engine/games/journalMark';
import { CharGenQuickPanel as TSLCharGenQuickPanel } from '@engine/games/tsl/menu/CharGenQuickPanel';
import { MenuGalaxyMap } from '@engine/games/kotor/menu/MenuGalaxyMap';
import { MenuInventory } from '@engine/games/kotor/menu/MenuInventory';
import { MenuInventory as TSLMenuInventory } from '@engine/games/tsl/menu/MenuInventory';
import { MenuEquipment as TSLMenuEquipment } from '@engine/games/tsl/menu/MenuEquipment';
import { MenuJournal } from '@engine/games/kotor/menu/MenuJournal';
import { MenuJournal as TSLMenuJournal } from '@engine/games/tsl/menu/MenuJournal';
import { MenuMap } from '@engine/games/kotor/menu/MenuMap';
import { MenuMessages } from '@engine/games/kotor/menu/MenuMessages';
import { MenuMessages as TSLMenuMessages } from '@engine/games/tsl/menu/MenuMessages';
import { MenuOptions } from '@engine/games/kotor/menu/MenuOptions';
import { MenuOptions as TSLMenuOptions } from '@engine/games/tsl/menu/MenuOptions';
import { MenuPartySelection } from '@engine/games/kotor/menu/MenuPartySelection';
import { MenuPartySelection as TSLMenuPartySelection } from '@engine/games/tsl/menu/MenuPartySelection';
import { MenuStatusSummary } from '@engine/games/kotor/menu/MenuStatusSummary';
import { MenuStatusSummary as TSLMenuStatusSummary } from '@engine/games/tsl/menu/MenuStatusSummary';
import { MenuStore } from '@engine/games/kotor/menu/MenuStore';
import { MenuStore as TSLMenuStore } from '@engine/games/tsl/menu/MenuStore';

const gs = GameState as any;

const control = (over: any = {}): any => ({
  extent: { left: 0, top: 0, width: 100, height: 22 }, shown: true, words: '', listeners: {} as any, clicks: 0, borderAlpha: 1,
  defaultColor: { r: 1, g: 1, b: 1, setRGB(){} },
  text: { color: { clone: () => ({}) } },
  show(){ this.shown = true; },
  hide(){ this.shown = false; },
  isVisible(){ return this.shown; },
  setText(text: any){ this.words = String(text); },
  getText(){ return this.words; },
  setTextColor(...rgb: number[]){ this.colour = rgb; },
  setBorderColor(...rgb: number[]){ this.border = rgb; },
  setHighlightColor(...rgb: number[]){ this.highlight = rgb; },
  setItem(){}, setItems(items: any[]){ this.items = items; }, setProtoBuilder(){}, setSelectOnLeftClick(){},
  showBorder(){ this.framed = true; }, hideBorder(){ this.framed = false; }, enableBorder(){},
  enableHighlight(){}, disableHighlight(){}, setValue(){}, setPulsingAlpha: jest.fn(),
  resizeControl(){}, placeText(){}, updateTextGeometry(){},
  addEventListener(name: string, fn: any){ (this.listeners[name] ??= []).push(fn); return this; },
  fire(name: string){ for(const fn of this.listeners[name] ?? []) fn({ stopPropagation(){} }); },
  click(){ this.clicks++; this.fire('click'); },
  offset: {},
  onHoverIn(){},
  chrome: { material: { uniforms: { hovered: { value: 0 } } } },
  ...over,
});

/** A menu whose controls exist as soon as they are asked for. */
const withControls = (menu: any) => new Proxy(menu, {
  get(target, key){
    if(typeof key === 'string' && target[key] === undefined && /^(BTN|LBL|LBLH|LB|_3D)_/.test(key)) target[key] = control();
    return Reflect.get(target, key);
  },
});

let sounds: string[];
beforeEach(() => {
  sounds = [];
  gs.GameKey = GameEngineType.KOTOR;
  gs.module = { filename: 'danm13', area: {} };
  gs.TLKManager = { GetStringById: (id: number) => ({ Value: 'text' + id }) };
  gs.guiAudioEmitter = { playSoundFireAndForget: (name: string) => { sounds.push(name); } };
  gs.TutorialManager = undefined;
  jest.spyOn(GameMenu.prototype, 'menuControlInitializer').mockResolvedValue(undefined as never);
  jest.spyOn(GameMenu.prototype, 'show').mockImplementation(() => {});
  jest.spyOn(GameMenu.prototype, 'hide').mockImplementation(() => {});
  jest.spyOn(GameMenu.prototype, 'recalculatePosition').mockImplementation(() => {});
});
afterEach(() => { jest.restoreAllMocks(); });

it('the inventory icon pulses while the party holds something not looked at', () => {
  const icon = control();
  const held = [{ newItem: 0 }, { newItem: 1 }];
  gs.InventoryManager = { getInventory: () => held };
  pulseInventoryMark(icon);
  expect(icon.setPulsingAlpha).toHaveBeenLastCalledWith(true, false, true);
  held[1].newItem = 0;
  pulseInventoryMark(icon);
  expect(icon.setPulsingAlpha).toHaveBeenLastCalledWith(false, false, true);
});

describe('status summary', () => {
  /** A row of text whose words need `needs` pixels to stay on one line. */
  const textRow = (needs: number) => control({
    extent: { left: 52, top: 0, width: 260, height: 32 },
    words: 'text',
    getIdealHeight(){ return this.guiFont.builtLines.length * 16 + 1; },
    updateTextGeometry(){ this.guiFont = { builtLines: Array(Math.max(1, Math.ceil(needs / this.extent.width))) }; },
  });
  const open = (Menu: any, needs: number) => {
    const menu = new Menu() as any;
    menu.tGuiPanel = control();
    menu.BTN_OK = control();
    for(const name of ['CREDITS', 'XP', 'DARKSIDE', 'LIGHTSIDE', 'NETSHIFT', 'RECEIVED']){
      menu['LBL_' + name] = control({ getFillTextureName: () => name, setFillTextureName: jest.fn(async () => {}) });
      menu[`LBL_${name}_DESC`] = textRow(needs);
    }
    menu.wireControls();
    return menu;
  };

  it('KotOR widens the text until it fits on a line and fits the panel around it', () => {
    const menu = open(MenuStatusSummary, 185);
    menu.setRows([{ row: StatusRow.CREDITS }, { row: StatusRow.XP }]);
    expect([menu.LBL_CREDITS.extent.top, menu.LBL_XP.extent.top, menu.LBL_XP_DESC.extent.top]).toEqual([10, 47, 46]);
    expect(menu.LBL_XP_DESC.extent.width).toBe(190);
    expect([menu.width, menu.height]).toEqual([52 + 190 + 10, 84 + 25]);
    expect(menu.BTN_OK.extent).toMatchObject({ left: 76, top: 77 });
    menu.setRows([{ row: StatusRow.XP }]);
    expect(menu.height).toBe(47 + 25);
  });

  it('TSL starts wider and gives the items received all the lines they need', () => {
    const menu = open(TSLMenuStatusSummary, 1300);
    menu.setRows([{ row: StatusRow.ITEM_RECEIVED }]);
    expect(menu.LBL_RECEIVED_DESC.extent).toMatchObject({ top: 17, width: 450, height: 49 });
    expect([menu.width, menu.height]).toEqual([52 + 450 + 30, 18 + 49 + 42]);
    const short = open(TSLMenuStatusSummary, 40);
    short.setRows([{ row: StatusRow.XP }]);
    expect(short.width).toBe(52 + 225 + 30);
  });

  it('the net alignment change wears the icon of the side it went to', () => {
    const menu = open(TSLMenuStatusSummary, 40);
    menu.setRows([{ row: StatusRow.NET_SHIFT }], true);
    expect(menu.LBL_NETSHIFT.setFillTextureName).toHaveBeenLastCalledWith('LIGHTSIDE');
    menu.setRows([{ row: StatusRow.NET_SHIFT }], false);
    expect(menu.LBL_NETSHIFT.setFillTextureName).toHaveBeenLastCalledWith('DARKSIDE');
  });
});

describe('journal', () => {
  const open = async (Menu: any) => {
    const entry = (name: string): any => ({ isNew: true, name, isComplete: () => name === 'done', getEntryText: () => name });
    const entries = [entry('a'), entry('b'), entry('done')];
    gs.JournalManager = { Entries: entries, SortOrder: 0, compareReceived: () => 0 };
    const menu = withControls(new Menu());
    menu.manager = { MenuTop: control() };
    menu.LB_ITEMS.setItems = function(items: any[]){
      this.children = items.map((node) => control({ node }));
      if(items.length) this.onSelected(items[0], this.children[0]);
    };
    await menu.menuControlInitializer();
    menu.updateList();
    return { menu, entries };
  };

  it.each([['KotOR', MenuJournal], ['TSL', TSLMenuJournal]])('%s: the quest first shown has been looked at', async (_name, Menu) => {
    const { menu, entries } = await open(Menu);
    menu.hide();
    expect(entries.map((e) => e.isNew)).toEqual([false, true, true]);
  });

  it('TSL: a new quest loses its colour on moving off it, though it stays new until the list changes', async () => {
    const { menu, entries } = await open(TSLMenuJournal);
    const [first, second] = menu.LB_ITEMS.children;
    expect(first.border).toEqual([0.95, 0.66, 0.3]);
    menu.LB_ITEMS.onSelected(entries[1], second);
    expect(first.border).toEqual([0.05, 0.35, 0.27]);
    expect(first.highlight).toEqual([0.7, 0.7, 0.6]);
    expect(second.border).toEqual([0.95, 0.66, 0.3]);
    expect(entries[0].isNew).toBe(true);
  });

  it('TSL hands the sort over to the other list; KotOR only names it', async () => {
    const tsl = (await open(TSLMenuJournal)).menu;
    tsl.sort = 1;
    tsl.BTN_SWAPTEXT.click();
    expect(tsl.sort).toBe(1);
    const k1 = (await open(MenuJournal)).menu;
    k1.sort = 1;
    k1.UpdateLabels();
    const sortWords = k1.BTN_SORT.words;
    k1.BTN_SWAPTEXT.click();
    expect(k1.sort).toBe(0);
    expect(k1.LBL_TITLE.words).toBe('text32177 - text32174');
    expect(k1.BTN_SORT.words).toBe(sortWords);
  });
});

it('KotOR greys the map\'s leave buttons in its own colours', () => {
  const menu = withControls(new MenuMap());
  menu.canLeave = false;
  menu.colourLeaveButtons();
  expect(menu.BTN_PRTYSLCT.colour).toEqual([0, 0.33, 0.49]);
  expect(menu.BTN_PRTYSLCT.border).toEqual([0.35, 0.35, 0.35]);
});

it('the planet before goes from the galaxy map even when the next has no model', () => {
  const menu = withControls(new MenuGalaxyMap());
  const old = { dispose: jest.fn() };
  menu._3dViewPlanet = { removeModel: jest.fn() };
  menu._3dViewPlanetModel = old;
  jest.spyOn(Planetary, 'GetPlanetByIndex').mockReturnValue({ getName: () => '', getDescription: () => '', model: '' } as any);
  const getModel = jest.spyOn(Planetary, 'getModel');
  menu.displayPlanet(3, true);
  expect(menu._3dViewPlanet.removeModel).toHaveBeenCalledWith(old);
  expect(old.dispose).toHaveBeenCalled();
  expect(menu._3dViewPlanetModel).toBeUndefined();
  expect(getModel).not.toHaveBeenCalled();
  expect(menu.currentPlanet).toBe(3);
});

describe('options', () => {
  const open = async (Menu: any) => {
    const menu = withControls(new Menu());
    const active: any[] = [];
    menu.manager = { MenuTop: withControls({ onTabOpened(){} }), activeMenus: active, Add: (m: any) => active.push(m), Remove: () => active.pop() };
    await menu.menuControlInitializer();
    let over: any;
    menu.isCursorOver = (btn: any) => btn === over;
    menu.setActiveControl = (btn: any) => { menu.selectedControl = btn; };
    const visit = (under?: string) => {
      over = under && menu[under];
      menu.open();
      const focused = menu.selectedControl;
      menu.selectedControl = menu.BTN_QUIT;
      menu.close();
      return Object.keys(menu).find((key) => key.startsWith('BTN_') && menu[key] === focused);
    };
    return visit;
  };

  it('starts at Load Game each time, or at the button under the mouse', async () => {
    const visit = await open(MenuOptions);
    expect([visit(), visit(), visit('BTN_SOUND')]).toEqual(['BTN_LOADGAME', 'BTN_LOADGAME', 'BTN_SOUND']);
  });

  it('TSL starts at Save Game the first time', async () => {
    const visit = await open(TSLMenuOptions);
    expect([visit(), visit()]).toEqual(['BTN_SAVEGAME', 'BTN_LOADGAME']);
  });
});

describe('inventory and equipment lists', () => {
  const rows = (...items: any[]) => items.map((node) => control({ node, refreshRowChrome: jest.fn() }));

  it('starts at the top, except after using an item', () => {
    const menu = withControls(new MenuInventory());
    const bag = ['a', 'b', 'c'].map((name): any => ({ name, properties: [] }));
    gs.InventoryManager = { getInventory: () => bag };
    gs.PartyManager = { party: [{}], Gold: 0 };
    jest.spyOn(menu, 'UpdateSelected').mockImplementation(() => {});
    const setItems = jest.fn();
    Object.assign(menu.LB_ITEMS, { setItems, children: [], scroll: 2 });
    menu.selected = bag[2];
    menu.populateItemListBox();
    expect(setItems.mock.calls[0][1]).toEqual({ selectIndex: 0 });
    expect(menu.LB_ITEMS.scroll).toBe(0);
    Object.assign(menu, { activatingItem: bag[2], activatedIndex: 2, activatedScroll: 1 });
    bag.pop();
    menu.populateItemListBox(true);
    expect(setItems.mock.calls[1][1]).toEqual({ selectIndex: 1 });
    expect(menu.LB_ITEMS.scroll).toBe(1);
    menu.hide();
    expect(menu.selected).toBeUndefined();
    expect(setItems).toHaveBeenLastCalledWith([]);
  });

  it.each([['inventory', TSLMenuInventory], ['equipment', TSLMenuEquipment]])('TSL %s: an item stops being new on moving off its row', async (_name, Menu) => {
    gs.PartyManager = { AddEventListener(){}, party: [] };
    const menu = withControls(new Menu());
    menu.manager = {};
    menu.bindLockedSlotButton = () => {};
    menu.UpdateSelected = menu.updateSelected = () => {};
    await menu.menuControlInitializer();
    const items = [{ newItem: 1 }, { newItem: 1 }];
    const [first, second] = menu.LB_ITEMS.children = rows(...items);
    menu.LB_ITEMS.onSelected(items[0], first);
    expect(items[0].newItem).toBe(1);
    menu.LB_ITEMS.onSelected(items[1], second);
    expect(items.map((item) => item.newItem)).toEqual([0, 1]);
    expect(first.refreshRowChrome).toHaveBeenCalled();
  });
});

describe('party selection', () => {
  const open = (Menu: any) => {
    const menu = new Menu() as any;
    for(const name of ['BTN_ACCEPT', 'BTN_BACK', 'LBL_NPC_NAME', 'LBL_NPC_LEVEL', 'LBL_3D']) menu[name] = control();
    menu.slotState = [0, 1, 2].map((i) => ({ canToggle: i !== 0, pendingSelected: i === 0, forced: i === 0, partyIndex: -1 }));
    menu.showDenyMessage = jest.fn();
    gs.PartyManager = { MaxPartyCount: 3, MaxNPCCount: 2, IsAvailable: (id: number) => id !== 2, party: [] };
    return menu;
  };

  it.each([['KotOR', MenuPartySelection], ['TSL', TSLMenuPartySelection]])('%s: Back is greyed, not gone, when a party has to be picked', (_name, Menu) => {
    const menu = open(Menu);
    const { acceptText: on, disabledText: off } = menu.partyColours();
    menu.close = jest.fn();
    menu.updateBackButton();
    expect(menu.BTN_BACK.colour).toEqual([on.r, on.g, on.b]);
    menu.requireAccept = true;
    menu.updateBackButton();
    expect(menu.BTN_BACK.shown).toBe(true);
    expect(menu.BTN_BACK.colour).toEqual([off.r, off.g, off.b]);
    menu.onBackPressed();
    expect(menu.showDenyMessage).toHaveBeenCalledWith(42405);
    expect(menu.close).not.toHaveBeenCalled();
  });

  it('Add greys only for a full party, and a forced member keeps the button', () => {
    const menu = open(MenuPartySelection);
    const { acceptText: on, disabledText: off } = menu.partyColours();
    menu.selectedNPC = 0;
    menu.setAddRemoveLabel(false);
    expect(menu.BTN_ACCEPT.shown).toBe(true);
    menu.setAddRemoveLabel(true);
    expect(menu.BTN_ACCEPT.colour).toEqual([on.r, on.g, on.b]);
    menu.selectedCount = 2;
    menu.setAddRemoveLabel(true);
    expect(menu.BTN_ACCEPT.colour).toEqual([off.r, off.g, off.b]);
    menu.setAddRemoveLabel(false);
    expect(menu.BTN_ACCEPT.colour).toEqual([on.r, on.g, on.b]);
  });

  it('TSL greys Add and Remove, and says why, when the party can\'t change', () => {
    const menu = open(TSLMenuPartySelection);
    const { disabledText: off } = menu.partyColours();
    menu.canModify = false;
    menu.setAddRemoveLabel(false);
    expect(menu.BTN_ACCEPT.colour).toEqual([off.r, off.g, off.b]);
    menu.selectedNPC = -1;
    menu.onToggleFocused();
    menu.onClickNpc(2);
    expect(menu.showDenyMessage.mock.calls).toEqual([[108426], [108426]]);
  });

  it('TSL frames every portrait, KotOR only the picked ones', () => {
    const frames = (Menu: any) => {
      const menu = open(Menu);
      const buttons = [0, 1, 2].map(() => Object.assign(Object.create(GUIControl.prototype), control()));
      menu.getControlByName = (name: string) => buttons[Number(name.slice(-1))];
      menu.updateSelectionHighlight();
      return buttons.map((btn) => btn.framed);
    };
    expect(frames(MenuPartySelection)).toEqual([true, false, false]);
    expect(frames(TSLMenuPartySelection)).toEqual([true, true, true]);
  });

  it('TSL: Y hands control to the next member standing', () => {
    const menu = open(TSLMenuPartySelection);
    const member = (dead: boolean) => ({ isDead: () => dead });
    const SwitchLeaderAtIndex = jest.fn();
    Object.assign(gs.PartyManager, { party: [member(false), member(true), member(false)], SwitchLeaderAtIndex });
    menu.triggerControllerYPress();
    expect(SwitchLeaderAtIndex).toHaveBeenCalledWith(2);
    expect(sounds).toEqual(['gui_scroll']);
  });

  it('has its own tutorial', async () => {
    const menu = open(MenuPartySelection);
    const showWindow = jest.fn();
    gs.TutorialManager = { showWindow };
    gs.PartyManager.SaveSpawnedMembers = async () => {};
    menu.playerLeadsOnOpen = false;
    for(const name of ['initSlotState', 'updateCanModify', 'initPortraits', 'updateCount', 'updateSelectionHighlight', 'onEnterNPC']) menu[name] = async () => {};
    await menu.show();
    expect(showWindow).toHaveBeenCalledWith(41);
  });
});

describe('store', () => {
  it('buying and selling each have their sound', () => {
    const menu = withControls(new MenuStore());
    menu.storeObject = { removeItem: (item: any) => item, addItem(){} };
    menu.getItemBuyPrice = menu.getItemSellPrice = () => 5;
    menu.show = () => {};
    gs.PartyManager = { Gold: 4, AddGold(){}, getCurrentPlayer(){} };
    gs.InventoryManager = { acquireItem(){}, removeItem(){} };
    const item = { isInfinite: () => false };
    menu.buyItem(item);
    expect(sounds).toEqual([]);
    gs.PartyManager.Gold = 5;
    menu.buyItem(item);
    menu.sellItem(item);
    expect(sounds).toEqual(['gui_invadd', 'gui_invdrop']);
  });

  it('TSL starts each visit with everything on show', () => {
    const menu = withControls(new TSLMenuStore());
    menu.filter = 2;
    jest.spyOn(MenuStore.prototype, 'open').mockImplementation(() => {});
    menu.open();
    expect(menu.filter).toBe(0);
  });
});

it('TSL quick character: Start goes on, and cancels at the last step', () => {
  const menu = withControls(new TSLCharGenQuickPanel());
  gs.CharGenManager = { quickStep: 1 };
  menu.triggerControllerStartPress();
  gs.CharGenManager.quickStep = 3;
  menu.triggerControllerStartPress();
  expect([menu.BTN_STEPNAME1.clicks, menu.BTN_STEPNAME3.clicks, menu.BTN_CANCEL.clicks]).toEqual([1, 0, 1]);
});

it.each([['KotOR', MenuMessages, 'X'], ['TSL', TSLMenuMessages, 'Y']])('%s messages: the hidden presses', async (_name, Menu, button) => {
  const menu = withControls(new Menu());
  jest.spyOn(GameMenu.prototype, 'triggerControllerAPress').mockImplementation(() => {});
  jest.spyOn(GameMenu.prototype, 'triggerControllerYPress').mockImplementation(() => {});
  for(const name of ['setupMessageList', 'updateListVisibility', 'padStepButtons', 'show']) menu[name] = () => {};
  menu.manager = {};
  await menu.menuControlInitializer();
  const AddMessage = jest.fn();
  gs.FeedbackMessageManager = { AddMessage };
  gs.cameraHsMode = 0;
  const press = (name: string) => menu[`triggerController${name}Press`]();
  for(const name of [button, 'DUp', button, 'DUp', 'A']) press(name);
  expect(gs.cameraHsMode).toBe(0);
  press(button);
  expect(gs.cameraHsMode).toBe(1);
  expect((AddMessage.mock.calls[0] as any[])[0]).toContain('Chewie');
});
