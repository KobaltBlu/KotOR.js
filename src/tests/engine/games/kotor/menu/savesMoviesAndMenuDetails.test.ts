/**
 * Save list rows, typed save names, the title screen's music, the Pazaak help
 * boxes, option boxes, character creation and TSL's options in play.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ConfigClient } from '@core/filesystem/ConfigClient';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { CharGenMain } from '@engine/games/kotor/menu/CharGenMain';
import { InGameConfirm } from '@engine/games/kotor/menu/InGameConfirm';
import { GUISaveGameItem as TSLSaveRow } from '@engine/games/tsl/gui/GUISaveGameItem';
import { MainMusic } from '@engine/games/tsl/menu/MainMusic';
import { MenuGraphics as TSLMenuGraphics } from '@engine/games/tsl/menu/MenuGraphics';
import { GameMenu } from '@engine/gui';
import { GUICheckBox } from '@engine/gui/GUICheckBox';
import { GUIControl } from '@engine/gui/GUIControl';
import { GUIEditBox } from '@engine/gui/GUIEditBox';
import { K1_TEXT_PALETTE, TSL_TEXT_PALETTE } from '@engine/gui/guiTextPalette';
import { CharGenManager } from '@engine/managers/CharGenManager';
import { GameState } from '@engine/runtime/GameState';
import { SaveGame } from '@engine/save/SaveGame';
import { Color } from '@math';

const G = GameState as any;

const TLK: Record<number, string> = {
  1071: 'Level Up', 1593: 'Auto Save', 47991: 'Quick Save', 48205: ' - <CUSTOM0>H <CUSTOM1>M',
  48519: 'Game <CUSTOM0> - <CUSTOM1>h <CUSTOM2>m\n<CUSTOM3>', 48752: 'Quick Save',
  48753: '<CUSTOM0> : <CUSTOM1>\n<CUSTOM2>', 49126: '<CUSTOM0> <CUSTOM1>, <CUSTOM2> - <CUSTOM3>:<CUSTOM4>:<CUSTOM5>',
};

const bare = (Type: any, over: any = {}): any => {
  const made = Object.create(Type.prototype);
  for(const [key, value] of Object.entries(over)) Object.defineProperty(made, key, { value, writable: true, configurable: true });
  return made;
};

const label = (text = ''): any => ({ text, setText(value: string){ this.text = value; }, getText(){ return this.text; }, show(){}, hide(){} });

const save = (folder: string, over: any = {}): SaveGame =>
  Object.assign(new SaveGame(folder, { loadNFO: false }), { TIMEPLAYED: 7320, SAVEGAMENAME: '' }, over);

beforeEach(() => {
  jest.restoreAllMocks();
  G.GameKey = GameEngineType.KOTOR;
  G.module = undefined;
  G.TLKManager = { GetStringById: (id: number) => ({ Value: TLK[id] ?? `tlk ${id}` }) };
});

describe('save list', () => {
  it("words KotOR's rows with the time played, named or not", () => {
    expect(save('000000 - QUICKSAVE').getFullName()).toBe('Quick Save - 2H 2M');
    expect(save('000001 - AUTOSAVE').getFullName()).toBe('Auto Save - 2H 2M');
    expect(save('000004 - Game3', { SAVEGAMENAME: 'Taris' }).getFullName()).toBe('Game 3 - 2h 2m\nTaris');
    expect(save('000004 - Game3').getFullName()).toBe('Game 3 - 2h 2m\n');
  });

  it("words TSL's rows with the date, and greys a save made with other override settings", () => {
    G.GameKey = GameEngineType.TSL;
    let override = false;
    jest.spyOn(ConfigClient, 'get').mockImplementation(() => override);
    G.Flags = { EnableOverride: false };
    const row = (node: SaveGame) => bare(TSLSaveRow, { node });
    const TIMESTAMP = new Date(Date.UTC(2005, 1, 8, 9, 5, 3));
    expect(row(save('000004 - Game3', { SAVENUMBER: 4, SAVEGAMENAME: 'Peragus', TIMESTAMP })).getNodeName())
      .toBe('4 : Peragus\nFeb 08, 2005 - 09:05:03');
    expect(row(save('000000 - QUICKSAVE', { TIMESTAMP })).getNodeName()).toBe('Quick Save\nFeb 08, 2005 - 09:05:03');

    const plain = row(save('000005 - Game4')), modded = row(save('000006 - Game5', { MODDED: true }));
    expect([plain.isModdedMismatch(), modded.isModdedMismatch()]).toEqual([false, true]);
    override = true;
    expect([plain.isModdedMismatch(), modded.isModdedMismatch()]).toEqual([true, false]);
  });

  it('uses the last number again once its save is deleted', async () => {
    jest.spyOn(GameFileSystem, 'rmdir').mockResolvedValue(true as never);
    SaveGame.saves = [];
    SaveGame.NEXT_SAVE_ID = 1;
    const last = save('000005 - Game4');
    for(const one of [save('000000 - QUICKSAVE'), save('000002 - Game1'), last]) SaveGame.AddSaveGame(one);
    expect(SaveGame.NEXT_SAVE_ID).toBe(6);
    await SaveGame.DeleteSave(last);
    expect(SaveGame.NEXT_SAVE_ID).toBe(3);
    SaveGame.saves = [];
  });

  it('goes back to the lowest free number once the numbers reach 999', () => {
    const fill = (numbers: number[]) => {
      SaveGame.saves = [];
      SaveGame.NEXT_SAVE_ID = 1;
      for(const n of numbers) SaveGame.AddSaveGame(save(`${String(n).padStart(6, '0')} - Game${n - 1}`));
      return SaveGame.NewSaveNumber();
    };
    const upTo = (last: number) => Array.from({ length: last - 1 }, (_, i) => i + 2);
    expect(fill([])).toBe(2);
    expect(fill([2, 3, 998])).toBe(999);
    expect(fill([2, 3, 5, 999])).toBe(4);
    expect(fill([3, 999])).toBe(2);
    expect(fill(upTo(999))).toBe(1000);
    SaveGame.saves = [];
    SaveGame.NEXT_SAVE_ID = 1;
  });
});

describe('typing a name', () => {
  const typed = (keys: (string | object)[]): string => {
    const box = bare(GUIEditBox, { editValue: '', maxLength: 16, refreshDisplay(){}, isFocused: () => true });
    for(const key of keys) box.typeKey({ preventDefault(){}, ...(typeof key === 'string' ? { key } : key) });
    return box.getValue();
  };

  it('takes any printable character, and Delete works as Backspace', () => {
    expect(typed(['A', '-', '<', '1', '>', '{', '}', '.', ' ', '\u00e9'])).toBe('A-<1>{}. \u00e9');
    expect(typed(['a', 'b', 'c', 'Delete', 'Backspace'])).toBe('a');
  });

  it('leaves shortcuts and named keys alone', () => {
    expect(typed(['a', { key: 'v', ctrlKey: true }, { key: '@', ctrlKey: true, altKey: true }, 'Shift', 'F5'])).toBe('a@');
  });
});

it('a help box sits above its control, or to its right, and stays on the screen', () => {
  const box = bare(InGameConfirm, { tGuiPanel: { extent: { left: 0, top: 0, width: 200, height: 100 } }, scale: 1 });
  Object.defineProperties(box, { viewWidth: { get: () => 640 }, viewHeight: { get: () => 480 } });
  const control = { menu: { width: 640, height: 480, scale: 1 }, extent: { left: 100, top: 300, width: 60, height: 80 } };
  const edges = () => {
    const { left, top, width, height } = box.tGuiPanel.extent;
    return [320 + left - width / 2, 240 + top - height / 2];
  };
  box.placeBeside({ control, side: 'above' });
  expect(edges()).toEqual([100, 200]);
  box.placeBeside({ control, side: 'right' });
  expect(edges()).toEqual([160, 290]);
  control.extent.left = 600;
  box.placeBeside({ control, side: 'above' });
  expect(edges()).toEqual([440, 200]);
});

it.each([[GameEngineType.KOTOR, K1_TEXT_PALETTE], [GameEngineType.TSL, TSL_TEXT_PALETTE]])('option boxes light up in the highlight colour (%s)', (game, palette) => {
  G.GameKey = game;
  jest.spyOn(GUIControl.prototype as any, 'applyChromeHoverState').mockImplementation(() => {});
  const highlightDiffuse = { value: new Color(1, 1, 1) };
  const box = bare(GUICheckBox, { name: 'CB_SHADOWS', chrome: { material: { uniforms: { highlightDiffuse } } } });
  box.applyChromeHoverState(true);
  const { r, g, b } = highlightDiffuse.value;
  expect({ r, g, b }).toEqual({ ...palette.highlight });
});

describe('character creation', () => {
  const portraits = [0, 1, 2, 3, 4, 5].map((i) => ({
    forpc: 1, sex: i % 2, appearancenumber: 100 + i, appearance_s: 200 + i, appearance_l: 300 + i,
  }));

  const templates = () => {
    G.SWRuleSet = { portraits, creatureAppearances: [] };
    jest.spyOn(CharGenManager, 'generateRandomName').mockReturnValue('Rex');
    (CharGenManager as any).usedPortraits.clear();
    return [0, 1, 2, 3, 4, 5].map((slot) => CharGenManager.GetPlayerTemplate(slot).RootNode);
  };

  it('no two class choices share a face in KotOR', () => {
    const ids = templates().map((root) => root.getFieldByLabel('PortraitId').getValue());
    expect(new Set(ids).size).toBe(6);
  });

  it("each of TSL's classes has its own clothes", () => {
    G.GameKey = GameEngineType.TSL;
    const clothes = templates().map((root) => [
      root.getFieldByLabel('ClassList').getChildStructs()[0].getFieldByLabel('Class').getValue(),
      root.getFieldByLabel('Equip_ItemList').getChildStructs()[0].getFieldByLabel('TextureVar').getValue(),
    ]);
    expect(clothes).toEqual([[4, 3], [5, 2], [3, 1], [3, 1], [5, 2], [4, 3]]);
  });

  it('shows no name before the name step, and drops the Level Up title afterwards', () => {
    jest.spyOn(GameMenu.prototype, 'show').mockImplementation(() => {});
    G.CharGenManager = { selectedClass: 0, customStep: 0, nameChosen: false };
    G.TLKManager.TLKStrings = new Proxy([], { get: () => ({ Value: 'Class' }) });
    const main = bare(CharGenMain, {
      MAIN_TITLE_LBL: label('Character Generation'), LBL_NAME: label(), manager: {},
      getDisplayCreature: () => ({ getName: () => 'Rex' }),
      attachLevelUpPortrait(){}, updateCamera(){}, hideUnusedLabels(){}, clearNumbers(){},
    });
    main.show();
    expect(main.LBL_NAME.text).toBe('');
    G.CharGenManager.nameChosen = true;
    main.show();
    expect(main.LBL_NAME.text).toBe('Rex');

    main.levelUpMode = true;
    main.updateAttributes = () => {};
    main.show();
    expect(main.MAIN_TITLE_LBL.text).toBe('Level Up');
    main.levelUpMode = false;
    main.show();
    expect(main.MAIN_TITLE_LBL.text).toBe('Character Generation');
  });
});

describe('TSL screens', () => {
  beforeEach(() => {
    G.GameKey = GameEngineType.TSL;
    jest.spyOn(GameMenu.prototype, 'show').mockImplementation(() => {});
  });

  it('Music opens with Loop off and the current volume', () => {
    jest.spyOn(AudioEngine, 'GAIN_MUSIC', 'get').mockReturnValue(0.4);
    const menu = bare(MainMusic, {
      loop: true, BTN_LOOP: { pulsing: true }, SLI_VOLUME: { value: 1, setValue(value: number){ this.value = value; } },
      musicList: [], loadUnlockedPlanets(){}, populateSongList(){},
    });
    menu.show();
    expect([menu.loop, menu.BTN_LOOP.pulsing, menu.SLI_VOLUME.value]).toEqual([false, false, 0.4]);
  });

  it('greys Resolution during play only', () => {
    const colour = (r: number, g: number, b: number) => new Color(r, g, b);
    const button: any = {
      border: { color: colour(0, 0.5, 0.25) }, highlight: { color: colour(1, 1, 0.5) }, defaultColor: colour(0, 0.75, 0.5),
      setBorderColor(...c: number[]){ this.border.color.setRGB(...c); }, setHighlightColor(){}, setTextColor(...c: number[]){ this.text = c; },
    };
    const menu = bare(TSLMenuGraphics, { BTN_RESOLUTION: button, setDescription(){} });
    const { disabled, selectBorder } = TSL_TEXT_PALETTE;
    G.module = {};
    menu.show();
    expect(button.text).toEqual([selectBorder.r, selectBorder.g, selectBorder.b]);
    expect(button.border.color.r).toBeCloseTo(disabled.r);
    G.module = undefined;
    menu.show();
    expect(button.text).toEqual([0, 0.75, 0.5]);
    expect(button.border.color.g).toBeCloseTo(0.5);
  });
});
