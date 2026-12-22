/**
 * Moving the store list's selection (pad, keys, hover) updates the item
 * description and price, not only a click.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/gui', () => ({
  GameMenu: class GameMenu { show(){} hide(){} },
}));
jest.mock('@engine/gui/proto-item/GUIInventoryItem', () => ({ GUIInventoryItem: class {} }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { MenuStore } from '@engine/games/kotor/menu/MenuStore';

/** A list box with only the selection callback the store hooks. */
function list(){
  return { onSelected: undefined as any };
}

describe('store list selection', () => {
  it('shows the description and price for whichever item the selection moves to', () => {
    const store = Object.create(MenuStore.prototype) as MenuStore;
    const shown: any[] = [];
    (store as any).LB_SHOPITEMS = list();
    (store as any).LB_INVITEMS = list();
    store.onItemSelected = (item: any) => { shown.push(item); };

    store.bindListSelection();
    const sword = { name: 'sword' };
    const medpac = { name: 'medpac' };
    (store as any).LB_SHOPITEMS.onSelected(sword, null, 1);
    (store as any).LB_INVITEMS.onSelected(medpac, null, 3);
    (store as any).LB_SHOPITEMS.onSelected(undefined, null, -1);

    expect(shown).toEqual([sword, medpac]);
  });
});
