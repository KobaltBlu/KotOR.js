/**
 * @jest-environment node
 *
 * A clip moves the node that has its bone's number, so a model that takes
 * clips from a supermodel has to share the supermodel's numbers.
 */
import { describe, expect, it } from '@jest/globals';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { addNode, nodesDepthFirst } from '@engine/odyssey/edit/editModelTree';
import { numberNodes } from '@engine/odyssey/edit/numberNodes';
import { parseOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAsciiParser';
import { matchClipBones } from '@engine/odyssey/matchClipBones';

const text = (name: string, supermodel: string, nodes: [string, string][], clip: [string, string][] = []) => [
  `newmodel ${name}`, `setsupermodel ${name} ${supermodel}`, `beginmodelgeom ${name}`,
  ...nodes.flatMap(([node, parent]) => [`node dummy ${node}`, `  parent ${parent}`, 'endnode']),
  `endmodelgeom ${name}`,
  ...(clip.length ? [`newanim walk ${name}`, '  length 1', `  animroot ${name}`, ...clip.flatMap(([node, parent]) => [`  node dummy ${node}`, `    parent ${parent}`, '  endnode']), `doneanim walk ${name}`] : []),
  `donemodel ${name}`,
].join('\n');
const reread = (model: OdysseyModel) => {
  const { mdl, mdx } = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false });
  return OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
};
const numbers = (model: OdysseyModel) => Object.fromEntries(nodesDepthFirst(model).map((node) => [node.name, node.nodeNumber]));

const body: [string, string][] = [['base', 'NULL'], ['hips', 'base'], ['arm', 'hips'], ['leg', 'hips']];
const supermodel = () => {
  const model = parseOdysseyModelAscii(text('base', 'NULL', body, body));
  numberNodes(model);
  return reread(model);
};
const child = () => parseOdysseyModelAscii(text('hero', 'base', [['hero', 'NULL'], ['cape', 'hero'], ['hips', 'hero'], ['leg', 'hips'], ['arm', 'hips']], [['hero', 'NULL'], ['cape', 'hero']]));

describe('numberNodes', () => {
  it("numbers a model without a supermodel by its name list", () => {
    const model = supermodel();
    expect(numbers(model)).toEqual({ base: 0, hips: 1, arm: 2, leg: 3 });
    expect([model.geometryHeader.nodeCount, model.animations[0].nodeCount]).toEqual([4, 4]);
  });

  it("gives the supermodel's nodes its numbers and the others numbers past them", () => {
    const model = child();
    numberNodes(model, supermodel());
    const again = reread(model);
    expect(numbers(again)).toEqual({ hero: 0, cape: 6, hips: 1, leg: 3, arm: 2 });
    expect(again.geometryHeader.nodeCount).toBe(10);
    expect(again.animations[0].nodes.map((node) => node.nodeNumber)).toEqual([0, 6]);
  });

  it("lets the supermodel's clips move the right nodes", () => {
    const model = child(), base = supermodel(), moved: [string, string][] = [];
    numberNodes(model, base);
    matchClipBones(reread(model), base.animations[0], (bone, node) => { moved.push([bone.name, node.name]); });
    expect(moved).toEqual(expect.arrayContaining([['hips', 'hips'], ['arm', 'arm'], ['leg', 'leg']]));
    expect(moved.some(([, node]) => node === 'cape')).toBe(false);
  });

  it('gives a node added later a number that neither model uses', () => {
    const model = child();
    numberNodes(model, supermodel());
    const added = [addNode(model, model.rootNode, 'dummy', 'hook'), addNode(model, model.rootNode, 'light', 'lamp')];
    expect(added.map((node) => node.nodeNumber)).toEqual([10, 11]);
    expect(reread(model).geometryHeader.nodeCount).toBe(12);
  });
});
