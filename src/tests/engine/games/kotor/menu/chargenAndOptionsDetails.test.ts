/**
 * Details of the character creation, level-up and options screens: what they
 * open on, what their buttons say and refuse, and the sounds they make.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { CharGenAttribute } from '@core/enums/chargen/CharGenAttribute';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GUIControlTypeMask } from '@core/enums/gui/GUIControlTypeMask';
import { GUIKeyMapItem } from '@engine/games/kotor/gui/GUIKeyMapItem';
import { CharGenAbilities } from '@engine/games/kotor/menu/CharGenAbilities';
import { CharGenClass } from '@engine/games/kotor/menu/CharGenClass';
import { CharGenFeats } from '@engine/games/kotor/menu/CharGenFeats';
import { CharGenQuickPanel } from '@engine/games/kotor/menu/CharGenQuickPanel';
import { CharGenSkills } from '@engine/games/kotor/menu/CharGenSkills';
import { MenuKeyboardMapping } from '@engine/games/kotor/menu/MenuKeyboardMapping';
import { MenuPowerLevelUp } from '@engine/games/kotor/menu/MenuPowerLevelUp';
import { styleSelectButton, TLK_FEAT } from '@engine/games/kotor/menu/skillFlowScreen';
import { CharGenFeats as TSLCharGenFeats } from '@engine/games/tsl/menu/CharGenFeats';
import { GameMenu } from '@engine/gui';
import { GUISlider } from '@engine/gui/GUISlider';
import { SkillFlowStatus } from '@engine/gui/proto-item/protoItemVisuals';
import { LevelUpManager } from '@engine/managers/LevelUpManager';
import { createEmptyDraft } from '@engine/rules/levelUp';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
let sounds: string[];
let listed: { message: string; items: any[] }[];

const bare = (Type: any, over: any = {}): any => {
  const menu = Object.create(Type.prototype);
  for(const [key, value] of Object.entries(over)) Object.defineProperty(menu, key, { value, writable: true, configurable: true });
  return menu;
};

/** A stand-in control that records what the menu does to it. */
const control = (over: any = {}): any => ({
  handlers: {} as Record<string, (e?: any) => void>, visible: true, pulsing: false, textColor: null, borderColor: null,
  addEventListener(name: string, handler: any){ this.handlers[name] = handler; },
  fire(name: string){ this.handlers[name]?.({ stopPropagation(){} }); },
  show(){ this.visible = true; }, hide(){ this.visible = false; },
  setText(text: any){ this.text = String(text); },
  setTextPulsing(on: boolean){ this.pulsing = on; },
  setTextColor(...rgb: number[]){ this.textColor = rgb; },
  setBorderColor(...rgb: number[]){ this.borderColor = rgb; },
  setHighlightColor(...rgb: number[]){ this.highlightColor = rgb; },
  ...over,
});

beforeEach(() => {
  jest.restoreAllMocks();
  sounds = [];
  listed = [];
  G.GameKey = GameEngineType.KOTOR;
  G.guiAudioEmitter = { playSoundFireAndForget: (name: string) => sounds.push(name) };
  G.TLKManager = { GetStringById: (id: number) => ({ Value: `#${id}` }) };
  G.TutorialManager = { showWindow: jest.fn(() => false) };
  G.MenuManager = {
    EnsureSkillInfoMenu: async () => {},
    MenuSkillInfo: { openWithContent: (message: string, items: any[], done: () => void) => { listed.push({ message, items }); done(); } },
  };
  jest.spyOn(GameMenu.prototype, 'menuControlInitializer').mockResolvedValue(undefined as any);
  jest.spyOn(GameMenu.prototype, 'show').mockImplementation(() => {});
});

describe('attributes', () => {
  const NAMES = ['STR', 'DEX', 'CON', 'WIS', 'INT', 'CHA'];
  async function screen(over: any = {}){
    G.CharGenManager = { str: 8, dex: 8, con: 8, wis: 8, int: 8, cha: 8, availPoints: 30 };
    const menu = bare(CharGenAbilities, {
      levelUpMode: false, levelUpPick: -1, levelUpRecommended: CharGenAttribute.CON,
      creature: { str: 14, dex: 12, con: 12, wis: 12, int: 12, cha: 12, classes: [{ str: 15, dex: 14, con: 14, wis: 10, int: 10, cha: 8 }] },
      openOnControl: jest.fn(),
    });
    for(const name of NAMES) for(const part of ['LBL', 'POINTS_BTN', 'MINUS_BTN', 'PLUS_BTN']) menu[`${name}_${part}`] = control();
    for(const name of ['BTN_BACK', 'BTN_ACCEPT', 'BTN_RECOMMENDED', 'REMAINING_SELECTIONS_LBL', 'SELECTIONS_REMAINING_LBL']) menu[name] = control();
    Object.assign(menu, over);
    await menu.menuControlInitializer();
    return menu;
  }
  const pulsing = (menu: any) => NAMES.filter((name) => menu[`${name}_LBL`].pulsing && menu[`${name}_POINTS_BTN`].pulsing);

  it('opens on Strength with its tutorial', async () => {
    const menu = await screen({ selectedAttribute: CharGenAttribute.CHA });
    menu.show();
    expect(menu.selectedAttribute).toBe(CharGenAttribute.STR);
    expect(menu.openOnControl).toHaveBeenCalledWith(menu.STR_POINTS_BTN);
    expect(G.TutorialManager.showWindow).toHaveBeenCalledWith(0x10);
  });

  it('pulses the attribute pointed at', async () => {
    const menu = await screen();
    menu.DEX_POINTS_BTN.fire('hover');
    expect(pulsing(menu)).toEqual(['DEX']);
    menu.WIS_POINTS_BTN.fire('hover');
    menu.DEX_POINTS_BTN.fire('mouseOut');
    expect(pulsing(menu)).toEqual(['WIS']);
    menu.WIS_POINTS_BTN.fire('mouseOut');
    expect(pulsing(menu)).toEqual([]);
    menu.INT_PLUS_BTN.fire('click');
    expect(pulsing(menu)).toEqual(['INT']);
    expect(sounds).toEqual(['gui_scroll']);
  });

  it('takes the recommended scores with no points left only in TSL', async () => {
    const menu = await screen();
    G.CharGenManager.availPoints = 0;
    menu.BTN_RECOMMENDED.fire('click');
    expect(G.CharGenManager.str).toBe(8);
    G.GameKey = GameEngineType.TSL;
    menu.BTN_RECOMMENDED.fire('click');
    expect(G.CharGenManager.str).toBe(15);
  });

  it('at level-up, recommends without moving the highlight and keeps every plus', async () => {
    const menu = await screen({ levelUpMode: true });
    menu.show();
    menu.BTN_RECOMMENDED.fire('click');
    expect([menu.levelUpPick, menu.selectedAttribute]).toEqual([CharGenAttribute.CON, CharGenAttribute.STR]);
    expect(NAMES.filter((name) => menu[`${name}_PLUS_BTN`].visible)).toEqual(NAMES);
    expect(NAMES.filter((name) => menu[`${name}_MINUS_BTN`].visible)).toEqual(['CON']);

    menu.levelUpRecommended = CharGenAttribute.WIS;
    menu.BTN_RECOMMENDED.fire('click');
    expect(menu.levelUpPick).toBe(CharGenAttribute.CON);
  });
});

it('skills: plus and minus also make the scroll sound', async () => {
  const tried: string[] = [];
  const menu = bare(CharGenSkills, {
    COM_PLUS_BTN: control(), COM_MINUS_BTN: control(), selectSkill: () => {},
    tryIncreaseSkill: () => tried.push('up'), tryDecreaseSkill: () => tried.push('down'),
  });
  menu.bindSkillControls();
  menu.COM_PLUS_BTN.fire('click');
  menu.COM_MINUS_BTN.fire('click');
  expect(tried).toEqual(['up', 'down']);
  expect(sounds).toEqual(['gui_scroll', 'gui_scroll']);
});

it('portrait: the character stands in the second idle', async () => {
  const played: unknown[][] = [];
  G.CharGenManager = { quickStep: 0, selectedCreature: { model: { playAnimation: (...args: unknown[]) => played.push(args) } } };
  const open = jest.fn();
  const menu = bare(CharGenQuickPanel, { manager: { CharGenPortCust: { open } }, tGuiPanel: { offset: {}, recalculate(){} } });
  for(const name of ['BTN_STEPNAME1', 'BTN_STEPNAME2', 'BTN_STEPNAME3', 'BTN_BACK']) menu[name] = control({ reattach(){} });
  void menu.menuControlInitializer();
  await Promise.resolve();
  menu.BTN_STEPNAME1.fire('click');
  expect(played).toEqual([['pause2', true]]);
  expect(open).toHaveBeenCalled();
});

describe('feats', () => {
  const feats: any[] = [0, 1, 2, 3].map((id) => ({ id, constant: 'FEAT', name: id, getRecom: () => (id === 2 ? 1 : 0) }));
  /** 0 owned, 1 granted, 2 and 3 on offer as normal feats, one pick. */
  function screen(Type: any = CharGenFeats){
    const cls = { isFeatAvailable: () => true, getFeatStatus: () => 0, id: 0 };
    G.SWRuleSet = { feats };
    G.LevelUpManager = { featChooser: () => ({ hasFeat: () => false }), draft: { normalFeatPicks: 1, bonusFeatPicks: 0 }, draftClass: () => cls };
    const creature: any = {
      feats: [{ id: 0 }, { id: 1 }], getTag: () => '', getMainClass: () => cls,
      getHasFeat(id: number){ return this.feats.some((f: any) => f.id === id); },
      addFeat(f: any){ this.feats.push(f); },
    };
    const menu = bare(Type, {
      creature, levelUpMode: true, chosenFeats: [], grantedFeats: [1], selectionsRemaining: 1,
      manager: { InGameConfirm: { fromStringRef: jest.fn() } }, buildFeatList: () => {},
      canChooseFeat: CharGenFeats.prototype.canChooseFeat,
    });
    return { menu, creature, said: menu.manager.InGameConfirm.fromStringRef as jest.Mock };
  }

  it('say why the highlighted one can not be added or removed', () => {
    const { menu, said } = screen();
    menu.canChooseFeat = (feat: any, spare = 0) => feat.id === 2 && menu.selectionsRemaining + spare > 0;
    const press = (id: number) => { menu.selectedFeat = feats[id]; menu.onSelectButton(); };
    press(0);
    press(1);
    press(3);
    menu.selectionsRemaining = 0;
    press(2);
    expect(said.mock.calls).toEqual([[42182], [42183], [42184], [42530]]);
  });

  it('list the recommended ones, in place of the picks', async () => {
    const { menu, creature } = screen();
    creature.feats.push({ id: 3 });
    menu.chosenFeats = [3];
    menu.canChooseFeat = () => menu.selectionsRemaining > 0;
    menu.applyRecommendedFeats();
    await new Promise((resolve) => setImmediate(resolve));
    expect(menu.chosenFeats).toEqual([2]);
    expect(listed).toEqual([{ message: '#42256', items: [feats[2]] }]);
  });

  it('are granted and listed again each time the step opens in character creation', () => {
    const { menu, creature } = screen();
    G.CharGenManager = {
      selectedCreature: creature,
      applyGrantedFeats: (c: any) => (c.getHasFeat(1) ? [] : (c.addFeat({ id: 1 }), [1])),
    };
    Object.assign(menu, { levelUpMode: false, LB_FEATS: { setProtoBuilder(){} }, pickBudget: () => ({ normal: 1, bonus: 0 }), showGrantedFeats: jest.fn(async () => {}) });
    menu.show();
    menu.show();
    expect(menu.showGrantedFeats.mock.calls).toEqual([[[1]], [[1]]]);
    expect(creature.feats).toEqual([{ id: 1 }]);
  });

  it('are taken away by Back only in TSL', async () => {
    for(const [Type, key, left] of [[CharGenFeats, GameEngineType.KOTOR, 2], [TSLCharGenFeats, GameEngineType.TSL, 0]] as const){
      G.GameKey = key;
      const { menu, creature } = screen(Type);
      Object.assign(menu, { levelUpMode: false, BTN_BACK: control(), close: () => {}, pickBudget: () => ({ normal: 1, bonus: 0 }) });
      await menu.menuControlInitializer();
      menu.BTN_BACK.fire('click');
      expect(creature.feats).toHaveLength(left);
    }
  });
});

describe('Force powers', () => {
  const power = (id: number, prerequisites: number[] = [], light = 0) =>
    ({ id, name: id, label: 'P', userType: 1, prerequisites, guardian: 0, light_recom: light, dark_recom: 0, iconresref: `i${id}` });
  /** 1 known, 2 granted now, 3 and 4 on offer, 5 needs 3, 6 for the main character only. */
  function screen(isPlayer: boolean){
    const spells: any[] = [];
    for(const spell of [power(1), power(2), power(3), power(4, [], 1), power(5, [3]), power(6)]) spells[spell.id] = spell;
    G.SWRuleSet = { spells };
    const draft = createEmptyDraft();
    Object.assign(draft, { classId: 3, newTotalLevel: 5, powerPicksRemaining: 1, grantedSpells: [2] });
    Object.assign(LevelUpManager, { draft, creature: { goodEvil: 80, getHasSpell: (id: number) => id === 1 } });
    jest.spyOn(LevelUpManager, 'isPlayersCharacter').mockReturnValue(isPlayer);
    const said = jest.fn();
    const menu = bare(MenuPowerLevelUp, { manager: { InGameConfirm: { fromStringRef: said } }, buildPowerList: () => {} });
    const press = (id: number) => { menu.selectedFeat = spells[id]; menu.onSelectButton(); };
    return { menu, draft, spells, said, press };
  }

  it('say why the highlighted one can not be added or removed', () => {
    G.GameKey = GameEngineType.TSL;
    const { draft, said, press } = screen(false);
    [1, 2, 5, 6].forEach(press);
    expect(said.mock.calls).toEqual([[42185], [111634], [42186], [42470]]);
    said.mockClear();
    press(3);
    expect(draft.spellsAdded).toEqual([3]);
    press(4);
    press(6);
    expect(said.mock.calls).toEqual([[42529], [42470]]);
  });

  it('list the recommended ones, in place of the picks', async () => {
    const { menu, draft, press } = screen(true);
    press(3);
    menu.applyRecommended();
    await new Promise((resolve) => setImmediate(resolve));
    expect([draft.spellsAdded, draft.powerPicksRemaining]).toEqual([[4], 0]);
    expect(listed.map(({ message, items }) => [message, items.map((item) => [item.getName(), item.getIcon()])])).toEqual([['#42257', [['#4', 'i4']]]]);
  });
});

it('the select button names what it would do and dims when it can not', () => {
  const styled = (status: SkillFlowStatus) => {
    const btn = control();
    styleSelectButton(btn, status, TLK_FEAT);
    return [btn.text, btn.textColor, btn.borderColor];
  };
  const grey = [0.35, 0.35, 0.35];
  expect(styled(SkillFlowStatus.Chosen)[0]).toBe('#38456 #42487');
  expect(styled(SkillFlowStatus.Owned)).toEqual(['#38456 #42487', [0, 0.33, 0.49], grey]);
  expect(styled(SkillFlowStatus.Locked)).toEqual(['#38455 #42487', [0, 0.33, 0.49], grey]);
  G.GameKey = GameEngineType.TSL;
  expect(styled(SkillFlowStatus.Owned)).toEqual(['#38456 #42487', [0.05, 0.35, 0.27], grey]);
  expect(styled(SkillFlowStatus.Locked)).toEqual(['#38455 #42487', [0.05, 0.35, 0.27], grey]);
});

describe('class selection', () => {
  function screen(){
    G.CharGenManager = { hoveredClass: 3, creatures: new Map(), lbl_3d_views: new Map() };
    for(let i = 0; i < 6; i++) G.CharGenManager.lbl_3d_views.set(i, { setSize(){}, render(){} });
    const controls: Record<string, any> = {};
    for(let i = 1; i <= 6; i++){
      const big = i === 1 ? 10 : 0;
      for(const name of [`_3D_MODEL${i}`, `BTN_SEL${i}`]){
        controls[name] = control({
          hover: false, extent: { left: 100 * i - big, top: 128 - big, width: 75 + big * 2, height: 193 + big * 2 },
          resizeControl(){}, recalculate(){}, markChromeNeedsUpdate(){}, onHoverOut(){ this.hover = false; },
        });
      }
    }
    const menu = bare(CharGenClass, {
      _modelCenters: [], _btnCenters: [], _baseExtentsCaptured: false, _paneGrowth: [0, 0, 0, 0, 0, 0],
      _baseModelExtent: {}, _baseBtnExtent: {}, _hoverModelExtent: {}, _hoverBtnExtent: {},
      activeControls: [], getControlByName: (name: string) => controls[name], openOnControl: jest.fn(), bVisible: true,
      LBL_DESC: control(), LBL_CLASS: control(), BTN_SEL1: controls.BTN_SEL1,
    });
    jest.spyOn(GameMenu.prototype, 'update').mockImplementation(() => {});
    G.TLKManager.TLKStrings = new Proxy({}, { get: (_, id) => ({ Value: `#${String(id)}` }) });
    const width = (slot: number) => controls[`BTN_SEL${slot}`].extent.width;
    return { menu, controls, width };
  }

  it('opens on the first class at full size', () => {
    const { menu, width } = screen();
    menu.show();
    expect(menu.openOnControl).toHaveBeenCalledWith(menu.BTN_SEL1);
    expect([G.CharGenManager.hoveredClass, width(1), width(2)]).toEqual([0, 95, 75]);
    menu.update(0.01);
    expect(menu.LBL_CLASS.text).toMatch(/^#/);
  });

  it('changes over a quarter of a second at any frame rate, and only for another class', () => {
    const { menu, controls, width } = screen();
    menu.show();
    controls.BTN_SEL2.hover = true;
    menu.update(0.125);
    expect([width(1), width(2)]).toEqual([85, 85]);
    controls.BTN_SEL2.hover = false;
    for(let i = 0; i < 13; i++) menu.update(0.01);
    expect([width(1), width(2)]).toEqual([75, 95]);
    menu.update(1);
    expect([G.CharGenManager.hoveredClass, width(2)]).toEqual([1, 95]);
  });

  it('shrinks the class while Back has the focus and keeps its text', () => {
    const { menu, controls, width } = screen();
    menu.BTN_BACK = control({ hover: false });
    menu.show();
    menu.update(0.01);
    const text = menu.LBL_CLASS.text;
    menu.BTN_BACK.hover = true;
    menu.update(1);
    expect([width(1), menu.LBL_CLASS.text]).toEqual([75, text]);
    menu.BTN_BACK.hover = false;
    menu.update(1);
    expect(width(1)).toBe(75);
    controls.BTN_SEL1.hover = true;
    menu.update(1);
    expect(width(1)).toBe(95);
  });
});

describe('key mapping', () => {
  it('a click on another row while one waits only selects it', () => {
    const row = (remappable: boolean): any => ({ node: { remappable }, waiting: false, setCapturing(on: boolean){ this.waiting = on; } });
    const [first, second, fixed] = [row(true), row(true), row(false)];
    const selected: any[] = [];
    const menu = bare(MenuKeyboardMapping, { capturing: false, captureItem: undefined, LST_EventList: { clearSelection(){}, select: (item: any) => selected.push(item) } });
    menu.pressRow(fixed);
    expect(menu.capturing).toBe(false);
    menu.pressRow(first);
    menu.pressRow(first);
    expect([menu.capturing, first.waiting, selected.length]).toEqual([true, true, 0]);
    menu.pressRow(second);
    expect([menu.capturing, first.waiting, second.waiting]).toEqual([false, false, false]);
    menu.pressRow(first);
    menu.pressRow(fixed);
    expect(menu.capturing).toBe(false);
    expect(selected).toEqual([second, fixed]);
  });

  it('rows are two framed lines tall, and fixed ones dimmed', () => {
    const row = bare(GUIKeyMapItem, { node: { remappable: false }, buttonLabel: control(), buttonKey: control() });
    const list = (dimension: number): any => ({ getFontHeight: () => 16, protoItem: { border: { dimension }, highlight: { dimension } } });
    expect([row.getProtoBaseExtent(list(14)).height, row.getProtoBaseExtent(list(16)).height]).toEqual([60, 64]);
    row.applyBindingColors();
    expect([row.buttonLabel.textColor, row.buttonLabel.borderColor]).toEqual([[0, 0.33, 0.49], [0.35, 0.35, 0.35]]);
    G.GameKey = GameEngineType.TSL;
    row.applyBindingColors();
    expect(row.buttonLabel.textColor).toEqual([0.4, 0.4, 0.3]);
  });
});

describe('keys on the options screens', () => {
  it('move a slider by one unit', () => {
    const slider = bare(GUISlider, { objectType: GUIControlTypeMask.GUIControl | GUIControlTypeMask.GUISlider, direction: 0, value: 0.5, maxValue: 100, setValue(value: number){ this.value = value; } });
    const menu = bare(GameMenu, { getPadFocus: () => slider });
    menu.padNavigate('right');
    expect(slider.value).toBe(0.51);
    menu.padNavigate('left');
    menu.padNavigate('left');
    expect(slider.value).toBe(0.49);
    expect(sounds).toEqual(Array(3).fill('gui_scroll'));
  });

  it('turn a checkbox with its own sound', () => {
    const menu = bare(GameMenu);
    const press = (type: number, clickSound: string) => menu.activatePadControl({ objectType: GUIControlTypeMask.GUIControl | type, clickSound, click(){} });
    press(GUIControlTypeMask.GUICheckBox, 'gui_check');
    press(GUIControlTypeMask.GUIButton, 'gui_click');
    expect(sounds).toEqual(['gui_check', 'gui_click']);
  });
});
