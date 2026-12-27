/**
 * The opening and closing sounds of the in-game screens, the TSL menu bar's
 * party portraits, the fixed captions of the TSL equipment screen, the map
 * notes the player can pick, and the worn items in the workbench's list.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameMenu } from '@engine/gui/GameMenu';
import { LBL_MapView } from '@engine/gui';
import { GUIInventoryItem } from '@engine/gui/proto-item/GUIInventoryItem';
import { GUIWorkbenchItem } from '@engine/gui/proto-item/GUIWorkbenchItem';
import { AreaMap } from '@engine/module/area/AreaMap';
import { PartyManager } from '@engine/managers/PartyManager';
import { MenuTop } from '@engine/games/kotor/menu/MenuTop';
import { MenuStore } from '@engine/games/kotor/menu/MenuStore';
import { MenuGalaxyMap } from '@engine/games/kotor/menu/MenuGalaxyMap';
import { MenuPartySelection } from '@engine/games/kotor/menu/MenuPartySelection';
import { MenuUpgradeItems } from '@engine/games/kotor/menu/MenuUpgradeItems';
import { MenuTop as TSLMenuTop } from '@engine/games/tsl/menu/MenuTop';
import { MenuUpgradeSelect as TSLMenuUpgradeSelect } from '@engine/games/tsl/menu/MenuUpgradeSelect';
import { MenuEquipment as TSLMenuEquipment } from '@engine/games/tsl/menu/MenuEquipment';

const gs = GameState as any;
let sounds: string[];

const control = (left = 0, top = 0, width = 16, height = 16): any => ({
  extent: { left, top, width, height },
  widget: { position: { x: left + width / 2, y: -(top + height / 2) } },
  shown: false, text: '', progress: undefined as number | undefined, fill: '', clicks: [] as any[],
  show(){ this.shown = true; },
  hide(){ this.shown = false; },
  isVisible(){ return this.shown; },
  setText(text: any){ this.text = String(text); },
  setProgress(value: number){ this.progress = value; },
  setPulsingAlpha: jest.fn(),
  setKeymapAction(){ return this; },
  setTooltipText(){ return this; },
  setTooltipVisible(){ return this; },
  setChromeOpacity(){},
  setTextColor(){},
  update: jest.fn(),
  getFillTextureName(){ return this.fill || 'uparrow'; },
  setFillTextureName(name: string){ this.fill = name; },
  addEventListener(type: string, fn: any){ if(type === 'click') this.clicks.push(fn); },
  click(){ for(const fn of this.clicks) fn({ stopPropagation(){} }); },
});

const withControls = (menu: any) => new Proxy(menu, {
  get(target, key){
    if(typeof key === 'string' && target[key] === undefined && /^(BTN|LBL|LBLH|LB|PB)_/.test(key)) target[key] = control();
    return Reflect.get(target, key);
  },
});

beforeEach(() => {
  sounds = [];
  gs.GameKey = GameEngineType.KOTOR;
  gs.guiAudioEmitter = { playSoundFireAndForget: (name: string) => { sounds.push(name); } };
  gs.NWScript = undefined;
  gs.module = { area: { unescapable: false } };
  gs.TLKManager = { GetStringById: (id: number) => ({ Value: id === 32346 ? 'Equipped' : 'text' + id }) };
  gs.PartyManager = PartyManager;
  PartyManager.party = [];
  jest.spyOn(GameMenu.prototype, 'menuControlInitializer').mockResolvedValue(undefined as never);
  jest.spyOn(GameMenu.prototype, 'show').mockImplementation(() => {});
  jest.spyOn(GameMenu.prototype, 'hide').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  gs.guiAudioEmitter = undefined;
});

const TABS = ['MenuMessages', 'MenuJournal', 'MenuMap', 'MenuOptions', 'MenuCharacter', 'MenuAbilities', 'MenuInventory', 'MenuEquipment'];

const buildManager = async (Top: any) => {
  const top = withControls(new Top());
  Object.assign(top, { bindTopHighlight(){}, recalculatePosition(){}, tGuiPanel: { offset: {}, widget: { add(){} } } });
  const manager: any = {
    MenuTop: top,
    activeMenus: [] as any[],
    Add(menu: any){ this.activeMenus.push(menu); },
    Remove(menu: any){ this.activeMenus = this.activeMenus.filter((open: any) => open !== menu); },
    GetCurrentMenu(){ return this.activeMenus[this.activeMenus.length - 1]; },
  };
  top.manager = manager;
  for(const name of TABS){
    manager[name] = new GameMenu();
    manager[name].manager = manager;
    manager[name].childMenu = top;
  }
  await top.menuControlInitializer();
  return { top, manager };
};

describe.each([['KotOR', MenuTop, GameEngineType.KOTOR], ['TSL', TSLMenuTop, GameEngineType.TSL]] as [string, any, any][])('%s: menu sounds', (_name, Top, key) => {
  beforeEach(() => { gs.GameKey = key; });

  it('sounds once as the in-game menu opens and once as it closes, not from tab to tab', async () => {
    const { top, manager } = await buildManager(Top);
    manager.MenuInventory.open();
    expect(sounds).toEqual(['gui_open']);
    top.BTN_EQU.click();
    top.BTN_MAP.click();
    expect(manager.activeMenus).toEqual([manager.MenuMap]);
    expect(sounds).toEqual(['gui_open']);
    manager.MenuMap.close();
    expect(sounds).toEqual(['gui_open', 'gui_close']);
    manager.MenuMap.close();
    expect(sounds).toHaveLength(2);
  });

  it('says nothing for a page of the options', async () => {
    const { manager } = await buildManager(Top);
    const page = new GameMenu() as any;
    page.manager = manager;
    page.open();
    page.close();
    expect(sounds).toEqual([]);
  });

  it.each([['store', MenuStore], ['galaxy map', MenuGalaxyMap]] as [string, any][])('sounds for the %s', async (_screen, Type) => {
    const { manager } = await buildManager(Top);
    gs.MenuManager = manager;
    const menu = new Type();
    menu.manager = manager;
    menu.initializeStoreType = () => {};
    menu.show = menu.hide = () => {};
    menu.open();
    menu.close();
    expect(sounds).toEqual(['gui_open', 'gui_close']);
  });
});

describe('party selection sounds', () => {
  it('are there when a script brings the screen up, not when the player goes to it from the map', async () => {
    const { manager } = await buildManager(MenuTop);
    const menu = new MenuPartySelection() as any;
    menu.manager = manager;
    menu.show = async () => {};
    menu.open();
    menu.close();
    expect(sounds).toEqual([]);
    menu.open('k_script', -1, -1, 0, true);
    menu.close();
    expect(sounds).toEqual(['gui_open', 'gui_close']);
  });
});

describe('TSL menu bar', () => {
  const member = (name: string, over: any = {}): any => ({
    hp: 10, fp: 4, name, dead: false, ready: false, weak: false, effectIconList: [], classes: [{ getName: () => 'Jedi', level: 3 }],
    getName(){ return this.name; }, getPortraitResRef(){ return 'po_' + this.name; },
    getHP(){ return this.hp; }, getMaxHP: () => 20, getFP(){ return this.fp; }, getMaxFP: () => 8,
    isDead(){ return this.dead; }, canLevelUp(){ return this.ready; }, clearVisibleList(){}, isDebilitated(){ return this.weak; },
    ...over,
  });
  let top: any;
  let manager: any;
  let drawn: any[];
  let notice: jest.Mock;

  beforeEach(async () => {
    gs.GameKey = GameEngineType.TSL;
    ({ top, manager } = await buildManager(TSLMenuTop));
    drawn = [];
    gs.JournalManager = { HasNewEntries: () => false };
    // top_p.gui
    const controls: Record<string, any> = {
      LBL_CHAR1: control(548, 479, 70, 70), LBL_CMBTEFCTINC1: control(553, 506, 18, 18), LBL_CMBTEFCTRED1: control(596, 506, 18, 18),
    };
    Object.assign(top, controls);
    top.getControlByName = (name: string) => top[name];
    top.tGuiPanel = { widget: { add: (node: any) => drawn.push(node) } };
    notice = jest.fn();
    manager.InGameConfirm = { fromStringRef: notice };
    manager.MenuPartySelection = new GameMenu();
    jest.spyOn(PartyManager, 'UpdateLeader').mockImplementation(() => {});
    jest.spyOn(PartyManager, 'resetFollowPath').mockImplementation(() => {});
    manager.MenuInventory.bVisible = true;
    manager.activeMenus = [manager.MenuInventory];
    sounds = [];
  });

  const frame = () => manager.MenuInventory.update(0.1);
  const marks = () => [top.LBL_LEVELUP1.shown, top.LBL_DEBILATATED1.shown];
  const arrows = () => drawn.filter((node) => node.visible).length;

  it('keeps the leader\'s bars current while a screen is up', () => {
    const leader = member('exile');
    PartyManager.party = [leader];
    frame();
    expect([top.PB_VIT1.progress, top.PB_FORCE1.progress]).toEqual([50, 50]);
    leader.hp = 20;
    leader.fp = 2;
    frame();
    expect([top.PB_VIT1.progress, top.PB_FORCE1.progress]).toEqual([100, 25]);
  });

  it('marks the leader with the most serious condition, or else the effects', () => {
    const leader = member('exile', { effectIconList: [{ good: true }, { good: true }, { good: false }, {}] });
    PartyManager.party = [leader];
    frame();
    expect(marks()).toEqual([false, false]);
    expect(arrows()).toBe(3);
    leader.weak = true;
    frame();
    expect(marks()).toEqual([false, true]);
    expect(arrows()).toBe(0);
    leader.ready = true;
    frame();
    expect(marks()).toEqual([true, false]);
    leader.dead = true;
    frame();
    expect(marks()).toEqual([false, false]);
    expect(arrows()).toBe(0);
  });

  it('marks the others as soon as they can level up', () => {
    const kreia = member('kreia');
    PartyManager.party = [member('exile'), kreia];
    frame();
    expect(top.LBL_LEVELUP2.shown).toBe(false);
    kreia.ready = true;
    frame();
    expect(top.LBL_LEVELUP2.shown).toBe(true);
  });

  const lead = () => PartyManager.party[0].name;

  it('hands the lead to the next standing members, passing over the fallen', () => {
    PartyManager.party = [member('exile'), member('kreia'), member('atton')];
    top.BTN_CHANGE2.click();
    expect(lead()).toBe('kreia');
    expect(sounds).toEqual(['gui_scroll']);

    PartyManager.party = [member('exile'), member('kreia'), member('atton')];
    top.BTN_CHANGE3.click();
    expect(lead()).toBe('atton');

    PartyManager.party = [member('exile'), member('kreia', { dead: true }), member('atton')];
    top.BTN_CHANGE2.click();
    expect(lead()).toBe('atton');
  });

  it('changes nothing where the turn comes back to the leader or nobody stands', () => {
    sounds = [];
    PartyManager.party = [member('exile'), member('kreia', { dead: true }), member('atton')];
    top.BTN_CHANGE3.click();
    expect(lead()).toBe('exile');
    PartyManager.party = [member('exile', { dead: true }), member('kreia', { dead: true })];
    top.BTN_CHANGE2.click();
    expect(lead()).toBe('exile');
    expect(sounds).toEqual([]);
  });

  it('refuses on the party selection screen and says why', () => {
    PartyManager.party = [member('exile'), member('kreia')];
    manager.activeMenus = [manager.MenuPartySelection];
    top.BTN_CHANGE2.click();
    expect(lead()).toBe('exile');
    expect(notice).toHaveBeenCalledWith(119903);
  });
});

describe('TSL equipment screen', () => {
  it('leaves its captions as the layout has them', () => {
    gs.GameKey = GameEngineType.TSL;
    const menu = withControls(new TSLMenuEquipment());
    const captions: Record<string, string> = { LBL_TITLE: 'Equip', LBL_ATTACKMOD: 'Attack Modifier', LBL_DAMAGE: 'Config 2' };
    for(const [name, text] of Object.entries(captions)) menu[name].setText(text);
    const pc: any = { getName: () => 'Exile', getBaseAttackBonus: () => 3, getSTR: () => 10, getDEX: () => 10, effects: [], getHasFeat: () => false, combatRound: { getAttackAbilityModifier: () => 0, calculateTwoWeaponModifier: () => 0, getDuelingAttackBonus: () => 0 }, GetItemInSlot: (): any => undefined, getAC: () => 10 };
    menu.getActiveCreature = () => pc;
    menu.setStatLabel = jest.fn();
    for(const name of ['updateInventoryDisplay', 'updateList', 'updateSlotIcons', 'updateCharacterStats', 'updatePartyMemberButtons', 'updateListHover']) menu[name] = jest.fn();
    menu.LB_DESC.setItem = menu.LB_ITEMS.setItems = () => {};
    menu.refreshCharacterPanel();
    menu.updateWeaponStatLabels(pc);
    expect(menu.setStatLabel).toHaveBeenCalled();
    for(const [name, text] of Object.entries(captions)) expect(menu[name].text).toBe(text);
  });
});

describe('map notes', () => {
  const note = (name: string, mapNoteEnabled: boolean) => ({ name, mapNoteEnabled, position: { x: 1, y: 1 } });
  const off = note('off', false);
  const on = note('on', true);

  it('are picked only from those switched on, and in the part already seen', () => {
    const map = Object.create(AreaMap.prototype) as any;
    map.mapNotes = [off, on];
    map.isMapPositionExplored = () => true;
    expect(map.getRevealedMapNotes()).toEqual([on]);
    map.isMapPositionExplored = () => false;
    expect(map.getRevealedMapNotes()).toEqual([]);
  });

  it('a click passes over one that is switched off', () => {
    const view = new LBL_MapView({} as any) as any;
    view.areaMap = { isMapPositionExplored: () => true };
    view.mousePosition.set(20, 20);
    view.mapNotes = [off, on].map((gameObject) => ({ position: { x: 20, y: 20 }, userData: { gameObject } }));
    expect(view.onClick()).toBe(on);
    view.mapNotes.pop();
    view.mapNoteSelected = undefined;
    expect(view.onClick()).toBeUndefined();
    expect(view.mapNoteSelected).toBeUndefined();
  });
});

describe('workbench list', () => {
  const worn: any = { getName: () => 'Long Sword' };
  const packed: any = { getName: () => 'Long Sword' };

  it('says which items someone is wearing', () => {
    const text = (node: any) => {
      const row = Object.create(GUIWorkbenchItem.prototype) as any;
      row.node = node;
      row.menu = { sources: [{ item: worn, equipped: true }, { item: packed, equipped: false }] };
      return row.getRowText();
    };
    expect(text(worn)).toBe('Long Sword (Equipped)');
    expect(text(packed)).toBe('Long Sword');
    const plain = Object.create(GUIInventoryItem.prototype) as any;
    plain.node = worn;
    expect(plain.getRowText()).toBe('Long Sword');
  });

  it.each([['KotOR', MenuUpgradeItems, 'LB_ITEMS'], ['TSL', TSLMenuUpgradeSelect, 'LB_UPGRADELIST']] as [string, any, string][])('%s builds its rows that way', async (_name, Type, list) => {
    const menu = withControls(new Type());
    const setProtoBuilder = jest.fn();
    menu[list].setProtoBuilder = setProtoBuilder;
    await menu.menuControlInitializer();
    expect(setProtoBuilder).toHaveBeenCalledWith(GUIWorkbenchItem);
  });
});
