/**
 * @jest-environment node
 *
 * With nothing under the cursor, the nearest object on screen the player can
 * see is hovered. Sight lines are dear, so they are asked from the nearest out.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

const canSeeObject = jest.fn<(player: unknown, object: { seen: boolean }) => boolean>((_player, object) => object.seen);
const objects: { x: number; seen: boolean; position: unknown; box: unknown }[] = [];

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: { getCurrentPlayer: () => ({ position: { x: 0, y: 0, z: 0 } }) },
    currentCamera: { position: { x: 0, y: 0, z: 0 } },
    maxSelectableDistance: 50,
    ResolutionManager: { getViewportWidth: () => 800, getViewportHeight: () => 600 },
    GameObjectManager: {
      get playerSelectableObjects() { return objects; },
      canSeeObject: (player: unknown, object: { seen: boolean }) => canSeeObject(player, object),
    },
  },
}));
jest.mock('@engine/module/guards/isTrigger', () => ({ isTrigger: () => false }));
jest.mock('@engine/loaders', () => ({ TextureLoader: { enQueue: jest.fn() } }));
jest.mock('@engine/controls/Mouse', () => ({ Mouse: { position: { x: 0, y: 0 }, positionViewport: { x: 0, y: 0 } } }));
jest.mock('@core/utility/ApplicationProfile', () => ({ ApplicationProfile: {} }));

import { CursorManager } from '@engine/managers/CursorManager';

const manager = CursorManager as any;

/** What a walk over every object, keeping the nearest seen so far, picks. */
function reference(threshold: number) {
  let best: unknown, bestDist = Infinity;
  for (const o of objects) {
    const d = o.x * o.x;
    if (d > threshold || d >= bestDist || !o.seen) continue;
    best = o; bestDist = d;
  }
  return best;
}

describe('CursorManager.onMouseHitInteractive sticky target', () => {
  afterEach(() => { jest.restoreAllMocks(); canSeeObject.mockClear(); });

  const setUp = (list: [number, boolean][]) => {
    objects.length = 0;
    // The camera stands in every box, so none is hit by the ray itself.
    const box = { isEmpty: () => false, containsPoint: () => true };
    for (const [x, seen] of list) objects.push({ x, seen, position: { x: 1, y: 0, z: 0 }, box });
    manager.raycaster = { far: 1, setFromCamera: () => {}, ray: { origin: {} } };
    jest.spyOn(manager, 'passesMousePickGates').mockReturnValue(true);
    jest.spyOn(manager, 'getStickyMouseThresholdSq').mockReturnValue(100);
    jest.spyOn(manager, 'projectReticleToScreen').mockImplementation(((o: any, _camera: unknown, out: any) => { out.x = o.x; out.y = 0; return true; }) as any);
  };

  it('asks only the nearest when it is in sight', () => {
    setUp([[9, true], [5, true], [2, true]]);
    expect(manager.onMouseHitInteractive()).toBe(objects[2]);
    expect(canSeeObject).toHaveBeenCalledTimes(1);
    expect(manager.raycaster.far).toBe(1);
  });

  it('goes on to the next when the nearest is hidden, and gives up when all are', () => {
    setUp([[9, true], [2, false], [5, true], [30, true]]);
    expect(manager.onMouseHitInteractive()).toBe(objects[2]);
    setUp([[9, false], [2, false]]);
    expect(manager.onMouseHitInteractive()).toBeUndefined();
  });

  it('picks what the full walk picks, ties going to the earlier', () => {
    for (let n = 0; n < 500; n++) {
      setUp([0, 1, 2, 3, 4].map((i) => [(n * 7 + i * i * 3) % 6 * 2, ((n >> i) & 1) === 1]));
      expect(manager.onMouseHitInteractive()).toBe(reference(100));
    }
  });
});
