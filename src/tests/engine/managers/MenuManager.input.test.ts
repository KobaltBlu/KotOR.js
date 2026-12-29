/**
 * What a popup or a closing screen does to the keys.
 * @jest-environment node
 */
import { beforeEach, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { InGameDialog } from '@engine/games/kotor/menu/InGameDialog';
import { InGameDialog as TSLInGameDialog } from '@engine/games/tsl/menu/InGameDialog';
import { MenuChemicals } from '@engine/games/tsl/menu/MenuChemicals';
import { MenuManager } from '@engine/managers/MenuManager';
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
const menus = MenuManager as any;
const popUp = (): any => ({ isOverlayGUI: true, acceptsPadInput: true, isVisible: () => true, setRenderOrderBias: () => {} });
let releaseAll: jest.Mock;

beforeEach(() => {
  releaseAll = jest.fn();
  G.MenuManager = MenuManager;
  G.controls = { keyboard: { releaseAll } };
  G.Mode = EngineMode.INGAME;
  menus.activeMenus = [];
  menus.activeModals = [];
  menus.MenuToolTip = { hide: () => {}, setRenderOrderBias: () => {} };
  menus.activeGUIElement = undefined;
});

it('a popup takes the keys from play and from the edit box under it', () => {
  const box = popUp();
  menus.activeGUIElement = { editable: true, menu: {} };
  MenuManager.Add(box);
  expect(menus.activeGUIElement).toBeUndefined();
  expect(releaseAll).toHaveBeenCalledTimes(1);
  MenuManager.Remove(box);
  expect(releaseAll).toHaveBeenCalledTimes(2);
});

it('a message box leaves the edit box to be given back', () => {
  const edit = { editable: true, menu: {} };
  menus.InGameConfirm = popUp();
  menus.activeGUIElement = edit;
  MenuManager.Add(menus.InGameConfirm);
  expect(menus.activeGUIElement).toBe(edit);
});

it('a closed screen\'s edit box no longer takes the keys', () => {
  const box = popUp();
  MenuManager.Add(box);
  menus.activeGUIElement = { editable: true, menu: box };
  MenuManager.Remove(box);
  expect(menus.activeGUIElement).toBeUndefined();
});

it('keys held in one mode are let go in the next', () => {
  G.Mode = EngineMode.GUI;
  try { EngineModeController.SetEngineMode(EngineMode.DIALOG); } catch { /* the rest of the engine is not here */ }
  expect(releaseAll).toHaveBeenCalled();
});

it('a wrapped reply takes the lines it needs in both games', () => {
  for(const Dialog of [InGameDialog, TSLInGameDialog]){
    const dialog: any = Object.create(Dialog.prototype);
    Object.assign(dialog, { LB_REPLIES: { extent: { height: 100 } }, tGuiPanel: { widget: { add: () => {} } }, resetLetterBox: () => {}, updateTextPosition: () => {} });
    dialog.initializeLayout();
    expect(dialog.LB_REPLIES.forceVariableItemHeight).toBe(true);
  }
});

it('the lab station goes by the leader\'s skills, and sounds when it makes and breaks down', () => {
  const bench: any = Object.create(MenuChemicals.prototype);
  const sounds: string[] = [];
  Object.assign(bench, {
    skillCharacter: { getSkillRank: () => 2 },
    playGuiSound: (name: string) => { sounds.push(name); },
    getSellValue: () => { throw new Error('stop here'); },
  });
  G.PartyManager = { party: [{ getSkillRank: () => 9, getTotalClassLevel: () => 12 }] };
  expect([bench.getSkillRank(7), bench.getCharacterLevel()]).toEqual([9, 12]);
  expect(() => bench.createItem({ item: {} })).toThrow('stop here');
  expect(() => bench.breakdownItem({})).toThrow('stop here');
  expect(sounds).toEqual(['gui_invadd', 'gui_invdrop']);
});
