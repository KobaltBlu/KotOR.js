/**
 * TSL's death screen: a steady quarter speed, and buttons that stay drab and
 * dead for half a second.
 * @jest-environment node
 */
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameMenu } from '@engine/gui';
import { TSL_TEXT_PALETTE, rgbArgs } from '@engine/gui/guiTextPalette';
import { MenuGameOver } from '@engine/games/tsl/menu/MenuGameOver';
import { GameOverManager } from '@engine/managers/GameOverManager';
import { GameState } from '@engine/runtime/GameState';

const gs = GameState as any;
const manager = GameOverManager as any;
let menu: any;

beforeEach(() => {
  jest.spyOn(GameMenu.prototype, 'open').mockImplementation(function (this: any) { this.bVisible = true; });
  jest.spyOn(GameMenu.prototype, 'update').mockImplementation(() => {});
  menu = Object.create(MenuGameOver.prototype);
  for(const name of ['BTN_LASTSAVE', 'BTN_LOADGAME', 'BTN_QUIT']) menu[name] = { setBorderColor: jest.fn(), setTextColor: jest.fn() };
  gs.MenuManager = { MenuGameOver: menu };
  gs.FadeOverlayManager = { isFading: () => true };
  Object.assign(manager, { gameOver: true, endGamePending: false, endGameDelay: 0, deathElapsed: 0, deathSpeedDirty: true });
});
afterEach(() => {
  jest.restoreAllMocks();
  gs.timeScale = 1;
  manager.gameOver = false;
});

it('runs at a quarter speed throughout', () => {
  gs.GameKey = GameEngineType.TSL;
  const speeds = [0.1, 1, 2, 5].map((delta) => { GameOverManager.UpdateDeathSequence(delta); return gs.timeScale; });
  expect(speeds).toEqual([0.25, 0.25, 0.25, 0.25]);
  gs.GameKey = GameEngineType.KOTOR;
  Object.assign(manager, { deathElapsed: 0, deathSpeedDirty: true });
  GameOverManager.UpdateDeathSequence(0.1);
  expect(gs.timeScale).toBe(1);
});

it('locks the buttons for half a second, in the colours of something unusable', () => {
  gs.GameKey = GameEngineType.TSL;
  menu.openDeath();
  expect(menu.BTN_QUIT.setBorderColor).toHaveBeenLastCalledWith(...rgbArgs(TSL_TEXT_PALETTE.disabled));
  const frame = (delta: number) => { GameOverManager.UpdateDeathSequence(delta); menu.update(delta); };
  frame(0.3);
  expect(menu.buttonEnableDelay).toBeCloseTo(0.2);
  expect(menu.BTN_QUIT.setTextColor).toHaveBeenCalledTimes(1);
  frame(0.3);
  expect(menu.buttonEnableDelay).toBe(0);
  expect(menu.BTN_QUIT.setBorderColor).toHaveBeenLastCalledWith(...rgbArgs(TSL_TEXT_PALETTE.selectBorder));
  expect(menu.BTN_QUIT.setTextColor).toHaveBeenLastCalledWith(...rgbArgs(TSL_TEXT_PALETTE.standard));
});
