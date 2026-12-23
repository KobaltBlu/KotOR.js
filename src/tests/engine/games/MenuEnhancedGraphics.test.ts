/**
 * The Enhanced Graphics menu shows changes at once (except texture
 * upscaling, which reloads every texture), keeps them on OK and puts every
 * option back on Cancel.
 * @jest-environment node
 */
import { describe, expect, it, jest, beforeEach } from '@jest/globals';

const iniValues: Record<string, unknown> = {};
const ini = {
  getProperty: (key: string) => iniValues[key],
  setProperty: jest.fn((key: string, value: unknown) => { iniValues[key] = value; }),
  deleteProperty: jest.fn((key: string) => { delete iniValues[key]; }),
  save: jest.fn(),
};
const reloadTextures = jest.fn();

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { iniConfig: ini, TwoDAManager: undefined as any, guiAudioEmitter: undefined as any, GameKey: 'KOTOR' },
}));
jest.mock('@engine/runtime/ModuleLoadCoordinator', () => ({ ModuleLoadCoordinator: { ReloadTextures: () => reloadTextures() } }));
jest.mock('@engine/gui', () => ({
  GameMenu: class {
    manager: any = {};
    close(){}
    show(){}
    padNavigate(){}
    activatePadControl(){}
    padTarget(){ return this; }
  },
}));
jest.mock('@engine/loaders', () => ({ ResourceLoader: {} }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: {} }));
jest.mock('@engine/games/kotor/gui/GUIEnhancedGraphicsRow', () => ({ GUIEnhancedGraphicsRow: class {} }));
jest.mock('@engine/gui/guiMatrix', () => ({ commitGuiTransform: () => {} }));

import { MenuEnhancedGraphics } from '@engine/games/kotor/menu/MenuEnhancedGraphics';
import {
  CATEGORY_IMAGE, CATEGORY_LIGHTING, ENHANCED_GRAPHICS_PRESETS, INI_AMBIENT_OCCLUSION, INI_BLOOM, INI_CINEMA_GRAIN, INI_CINEMA_GRAIN_STRENGTH, INI_LIGHT_COUNT, INI_TEXTURE_UPSCALING,
} from '@engine/render/gpu/enhancedGraphicsOptions';

function openMenu(frameBuffer = 1){
  const menu = new MenuEnhancedGraphics();
  (menu as any).manager = { MenuGraphicsAdvanced: { draftFrameBuffer: frameBuffer } };
  menu.updateList = () => {};
  menu.refresh = () => {};
  menu.describe = () => {};
  menu.show();
  return menu;
}
const row = (menu: MenuEnhancedGraphics, key: string) => menu.rows.find((r) => r.option.key === key)!;

describe('MenuEnhancedGraphics', () => {
  beforeEach(() => {
    for(const key of Object.keys(iniValues)) delete iniValues[key];
    jest.clearAllMocks();
  });

  it('previews a change at once and Cancel puts the INI back as it was', () => {
    iniValues[INI_LIGHT_COUNT] = 6;
    const menu = openMenu();
    menu.setRowValue(row(menu, INI_AMBIENT_OCCLUSION), 1);
    menu.setRowValue(row(menu, INI_LIGHT_COUNT), 3);
    expect(iniValues[INI_AMBIENT_OCCLUSION]).toBe(1);
    expect(iniValues[INI_LIGHT_COUNT]).toBe(0);
    expect(menu.changeCount()).toBe(2);
    menu.close();
    expect(INI_AMBIENT_OCCLUSION in iniValues).toBe(false);
    expect(iniValues[INI_LIGHT_COUNT]).toBe(6);
    expect(ini.save).not.toHaveBeenCalled();
  });

  it('holds texture upscaling back until OK, then saves and reloads textures', () => {
    const menu = openMenu();
    menu.setRowValue(row(menu, INI_TEXTURE_UPSCALING), 1);
    expect(INI_TEXTURE_UPSCALING in iniValues).toBe(false);
    menu.acceptAndClose();
    expect(iniValues[INI_TEXTURE_UPSCALING]).toBe(1);
    expect(ini.save).toHaveBeenCalled();
    expect(reloadTextures).toHaveBeenCalled();
  });

  it('keeps an unchanged option unset on OK, and reloads nothing', () => {
    const menu = openMenu();
    const ao = row(menu, INI_AMBIENT_OCCLUSION);
    menu.setRowValue(ao, 1);
    menu.setRowValue(ao, 0);
    menu.acceptAndClose();
    expect(INI_AMBIENT_OCCLUSION in iniValues).toBe(false);
    expect(reloadTextures).not.toHaveBeenCalled();
  });

  it('applies a preset chosen from the drop-down to everything but the screen effects, and names it', () => {
    iniValues[INI_BLOOM] = 0;
    const menu = openMenu();
    expect(menu.currentPreset()).toBe(0);
    menu.applyPreset(2);
    expect(menu.currentPreset()).toBe(2);
    expect(ENHANCED_GRAPHICS_PRESETS[2].name).toBe('Balanced');
    expect(row(menu, INI_AMBIENT_OCCLUSION).value).toBe(1);
    expect(row(menu, INI_BLOOM).value).toBe(0);
    menu.setRowValue(row(menu, INI_AMBIENT_OCCLUSION), 0);
    expect(menu.currentPreset()).toBe(-1);
    menu.applyPreset(0);
    expect(menu.currentPreset()).toBe(0);
  });

  it('shows the open category and the matching preset (none for a mix) on the drop-downs', () => {
    const menu = openMenu();
    const category = { setSelectedIndex: jest.fn() };
    const preset = { setSelectedIndex: jest.fn() };
    Object.assign(menu, { DD_CATEGORY: category, DD_PRESET: preset });
    const refresh = Object.getPrototypeOf(menu).refresh as () => void;
    menu.category = CATEGORY_IMAGE;
    menu.applyPreset(2);
    refresh.call(menu);
    expect(category.setSelectedIndex).toHaveBeenLastCalledWith(CATEGORY_IMAGE);
    expect(preset.setSelectedIndex).toHaveBeenLastCalledWith(2);
    menu.setRowValue(row(menu, INI_AMBIENT_OCCLUSION), 0);
    refresh.call(menu);
    expect(preset.setSelectedIndex).toHaveBeenLastCalledWith(-1);
  });

  it('a category picked from the drop-down opens that category', () => {
    const menu = openMenu();
    const updateList = jest.fn();
    menu.updateList = updateList;
    menu.setCategory(CATEGORY_IMAGE);
    expect(menu.category).toBe(CATEGORY_IMAGE);
    expect(updateList).toHaveBeenCalledTimes(1);
    menu.setCategory(CATEGORY_IMAGE);
    menu.setCategory(-1);
    expect(updateList).toHaveBeenCalledTimes(1);
  });

  it('Default resets only the open category', () => {
    const menu = openMenu();
    menu.setRowValue(row(menu, INI_AMBIENT_OCCLUSION), 1);
    menu.setRowValue(row(menu, INI_BLOOM), 0);
    menu.category = CATEGORY_LIGHTING;
    menu.resetCategory();
    expect(row(menu, INI_AMBIENT_OCCLUSION).value).toBe(0);
    expect(row(menu, INI_BLOOM).value).toBe(0);
  });

  it('unlocks a strength slider with its effect, and stores percent', () => {
    const menu = openMenu();
    const strength = row(menu, INI_CINEMA_GRAIN_STRENGTH);
    expect(menu.rowEnabled(strength)).toBe(false);
    menu.setRowValue(row(menu, INI_CINEMA_GRAIN), 1);
    expect(menu.rowEnabled(strength)).toBe(true);
    menu.setRowValue(strength, 5);
    expect(iniValues[INI_CINEMA_GRAIN_STRENGTH]).toBe(25);
    menu.close();
    expect(INI_CINEMA_GRAIN_STRENGTH in iniValues).toBe(false);
  });

  it('presets keep the film grain and its strength, but Original turns the grain off', () => {
    iniValues[INI_CINEMA_GRAIN] = 1;
    iniValues[INI_CINEMA_GRAIN_STRENGTH] = 80;
    const menu = openMenu();
    expect(menu.currentPreset()).toBe(-1);
    menu.applyPreset(4);
    expect(menu.currentPreset()).toBe(4);
    expect(row(menu, INI_CINEMA_GRAIN).value).toBe(1);
    menu.applyPreset(0);
    expect(row(menu, INI_CINEMA_GRAIN).value).toBe(0);
    expect(row(menu, INI_CINEMA_GRAIN_STRENGTH).value).toBe(16);
  });

  it('greys out the screen effects while Frame Buffer Effects is off', () => {
    const off = openMenu(0);
    expect(off.rowEnabled(row(off, INI_BLOOM))).toBe(false);
    expect(off.rowEnabled(row(off, INI_AMBIENT_OCCLUSION))).toBe(true);
    const on = openMenu(1);
    expect(on.rowEnabled(row(on, INI_BLOOM))).toBe(true);
  });
});
