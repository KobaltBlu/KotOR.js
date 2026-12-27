/**
 * Statues, pillars and other placeables marked HitCheck hide what is behind them.
 * @jest-environment node
 */
import { expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/module/modelPick', () => ({ rayHitModel: jest.fn((_ray: any, model: any) => model.at) }));

import { Box3, Raycaster, Vector3 } from '@math';
import { sceneHitCheckSegment } from '@engine/render/sceneHitCheck';

it('only a marked one on the line blocks it', () => {
  const blocked = (hitcheck: boolean, at: number, y = 0) => sceneHitCheckSegment({
    rooms: [], doors: [],
    placeables: [{ placeableAppearance: { hitcheck }, model: { at }, box: new Box3(new Vector3(4, y - 1, 0), new Vector3(6, y + 1, 2)) }],
  } as any, new Vector3(0, 0, 1), new Vector3(10, 0, 1), new Raycaster());
  expect(blocked(true, 4)).toBe(true);
  expect(blocked(false, 4)).toBe(false);
  expect(blocked(true, 12)).toBe(false);
  expect(blocked(true, 4, 50)).toBe(false);
});
