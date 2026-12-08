/**
 * A left-button press on the canvas in a minigame: KotOR fires (the swoop
 * gear shift), TSL fires a turret and accelerates a swoop.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { MiniGameType } from '@engine/enums/engine/MiniGameType';
import { minigamePrimaryPress } from '@engine/controls/minigamePrimaryPress';

const makeGame = (type: MiniGameType) => {
  const player = { fire: jest.fn(), onAccelerate: jest.fn() };
  return { type, player };
};

describe('minigamePrimaryPress', () => {
  it('KotOR swoop: the press fires, which runs the gear-shift script', () => {
    const mg = makeGame(MiniGameType.SWOOPRACE);
    minigamePrimaryPress(mg, GameEngineType.KOTOR, false);
    expect(mg.player.fire).toHaveBeenCalledTimes(1);
    expect(mg.player.onAccelerate).not.toHaveBeenCalled();
  });

  it('KotOR turret: the press fires', () => {
    const mg = makeGame(MiniGameType.TURRET);
    minigamePrimaryPress(mg, GameEngineType.KOTOR, false);
    expect(mg.player.fire).toHaveBeenCalledTimes(1);
  });

  it('TSL swoop: the press accelerates instead of firing', () => {
    const mg = makeGame(MiniGameType.SWOOPRACE);
    minigamePrimaryPress(mg, GameEngineType.TSL, false);
    expect(mg.player.onAccelerate).toHaveBeenCalledTimes(1);
    expect(mg.player.fire).not.toHaveBeenCalled();
  });

  it('TSL turret: the press fires', () => {
    const mg = makeGame(MiniGameType.TURRET);
    minigamePrimaryPress(mg, GameEngineType.TSL, false);
    expect(mg.player.fire).toHaveBeenCalledTimes(1);
    expect(mg.player.onAccelerate).not.toHaveBeenCalled();
  });

  it('does nothing while paused', () => {
    const mg = makeGame(MiniGameType.SWOOPRACE);
    minigamePrimaryPress(mg, GameEngineType.KOTOR, true);
    minigamePrimaryPress(mg, GameEngineType.TSL, true);
    expect(mg.player.fire).not.toHaveBeenCalled();
    expect(mg.player.onAccelerate).not.toHaveBeenCalled();
  });

  it('does nothing without a minigame or player', () => {
    expect(() => minigamePrimaryPress(undefined, GameEngineType.KOTOR, false)).not.toThrow();
    expect(() => minigamePrimaryPress({ type: MiniGameType.SWOOPRACE, player: null }, GameEngineType.KOTOR, false)).not.toThrow();
  });
});

describe('canvas mousedown wiring', () => {
  const fs = require('fs') as typeof import('fs');
  const { srcPath } = require('@/tests/helpers/paths');
  it('IngameControls routes an unclaimed left press in a minigame through minigamePrimaryPress', () => {
    const src: string = fs.readFileSync(srcPath('engine', 'controls', 'IngameControls.ts'), 'utf8');
    const handler = src.match(/addEventListener\('mousedown'[\s\S]*?\n {4}\}\);/)?.[0] ?? '';
    expect(handler).toMatch(/GameState\.Mode == EngineMode\.MINIGAME/);
    expect(handler).toMatch(/!Mouse\.downItem && !Mouse\.clickItem/);
    expect(handler).toMatch(/minigamePrimaryPress\(/);
  });
});
