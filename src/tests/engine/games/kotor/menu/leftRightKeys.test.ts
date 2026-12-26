/**
 * Left and right (keys or d-pad) in the menus that use them, and Q and E in TSL's party screen.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { IngameControls } from '@engine/controls/IngameControls';
import { MenuGalaxyMap } from '@engine/games/kotor/menu/MenuGalaxyMap';
import { MenuGameplay } from '@engine/games/kotor/menu/MenuGameplay';
import { MenuKeyboardMapping } from '@engine/games/kotor/menu/MenuKeyboardMapping';
import { MenuComponent } from '@engine/games/tsl/menu/MenuComponent';
import { MenuChemicals } from '@engine/games/tsl/menu/MenuChemicals';
import { MenuPartySelection } from '@engine/games/tsl/menu/MenuPartySelection';

let sounds: string[];
const bare = (Type: any, over: any): any => {
  const menu = Object.create(Type.prototype);
  for(const [key, value] of Object.entries(over)) Object.defineProperty(menu, key, { value, writable: true, configurable: true });
  return menu;
};

beforeEach(() => {
  sounds = [];
  (GameState as any).guiAudioEmitter = { playSoundFireAndForget: (name: string) => sounds.push(name) };
});

it('the arrow keys move through the menu on top, left and right not in a conversation', () => {
  const pressed: string[] = [];
  const menu = Object.fromEntries(['Up', 'Down', 'Left', 'Right'].map((dir) => [`triggerControllerD${dir}Press`, () => pressed.push(dir)]));
  const controls = Object.create(IngameControls.prototype) as IngameControls;
  controls.getTopInputModal = () => undefined;
  (GameState as any).MenuManager = { GetCurrentMenu: () => ({ ...menu, padTarget: () => ({ ownsMenuKey: () => false }) }) };
  const press = () => ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW'].map((code) => controls.pressMenuKey({ code } as KeyboardEvent));
  GameState.Mode = EngineMode.GUI;
  expect(press()).toEqual([true, true, true, true, false]);
  expect(pressed.splice(0)).toEqual(['Up', 'Down', 'Left', 'Right']);
  GameState.Mode = EngineMode.DIALOG;
  press();
  expect(pressed.splice(0)).toEqual(['Up', 'Down']);
  GameState.Mode = EngineMode.INGAME;
  expect(press()).toEqual([false, false, false, false, false]);
});

it('galaxy map: up and left go back a planet, down and right go on, with a sound', () => {
  const steps: string[] = [];
  const menu = bare(MenuGalaxyMap, { nextPlanet: () => steps.push('next'), prevPlanet: () => steps.push('prev') });
  menu.triggerControllerDUpPress();
  menu.triggerControllerDLeftPress();
  menu.triggerControllerDDownPress();
  menu.triggerControllerDRightPress();
  expect(steps).toEqual(['prev', 'prev', 'next', 'next']);
  expect(sounds).toEqual(Array(4).fill('gui_scroll'));
});

it('gameplay options: change the difficulty while it is picked, stopping at the ends', () => {
  const BTN_DIFFICULTY = {};
  let focus: any = BTN_DIFFICULTY;
  const moved = jest.fn();
  const menu = bare(MenuGameplay, { BTN_DIFFICULTY, getPadFocus: () => focus, selectedDifficulty: 1, padTarget(){ return this; }, padNavigate: moved });
  menu.BTN_DIFFLEFT = { click: () => { menu.selectedDifficulty = Math.max(0, menu.selectedDifficulty - 1); } };
  menu.BTN_DIFFRIGHT = { click: () => { menu.selectedDifficulty = Math.min(2, menu.selectedDifficulty + 1); } };
  menu.triggerControllerDRightPress();
  menu.triggerControllerDRightPress();
  expect(menu.selectedDifficulty).toBe(2);
  expect(sounds).toEqual(['gui_scroll']);
  menu.triggerControllerDLeftPress();
  expect(menu.selectedDifficulty).toBe(1);
  expect(moved).not.toHaveBeenCalled();
  focus = {};
  menu.triggerControllerDLeftPress();
  expect(menu.selectedDifficulty).toBe(1);
  expect(moved).toHaveBeenCalledWith('left');
});

it('key mapping: step through the three filters, but not while a key is awaited', () => {
  const menu = bare(MenuKeyboardMapping, { page: 0, capturing: false, setFilterPage(page: number){ this.page = page; } });
  menu.triggerControllerDLeftPress();
  expect(menu.page).toBe(2);
  menu.triggerControllerDRightPress();
  expect(menu.page).toBe(0);
  menu.capturing = true;
  menu.triggerControllerDRightPress();
  expect(menu.page).toBe(0);
});

describe('TSL crafting filters', () => {
  it('workbench: steps the filters of the view on show, wrapping round', () => {
    const menu = bare(MenuComponent, {
      buyView: true, updateCreateFilterButtons(){}, updateBreakFilterButtons(){}, populateShop(){}, populateInventory(){},
    });
    const groups = menu.createFilterButtons().map(([, group]: any) => group);
    menu.createGroup = groups[0];
    menu.triggerControllerDLeftPress();
    expect(menu.createGroup).toBe(groups[4]);
    menu.triggerControllerDRightPress();
    expect(menu.createGroup).toBe(groups[0]);
    const filters = menu.breakFilterButtons().map(([, filter]: any) => filter);
    menu.buyView = false;
    menu.breakFilter = filters[0];
    menu.triggerControllerDRightPress();
    expect([menu.breakFilter, menu.createGroup]).toEqual([filters[1], groups[0]]);
  });

  it('lab station: steps the create filters, and none in the breakdown view', () => {
    const menu = bare(MenuChemicals, { buyView: true, createGroup: 0, updateFilterButtons(){}, populateShop(){} });
    menu.triggerControllerDLeftPress();
    expect(menu.createGroup).toBe(3);
    menu.triggerControllerDRightPress();
    expect(menu.createGroup).toBe(0);
    menu.buyView = false;
    menu.triggerControllerDRightPress();
    expect(menu.createGroup).toBe(0);
  });
});

it('TSL party selection: Q goes to Abilities and E to the Journal, unless a script opened it', () => {
  const BTN_ABI = { click: jest.fn() };
  const BTN_JOU = { click: jest.fn() };
  const menu = bare(MenuPartySelection, { manager: { MenuTop: { BTN_ABI, BTN_JOU } }, requireAccept: false });
  menu.triggerControllerBumperLPress();
  menu.triggerControllerBumperRPress();
  expect([BTN_ABI.click.mock.calls.length, BTN_JOU.click.mock.calls.length]).toEqual([1, 1]);
  menu.requireAccept = true;
  menu.triggerControllerBumperLPress();
  menu.triggerControllerBumperRPress();
  expect([BTN_ABI.click.mock.calls.length, BTN_JOU.click.mock.calls.length]).toEqual([1, 1]);
});
