/**
 * Small behaviour of the in-game screens of both games: turning the character,
 * what the abilities screen remembers, the equipment slots, containers, the
 * credits and the pause banner.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
const mockCanEquip = jest.fn((..._args: any[]) => true);
jest.mock('@engine/menu/actionMenuUsable', () => ({
  ...(jest.requireActual('@engine/menu/actionMenuUsable') as any),
  canCreatureEquipItem: (...args: any[]) => mockCanEquip(...args),
}));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { KeyMapAction } from '@core/enums/controls/KeyMapAction';
import { MenuContainerMode } from '@core/enums/gui/MenuContainerMode';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { AutoPauseState } from '@engine/enums/engine/AutoPauseState';
import { ActionMenuManager } from '@engine/menu/ActionMenuManager';
import { Mouse } from '@engine/controls/Mouse';
import { IngameControls } from '@engine/controls/IngameControls';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { AudioLoader } from '@engine/audio/AudioLoader';
import { GameMenu } from '@engine/gui/GameMenu';
import { GUIControl } from '@engine/gui/GUIControl';
import { GUIItemNone } from '@engine/gui/proto-item/GUIItemNone';
import { Item } from '@engine/module/Item';
import { getEquipScreenDamageRange, getItemEquipCanUse } from '@engine/games/equipmentMenu';
import { labelChangeButtons, statBonusColour } from '@engine/games/characterMenu';
import { MenuAbilities } from '@engine/games/kotor/menu/MenuAbilities';
import { MenuCharacter } from '@engine/games/kotor/menu/MenuCharacter';
import { MenuCredits } from '@engine/games/kotor/menu/MenuCredits';
import { MenuContainer } from '@engine/games/kotor/menu/MenuContainer';
import { MenuEquipment } from '@engine/games/kotor/menu/MenuEquipment';
import { MenuEquipment as TSLMenuEquipment } from '@engine/games/tsl/menu/MenuEquipment';
import { InGamePause } from '@engine/games/kotor/menu/InGamePause';
import { InGamePause as TSLInGamePause } from '@engine/games/tsl/menu/InGamePause';

const gs = GameState as any;
const Slot = ModuleCreatureArmorSlot;

const control = (over: any = {}): any => ({
  extent: { left: 0, top: 104, width: 10, height: 10 }, borderAlpha: 1, fill: '', words: '', colour: undefined as any, shown: true, listeners: {} as any,
  show(){ this.shown = true; },
  hide(){ this.shown = false; },
  isVisible(){ return this.shown; },
  recalculate(){},
  setText(text: any){ this.words = String(text); },
  setTextColor(r: number, g: number, b: number){ this.colour = { r, g, b }; },
  setItem(item: any){ this.item = item; },
  getFillTextureName(){ return this.fill; },
  setFillTextureName(name: string){ this.fill = name; },
  setPulsingAlpha: jest.fn(),
  setTooltipText(text: string){ this.help = text; return this; },
  setKeymapAction(key: any){ this.key = key; return this; },
  addEventListener(name: string, fn: any){ (this.listeners[name] ??= []).push(fn); return this; },
  fire(name: string){ for(const fn of this.listeners[name] ?? []) fn({ stopPropagation(){} }); },
  ...over,
});

let sounds: string[];
beforeEach(() => {
  sounds = [];
  gs.GameKey = GameEngineType.KOTOR;
  gs.module = { filename: 'danm13', area: {} };
  gs.TLKManager = { GetStringById: (id: number) => ({ Value: 'text' + id }) };
  gs.guiAudioEmitter = { playSoundFireAndForget: (name: string) => { sounds.push(name); } };
  gs.TutorialManager = undefined;
});
afterEach(() => {
  jest.restoreAllMocks();
  mockCanEquip.mockImplementation(() => true);
  Mouse.clearButtonState();
});

describe('character screen', () => {
  const screen = () => {
    const menu = new MenuCharacter() as any;
    menu.BTN_3DCHAR = control();
    menu.char = { rotation: { z: 0 }, update(){} };
    menu.bindPortraitTurning();
    menu.turned = () => Math.round(menu.portraitYaw * 180 / Math.PI);
    return menu;
  };

  it('turns the model one way with the left button and the other with the right, ten times a second', () => {
    const menu = screen();
    Mouse.leftDown = true;
    menu.BTN_3DCHAR.fire('mouseDown');
    expect(menu.turned()).toBe(-10);
    menu.updatePortraitTurn(0.09);
    expect(menu.turned()).toBe(-10);
    menu.updatePortraitTurn(0.02);
    expect(menu.turned()).toBe(-20);
    menu.updatePortraitTurn(0.2);
    expect(menu.turned()).toBe(-40);
    Mouse.leftDown = false;
    menu.updatePortraitTurn(1);
    expect(menu.turned()).toBe(-40);
    Mouse.rightDown = true;
    menu.BTN_3DCHAR.fire('rightMouseDown');
    menu.updatePortraitTurn(0.11);
    expect(menu.turned()).toBe(-20);
  });

  it('a right press reaches the topmost control that takes it', () => {
    const controls = Object.create(IngameControls.prototype) as any;
    const plain = { isVisible: () => true, processEventListener: () => false };
    const hidden = { isVisible: () => false, processEventListener: jest.fn(() => true) };
    const model = { isVisible: () => true, processEventListener: jest.fn((_name: string) => true) };
    const under = { isVisible: () => true, processEventListener: jest.fn(() => true) };
    controls.MenuGetActiveUIElements = () => [plain, hidden, model, under];
    controls.rightDownOnGui();
    expect(model.processEventListener).toHaveBeenCalledWith('rightMouseDown');
    expect(hidden.processEventListener).not.toHaveBeenCalled();
    expect(under.processEventListener).not.toHaveBeenCalled();
    const real = Object.create(GUIControl.prototype) as any;
    real.eventListeners = { rightMouseDown: [] };
    const heard = jest.fn();
    real.addEventListener('rightMouseDown', heard);
    expect(real.processEventListener('rightMouseDown')).toBe(true);
    expect(heard).toHaveBeenCalled();
  });

  it('starts another character facing the player', () => {
    const menu = screen();
    menu._3dView = {};
    menu.attachPortraitCamera = () => {};
    menu.playCharRecAlignmentAnim = () => {};
    gs.Module = { Area: { Creature: class { setAppearance(){} setContext(){} loadModel(){ return new Promise(() => {}); } } } };
    const [bastila, carth] = [{ goodEvil: 50 }, { goodEvil: 50 }];
    menu.updateCharacterPortrait(bastila);
    menu.portraitYaw = 1;
    menu.updateCharacterPortrait(bastila);
    expect(menu.portraitYaw).toBe(1);
    menu.updateCharacterPortrait(carth);
    expect(menu.portraitYaw).toBe(0);
  });

  it('leaves the class line where the layout has it', () => {
    const menu = new MenuCharacter() as any;
    menu.LBL_CLASS1 = control();
    menu.updateClassLabels({ classes: [{ getName: () => 'Soldier', level: 2 }] });
    expect(menu.LBL_CLASS1.words).toBe('Soldier');
    expect(menu.LBL_CLASS1.extent.top).toBe(104);
  });

  it('colours vitality while it holds temporary points', () => {
    const colour = (amount: number) => {
      const menu = new MenuCharacter() as any;
      menu.LBL_VITALITY_STAT = control();
      menu.updateAbility = menu.updateEffectIcons = () => {};
      const zero = () => 0;
      const hero: any = new Proxy({ classes: [], experience: 0,
        effects: amount ? [{ type: GameEffectType.EffectTemporaryHitPoints, getInt: () => amount }] : [] } as any, { get: (t, key) => key in t ? t[key] : zero });
      gs.SWRuleSet = undefined;
      menu.updateCharacterStats(hero);
      return menu.LBL_VITALITY_STAT.colour;
    };
    expect([colour(10), colour(0), colour(-10)]).toEqual([statBonusColour(1), statBonusColour(0), statBonusColour(-1)]);
  });

  it('names the change buttons in KotOR only', () => {
    const menu = { BTN_CHANGE1: control(), BTN_CHANGE2: control() };
    gs.GameKey = GameEngineType.TSL;
    labelChangeButtons(menu);
    expect(menu.BTN_CHANGE1.help).toBeUndefined();
    gs.GameKey = GameEngineType.KOTOR;
    labelChangeButtons(menu);
    expect([menu.BTN_CHANGE1.help, menu.BTN_CHANGE2.help]).toEqual(['text38693', 'text38693']);
    expect([menu.BTN_CHANGE1.key, menu.BTN_CHANGE2.key]).toEqual([KeyMapAction.ChangeChar, undefined]);
  });
});

describe('abilities screen', () => {
  const skills = [{ id: 0 }, { id: 1 }, { id: 2 }];
  const charts: Record<number, any[]> = {
    2: [[{ id: 10 }], [undefined, { id: 11 }]],
    3: [[{ id: 20 }], [{ id: 21 }]],
  };

  const screen = () => {
    const menu = new MenuAbilities() as any;
    menu.LB_ABILITY = control({
      bottomVisibleIndex: 0, children: [], setProtoBuilder(){}, setTopVisible: jest.fn(),
      setItems(items: any[], options?: any){ if(options) this.onSelected(items[options.selectIndex]); },
    });
    menu.getFilteredItems = () => charts[menu.filter] ?? skills;
    menu.updatePowersTab = menu.updateSelectedPortrait = menu.updatePartyMemberButtons = menu.clearDetailPanel = () => {};
    menu.crew = { creature: (): any => undefined, reset(){}, refresh(){} };
    const view = (filter: number) => { menu.filter = filter; menu.updateFilter(); };
    return { menu, view };
  };

  it('goes back to what was chosen in each view, until another character is shown', () => {
    const { menu, view } = screen();
    view(1); menu.selectSkill(skills[2]);
    view(2); menu.selectPower(charts[2][1][1]);
    view(3); menu.selectFeat(charts[3][1][0]);
    view(1); view(2); view(3);
    expect([menu.selectedSkill.id, menu.selectedPower.id, menu.selectedFeat.id]).toEqual([2, 11, 21]);
    expect(menu.LB_ABILITY.setTopVisible).toHaveBeenLastCalledWith(1);
    menu.filter = 1;
    menu.refreshAfterPartyChange();
    view(2); view(3);
    expect([menu.selectedSkill.id, menu.selectedPower.id, menu.selectedFeat.id]).toEqual([0, 10, 20]);
  });
});

describe('equipment screen', () => {
  const weapon = (name: string, wield: number, size: number): any => {
    const item = Object.create(Item.prototype) as any;
    Object.defineProperty(item, 'baseItem', { value: { itemClass: name, weaponSize: size, numDice: 1, dieToRoll: 6 } });
    return Object.assign(item, { properties: [], getWeaponWield: () => wield, getModelVariation: () => 1, getPropertyDescription: () => name, isRangedWeapon: () => false, getAttackBonus: () => 0 });
  };
  const rifle = weapon('rifle', 5, 4);
  const doubleBlade = weapon('double', 3, 3);
  const sword = weapon('sword', 2, 3);
  const pistol = weapon('pistol', 4, 2);

  let worn: Map<number, any>;
  let menu: any;
  let asked: number[];
  let rows: any[];

  const open = (Menu: any = MenuEquipment) => {
    worn = new Map();
    asked = [];
    rows = [];
    menu = new Menu();
    const hero = {
      getHasFeat: () => false, clearAllActions: () => {},
      combatRound: { clearActions: () => {}, getAttackAbilityModifier: () => 0, calculateTwoWeaponModifier: () => 0, getDuelingAttackBonus: () => 0 },
      effects: [] as any[], getRace: () => 6, GetItemInSlot: (slot: number) => worn.get(slot),
      equipItem: async (slot: number, item: any) => { worn.set(slot, item); }, unequipSlot: (slot: number) => { worn.delete(slot); },
      getBaseAttackBonus: () => 1, getSTR: () => 10, getDEX: () => 10, getAC: () => 10, getHP: () => 1, getMaxHP: () => 1, getPortraitResRef: () => 'po',
    };
    menu.getActiveCreature = () => hero;
    for(const name of ['LBL_SLOTNAME', 'BTN_EQUIP', 'LBL_ATKL', 'LBL_ATKR', 'LBL_TOHITL', 'LBL_TOHITR', 'LBL_INV_WEAP_L', 'LBL_INV_WEAP_R', 'LBL_INV_WEAP_L2', 'LBL_INV_WEAP_R2']) menu[name] = control();
    menu.LB_ITEMS = { children: [] as any[], select(){}, setItems(){ rows = []; }, mutate(fill: any){ rows = []; fill({ clear(){}, add: (row: any) => rows.push(row) }); this.children = rows; } };
    menu.updatePartyMemberButtons = () => {};
    gs.InventoryManager = { getInventory: (slot: number) => { asked.push(slot); return [sword]; } };
    gs.FeedbackMessageManager = { GetFeedbackTypeEnabled: () => false };
    gs.MenuManager = { InGameConfirm: { fromStringRef: jest.fn() } };
    return hero;
  };

  it('shows a large or two-handed weapon faded in the off hand too, in each set', () => {
    open();
    for(const big of [rifle, doubleBlade]){
      worn.set(Slot.RIGHTHAND, big);
      menu.updateSlotIcons();
      expect([menu.LBL_INV_WEAP_L.fill, menu.LBL_INV_WEAP_L.borderAlpha]).toEqual([menu.LBL_INV_WEAP_R.fill, 0.25]);
      expect(menu.LBL_INV_WEAP_R.borderAlpha).toBe(1);
    }
    worn.set(Slot.RIGHTHAND, sword);
    worn.set(Slot.LEFTHAND, pistol);
    menu.updateSlotIcons();
    expect([menu.LBL_INV_WEAP_L.fill, menu.LBL_INV_WEAP_L.borderAlpha]).toEqual(['ipistol_001', 1]);

    open(TSLMenuEquipment);
    worn.set(Slot.RIGHTHAND2, rifle);
    menu.updateSlotIcons();
    expect([menu.LBL_INV_WEAP_L2.fill, menu.LBL_INV_WEAP_L2.borderAlpha]).toEqual(['irifle_001', 0.25]);
    expect([menu.LBL_INV_WEAP_L.fill, menu.LBL_INV_WEAP_L.borderAlpha]).toEqual(['iweap_l', 1]);
  });

  it.each([['KotOR', MenuEquipment], ['TSL', TSLMenuEquipment]])('%s: names a slot and lists its items from the start, and again after choosing', (_name, Menu) => {
    open(Menu);
    menu.updateCharacterStats();
    expect([menu.LBL_SLOTNAME.words, asked]).toEqual(['text31380', [Slot.ARMOR]]);
    menu.updateListHover(Slot.RIGHTHAND);
    asked = [];
    menu.updateCharacterStats();
    expect(asked).toEqual([Slot.RIGHTHAND]);
    menu.onSelectSlot(Slot.RIGHTHAND);
    rows = [];
    menu.commitEquipmentSelection();
    expect(rows).toHaveLength(2);
    expect(menu.LBL_SLOTNAME.words).toBe('text31379');
    expect(menu.equipmentSelectionActive).toBe(false);
  });

  it('keeps the confirm button\'s own text', () => {
    open();
    menu.onSelectSlot(Slot.RIGHTHAND);
    expect([menu.BTN_EQUIP.shown, menu.BTN_EQUIP.words]).toEqual([true, '']);
  });

  it('sounds when an item goes on or comes off, and not for one already worn', async () => {
    open();
    menu.onSelectSlot(Slot.RIGHTHAND);
    expect(sounds).toEqual([]);
    await menu.previewEquipSelection(sword);
    await menu.previewEquipSelection(sword);
    expect(sounds).toEqual(['gui_invselect']);
    await menu.previewEquipSelection(new GUIItemNone());
    await menu.previewEquipSelection(new GUIItemNone());
    expect(sounds).toEqual(['gui_invselect', 'gui_invdrop']);
    await menu.previewEquipSelection(Object.assign(Object.create(rifle), { equipCanUse: 3 }));
    expect(sounds).toHaveLength(2);
  });

  it('KotOR pulses the slot frames\' fill', () => {
    open();
    const button = control();
    menu.bindSlotButton(button, Slot.HEAD);
    expect(button.setPulsingAlpha).toHaveBeenCalledWith(true, false, true);
  });

  it('refuses the first off hand beside a large weapon, but opens the second with everything a clash', () => {
    open(TSLMenuEquipment);
    worn.set(Slot.RIGHTHAND, rifle);
    worn.set(Slot.RIGHTHAND2, rifle);
    menu.onSelectSlot(Slot.LEFTHAND);
    expect(gs.MenuManager.InGameConfirm.fromStringRef).toHaveBeenCalledWith(42344);
    expect(menu.equipmentSelectionActive).toBe(false);
    menu.updateListHover(Slot.LEFTHAND);
    expect(rows).toHaveLength(1);
    menu.onSelectSlot(Slot.LEFTHAND2);
    expect(menu.equipmentSelectionActive).toBe(true);
    expect(rows[1].equipCanUse).toBe(3);
  });

  it('a clash goes before not being able to use the item, which can still be hidden', () => {
    const hero: any = open();
    mockCanEquip.mockImplementation(() => false);
    expect(getItemEquipCanUse(pistol, Slot.LEFTHAND, sword, undefined, hero)).toBe(3);
    expect(getItemEquipCanUse(sword, Slot.LEFTHAND, sword, undefined, hero)).toBe(2);
    worn.set(Slot.RIGHTHAND, pistol);
    menu.updateListHover(Slot.LEFTHAND);
    expect(rows[1].equipCanUse).toBe(3);
    gs.FeedbackMessageManager.GetFeedbackTypeEnabled = () => true;
    menu.updateListHover(Slot.LEFTHAND);
    expect(rows).toHaveLength(1);
  });

  it('KotOR shows raised damage in green, TSL never', () => {
    const effect = { type: GameEffectType.EffectDamageIncrease, applied: true, getInt: (i: number) => [2, 1, 28][i] ?? 0 };
    gs.SWRuleSet = { racialTypeCount: 28 };
    const figures = (Menu: any, raise: boolean) => {
      gs.GameKey = Menu === TSLMenuEquipment ? GameEngineType.TSL : GameEngineType.KOTOR;
      const hero = open(Menu);
      if(raise) hero.effects.push(effect);
      worn.set(Slot.RIGHTHAND, sword);
      menu.updateWeaponStatLabels(hero);
      return [getEquipScreenDamageRange(hero as any, sword).better, menu.LBL_ATKR.colour.g === 1 && menu.LBL_ATKR.colour.r === 0];
    };
    expect(figures(MenuEquipment, false)).toEqual([false, false]);
    expect(figures(MenuEquipment, true)).toEqual([true, true]);
    expect(figures(TSLMenuEquipment, true)).toEqual([false, false]);
  });
});

describe('containers', () => {
  class Placeable { inventory: any[] = []; retrieveInventory = jest.fn(); addItem(it: any){ this.inventory.push(it); return it; } signalInventoryDisturbed(){} close(){} }
  class Creature { inventory: any[] = []; retrieveInventory = jest.fn(); }
  let menu: any;

  const open = (container: any) => {
    menu = new MenuContainer();
    for(const name of ['LBL_MESSAGE', 'BTN_OK', 'BTN_GIVEITEMS']) menu[name] = control();
    menu.LB_ITEMS = { noSelect: false, setProtoBuilder(){}, setNoSelectMode(on: boolean){ this.noSelect = on; }, setSelectedIndex: jest.fn(),
      setItems(items: any[], options: any = {}){ this.items = items; if(options.requestNoSelect) this.noSelect = true; } };
    menu.close = jest.fn();
    menu.AttachContainer(container);
    menu.show();
    return menu.LBL_MESSAGE.words;
  };

  beforeEach(() => {
    gs.Module = { Area: { Placeable, Creature } };
    gs.InventoryManager = { getNonQuestInventory: () => ['a', 'b'] };
    jest.spyOn(GameMenu.prototype, 'show').mockImplementation(() => {});
  });

  it('TSL calls an empty body\'s inventory empty, and other containers empty', () => {
    const make = (over: any) => Object.assign(new Placeable(), over);
    expect([open(make({})), open(make({ isBodyBag: true }))]).toEqual(['text394', 'text394']);
    gs.GameKey = GameEngineType.TSL;
    expect([
      open(make({})), open(make({ isBodyBag: true })), open(make({ getAppearance: () => ({ usesearch: true }) })), open(new Creature()),
    ]).toEqual(['text394', 'text119906', 'text119906', 'text119906']);
  });

  it('picks nothing while taking, and one item while giving', () => {
    open(Object.assign(new Placeable(), { inventory: ['x', 'y'] }));
    expect([menu.LB_ITEMS.noSelect, menu.selectedItem]).toEqual([true, null]);
    expect(menu.LB_ITEMS.setSelectedIndex).not.toHaveBeenCalled();
    menu.setMode(MenuContainerMode.GIVE_ITEMS);
    expect([menu.LB_ITEMS.noSelect, menu.selectedItem]).toEqual([false, 'a']);
  });

  it('goes by what was inside when it opened', () => {
    const box = new Placeable();
    open(box);
    box.inventory.push('gift');
    menu.setMode(MenuContainerMode.TAKE_ITEMS);
    expect(menu.LBL_MESSAGE.words).toBe('text394');
    menu.takeAllItems();
    expect(box.retrieveInventory).not.toHaveBeenCalled();
    expect(menu.close).toHaveBeenCalled();
    expect(open(box)).toBe('text393');
    menu.takeAllItems();
    expect(box.retrieveInventory).toHaveBeenCalled();
  });
});

describe('credits', () => {
  const setup = (activeMenus: any[] = []) => {
    const emitter = { play: jest.fn(), stop: jest.fn() };
    jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue({ areaMusicDayAudioEmitter: emitter, setAudioBuffer(){} } as any);
    jest.spyOn(GameMenu.prototype, 'show').mockImplementation(function(this: any){ this.bVisible = true; });
    jest.spyOn(GameMenu.prototype, 'hide').mockImplementation(function(this: any){ this.bVisible = false; });
    const menu = new MenuCredits() as any;
    const title = { playTheme: jest.fn() };
    menu.manager = { MainMenu: title, activeMenus: activeMenus.length ? [title] : [] };
    return { menu, emitter, title };
  };

  it('take their music with them, and the title music comes back', async () => {
    jest.spyOn(AudioLoader, 'LoadMusic').mockResolvedValue(new Uint8Array(4) as never);
    const { menu, emitter, title } = setup([1]);
    menu.bVisible = true;
    await menu.startCreditsMusic();
    expect(emitter.play).toHaveBeenCalledTimes(1);
    menu.hide();
    expect(emitter.stop).toHaveBeenCalledWith(false);
    expect(title.playTheme).toHaveBeenCalledTimes(1);

    const inGame = setup();
    inGame.menu.bVisible = true;
    await inGame.menu.startCreditsMusic();
    inGame.menu.hide();
    expect(inGame.emitter.stop).toHaveBeenCalled();
    expect(inGame.title.playTheme).not.toHaveBeenCalled();
  });

  it('start no music once they are closed', async () => {
    let loaded!: (data: any) => void;
    jest.spyOn(AudioLoader, 'LoadMusic').mockReturnValue(new Promise((resolve) => { loaded = resolve; }) as never);
    const { menu, emitter } = setup();
    menu.bVisible = true;
    const music = menu.startCreditsMusic();
    menu.hide();
    loaded(new Uint8Array(4));
    await music;
    expect(emitter.play).not.toHaveBeenCalled();
  });
});

describe('pause banner', () => {
  const banner = (Type: any, type?: number) => {
    gs.module = { area: { miniGame: type ? { type } : undefined } };
    gs.ResolutionManager = { getViewportWidth: () => 800, getViewportHeight: () => 600 };
    const pause = Object.create(Type.prototype) as any;
    pause.tGuiPanel = { extent: { left: 5, top: 5, width: 200, height: 60 }, recalculate(){} };
    pause.setBannerScale = () => {};
    pause.bannerTop = (offset: number) => offset;
    pause.scale = 1;
    pause.recalculatePosition();
    return { pause, at: [pause.tGuiPanel.extent.left, pause.tGuiPanel.extent.top] };
  };

  it.each([['KotOR', InGamePause], ['TSL', TSLInGamePause]])('%s: is in the middle during a minigame', (_name, Type) => {
    expect(banner(Type, 1).at).toEqual([0, 0]);
    expect(banner(Type, 2).at).toEqual([0, 0]);
    expect(banner(Type).at[0]).toBeGreaterThan(200);
  });

  it('TSL says how to give up a race, or to go on', () => {
    const lines = (type?: number) => {
      const { pause } = banner(TSLInGamePause, type);
      return [pause.getPauseStrRef(AutoPauseState.EnemySighted), pause.shouldShowPressLabel(AutoPauseState.EnemySighted), pause.getPressStrRef()];
    };
    expect(lines(1)).toEqual([1508, true, 136309]);
    expect(lines(2)).toEqual([1508, true, 136318]);
    expect(lines()).toEqual([0xbe5c, false, 136311]);
  });

  it('says an order given during an auto-pause in combat joined the queue', () => {
    const act = (AutoPaused: boolean, clientCombatMode: boolean, use: () => void) => {
      gs.AutoPauseManager = { AutoPaused, CurrentReason: AutoPauseState.CombatRoundEnd };
      gs.ActionMenuManager = ActionMenuManager;
      ActionMenuManager.InitActionMenuPanels();
      ActionMenuManager.oPC = { clientCombatMode } as any;
      ActionMenuManager.ActionPanels.selfPanels[0].addAction({ id: 1, icon: 'a' } as any);
      ActionMenuManager.ActionPanels.targetPanels[0].addAction({ id: 1, icon: 'a' } as any);
      jest.spyOn(ActionMenuManager as any, 'activateMenuItem').mockImplementation(() => {});
      jest.spyOn(ActionMenuManager as any, 'startsCombatMessage').mockReturnValue(false);
      use();
      return gs.AutoPauseManager.CurrentReason;
    };
    const self = () => ActionMenuManager.onSelfMenuAction(0);
    const target = () => ActionMenuManager.onTargetMenuAction(0);
    expect([act(true, true, self), act(true, true, target)]).toEqual([AutoPauseState.ActionAddedToQueue, AutoPauseState.ActionAddedToQueue]);
    expect([act(false, true, self), act(true, false, target)]).toEqual([AutoPauseState.CombatRoundEnd, AutoPauseState.CombatRoundEnd]);
  });
});
