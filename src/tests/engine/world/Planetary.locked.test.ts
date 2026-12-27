/**
 * Planets on the galaxy map that are known but locked.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/loaders/MDLLoader', () => ({ MDLLoader: {} }));
jest.mock('@engine/odyssey', () => ({}));

import { GameEngineType } from '@core/enums/engine';
import { Planetary } from '@engine/world/Planetary';
import { GameState } from '@engine/runtime/GameState';

const planet = (enabled: boolean, selectable: boolean) => ({ enabled, selectable }) as any;

describe('SetSelectedPlanet', () => {
  beforeEach(() => {
    Planetary.planets = [planet(true, true), planet(true, false), planet(false, true)];
    Planetary.selectedIndex = -1;
  });
  const select = (index: number) => { Planetary.SetSelectedPlanet(index); return Planetary.selectedIndex; };

  it('takes a locked planet in TSL, so that Accept can say why', () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    expect([select(0), select(1), select(2), select(16)]).toEqual([0, 1, 1, 1]);
  });

  it('refuses it in KotOR', () => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    expect([select(0), select(1), select(2)]).toEqual([0, 0, 0]);
  });
});
