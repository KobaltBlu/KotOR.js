import { describe, expect, test } from '@jest/globals';
import { roomWalkmeshMatrix } from '@apps/forge/helpers/roomWalkmeshMatrix';
import { Matrix4, Vector3 } from '@math';

const translation = (m: Matrix4) => [m.elements[12], m.elements[13], m.elements[14]].map((v) => Number(v.toFixed(4)));

describe('room walkmesh placement', () => {
  const origin = new Vector3(5, -1.5, 60);

  test('a walkmesh in area space stays put where its room loaded', () => {
    const frame = new Matrix4().makeTranslation(origin.x, origin.y, origin.z);
    expect(translation(roomWalkmeshMatrix(frame, origin, new Matrix4()))).toEqual([0, 0, 0.001]);
  });

  test('it follows the room when the room is moved in the editor', () => {
    const frame = new Matrix4().makeTranslation(7, 2.5, 60);
    expect(translation(roomWalkmeshMatrix(frame, origin, new Matrix4()))).toEqual([2, 4, 0.001]);
  });
});
