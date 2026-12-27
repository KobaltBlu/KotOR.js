/**
 * Songs open up on the title screen as planets are visited.
 * @jest-environment node
 */
import { beforeEach, expect, it, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { unlockPlanetSongs } from '@engine/games/tsl/planetSongs';
import { GameState } from '@engine/runtime/GameState';

const gs = GameState as any;
let mask: any;

beforeEach(() => {
  mask = '0';
  gs.GameKey = GameEngineType.TSL;
  gs.iniConfig = { getProperty: () => mask, setProperty: (_key: string, value: number) => { mask = value; }, save: jest.fn() };
});

it('adds the planet the area name starts with', () => {
  unlockPlanetSongs('301nar');
  unlockPlanetSongs('602dan');
  unlockPlanetSongs('301nar');
  expect(mask).toBe((1 << 3) | (1 << 6));
  expect(gs.iniConfig.save).toHaveBeenCalledTimes(2);
});

it('ignores other names and the first game', () => {
  unlockPlanetSongs('danm13');
  gs.GameKey = GameEngineType.KOTOR;
  unlockPlanetSongs('301nar');
  expect(mask).toBe('0');
});
