/**
 * Details of the title screen, message boxes, character creation, options and
 * the portraits of the main screen.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { AuroraAnimationFlag } from '@core/enums/animation/AuroraAnimationFlag';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { portraitToolTip } from '@engine/games/characterMenu';
import { CharGenFeats } from '@engine/games/kotor/menu/CharGenFeats';
import { CharGenMain } from '@engine/games/kotor/menu/CharGenMain';
import { CharGenSkills } from '@engine/games/kotor/menu/CharGenSkills';
import { InGameConfirm } from '@engine/games/kotor/menu/InGameConfirm';
import { MainMenu } from '@engine/games/kotor/menu/MainMenu';
import { MainMovies } from '@engine/games/kotor/menu/MainMovies';
import { MainOptions } from '@engine/games/kotor/menu/MainOptions';
import { MenuFeedback } from '@engine/games/kotor/menu/MenuFeedback';
import { MenuGraphics } from '@engine/games/kotor/menu/MenuGraphics';
import { MenuGraphicsAdvanced } from '@engine/games/kotor/menu/MenuGraphicsAdvanced';
import { MenuToolTip } from '@engine/games/kotor/menu/MenuToolTip';
import { MainMovies as TSLMainMovies } from '@engine/games/tsl/menu/MainMovies';
import { MenuGraphics as TSLMenuGraphics } from '@engine/games/tsl/menu/MenuGraphics';
import { GameMenu, createGuiControlStruct } from '@engine/gui';
import { findGuiControl, getGuiControlExtent } from '@engine/gui/guiLayoutEdit';
import { LevelUpManager } from '@engine/managers/LevelUpManager';
import { portraitPauseCycle } from '@engine/module/creature/chargenPauseCycle';
import { GameState } from '@engine/runtime/GameState';
import { SaveSpace } from '@engine/save/SaveSpace';

const G = GameState as any;
let sounds: string[];
let ini: Record<string, any>;

const bare = (Type: any, over: any = {}): any => {
  const menu = Object.create(Type.prototype);
  for(const [key, value] of Object.entries(over)) Object.defineProperty(menu, key, { value, writable: true, configurable: true });
  return menu;
};

/** A stand-in control that records what the menu does to it. */
const control = (over: any = {}): any => ({
  handlers: {} as Record<string, (e?: any) => void>, visible: true, border: {}, extent: {}, widget: {},
  addEventListener(name: string, handler: any){ this.handlers[name] = handler; },
  fire(name: string){ this.handlers[name]?.({ stopPropagation(){} }); },
  show(){ this.visible = true; }, hide(){ this.visible = false; },
  setText(text: any){ this.text = String(text); }, getText(){ return this.text; },
  setTextColor(){}, setItem(item: any){ this.item = item; }, createControl(){ return {}; },
  attachINIProperty(){}, growToText(){}, setValue(value: any){ this.value = value; },
  ...over,
});

/** A menu whose every unnamed control is a stand-in. */
const withControls = (menu: any): any => new Proxy(menu, {
  get(target, key){
    if(typeof key === 'string' && /^(BTN|LBL|LB|CB|SLI)_/.test(key) && !target[key]) target[key] = control();
    return target[key];
  },
});

beforeEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  sounds = [];
  ini = {};
  G.GameKey = GameEngineType.KOTOR;
  G.guiAudioEmitter = { playSoundFireAndForget: (name: string) => sounds.push(name) };
  G.TLKManager = { GetStringById: (id: number) => ({ Value: `#${id}` }), TLKStrings: [] };
  G.TutorialManager = { showWindow: jest.fn(() => false) };
  G.iniConfig = { getProperty: (key: string) => ini[key], setProperty: (key: string, value: any) => { ini[key] = value; }, save: () => {} };
  jest.spyOn(GameMenu.prototype, 'menuControlInitializer').mockResolvedValue(undefined as any);
  jest.spyOn(GameMenu.prototype, 'show').mockImplementation(() => {});
});

describe('message box', () => {
  /** Characters are 8 wide and lines 16 tall. */
  function box(){
    const list: any = {
      extent: { left: 6, top: 10, width: 278, height: 20 }, padding: 2, scrollbar: { extent: { width: 16 } }, children: [],
      setExtentWidth(n: number){ this.extent.width = n; }, setExtentHeight(n: number){ this.extent.height = n; }, setExtentTop(n: number){ this.extent.top = n; },
      resizeControl(){}, getViewportInnerHeight(){ return this.extent.height; }, getFontHeight: () => 16,
      setItem(text: string){
        const width = this.extent.width - this.scrollbar.extent.width;
        this.children = [{ textSize: { y: Math.ceil(text.length * 8 / width) * 16 }, guiFont: { height: 16 } }];
      },
    };
    const button = (text: string) => control({
      text, border: { inneroffset: 9 }, extent: { left: 94, top: 0, width: 100, height: 22 },
      guiFont: { getWordWidth: (word: string) => word.length * 8 },
      setExtentWidth(n: number){ this.extent.width = n; }, setExtentTop(n: number){ this.extent.top = n; }, setExtentLeft(n: number){ this.extent.left = n; },
      resizeControl(){}, buildText(){},
    });
    const icon = control({ setExtentLeft(n: number){ this.left = n; }, setFillTextureName(name: string){ this.fill = name; } });
    return bare(InGameConfirm, {
      layout: { width: 290, height: 87, listTop: 10, listWidth: 278, listHeight: 20, scrollBarWidth: 16 },
      LB_MESSAGE: list, BTN_OK: button('OK'), BTN_CANCEL: button('Cancel'), LBL_ICON: icon, icon: '',
      tGuiPanel: { extent: {}, resizeControl(){}, recalculate(){} }, showOk: true, showCancel: true,
    });
  }

  it('keeps the layout for a short text', () => {
    const menu = box();
    menu.resizeModal('Quit?');
    expect([menu.width, menu.height, menu.LB_MESSAGE.extent.height]).toEqual([290, 87, 20]);
    expect([menu.BTN_OK.extent.top, menu.BTN_CANCEL.extent.top]).toEqual([34, 58]);
    expect([menu.BTN_OK.extent.left, menu.BTN_OK.extent.width]).toEqual([86, 118]);
  });

  it('is shorter with one button', () => {
    const menu = box();
    menu.showCancel = false;
    menu.resizeModal('Done.');
    expect([menu.height, menu.BTN_OK.visible, menu.BTN_CANCEL.visible]).toEqual([63, true, false]);
  });

  it('grows taller, then wider as well, and scrolls past its limits', () => {
    const menu = box();
    menu.resizeModal('x'.repeat(100));
    expect([menu.width, menu.height]).toEqual([290, 119]);
    menu.resizeModal('x'.repeat(400));
    expect(menu.width).toBeGreaterThan(290);
    expect(menu.LB_MESSAGE.children[0].textSize.y + 2).toBeLessThanOrEqual(menu.LB_MESSAGE.extent.height);
    expect(menu.LB_MESSAGE.scrollbar.extent.width).toBe(0);

    menu.resizeModal('x'.repeat(4000));
    expect(menu.width).toBeGreaterThanOrEqual(440);
    expect(menu.width).toBeLessThan(480);
    expect(menu.height).toBeLessThan(280 + 16);
    expect(menu.LB_MESSAGE.scrollbar.extent.width).toBe(16);
  });

  it('widens a button for its text', () => {
    const menu = box();
    menu.BTN_OK.text = 'x'.repeat(14);
    menu.resizeModal('Quit?');
    expect(menu.BTN_OK.extent.width).toBe(138);
  });

  it('shows the icon of a tutorial above its text', () => {
    const menu = box();
    const rows = [{ message0: '1', message_pc0: '1', icon: 'lbl_iquest' }, { message0: '1', message_pc0: '1', icon: '****' }, { message0: '1', message_pc0: '1', icon: 'uibut_X' }];
    G.TwoDAManager = { datatables: new Map([['tutorial', { rows }]]) };
    menu.showTutorialPage(0, 0);
    expect([menu.LBL_ICON.visible, menu.LBL_ICON.fill, menu.LBL_ICON.left]).toEqual([true, 'lbl_iquest', 129]);
    expect([menu.height, menu.LB_MESSAGE.extent.top]).toEqual([95, 42]);
    menu.showTutorialPage(1, 0);
    expect([menu.LBL_ICON.visible, menu.LB_MESSAGE.extent.top]).toEqual([false, 10]);

    // KotOR II has no pictures of the console's buttons.
    menu.showTutorialPage(2, 0);
    expect(menu.LBL_ICON.visible).toBe(true);
    G.GameKey = GameEngineType.TSL;
    menu.showTutorialPage(2, 0);
    expect(menu.LBL_ICON.visible).toBe(false);
  });
});

describe('title screen', () => {
  it('uses the layout without a size in its name', () => {
    expect(new MainMenu().gui_resref).toBe('mainmenu');
  });

  it('asks for free space and then leaves the game', async () => {
    const free = jest.spyOn(GameFileSystem, 'getFreeSpace');
    free.mockResolvedValue(4802 * 0x4000);
    expect(await SaveSpace.missingMegabytesToPlay()).toBe(0);
    free.mockResolvedValue(undefined);
    expect(await SaveSpace.missingMegabytesToPlay()).toBe(0);

    free.mockResolvedValue(4702 * 0x4000);
    G.TLKManager.GetStringById = (id: number) => ({ Value: `${id} <CUSTOM0> MB` });
    const said: string[] = [];
    const confirm: any = { fromString(text: string){ said.push(text); this.onOk = () => {}; } };
    const left = jest.fn();
    const menu = bare(MainMenu, { bVisible: true, manager: { InGameConfirm: confirm }, onExitPicked: left });
    await menu.checkFreeSpace();
    G.GameKey = GameEngineType.TSL;
    await menu.checkFreeSpace();
    expect(said).toEqual(['47992 1.638 MB', '48737 1.638 MB']);
    confirm.onOk();
    expect(left).toHaveBeenCalledTimes(1);
  });

  it('plays the theme over and over', () => {
    const music = { play: jest.fn() };
    jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue({ areaMusicDayAudioEmitter: music, setAudioBuffer(){} } as any);
    bare(MainMenu, { bgMusicBuffer: new ArrayBuffer(1) }).playTheme();
    expect(music.play).toHaveBeenCalledWith(true);
  });

  it('fades the theme for a moment and stops it before the movie list opens', async () => {
    jest.useFakeTimers();
    const did: string[] = [];
    const music = { fadeOutAndStop: async (seconds: number) => { did.push(`fade ${seconds}`); }, stop: () => did.push('stop') };
    jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue({ areaMusicDayAudioEmitter: music } as any);
    const menu = bare(MainMenu, { bVisible: true, manager: { MainMovies: { open: () => did.push('open') } } });
    const opened = menu.openMovies();
    void menu.openMovies();
    await jest.advanceTimersByTimeAsync(749);
    expect(did).toEqual(['fade 2.5']);
    await jest.advanceTimersByTimeAsync(1);
    await opened;
    expect(did).toEqual(['fade 2.5', 'stop', 'open']);
  });

  it.each([[MainMovies], [TSLMainMovies]])('makes the movie rows 56 tall', async (Type: any) => {
    const row = createGuiControlStruct({ height: 40 });
    const list = control({ defaultColor: {}, protoItem: control({ control: row }) });
    const menu = withControls(bare(Type, { LB_MOVIES: list, populateMovies: async () => {} }));
    await menu.menuControlInitializer();
    expect(getGuiControlExtent(row).height).toBe(56);
  });
});

describe('options', () => {
  it('KotOR sets the option buttons 20 lower than the layout', () => {
    const layout = () => {
      const gff = new GFFObject();
      const field = new GFFField(GFFDataType.LIST, 'CONTROLS');
      field.addChildStruct(createGuiControlStruct({ tag: 'BTN_SOUND', top: 289 }));
      field.addChildStruct(createGuiControlStruct({ tag: 'BTN_BACK', top: 400 }));
      gff.RootNode.addField(field);
      bare(MainOptions).onMenuGFFLoaded(gff);
      return ['BTN_SOUND', 'BTN_BACK'].map((tag) => getGuiControlExtent(findGuiControl(gff, tag)!).top);
    };
    expect(layout()).toEqual([309, 400]);
    G.GameKey = GameEngineType.TSL;
    expect(layout()).toEqual([289, 400]);
  });

  it.each([[MenuGraphics], [TSLMenuGraphics]])('shadows off takes soft shadows off too', async (Type: any) => {
    const menu = withControls(bare(Type));
    await menu.menuControlInitializer();
    ini['Graphics Options.Soft Shadows'] = 1;
    menu.CB_SHADOWS.onValueChanged(1);
    expect(ini['Graphics Options.Soft Shadows']).toBe(1);
    menu.CB_SHADOWS.onValueChanged(0);
    expect(ini['Graphics Options.Soft Shadows']).toBe(0);
  });

  it('the advanced arrows sound only when the setting changes', async () => {
    const menu = withControls(bare(MenuGraphicsAdvanced, {
      tGuiPanel: { widget: { add(){} } }, draftTextureQuality: 1, draftAnisotropy: 2, draftAntiAlias: 0,
      getMaxTextureQuality: () => 1, getMaxAnisotropy: () => 2, getAvailableAntiAliasModes: () => [0, 2],
      updateTextureQualityLabel(){}, updateAnisotropyLabel(){}, updateAntiAliasLabel(){},
    }));
    await menu.menuControlInitializer();
    for(const name of ['BTN_TEXQUALRIGHT', 'BTN_ANISOTROPYRIGHT', 'BTN_ANTIALIASLEFT']) menu[name].fire('click');
    expect(sounds).toEqual([]);
    for(const name of ['BTN_TEXQUALLEFT', 'BTN_ANISOTROPYLEFT', 'BTN_ANTIALIASRIGHT']) menu[name].fire('click');
    expect(sounds).toEqual(['gui_scroll', 'gui_scroll', 'gui_scroll']);
  });

  it('feedback opens on its first row', () => {
    const setSelectedControl = jest.fn();
    const menu = bare(MenuFeedback, { setupOptions(){}, LB_OPTIONS: { setSelectedControl }, LB_DESC: control() });
    menu.show();
    expect(setSelectedControl).toHaveBeenCalledWith(0);
  });
});

describe('character creation', () => {
  const PLUS = ['COM', 'DEM', 'STE', 'AWA', 'PER', 'REP', 'SEC', 'TRE'];

  function skills(over: any = {}){
    const ranks = [0, 0, 0, 0, 0, 0, 0, 0];
    const creature: any = { skills: ranks.map(() => ({ rank: 2 })), classes: [], getTotalClassLevel: () => 1, getRace: () => 6 };
    G.CharGenManager = {
      selectedCreature: creature, availSkillPoints: 0, skillRankBaseline: [...ranks],
      getMaxSkillPoints: () => 12, getTempSkillRank: (i: number) => ranks[i],
      setTempSkillRank: (i: number, rank: number) => { ranks[i] = rank; }, resetSkillPoints: () => ranks.fill(0),
    };
    const menu = bare(CharGenSkills, { selectSkill(){}, colourSkillRows(){}, ...over });
    for(const name of PLUS){
      menu[`${name}_PLUS_BTN`] = control();
      menu[`${name}_MINUS_BTN`] = control();
    }
    return { menu, creature, ranks };
  }

  it('the skill step starts over with every point, and explains itself', () => {
    const { menu, creature, ranks } = skills();
    ranks[3] = 4;
    menu.show();
    expect(ranks).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(creature.skills.map((skill: any) => skill.rank)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(G.CharGenManager.availSkillPoints).toBe(12);
    expect(G.TutorialManager.showWindow).toHaveBeenCalledWith(0x11);
  });

  it('hides the plus and minus that have nothing to do', () => {
    const { menu, ranks } = skills();
    ranks[0] = 1;
    ranks[1] = 99;
    menu.updateButtonStates();
    expect([menu.COM_PLUS_BTN.visible, menu.COM_MINUS_BTN.visible]).toEqual([true, true]);
    expect([menu.DEM_PLUS_BTN.visible, menu.DEM_MINUS_BTN.visible]).toEqual([false, true]);
    expect([menu.AWA_PLUS_BTN.visible, menu.AWA_MINUS_BTN.visible]).toEqual([true, false]);
  });

  it('the feat step opens on its first feat', () => {
    let atBuild: any = 'unset';
    G.CharGenManager = { selectedCreature: { feats: [] } };
    const menu = bare(CharGenFeats, {
      selectedFeat: { id: 9 }, LB_FEATS: { setProtoBuilder(){} }, revertChosenFeats(){}, collectAndAddGrantedFeats: (): any[] => [],
      pickBudget: () => ({ normal: 1, bonus: 0 }), getFeatItemClass(){}, updateSelectionsLabel(){},
      buildFeatList(){ atBuild = this.selectedFeat; },
    });
    menu.show();
    expect(atBuild).toBeNull();
  });

  function overview(over: any = {}){
    const creature: any = {
      str: 14, dex: 13, con: 12, int: 11, wis: 10, cha: 9, getName: () => 'Rex', getMaxHP: () => 11, getDisplayedAC: () => 12,
      getTotalClassLevel: () => 5, classes: [{ id: 2, level: 2, getName: () => 'Scoundrel' }],
      getFortitudeSave: () => 1, getReflexSave: () => 1, getWillSave: () => 1,
    };
    const custom = {}, quick = {};
    const menu = bare(CharGenMain, {
      manager: { CharGenCustomPanel: custom, CharGenQuickPanel: quick }, getDisplayCreature: () => creature, updateNumbers(){ this.STR_AB_LBL.setText('14'); }, ...over,
    });
    for(const name of ['STR_AB_LBL', 'LBL_VIT', 'LBL_DEF', 'NEW_FORT_LBL', 'LBL_CLASS', 'LBL_LEVEL_VAL']) menu[name] = control();
    return { menu, custom, quick };
  }

  it('shows no numbers until the abilities are settled', () => {
    G.CharGenManager = { selectedClass: 0, customStep: 1 };
    G.TLKManager.TLKStrings = new Proxy([], { get: () => ({ Value: 'Class' }) });
    const { menu, custom, quick } = overview();
    const shown = () => { menu.updateAttributes(); return menu.STR_AB_LBL.text; };
    expect(shown()).toBe('');
    menu.childMenu = custom;
    expect(shown()).toBe('');
    expect(menu.LBL_VIT.text).toBe('');
    G.CharGenManager.customStep = 2;
    expect(shown()).toBe('14');
    G.CharGenManager.customStep = 0;
    menu.childMenu = quick;
    expect(shown()).toBe('14');
  });

  it('levelling up shows the character level, not the class level', () => {
    jest.spyOn(LevelUpManager, 'withDraftApplied').mockImplementation((() => {}) as any);
    (LevelUpManager as any).draft = { classId: 2, newClassLevel: 3, newTotalLevel: 6 };
    const { menu } = overview({ levelUpMode: true });
    menu.updateAttributes();
    expect(menu.LBL_LEVEL_VAL.text).toBe('6');
    G.GameKey = GameEngineType.TSL;
    G.TLKManager.GetStringById = () => ({ Value: 'Level: ' });
    menu.updateAttributes();
    expect(menu.LBL_LEVEL_VAL.text).toBe('Level: 6');
  });

  it('the portrait screen has the character look about every few seconds', () => {
    const played: [string, number][] = [];
    const manager = { addAnimationFlag(){}, createAnimationState: () => ({ loop: false }), playAnimation: (clip: any, flags: number) => played.push([clip.name, flags]) };
    const model: any = { animationManager: manager, resolveAnimation: (name: string) => ({ name }), playAnimation: jest.fn() };
    const creature: any = { model };
    portraitPauseCycle(creature, 0, true, () => 0);
    portraitPauseCycle(creature, 0.9, false, () => 0);
    expect(played).toEqual([]);
    portraitPauseCycle(creature, 0.2, false, () => 0);
    expect(played).toEqual([
      ['listen', AuroraAnimationFlag.QUEUE | AuroraAnimationFlag.FIRE_FORGET],
      ['pause1', AuroraAnimationFlag.QUEUE | AuroraAnimationFlag.REUSE | AuroraAnimationFlag.LOOPING],
    ]);
    portraitPauseCycle(creature, 1.1, false, () => 0.9);
    expect(played[2][0]).toBe('pause2');

    // Another head stands on pause1 at once.
    const next: any = { ...model, playAnimation: jest.fn() };
    creature.model = next;
    portraitPauseCycle(creature, 0.1, false, () => 0);
    expect(next.playAnimation).toHaveBeenCalledWith('pause1', true);
  });
});

describe('portrait tooltip', () => {
  const creature = (over: any = {}): any => ({
    getFullName: () => 'Bastila Shan', getHP: () => 20, getMaxHP: () => 34, getFP: () => 5, getMaxFP: () => 40,
    getTotalClassLevel: () => 2, experience: 1200, ...over,
  });
  beforeEach(() => { G.SWRuleSet = { expTable: { expList: [0, 1000, 3000, 0xFFFFFFFF] } }; });

  it('tells vitality, Force, level and experience to go', () => {
    expect(portraitToolTip(creature())).toBe('Bastila Shan\n#1061: 20/34\n#1060: 5/40\n#32154: 2\n#48459: 1800');
    G.GameKey = GameEngineType.TSL;
    expect(portraitToolTip(creature({ getMaxFP: () => 0 }))).toBe('Bastila Shan\n#1061: 20/34\n#32154: 2\n#109865: 1800');
  });

  it('needs nothing more at the level cap', () => {
    expect(portraitToolTip(creature({ getTotalClassLevel: () => 3, experience: 5000 }))).toMatch(/: 0$/);
  });

  it('follows changes while it is up, for its own control only', () => {
    const mine: any = {}, laid: any[] = [];
    const tip = bare(MenuToolTip, { isVisible: () => true, currentControl: mine, mouseX: 7, mouseY: 9, layOutText: (...args: any[]) => laid.push(args) });
    tip.changeText('new', mine);
    tip.changeText('other', {});
    expect(laid).toEqual([['new', 7, 9]]);
  });
});
