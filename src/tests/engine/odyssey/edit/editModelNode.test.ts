/**
 * @jest-environment node
 *
 * Moving and turning a node where it rests: the node and its one-row rest
 * keys agree, and a written model keeps the edit.
 */
import { describe, expect, it } from '@jest/globals';
import { OdysseyModelControllerType } from '@core/enums/odyssey/OdysseyModelControllerType';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { modelFileStem, setNodeRestOrientation, setNodeRestPosition } from '@engine/odyssey/edit/editModelNode';
import { buildTestModelBuffers } from '@/tests/helpers/testOdysseyModel';
import { exportOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAscii';
import { parseOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAsciiParser';

const files = buildTestModelBuffers({ name: 'm01aa_01a', meshName: 'floor', texture: 'lmy_floor' });

describe('editModelNode', () => {
  it('moves and turns a node at rest, and the written model keeps it', () => {
    const model = OdysseyModel.FromBuffers(files.mdl, files.mdx);
    const node = model.rootNode.children[0];
    setNodeRestPosition(node, { x: 1, y: 2, z: 3 });
    const half = Math.SQRT1_2;
    setNodeRestOrientation(node, { x: 0, y: 0, z: half, w: half });

    const position = node.controllers.get(OdysseyModelControllerType.Position)?.data[0];
    if(position) expect([position.x, position.y, position.z]).toEqual([1, 2, 3]);

    const written = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false });
    const again = OdysseyModel.FromBuffers(written.mdl, written.mdx, { preserveSourceBinary: false }).rootNode.children[0];
    expect([again.position.x, again.position.y, again.position.z]).toEqual([1, 2, 3]);
    expect(again.quaternion.z).toBeCloseTo(half, 4);
    expect(again.quaternion.w).toBeCloseTo(half, 4);
    const key = again.controllers.get(OdysseyModelControllerType.Position)?.data[0];
    expect(key && [key.x, key.y, key.z]).toEqual([1, 2, 3]);
  });

  it('tells listeners about edits to a model read from ASCII', () => {
    const ascii = parseOdysseyModelAscii(exportOdysseyModelAscii(OdysseyModel.FromBuffers(files.mdl, files.mdx)));
    const kinds: string[] = [];
    ascii.addChangeListener((event) => kinds.push(event.kind));
    ascii.markNodeTransformChanged(ascii.rootNode.uuid);
    expect(kinds).toEqual(['node.transform']);
  });

  it('keeps a node moved in a model read from ASCII when written as ASCII again', () => {
    const ascii = parseOdysseyModelAscii(exportOdysseyModelAscii(OdysseyModel.FromBuffers(files.mdl, files.mdx)));
    const name = ascii.rootNode.children[0].name.toLowerCase();
    setNodeRestPosition(ascii.nodes.get(name)!, { x: 4, y: 5, z: 6 });
    const half = Math.SQRT1_2;
    setNodeRestOrientation(ascii.nodes.get(name)!, { x: 0, y: 0, z: half, w: half });
    const again = parseOdysseyModelAscii(exportOdysseyModelAscii(ascii)).nodes.get(name)!;
    expect([again.position.x, again.position.y, again.position.z]).toEqual([4, 5, 6]);
    expect(Math.abs(again.quaternion.z)).toBeCloseTo(half, 4);
    expect(Math.abs(again.quaternion.w)).toBeCloseTo(half, 4);
  });

  it('names a model file without its extension', () => {
    expect(modelFileStem('C:/models/c_bantha.mdl')).toBe('c_bantha');
    expect(modelFileStem('c_bantha.mdl.ascii')).toBe('c_bantha');
    expect(modelFileStem('dir\\p_bastilabb.MDX')).toBe('p_bastilabb');
  });
});
