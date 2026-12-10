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
  CATEGORY_LIGHTING, ENHANCED_GRAPHICS_PRESETS, INI_AMBIENT_OCCLUSION, INI_BLOOM, INI_LIGHT_COUNT, INI_TEXTURE_UPSCALING,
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

  it('applies a preset to everything but the screen effects, and names it', () => {
    iniValues[INI_BLOOM] = 0;
    const menu = openMenu();
    expect(menu.currentPreset()).toBe(0);
    menu.stepPreset(1);
    menu.stepPreset(1);
    expect(menu.currentPreset()).toBe(2);
    expect(ENHANCED_GRAPHICS_PRESETS[2].name).toBe('Balanced');
    expect(row(menu, INI_AMBIENT_OCCLUSION).value).toBe(1);
    expect(row(menu, INI_BLOOM).value).toBe(0);
    menu.setRowValue(row(menu, INI_AMBIENT_OCCLUSION), 0);
    expect(menu.currentPreset()).toBe(-1);
    // From Custom, the right arrow starts at the first preset.
    menu.stepPreset(1);
    expect(menu.currentPreset()).toBe(0);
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

  it('greys out the screen effects while Frame Buffer Effects is off', () => {
    const off = openMenu(0);
    expect(off.rowEnabled(row(off, INI_BLOOM))).toBe(false);
    expect(off.rowEnabled(row(off, INI_AMBIENT_OCCLUSION))).toBe(true);
    const on = openMenu(1);
    expect(on.rowEnabled(row(on, INI_BLOOM))).toBe(true);
  });
});
