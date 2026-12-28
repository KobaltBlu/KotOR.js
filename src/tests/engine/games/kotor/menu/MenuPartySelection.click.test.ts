/**
 * A click (or pad A) on a party portrait adds or removes that member at once,
 * as both games do; it does not only focus the portrait.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const available = new Set<number>([0, 1, 2]);

jest.mock('@engine/gui', () => ({
  GameMenu: class GameMenu {
    padTarget(){ return this; }
    close(){}
    show(){}
    hide(){}
  },
  GUIControl: class GUIControl {},
}));

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: {
      MaxPartyCount: 9,
      MaxNPCCount: 2,
      IsAvailable: (id: number) => available.has(id),
    },
    MenuManager: { InGameConfirm: { fromStringRef: () => {} } },
  },
}));

jest.mock('@core/managers/KEYManager', () => ({ KEYManager: {} }));
jest.mock('@engine/loaders', () => ({ TextureLoader: {} }));
jest.mock('@engine/module/creature/Creature', () => ({ Creature: class {} }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/nwscript/NWScriptInstance', () => ({ NWScriptInstance: class NWScriptInstance {} }));
jest.mock('@core/resource/ResourceTypes', () => ({ ResourceTypes: {} }));
jest.mock('@engine/gui/guiTextPalette', () => ({ guiTextPalette: {} }));

import { MenuPartySelection } from '@engine/games/kotor/menu/MenuPartySelection';

function makeMenu(){
  const menu: any = Object.create(MenuPartySelection.prototype);
  menu.selectedNPC = -1;
  menu.selectedCount = 0;
  menu.slotState = [0, 1, 2].map(() => ({ canToggle: true, pendingSelected: false, forced: false, partyIndex: -1 }));
  menu.onEnterNPC = jest.fn(async (id: number) => { menu.selectedNPC = id; });
  menu.onEnterUnavailable = jest.fn();
  menu.updateSelectionHighlight = jest.fn();
  menu.setAddRemoveLabel = jest.fn();
  menu.updateCount = jest.fn();
  menu.showDenyMessage = jest.fn();
  Object.defineProperty(menu, 'canModify', { value: true });
  return menu;
}

describe('MenuPartySelection portrait click', () => {
  let menu: any;
  beforeEach(() => { menu = makeMenu(); });

  it('adds the member on the first click and removes it on the second', () => {
    menu.onClickNpc(1);
    expect(menu.onEnterNPC).toHaveBeenCalledWith(1);
    expect(menu.slotState[1].pendingSelected).toBe(true);
    expect(menu.selectedCount).toBe(1);
    menu.onClickNpc(1);
    expect(menu.slotState[1].pendingSelected).toBe(false);
    expect(menu.selectedCount).toBe(0);
  });

  it('stops adding once the party is full', () => {
    menu.onClickNpc(0);
    menu.onClickNpc(1);
    menu.onClickNpc(2);
    expect(menu.slotState[2].pendingSelected).toBe(false);
    expect(menu.selectedCount).toBe(2);
  });

  it('shows the empty details for an unavailable slot, and says they can\'t join', () => {
    menu.onClickNpc(5);
    expect(menu.onEnterUnavailable).toHaveBeenCalled();
    expect(menu.onEnterNPC).not.toHaveBeenCalled();
    expect(menu.showDenyMessage).toHaveBeenCalledWith(42376);
  });
});
