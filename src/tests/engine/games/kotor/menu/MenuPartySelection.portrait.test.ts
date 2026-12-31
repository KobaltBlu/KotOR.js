/**
 * The large portrait of the first game's party screen: made from the plain
 * portrait, and the dark one is found wherever a texture can be.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const textures = new Set<string>();
jest.mock('@engine/gui', () => ({ GameMenu: class {}, GUIControl: class {} }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: { PartyManager: { GetPortraitByIndex: () => '' } } }));
jest.mock('@engine/loaders', () => ({
  TextureLoader: { tpcLoader: { hasTexture: async (name: string) => textures.has(name) } },
}));
jest.mock('@engine/module/creature/Creature', () => ({ Creature: class {} }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/nwscript/NWScriptInstance', () => ({ NWScriptInstance: class {} }));
jest.mock('@engine/gui/guiTextPalette', () => ({ guiTextPalette: {} }));

import { MenuPartySelection } from '@engine/games/kotor/menu/MenuPartySelection';

async function shown(goodEvil: number): Promise<string> {
  let name = '';
  const menu: any = Object.create(MenuPartySelection.prototype);
  menu.selectedNPC = 0;
  menu.LBL_3D = { getFillTextureName: () => name, setFillTextureName: async (to: string) => { name = to; }, show(){}, hide(){} };
  await menu.updatePreview(0, {
    goodEvil,
    getPlainPortraitResRef: () => 'po_pbastila',
    getPortraitResRef: () => (goodEvil <= 40 ? 'po_pbastilad' : 'po_pbastila'),
  });
  return name;
}

describe('the large party portrait', () => {
  beforeEach(() => textures.clear());

  it('turns dark below the middle, if there is such a picture', async () => {
    expect(await shown(0)).toBe('po_pbastila3');
    textures.add('po_pbastila3e');
    expect(await shown(0)).toBe('po_pbastila3e');
    expect(await shown(49)).toBe('po_pbastila3e');
    expect(await shown(50)).toBe('po_pbastila3');
  });
});
