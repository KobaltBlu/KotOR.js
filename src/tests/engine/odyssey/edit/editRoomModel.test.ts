/**
 * @jest-environment node
 *
 * Editing a room model as a model: a copy under a new name, turned a
 * quarter turn at a time, or with its textures swapped, written out again.
 */
import { describe, expect, it } from '@jest/globals';
import { OdysseyModelControllerType } from '@core/enums/odyssey/OdysseyModelControllerType';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import type { OdysseyModelNodeMesh } from '@engine/odyssey/OdysseyModelNodeMesh';
import { packQuaternion, unpackQuaternion } from '@engine/odyssey/binary/packedQuaternion';
import { exportOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAscii';
import { editRoomModelFiles, isResRef, ModelTurnError, modelTextures, renameModel, turnModel } from '@engine/odyssey/edit/editRoomModel';
import { buildTestModelBuffers, TEST_QUAD_ORIENTATION, TEST_QUAD_POSITION } from '@/tests/helpers/testOdysseyModel';

const ROOM = buildTestModelBuffers({ name: 'm01aa_01a', meshName: 'm01aa_01aa', texture: 'lmy_floor' });

const read = (files: { mdl: Uint8Array; mdx: Uint8Array }) => OdysseyModel.FromBuffers(files.mdl, files.mdx, { preserveSourceBinary: false });
const quad = (model: OdysseyModel) => model.rootNode.children[0] as OdysseyModelNodeMesh;
type Quat = [number, number, number, number];
/** (0, 0, sin, cos) · q for a turn about Z by `angle`. */
function aboutZ(angle: number, [x, y, z, w]: Quat): Quat {
  const qz = Math.sin(angle / 2), qw = Math.cos(angle / 2);
  return [qw * x - qz * y, qw * y + qz * x, qw * z + qz * w, qw * w - qz * z];
}
/** q and -q are the same turn. */
function expectSameTurn(actual: { x: number; y: number; z: number; w: number }, expected: Quat, digits = 3): void {
  const sign = Math.sign(actual.w * expected[3] + actual.x * expected[0] + actual.y * expected[1] + actual.z * expected[2]) || 1;
  [actual.x, actual.y, actual.z, actual.w].forEach((v, i) => expect(v * sign).toBeCloseTo(expected[i], digits));
}

describe('editRoomModel', () => {
  it('copies a room under a new name: the model, its root and the nodes named after it', () => {
    const copy = read(editRoomModelFiles(ROOM, { name: 'newmod_01a' }));
    expect(copy.geometryHeader.modelName).toBe('newmod_01a');
    expect(copy.rootNode.name).toBe('newmod_01a');
    expect(quad(copy).name).toBe('newmod_01aa');
    // The copy draws with the same images.
    expect(quad(copy).textureMap1).toBe('lmy_floor');
  });

  it('keeps every node in the text of a renamed model', () => {
    const model = read(ROOM);
    renameModel(model, 'newmod_01a');
    expect(exportOdysseyModelAscii(model)).toBe(exportOdysseyModelAscii(read(editRoomModelFiles(ROOM, { name: 'newmod_01a' }))));
  });

  it('refuses a name the game can\'t use', () => {
    expect(isResRef('newmod_01a')).toBe(true);
    expect(isResRef('a_name_longer_than_16')).toBe(false);
    expect(() => editRoomModelFiles(ROOM, { name: 'bad name' })).toThrow();
  });

  it('turns the nodes under the root, their keys and the bounds, a quarter turn at a time', () => {
    const turned = read(editRoomModelFiles(ROOM, { quarterTurns: 1 }));
    const mesh = quad(turned);
    const [x, y, z] = TEST_QUAD_POSITION;
    expect([mesh.position.x, mesh.position.y, mesh.position.z].map((v) => +v.toFixed(5))).toEqual([-y, x, z].map((v) => +v.toFixed(5)));
    const expected = aboutZ(Math.PI / 2, TEST_QUAD_ORIENTATION as Quat);
    expectSameTurn(mesh.quaternion, expected);
    const key = mesh.controllers.get(OdysseyModelControllerType.Orientation)!.data[0];
    expectSameTurn(key, expected);
    const at = mesh.controllers.get(OdysseyModelControllerType.Position)!.data[0];
    expect([at.x, at.y].map((v) => +v.toFixed(5))).toEqual([-y, x].map((v) => +v.toFixed(5)));
    // The vertices stay in the node's own space.
    expect(Array.from(mesh.vertices)).toEqual(Array.from(quad(read(ROOM)).vertices));
  });

  it('comes back to where it started after four quarter turns', () => {
    let files = ROOM;
    for(let i = 0; i < 4; i++) files = editRoomModelFiles(files, { quarterTurns: 1 });
    const mesh = quad(read(files));
    expect([mesh.position.x, mesh.position.y, mesh.position.z].map((v) => +v.toFixed(4))).toEqual(TEST_QUAD_POSITION.map((v) => +v.toFixed(4)));
    expectSameTurn(mesh.quaternion, TEST_QUAD_ORIENTATION as Quat);
  });

  it('won\'t turn a model whose root is moved', () => {
    const model = read(ROOM);
    model.rootNode.position.set(1, 0, 0);
    expect(() => turnModel(model, 1)).toThrow(ModelTurnError);
  });

  it('swaps textures by name and lists them, lightmaps apart', () => {
    const model = read(editRoomModelFiles(ROOM, { textures: { lmy_floor: 'lmy_floor02' } }));
    expect(quad(model).textureMap1).toBe('lmy_floor02');
    expect(modelTextures(model).textures).toEqual(['lmy_floor02']);
  });

  it('packs orientation keys so they read back as the same turn', () => {
    for(const q of [[0, 0, 0, 1], [0, 0, Math.SQRT1_2, Math.SQRT1_2], [0.5, 0.5, 0.5, 0.5]] as Quat[]){
      const [x, y, z, w] = unpackQuaternion(packQuaternion(q));
      // Packed keys keep about three places.
      expectSameTurn({ x, y, z, w }, q, 2);
    }
  });
});
