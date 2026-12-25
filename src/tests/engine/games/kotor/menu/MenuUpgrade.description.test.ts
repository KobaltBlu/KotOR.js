/**
 * The workbench shows an item's description for every kind of item, though
 * only the lightsaber list in the game's layout says how its rows look.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/gui', () => ({
  GameMenu: class GameMenu { async menuControlInitializer(){} show(){} hide(){} },
  LBL_3DView: class {},
}));
jest.mock('@engine/gui/proto-item/GUIInventoryItem', () => ({ GUIInventoryItem: class {} }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { MenuUpgrade } from '@engine/games/kotor/menu/MenuUpgrade';

/** Any button or label the screen hooks. */
const control = () => ({ addEventListener(){} });

function screen(plainRow?: object){
  const menu = Object.create(MenuUpgrade.prototype) as any;
  for(const name of [
    'BTN_UPGRADE31', 'BTN_UPGRADE32', 'BTN_UPGRADE33',
    'BTN_UPGRADE41', 'BTN_UPGRADE42', 'BTN_UPGRADE43', 'BTN_UPGRADE44',
    'BTN_ASSEMBLE', 'BTN_BACK',
  ]) menu[name] = control();
  menu.LB_ITEMS = { setProtoBuilder(){} };
  menu.LB_DESC = { protoItem: plainRow };
  menu.LB_DESC_LS = { protoItem: { name: 'lightsaber row' } };
  return menu;
}

describe('workbench description', () => {
  it('uses the lightsaber list\'s row for other items when their list has none', () => {
    const menu = screen();
    void menu.menuControlInitializer();
    return Promise.resolve().then(() => {
      expect(menu.LB_DESC.protoItem).toBe(menu.LB_DESC_LS.protoItem);
    });
  });

  it('keeps a row the list already has', () => {
    const own = { name: 'own row' };
    const menu = screen(own);
    menu.shareDescriptionRow();
    expect(menu.LB_DESC.protoItem).toBe(own);
  });
});
