/**
 * Loading, options, combat scripts, Force powers and message boxes in the menus.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GUIControlType } from '@core/enums/gui/GUIControlType';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { AudioLoader } from '@engine/audio/AudioLoader';
import { InGameConfirm } from '@engine/games/kotor/menu/InGameConfirm';
import { MenuGraphicsAdvanced } from '@engine/games/kotor/menu/MenuGraphicsAdvanced';
import { MenuPowerLevelUp } from '@engine/games/kotor/menu/MenuPowerLevelUp';
import { MenuResolutions } from '@engine/games/kotor/menu/MenuResolutions';
import { MenuSaveLoad } from '@engine/games/kotor/menu/MenuSaveLoad';
import { MenuSaveLoad as TSLMenuSaveLoad } from '@engine/games/tsl/menu/MenuSaveLoad';
import { MenuSaveLoadMode } from '@core/enums/gui/MenuSaveLoadMode';
import { MenuScriptSelect } from '@engine/games/kotor/menu/MenuScriptSelect';
import { MenuSoundAdvanced } from '@engine/games/kotor/menu/MenuSoundAdvanced';
import { TERMINAL_MESSAGE_COLOR } from '@engine/games/tsl/messageColors';
import { InGameConfirm as TSLInGameConfirm } from '@engine/games/tsl/menu/InGameConfirm';
import { MainMusic } from '@engine/games/tsl/menu/MainMusic';
import { GameMenu, createGuiControlStruct } from '@engine/gui';
import { getGuiControlExtent } from '@engine/gui/guiLayoutEdit';
import { GameOverManager } from '@engine/managers/GameOverManager';
import { LevelUpManager } from '@engine/managers/LevelUpManager';
import { ResolutionManager } from '@engine/managers/ResolutionManager';
import { Module } from '@engine/module/Module';
import { createEmptyDraft } from '@engine/rules/levelUp';
import { GameState } from '@engine/runtime/GameState';
import { readStoredResolution } from '@engine/runtime/iniStartupOptions';
import { SaveGame } from '@engine/save/SaveGame';

const G = GameState as any;
const EAX = 'Sound Options.EAX';
const SOFTWARE = 'Sound Options.Force Software';
let sounds: string[];
let ini: Record<string, any>;

const bare = (Type: any, over: any = {}): any => {
  const menu = Object.create(Type.prototype);
  for(const [key, value] of Object.entries(over)) Object.defineProperty(menu, key, { value, writable: true, configurable: true });
  return menu;
};

/** A stand-in control that records what the menu does to it. */
const control = (over: any = {}): any => ({
  handlers: {} as Record<string, (e?: any) => void>, visible: true, defaultColor: { setRGB(){} },
  addEventListener(name: string, handler: any){ this.handlers[name] = handler; },
  fire(name: string){ this.handlers[name]?.({ stopPropagation(){} }); },
  show(){ this.visible = true; }, hide(){ this.visible = false; },
  setText(text: any){ this.text = String(text); },
  setTextColor(...rgb: number[]){ this.textColor = rgb; },
  setBorderColor(...rgb: number[]){ this.borderColor = rgb; },
  setItem(){}, setItems(){}, setProtoBuilder(){}, selectItem(){}, attachINIProperty(){},
  setValue(value: any){ this.value = value ? 1 : 0; this.onValueChanged?.(this.value); },
  ...over,
});

const withControls = (menu: any): any => new Proxy(menu, {
  get(target, key){
    if(typeof key === 'string' && /^(BTN|LBL|LB|CB|SLI)_/.test(key) && !target[key]) target[key] = control();
    return target[key];
  },
});
const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  jest.restoreAllMocks();
  sounds = [];
  ini = {};
  G.GameKey = GameEngineType.KOTOR;
  G.module = undefined;
  G.guiAudioEmitter = { playSoundFireAndForget: (name: string) => sounds.push(name) };
  G.TLKManager = { GetStringById: (id: number) => ({ Value: `#${id}` }), TLKStrings: [] };
  G.TutorialManager = { showWindow: jest.fn(() => false) };
  G.iniConfig = { getProperty: (key: string) => ini[key], setProperty: (key: string, value: any) => { ini[key] = value; }, save: jest.fn() };
  jest.spyOn(GameMenu.prototype, 'menuControlInitializer').mockResolvedValue(undefined as any);
  jest.spyOn(GameMenu.prototype, 'show').mockImplementation(() => {});
  jest.spyOn(GameMenu.prototype, 'open').mockImplementation(() => {});
  jest.spyOn(GameMenu.prototype, 'close').mockImplementation(() => {});
  jest.spyOn(GameMenu.prototype, 'update').mockImplementation(() => {});
});

it('TSL message boxes take the colour of their screen, then the standard one', () => {
  G.GameKey = GameEngineType.TSL;
  jest.spyOn(InGameConfirm.prototype, 'resizeModal').mockImplementation(() => {});
  jest.spyOn(InGameConfirm.prototype, 'close').mockImplementation(() => {});
  const row = control();
  const box = bare(TSLInGameConfirm, { tGuiPanel: control(), BTN_OK: control(), BTN_CANCEL: control(), LB_MESSAGE: { children: [row] } });
  box.resizeModal('x');
  expect(box.BTN_OK.borderColor).toBeUndefined();
  box.setMessageColors(TERMINAL_MESSAGE_COLOR);
  box.resizeModal('x');
  for(const part of [box.tGuiPanel, box.BTN_OK, box.BTN_CANCEL]) expect(part.borderColor).toEqual([0, 0.33, 0.5]);
  for(const part of [row, box.BTN_OK, box.BTN_CANCEL]) expect(part.textColor).toEqual([0.7, 0.7, 0.6]);
  box.close();
  box.resizeModal('x');
  expect(box.tGuiPanel.borderColor).toEqual([0.05, 0.35, 0.27]);
});

describe('saved games', () => {
  it.each([[1, 1], [2, 1]])('after deleting row %i, row %i is picked', async (row, picked) => {
    let saves = ['a', 'b', 'c'].map((name) => Object.assign(Object.create(SaveGame.prototype), { name }));
    jest.spyOn(SaveGame, 'DeleteSave').mockImplementation(async (save: any) => { saves = saves.filter((s) => s !== save); return true; });
    const setItems = jest.fn();
    const menu = bare(MenuSaveLoad, { LB_GAMES: { selectionIndex: row, setItems }, selected: saves[row], getSaveGames: () => saves, UpdateSelected(){} });
    await menu.deleteSelectedSaveNow();
    expect(setItems).toHaveBeenCalledWith(saves, { selectIndex: picked });
    expect(menu.selected).toBe(saves[picked]);
  });

  it.each([['KotOR', MenuSaveLoad], ['TSL', TSLMenuSaveLoad]])('%s: the one asked about is deleted or loaded, wherever the list has moved to', async (_game, Menu) => {
    const [first, second] = ['a', 'b'].map((name) => Object.assign(Object.create(SaveGame.prototype), { name }));
    const deleted = jest.spyOn(SaveGame, 'DeleteSave').mockResolvedValue(true);
    let answer = (): unknown => undefined;
    let order = [first, second];
    const load = jest.fn(async () => {});
    const menu = bare(Menu, {
      LB_GAMES: { selectionIndex: 1, setItems(){} }, selected: second, getSaveGames: () => order, UpdateSelected(){}, startFilters(){},
      loadSelectedSave: load, manager: { InGameConfirm: { showConfirmDialog: (_ref: number, ok: () => unknown) => { answer = ok; } } },
    });
    order = [second, first];
    menu.onSavesRead();
    expect(menu.selected).toBe(second);
    menu.confirmDeleteSelected();
    menu.selected = first;
    await answer();
    expect(deleted.mock.calls).toEqual([[second]]);
    G.module = Object.create(Module.prototype);
    menu.selected = second;
    menu.verifyLoadSelected();
    menu.selected = first;
    answer();
    expect(load.mock.calls).toEqual([[second]]);
  });

  it('leaves the load screen and says so once the last is deleted', async () => {
    const save = Object.create(SaveGame.prototype);
    const before = SaveGame.saves;
    SaveGame.saves = [save];
    jest.spyOn(SaveGame, 'DeleteSave').mockImplementation(async () => { SaveGame.saves = []; return true; });
    const say = jest.fn(), close = jest.fn();
    const menu = bare(MenuSaveLoad, {
      mode: MenuSaveLoadMode.LOADGAME, LB_GAMES: { selectionIndex: 0, setItems(){} }, selected: save, UpdateSelected(){},
      close, manager: { InGameConfirm: { fromStringRef: say } },
    });
    await menu.deleteSelectedSaveNow();
    expect([close.mock.calls.length, say.mock.calls]).toEqual([1, [[42491]]]);
    SaveGame.saves = before;
  });

  it('show the picture of the row picked last, whichever is read first', async () => {
    const reads: ((texture: string) => void)[] = [];
    const save = () => Object.assign(Object.create(SaveGame.prototype), {
      getThumbnail: () => new Promise((done) => reads.push(done)), getPortrait: async (): Promise<unknown> => undefined, getAreaName: () => '',
    });
    const picture = control({ setFillTexture(texture: any){ this.texture = texture; } });
    const plain = () => control({ setFillTexture(){} });
    const menu = bare(MenuSaveLoad, {
      LB_GAMES: control(), LBL_SCREENSHOT: picture, LBL_PM1: plain(), LBL_PM2: plain(), LBL_PM3: plain(),
      LBL_PLANETNAME: control(), LBL_AREANAME: control(), BTN_SAVELOAD: control(), BTN_DELETE: control(), selected: save(),
    });
    menu.UpdateSelected();
    menu.selected = save();
    menu.UpdateSelected();
    reads[1]('second');
    reads[0]('first');
    await Promise.resolve();
    expect(picture.texture).toBe('second');
  });

  it('load without asking when opened from the game over screen', () => {
    G.module = Object.create(Module.prototype);
    const ask = jest.fn();
    const load = jest.fn(async () => {});
    const menu = bare(MenuSaveLoad, { selected: Object.create(SaveGame.prototype), loadSelectedSave: load, manager: { InGameConfirm: { showConfirmDialog: ask } } });
    G.MenuManager = { MenuSaveLoad: menu };
    G.FadeOverlayManager = { Stop(){} };
    GameOverManager.OpenLoadGameFromDeath();
    menu.verifyLoadSelected();
    expect([load.mock.calls.length, ask.mock.calls.length]).toEqual([1, 0]);
    menu.close();
    menu.verifyLoadSelected();
    expect([load.mock.calls.length, ask.mock.calls.length]).toEqual([1, 1]);
  });
});

describe('advanced sound options', () => {
  function screen(){
    Object.assign(ini, { [EAX]: 2, [SOFTWARE]: 0 });
    const restart = jest.fn();
    jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue({ applyForceSoftware: restart } as any);
    const menu = withControls(bare(MenuSoundAdvanced, { eaxLevelNames: [0, 1, 2, 3], eaxLevel: 3, changed: false }));
    menu.wireControls();
    menu.show();
    return { menu, restart };
  }

  it('change nothing until Back', () => {
    const { menu, restart } = screen();
    menu.BTN_EAXRIGHT.fire('click');
    menu.BTN_EAXRIGHT.fire('click');
    expect(sounds).toEqual(['gui_scroll']);
    menu.CB_FORCESOFTWARE.setValue(1);
    expect([menu.BTN_EAX.text, menu.BTN_EAX.disableSelection]).toEqual(['#3', true]);
    expect([ini[EAX], ini[SOFTWARE], restart.mock.calls.length]).toEqual([2, 0, 0]);
    menu.BTN_BACK.fire('click');
    expect([ini[EAX], ini[SOFTWARE], restart.mock.calls.length]).toEqual([0, 1, 1]);
  });

  it('leave the sound running when nothing was changed', () => {
    const { menu, restart } = screen();
    menu.BTN_BACK.fire('click');
    expect(restart).not.toHaveBeenCalled();
  });

  it('Cancel drops the changes but keeps the defaults', () => {
    const { menu, restart } = screen();
    menu.BTN_EAXLEFT.fire('click');
    menu.BTN_CANCEL.fire('click');
    expect(ini[EAX]).toBe(2);
    menu.BTN_DEFAULT.fire('click');
    menu.BTN_CANCEL.fire('click');
    expect([ini[EAX], ini[SOFTWARE], restart.mock.calls.length]).toEqual([3, 0, 0]);
  });
});

it('advanced graphics: Default stores the defaults at once', () => {
  ini['Graphics Options.Anisotropy'] = 8;
  G.TwoDAManager = { datatables: new Map() };
  const menu = withControls(bare(MenuGraphicsAdvanced));
  menu.resetToDefaults();
  expect(ini['Graphics Options.Anisotropy']).toBe(menu.draftAnisotropy);
  expect(menu.draftAnisotropy).not.toBe(8);
});

it('remembers the resolution picked, not one left by the original game', () => {
  const fixed = ResolutionManager.getSupportedResolutions().find((res) => !res.isDynamicRes)!;
  const auto = ResolutionManager.getSupportedResolutions().find((res) => res.isDynamicRes)!;
  Object.assign(ini, { 'Graphics Options.Width': fixed.width, 'Graphics Options.Height': fixed.height });
  expect(readStoredResolution(G.iniConfig)).toBeUndefined();
  G.ResolutionManager = { recalculate(){} };
  const pick = (res: any) => bare(MenuResolutions, { activeResolution: res, manager: {} }).applyResolution();
  pick(fixed);
  expect(readStoredResolution(G.iniConfig)).toMatchObject({ width: fixed.width, height: fixed.height });
  pick(auto);
  expect(readStoredResolution(G.iniConfig)).toBeUndefined();
});

it('combat scripts: explains itself and ticks only the script in use', async () => {
  const options = [0, 1, 2].map((aiState) => ({ aiState }));
  const list = control({ children: options.map((node) => control({ node, type: GUIControlType.CheckBox, value: 1 })), setSelectOnLeftClick(){} });
  const menu = bare(MenuScriptSelect, { options, LST_AIState: list, creature: { aiState: 1 }, loadOptionsFrom2DA(){} });
  await menu.menuControlInitializer();
  const ticked = () => list.children.map((row: any) => row.value);
  menu.show();
  expect(ticked()).toEqual([0, 1, 0]);
  expect(G.TutorialManager.showWindow).toHaveBeenCalledWith(10);
  list.children[2].setValue(1);
  list.onClicked();
  expect(ticked()).toEqual([0, 1, 0]);
});

describe('Force powers at level-up', () => {
  function screen(prerequisites: number[]){
    const spell = (id: number, needs: number[] = []) =>
      ({ id, name: id, label: 'P', userType: 1, prerequisites: needs, guardian: 0, light_recom: 0, dark_recom: 0, iconresref: `i${id}` });
    G.SWRuleSet = { spells: [undefined, spell(1), spell(2, prerequisites)] };
    const draft = createEmptyDraft();
    Object.assign(draft, { classId: 3, newTotalLevel: 5, powerPicksRemaining: 1, grantedSpells: [1] });
    Object.assign(LevelUpManager, { draft, creature: { goodEvil: 50, getHasSpell: () => false } });
    jest.spyOn(LevelUpManager, 'isPlayersCharacter').mockReturnValue(true);
    const said = jest.fn();
    const done = jest.fn();
    const listed = jest.fn();
    G.MenuManager = { MenuLevelUp: { powersStepDone: done }, EnsureSkillInfoMenu: async () => {}, MenuSkillInfo: { openWithContent: listed } };
    const menu = bare(MenuPowerLevelUp, { ACCEPT_BTN: control(), manager: { InGameConfirm: { fromStringRef: said } } });
    return { menu, draft, said, done, listed };
  }

  it('Accept says when there is still a power to choose', async () => {
    const { menu, said, done } = screen([]);
    await menu.menuControlInitializer();
    menu.ACCEPT_BTN.fire('click');
    G.GameKey = GameEngineType.TSL;
    menu.ACCEPT_BTN.fire('click');
    expect(said.mock.calls).toEqual([[48210], [125861]]);
    expect(done).not.toHaveBeenCalled();
  });

  it('Accept goes on when no power can be learned', async () => {
    const { menu, draft, said, done } = screen([99]);
    await menu.menuControlInitializer();
    menu.ACCEPT_BTN.fire('click');
    expect([draft.powerPicksRemaining, said.mock.calls.length, done.mock.calls.length]).toEqual([0, 0, 1]);
  });

  it('open with the tutorial, and in TSL with the powers granted', async () => {
    const { menu, draft, listed } = screen([]);
    menu.openForLevelUp();
    await settle();
    expect(G.TutorialManager.showWindow).toHaveBeenCalledWith(0x13);
    expect(listed).not.toHaveBeenCalled();
    G.GameKey = GameEngineType.TSL;
    menu.openForLevelUp();
    await settle();
    expect(listed.mock.calls[0][0]).toBe('#111635');
    expect((listed.mock.calls[0][1] as any[]).map((item) => item.getName())).toEqual(['#1']);
    draft.grantedSpells = [];
    G.TutorialManager.showWindow.mockClear();
    menu.openForLevelUp();
    expect(G.TutorialManager.showWindow).not.toHaveBeenCalled();
  });
});

describe('TSL music screen', () => {
  function screen(){
    const emitter: any = {
      playing: false, play: async () => { emitter.playing = true; }, stop: () => { emitter.playing = false; },
      fadeOutAndStop: async () => { emitter.playing = false; },
    };
    jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue({ areaMusicDayAudioEmitter: emitter, setAudioBuffer(){} } as any);
    jest.spyOn(AudioLoader, 'LoadMusic').mockResolvedValue(new Uint8Array(1) as any);
    const row = createGuiControlStruct({ height: 20 });
    const musicList = [{ filename: 'a', strrefname: 1 }, { filename: 'b', strrefname: 2 }];
    const menu = withControls(bare(MainMusic, {
      musicList, loop: false, playRequest: 0, songStarted: false, selected: undefined,
      LB_MUSIC: control({ protoItem: { control: row } }), loadUnlockedPlanets(){}, populateSongList(){},
    }));
    return { menu, emitter, row };
  }

  it('names the song being played, not the one picked', async () => {
    const { menu, row } = screen();
    await menu.menuControlInitializer();
    expect(getGuiControlExtent(row).height).toBe(36);
    menu.onSongPicked(menu.musicList[0]);
    expect([menu.LBL_TRACKNAME.text, menu.LBL_TRACKNUM.text]).toEqual(['', '1/2']);
    await menu.onPlayPicked();
    menu.onSongPicked(menu.musicList[1]);
    expect(menu.LBL_TRACKNAME.text).toBe('#1');
    await menu.onStopPicked();
    expect(menu.LBL_TRACKNAME.text).toBe('');
  });

  it('goes on to the next song when one runs out, unless it was stopped', async () => {
    const { menu, emitter } = screen();
    menu.onSongPicked(menu.musicList[1]);
    await menu.onPlayPicked();
    menu.update(0.1);
    await settle();
    expect(menu.LBL_TRACKNAME.text).toBe('#2');
    emitter.playing = false;
    menu.update(0.1);
    await settle();
    expect([menu.LBL_TRACKNAME.text, emitter.playing]).toEqual(['#1', true]);
    await menu.onStopPicked();
    menu.update(0.1);
    await settle();
    expect(emitter.playing).toBe(false);
  });
});
