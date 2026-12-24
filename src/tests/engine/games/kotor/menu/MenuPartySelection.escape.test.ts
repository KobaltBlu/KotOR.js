/**
 * Escape, pad B and pad Back on the party selection screen: they cancel only
 * when Back is allowed; a forced or script-opened screen stays open and asks
 * the player to choose a party.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const confirmFromStringRef = jest.fn();

jest.mock('@engine/gui', () => ({
  GameMenu: class GameMenu {
    padTarget(){ return this; }
    close(){}
    show(){}
    hide(){}
    playBackSound(){}
    triggerControllerBPress(){}
    triggerEscapePress(){ this.triggerControllerBPress(); }
  },
  GUIControl: class GUIControl {},
}));

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    MenuManager: { InGameConfirm: { fromStringRef: (...a: unknown[]) => confirmFromStringRef(...a) } },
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

const TLK_MUST_CHOOSE_PARTY = 42405;

function makeMenu(opts: { forceNPC1?: number; requireAccept?: boolean; allowCancel?: boolean } = {}){
  const menu: any = Object.create(MenuPartySelection.prototype);
  menu.forceNPC1 = opts.forceNPC1 ?? -1;
  menu.forceNPC2 = -1;
  menu.requireAccept = !!opts.requireAccept;
  menu.allowCancel = !!opts.allowCancel;
  menu.onCloseScript = undefined;
  menu.close = jest.fn();
  return menu;
}

const cancelKeys = ['triggerEscapePress', 'triggerControllerBPress', 'triggerControllerBackPress'];

describe('MenuPartySelection cancel keys', () => {
  beforeEach(() => confirmFromStringRef.mockClear());

  it.each(cancelKeys)('%s closes a plain party screen', (key) => {
    const menu = makeMenu();
    menu[key]();
    expect(menu.close).toHaveBeenCalled();
    expect(confirmFromStringRef).not.toHaveBeenCalled();
  });

  it.each(cancelKeys)('%s keeps a screen with a forced member open', (key) => {
    const menu = makeMenu({ forceNPC1: 2 });
    menu[key]();
    expect(menu.close).not.toHaveBeenCalled();
    expect(confirmFromStringRef).toHaveBeenCalledWith(TLK_MUST_CHOOSE_PARTY);
  });

  it.each(cancelKeys)('%s keeps a script-opened screen open', (key) => {
    const menu = makeMenu({ requireAccept: true });
    menu[key]();
    expect(menu.close).not.toHaveBeenCalled();
    expect(confirmFromStringRef).toHaveBeenCalledWith(TLK_MUST_CHOOSE_PARTY);
  });

  it('closes a forced screen whose script allows cancelling', () => {
    const menu = makeMenu({ forceNPC1: 2, requireAccept: true, allowCancel: true });
    menu.triggerEscapePress();
    expect(menu.close).toHaveBeenCalled();
    expect(confirmFromStringRef).not.toHaveBeenCalled();
  });
});
