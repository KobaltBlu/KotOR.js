/**
 * Every list on the Messages screen shows its entries as message rows. TSL has
 * a combat log and two effect lists on top of K1's dialogue and feedback lists.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const state: { GameKey?: string } = {};
jest.mock('@engine/runtime/GameState', () => ({ GameState: state }));
jest.mock('@engine/gui', () => {
  class Base {}
  return { GameMenu: Base, GUIControl: Base, GUIListBox: Base, GUIProtoItem: Base };
});

import { MenuMessages as K1Messages } from '@engine/games/kotor/menu/MenuMessages';
import { MenuMessages as TSLMessages } from '@engine/games/tsl/menu/MenuMessages';
import { FeebackMessageColor } from '@engine/enums/engine/FeedbackMessageColor';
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
  it.each([['KOTOR', [1, 0, 0]], ['TSL', [0.74, 0.11, 0]]])('%s has its own red for the lines that stand out', (game, red) => {
    state.GameKey = game;
    const row = Object.create(GUIMessageItem.prototype) as any;
    row.node = { message: 'Hit', color: FeebackMessageColor.ATTACK };
    row.setText = jest.fn();
    row.setTextColor = jest.fn();
    row.text = { color: { copy: jest.fn() } };
    row.defaultColor = { setRGB(r: number, g: number, b: number){ Object.assign(this, { r, g, b }); } };
    row.applyNodeContent();
    expect(row.setTextColor).toHaveBeenCalledWith(...red);
  });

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
