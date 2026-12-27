/**
 * Escape backs out of a menu the way its own Back or Cancel button does, with
 * the matching sound; a few screens ignore it or answer it differently.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const sounds: string[] = [];
const gameState: any = {
  controls: { controllerHidesCursor: true },
  guiAudioEmitter: { playSoundFireAndForget: (name: string) => { sounds.push(name); } },
  TLKManager: { GetStringById: () => ({ Value: 'Text' }) },
  InventoryManager: undefined,
};

jest.mock('@engine/controls', () => ({ KeyMapper: { ACTIONS_ALL: [] as any[] } }));
jest.mock('@engine/controls/KeyMapper', () => ({ KeyMapper: {}, KeyCodeToLanguage0: {} }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: gameState }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: {} }));
jest.mock('@engine/managers/CharGenManager', () => ({ CharGenQuickStep: {}, CharGenCustomStep: {} }));
jest.mock('@engine/managers/GameOverManager', () => ({ GameOverManager: {} }));
jest.mock('@core/managers/TwoDAManager', () => ({ TwoDAManager: {} }));
jest.mock('@engine/loaders', () => ({ ResourceLoader: {}, TextureLoader: {}, MDLLoader: {} }));
jest.mock('@engine/gui/GUIControl', () => ({ GUIControl: class {} }));
jest.mock('@engine/gui/GUIControlFactory', () => ({ GUIControlFactory: {} }));
jest.mock('@engine/gui/list-row/listRowHover', () => ({ shouldSuppressGameMenuHoverForListRow: () => false }));
jest.mock('@engine/gui/guiVoid', () => ({
  getGodRayPixels: (): Uint8Array => new Uint8Array(0),
  GUI_FOG_VOLUME: { periodSeconds: 64 },
}));
jest.mock('@core/resource/GFFObject', () => ({ GFFObject: class {} }));
jest.mock('@core/resource/ResourceTypes', () => ({ ResourceTypes: {} }));
jest.mock('@engine/render/odyssey/OdysseyTexture', () => ({ OdysseyTexture: class {} }));
jest.mock('@engine/render/gpu/GameModels', () => ({ GameModels: {} }));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: {} }));
jest.mock('@engine/render/gpu/GpuAreaView', () => ({ GpuAreaView: {} }));
jest.mock('@engine/odyssey', () => ({ OdysseyModel: {} }));
jest.mock('@engine/audio', () => ({}));
jest.mock('@engine/audio/AudioLoader', () => ({ AudioLoader: {} }));
jest.mock('@engine/audio/AudioEngine', () => ({ AudioEngine: {} }));
jest.mock('@engine/save/CurrentGame', () => ({ CurrentGame: {} }));
jest.mock('@engine/save/ModuleSaveTable', () => ({ ModuleSaveTable: {} }));
jest.mock('@engine/module/Item', () => ({ Item: class {} }));
jest.mock('@engine/module/creature/chargenPauseCycle', () => ({ chargenPauseCycle: {} }));
jest.mock('@engine/games/CharGenClasses', () => ({ charGenClasses: {} }));
jest.mock('@engine/games/itemUpgrade', () => ({
  UpgradeCategory: { NONE: 0, LIGHTSABER: 2 },
  findCrystalRowForItem: (item: any) => item.getTag() === 'known' ? 0 : -1,
  getUpgradableType: () => 1,
  buildSessionSlots: (): unknown[] => [],
}));
jest.mock('@engine/games/kotor/menu/charGenCancel', () => ({}));
jest.mock('@engine/games/kotor/menu/charGenSteps', () => ({}));
jest.mock('@engine/menu/actionMenuUsable', () => ({ canCreatureEquipItem: () => true }));
jest.mock('@engine/gui/proto-item/GUIItemEquipped', () => ({ GUIItemEquipped: class {} }));
jest.mock('@engine/gui/proto-item/GUIInventoryItem', () => ({ GUIInventoryItem: class {} }));
jest.mock('@engine/gui/proto-item/GUIItemNone', () => ({ GUIItemNone: class {} }));
jest.mock('@engine/gui/guiMatrix', () => ({ commitGuiTransform: () => {}, freezeGuiTree: () => {} }));
jest.mock('@engine/runtime/EngineModeController', () => ({
  EngineModeController: { setMode: () => {}, getMode: () => 0 },
}));
jest.mock('@engine/gui', () => {
  class FakeButton {
    extent = { left: 4, top: 150, width: 10, height: 10 };
    setExtentLeft(v: number) { this.extent.left = v; }
    setExtentTop(v: number) { this.extent.top = v; }
    setExtentWidth(v: number) { this.extent.width = v; }
    setExtentHeight(v: number) { this.extent.height = v; }
    setText() {}
    setTooltipText() {}
    addEventListener() {}
    createControl() { return { position: {} }; }
  }
  return {
    get GameMenu() { return (jest.requireActual('@engine/gui/GameMenu') as any).GameMenu; },
    GUIButton: FakeButton,
    GUIControl: class {},
    GUIProtoItem: class { createControl() {} },
    LBL_3DView: class {},
  };
});

import { GameMenu } from '@engine/gui/GameMenu';
import { CharGenClass } from '@engine/games/kotor/menu/CharGenClass';
import { CharGenCustomPanel } from '@engine/games/kotor/menu/CharGenCustomPanel';
import { CharGenQuickPanel } from '@engine/games/kotor/menu/CharGenQuickPanel';
import { InGameConfirm } from '@engine/games/kotor/menu/InGameConfirm';
import { MainMenu } from '@engine/games/kotor/menu/MainMenu';
import { MenuEquipment } from '@engine/games/kotor/menu/MenuEquipment';
import { MenuKeyboardMapping } from '@engine/games/kotor/menu/MenuKeyboardMapping';
import { MenuSaveName } from '@engine/games/kotor/menu/MenuSaveName';
import { MenuUpgrade } from '@engine/games/kotor/menu/MenuUpgrade';
import { MenuGameOver } from '@engine/games/tsl/menu/MenuGameOver';
import { GUIKeyMapItem } from '@engine/games/kotor/gui/GUIKeyMapItem';

function button(visible = true): any {
  return { clicks: 0, click() { this.clicks++; }, isVisible: () => visible, isClickable: () => visible, widget: { visible } };
}

/** A menu of the given class whose back button is `back`. */
function menuOf<T extends GameMenu>(Type: new () => T, back = button()): any {
  const menu: any = new Type();
  menu.manager = { MenuTop: undefined };
  menu.bVisible = true;
  menu.close = jest.fn();
  menu.findPadBackButton = () => back;
  return menu;
}

/** An open in-game tab screen whose back button closes it for real. */
function tabMenu<T extends GameMenu>(Type: new () => T): any {
  const menu = menuOf(Type, { ...button(), click: () => menu.close() });
  delete menu.close;
  menu.hide = jest.fn();
  menu.childMenu = { isVisible: () => false };
  menu.manager = { MenuTop: menu.childMenu, activeMenus: [menu], Remove: jest.fn() };
  menu.padTarget = () => menu;
  return menu;
}

beforeEach(() => { sounds.length = 0; });

describe('Escape on a menu', () => {
  it('presses the back button with a click and does not just close', () => {
    const back = button();
    const menu = menuOf(GameMenu, back);
    menu.triggerEscapePress();
    expect(back.clicks).toBe(1);
    expect(menu.close).not.toHaveBeenCalled();
    expect(sounds).toEqual(['gui_click']);
  });

  it('plays only the closing sound on an in-game tab screen', () => {
    const menu = tabMenu(GameMenu);
    menu.triggerEscapePress();
    expect(sounds).toEqual(['gui_close']);
  });

  it('goes to the panel the menu hosts', () => {
    const back = button();
    const inner = menuOf(GameMenu, back);
    const outer = menuOf(GameMenu);
    outer.childMenu = inner;
    outer.triggerEscapePress();
    expect(back.clicks).toBe(1);
  });
});

describe('Escape on particular screens', () => {
  it('does nothing on the main menu and on the TSL death screen', () => {
    for(const Type of [MainMenu, MenuGameOver] as any[]){
      const back = button();
      menuOf(Type, back).triggerEscapePress();
      expect(back.clicks).toBe(0);
    }
    expect(sounds).toEqual([]);
  });

  it('answers a question with Cancel and a notice with OK', () => {
    const box = menuOf(InGameConfirm);
    box.BTN_OK = button();
    box.BTN_CANCEL = button();
    box.triggerEscapePress();
    expect([box.BTN_OK.clicks, box.BTN_CANCEL.clicks]).toEqual([0, 1]);
    box.BTN_CANCEL = button(false);
    box.triggerEscapePress();
    expect([box.BTN_OK.clicks, box.BTN_CANCEL.clicks]).toEqual([1, 0]);
  });

  it('steps back in the character creation panels', () => {
    for(const Type of [CharGenQuickPanel, CharGenCustomPanel] as any[]){
      const menu = menuOf(Type);
      menu.stepBack = jest.fn();
      menu.triggerEscapePress();
      expect(menu.stepBack).toHaveBeenCalledTimes(1);
    }
    expect(sounds).toEqual(['gui_click', 'gui_click']);
  });

  it('is ignored for the first half second of the class screen', () => {
    const now = jest.spyOn(performance, 'now');
    try{
      const back = button();
      const menu = menuOf(CharGenClass, back);
      menu.openedAt = 1000;
      now.mockReturnValue(1499);
      menu.triggerEscapePress();
      expect(back.clicks).toBe(0);
      now.mockReturnValue(1500);
      menu.triggerEscapePress();
      expect(back.clicks).toBe(1);
      menu.selecting = true;
      menu.triggerEscapePress();
      expect(back.clicks).toBe(1);
    }finally{
      now.mockRestore();
    }
  });

  it('only stops the wait while a key row waits for a key', () => {
    const cancel = button();
    const menu = menuOf(MenuKeyboardMapping, cancel);
    menu.capturing = true;
    menu.triggerEscapePress();
    expect(menu.capturing).toBe(false);
    expect(cancel.clicks).toBe(0);
    menu.triggerEscapePress();
    expect(cancel.clicks).toBe(1);
  });

  it('cancels the save name box without a sound', () => {
    const cancel = button();
    menuOf(MenuSaveName, cancel).triggerEscapePress();
    expect(cancel.clicks).toBe(1);
    expect(sounds).toEqual([]);
  });

  it('clicks while choosing an item for a slot and closes with the tab sound otherwise', () => {
    const menu = tabMenu(MenuEquipment);
    const close = menu.findPadBackButton;
    menu.findPadBackButton = () => button();
    menu.equipmentSelectionActive = true;
    menu.triggerEscapePress();
    menu.equipmentSelectionActive = false;
    menu.findPadBackButton = close;
    menu.triggerEscapePress();
    expect(sounds).toEqual(['gui_click', 'gui_close']);
  });
});

describe('key mapping rows', () => {
  it('put the label and the key button inside their own row', () => {
    const row: any = Object.create(GUIKeyMapItem.prototype);
    Object.assign(row, {
      extent: { width: 607, height: 71 },
      parent: { border: { inneroffset: 5 } },
      node: { actionstrref: 1, descstrref: -1, editCharacter: 'w', editLanguage0: 1 },
      children: [], widget: { add: () => {} }, zIndex: 0,
      applyBindingColors: () => {},
    });
    row.createControl();
    expect(row.children).toHaveLength(2);
    for(const { extent } of row.children){
      expect(extent.top).toBe(0);
      expect(extent.left).toBeGreaterThanOrEqual(0);
      expect(extent.left + extent.width).toBeLessThanOrEqual(607);
    }
    expect(row.buttonLabel.extent.width).toBe(410);
    expect(row.buttonKey.extent).toMatchObject({ left: 412, width: 195 });
  });
});

describe('workbench', () => {
  it('takes one unit from the stack an unequipped item joined', () => {
    const stock = { getTag: () => 'blade' };
    const worn = { getTag: () => 'blade', getStackSize: () => 1, getUpgradeSlot: () => -1 };
    const removeItem = jest.fn();
    gameState.InventoryManager = { inventory: [stock], removeItem, getItemByTag: () => stock };
    const menu = menuOf(MenuUpgrade);
    menu.open = jest.fn();
    menu.openWithItem({ item: worn, equipped: true, equipSlot: 32, creature: { unequipSlot: () => {} } });
    expect(removeItem).toHaveBeenCalledWith(stock, 1);
    expect(menu.workingItem).toBe(worn);
  });

  it("doesn't open for a KotOR saber whose colour crystal isn't known", () => {
    const opens = (key: string, tag: string) => {
      const item = { getTag: () => tag, getStackSize: () => 1, getUpgradeSlot: () => -1 };
      gameState.GameKey = key;
      gameState.InventoryManager = { inventory: [item], removeItem: jest.fn() };
      const menu = menuOf(MenuUpgrade);
      menu.open = jest.fn();
      menu.openWithItem({ item }, 2);
      // The item stays in the pack when the screen doesn't open.
      expect(gameState.InventoryManager.removeItem).toHaveBeenCalledTimes(menu.open.mock.calls.length);
      return menu.open.mock.calls.length === 1;
    };
    expect(opens('KOTOR', 'known')).toBe(true);
    expect(opens('KOTOR', 'odd')).toBe(false);
    expect(opens('TSL', 'odd')).toBe(true);
    gameState.GameKey = undefined;
  });

  it("takes an item straight off a companion who isn't in the party", () => {
    const stock = { getTag: () => 'blade' };
    const worn: any = { getTag: () => 'blade', getStackSize: () => 1, getUpgradeSlot: () => -1 };
    const removeItem = jest.fn();
    gameState.InventoryManager = { inventory: [stock], removeItem, getItemByTag: () => stock };
    gameState.PartyManager = { party: [] };
    let leftToNobody = false;
    const menu = menuOf(MenuUpgrade);
    menu.open = jest.fn();
    menu.openWithItem({ item: worn, equipped: true, equipSlot: 32, creature: { npcId: 2, unequipSlot: () => { leftToNobody = worn.removingFromPossessor; } } });
    expect(leftToNobody).toBe(true);
    expect(worn.removingFromPossessor).toBe(false);
    expect(removeItem).not.toHaveBeenCalled();
    expect(menu.workingItem).toBe(worn);
  });
});
