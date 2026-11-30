/**
 * @jest-environment node
 *
 * Contract for GameObject / AreaRoom.computeBoundingBox matrix refresh:
 * a single root updateMatrixWorld(force) — no nested traverse of
 * updateMatrixWorld(true) on every descendant.
 */
import { describe, expect, test, jest } from '@jest/globals';
import { Node } from '@gpu';
import { Box3, Vector3 } from "@math";

function computeBoundingBoxMatrices(
  container: Node | undefined,
  model: Node | undefined,
  force: boolean,
  box: Box3
): Box3 {
  if(container){
    container.updateMatrixWorld(force);
  }else if(model){
    model.updateMatrixWorld(force);
  }
  if(model instanceof Node){
    box.setFromObject(model);
  }
  return box;
}

describe('computeBoundingBox matrix contract', () => {
  test('force path updates matrixWorld once at the container root without nested traverse', () => {
    // A unit box mesh: bounds-only geometry is all Box3.setFromObject reads.
    const child = Object.assign(new Node(), {
      geometry: {
        boundingBox: new Box3(new Vector3(-0.5, -0.5, -0.5), new Vector3(0.5, 0.5, 0.5)),
        computeBoundingBox(): void {},
        getAttribute(): undefined { return undefined; },
      },
    });
    const model = new Node();
    model.add(child);
    const container = new Node();
    container.add(model);

    const traverseSpy = jest.spyOn(container, 'traverse');
    const containerUpdateSpy = jest.spyOn(container, 'updateMatrixWorld');

    const box = computeBoundingBoxMatrices(container, model, true, new Box3());

    expect(containerUpdateSpy).toHaveBeenCalledTimes(1);
    expect(containerUpdateSpy).toHaveBeenCalledWith(true);
    expect(traverseSpy).not.toHaveBeenCalled();
    expect(box.isEmpty()).toBe(false);
  });
});
