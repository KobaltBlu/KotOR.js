/**
 * K1 map on a pad: A opens party selection and X asks to return to the Ebon
 * Hawk, and both buttons carry their pad glyph.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/gui', () => ({
  GameMenu: class GameMenu {
    padTarget(){ return this; }
    triggerControllerAPress(){ throw new Error('base A handler should not run'); }
    getPadButtonGlyphs(){ return [{ button: 'x', control: (this as any)._button_x }]; }
    addPadGlyph(glyphs: any[], button: string, control: any){
      const at = glyphs.findIndex((g) => g.button === button);
      if(at >= 0) glyphs.splice(at, 1);
      if(control) glyphs.push({ button, control });
    }
  },
  LBL_MapView: class LBL_MapView {},
}));

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/loaders', () => ({ TextureLoader: {} }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/nwscript/NWScriptInstance', () => ({ NWScriptInstance: class NWScriptInstance {} }));
jest.mock('@engine/render/odyssey/OdysseyTexture', () => ({ OdysseyTexture: class {} }));
jest.mock('@engine/controls', () => ({ Mouse: {} }));
jest.mock('@core/resource/CExoLocString', () => ({ CExoLocString: class {} }));
jest.mock('@engine/gui/guiTextPalette', () => ({ guiTextPalette: () => ({}) }));

import { MenuMap } from '@engine/games/kotor/menu/MenuMap';

function makeMenu(){
  const menu: any = Object.create(MenuMap.prototype);
  menu.BTN_PRTYSLCT = { name: 'BTN_PRTYSLCT', click: jest.fn() };
  menu.BTN_RETURN = { name: 'BTN_RETURN', click: jest.fn() };
  menu._button_a = menu.BTN_PRTYSLCT;
  menu._button_x = menu.BTN_RETURN;
  return menu;
}

describe('MenuMap pad buttons', () => {
  it('opens party selection on A', () => {
    const menu = makeMenu();
    menu.triggerControllerAPress();
    expect(menu.BTN_PRTYSLCT.click).toHaveBeenCalledTimes(1);
  });

  it('puts the A glyph on party selection and keeps X on Return', () => {
    const glyphs = makeMenu().getPadButtonGlyphs();
    const byButton = Object.fromEntries(glyphs.map((g: any) => [g.button, g.control.name]));
    expect(byButton).toEqual({ a: 'BTN_PRTYSLCT', x: 'BTN_RETURN' });
  });
});
