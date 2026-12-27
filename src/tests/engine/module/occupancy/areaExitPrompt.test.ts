/**
 * The way out that is named on screen is the one the player looks at.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

let seen = true;
let floor = true;
jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => seen }));
jest.mock('@engine/pathfinding/staticWalkBlockers', () => ({ isStaticWalkClearDetailed: () => ({ clear: floor }) }));

import { Matrix4, Vector3 } from '@math';
import { ModuleDoorOpenState } from '@core/enums/module/ModuleDoorOpenState';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';
import { findAreaExitAhead } from '@engine/module/occupancy/areaExitPrompt';

const NORTH = new Vector3(0, 1, -0.4);
const player: any = { position: new Vector3(0, 0, 0) };

function door(x: number, y: number, over: any = {}): any {
  return {
    position: new Vector3(x, y, 0),
    openState: ModuleDoorOpenState.OPEN1,
    getLinkedToModule: () => 'danm14aa',
    model: { modelHeader: { boundingMinX: -1, boundingMaxX: 1 } },
    container: { updateMatrix(){}, matrix: new Matrix4().makeTranslation(x, y, 0) },
    ...over,
  };
}
function trigger(y: number, over: any = {}): any {
  return {
    type: ModuleTriggerType.TRANSITION,
    worldVertices: [new Vector3(-2, y, 0), new Vector3(2, y, 0), new Vector3(2, y + 1, 0), new Vector3(-2, y + 1, 0)],
    ...over,
  };
}
const ahead = (doors: any[], triggers: any[] = [], look = NORTH, isTSL = false) =>
  findAreaExitAhead({ doors, triggers } as any, player, look, isTSL);

beforeEach(() => { seen = true; floor = true; });

describe('the area exit ahead', () => {
  it('is an open door up to 8 m away in the direction of the camera', () => {
    const near = door(0.5, 7.5);
    expect(ahead([near])).toBe(near);
    expect(ahead([door(0, 8.5)])).toBeUndefined();
    expect(ahead([door(3, 5)])).toBeUndefined();
    expect(ahead([near], [], new Vector3(0, -1, 0))).toBeUndefined();
  });

  it('is never a door that is shut, broken or leads nowhere', () => {
    expect(ahead([door(0, 3, { openState: ModuleDoorOpenState.CLOSED })])).toBeUndefined();
    expect(ahead([door(0, 3, { openState: ModuleDoorOpenState.DESTROYED })])).toBeUndefined();
    expect(ahead([door(0, 3, { getLinkedToModule: () => '' })])).toBeUndefined();
  });

  it('is a transition trigger the look line runs into', () => {
    const exit = trigger(6);
    expect(ahead([], [exit])).toBe(exit);
    expect(ahead([], [trigger(9)])).toBeUndefined();
    expect(ahead([], [trigger(6, { type: ModuleTriggerType.GENERIC })])).toBeUndefined();
  });

  it('must be in sight with floor all the way', () => {
    seen = false;
    expect(ahead([door(0, 3)], [trigger(6)])).toBeUndefined();
    seen = true;
    floor = false;
    expect(ahead([door(0, 3)], [trigger(6)])).toBeUndefined();
  });

  it('is the nearer of two doors in K1 and the farther in TSL', () => {
    const near = door(0, 3);
    const far = door(0, 6);
    expect(ahead([near, far])).toBe(near);
    expect(ahead([far, near])).toBe(near);
    expect(ahead([near, far], [], NORTH, true)).toBe(far);
    expect(ahead([far, near], [], NORTH, true)).toBe(far);
  });

  it('judges a door without a model by its direction', () => {
    const plain = door(1, 4, { model: undefined });
    expect(ahead([plain])).toBe(plain);
    expect(ahead([door(3, 4, { model: undefined })])).toBeUndefined();
  });
});
