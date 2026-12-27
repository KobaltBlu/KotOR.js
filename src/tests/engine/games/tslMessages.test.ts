/**
 * Every list on the Messages screen shows its entries as message rows. TSL has
 * a combat log and two effect lists on top of K1's dialogue and feedback lists.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/gui', () => {
  class Base {}
  return { GameMenu: Base, GUIControl: Base, GUIListBox: Base, GUIProtoItem: Base };
});

import { MenuMessages as K1Messages } from '@engine/games/kotor/menu/MenuMessages';
import { MenuMessages as TSLMessages } from '@engine/games/tsl/menu/MenuMessages';
import { GUIMessageItem } from '@engine/games/kotor/gui/GUIMessageItem';

const LISTS = ['LB_DIALOG', 'LB_MESSAGES', 'LB_COMBAT', 'LB_EFFECTS_GOOD', 'LB_EFFECTS_BAD'];

let built: Record<string, any> = {};

function setUp(Menu: { prototype: object }){
  const menu = Object.create(Menu.prototype) as any;
  for(const name of LISTS){
    menu[name] = {
      bitFlags: {},
      setProtoBuilder(row: unknown){ this.row = row; },
      setVariableItemHeight(on: boolean){ this.variable = on; },
    };
  }
  built = menu;
  menu.messageLists().forEach((list: any) => menu.setupMessageList(list));
  return LISTS.filter((name) => menu[name].row === GUIMessageItem && menu[name].variable);
}

function clickLists(Menu: { prototype: object }){
  return setUp(Menu).filter((name) => built[name].protoClickSelects);
}

describe('Messages screen rows', () => {
  it('K1 sets up the dialogue and feedback lists', () => {
    expect(setUp(K1Messages)).toEqual(['LB_DIALOG', 'LB_MESSAGES']);
  });

  it('TSL sets up all five lists', () => {
    expect(setUp(TSLMessages)).toEqual(LISTS);
  });

  it('a click selects a message, except in TSL\'s two effect lists', () => {
    expect(clickLists(K1Messages)).toEqual(['LB_DIALOG', 'LB_MESSAGES']);
    expect(clickLists(TSLMessages)).toEqual(['LB_DIALOG', 'LB_MESSAGES', 'LB_COMBAT']);
  });
});
