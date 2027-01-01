import { describe, expect, it } from '@jest/globals';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import type { OdysseyModelNodeLight } from '@engine/odyssey/OdysseyModelNodeLight';
import type { OdysseyModelNodeMesh } from '@engine/odyssey/OdysseyModelNodeMesh';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { renameNode } from '@engine/odyssey/edit/editModelNode';
import { renameModel } from '@engine/odyssey/edit/editRoomModel';
import { copyNodeTree, duplicateNode, pasteNodeTree } from '@engine/odyssey/edit/editModelTree';
import { copyAnimation } from '@engine/odyssey/edit/editModelAnimation';
import { exportOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAscii';
import { parseOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAsciiParser';
import { asWritten } from '@engine/odyssey/writtenNames';

const text = (name = 'M01_Room') => [
  `newmodel ${name}`, `setsupermodel ${name} S_Female03`, 'classification character', `beginmodelgeom ${name}`,
  `node dummy ${name}`, '  parent NULL', 'endnode',
  'node trimesh Wall_A', `  parent ${name}`, '  verts 3', '    0 0 0', '    1 0 0', '    0 1 0', '  faces 1', '    0 1 2 1 0 1 2 0',
  '  bitmap NULL', '  texture1 LM_Wall', 'endnode',
  'node light Lamp', `  parent ${name}`, '  texturenames 1', '    FX_Flare08', 'endnode',
  `endmodelgeom ${name}`,
  `newanim Spin ${name}`, '  length 1', `  animroot ${name}`, `  node dummy ${name}`, '    parent NULL', '  endnode',
  '  node dummy Wall_A', `    parent ${name}`, '  endnode', `doneanim Spin ${name}`, `donemodel ${name}`,
].join('\n');

const save = (model: OdysseyModel) => OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false });
const open = ({ mdl, mdx }: ReturnType<typeof save>) => OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
/** Every word in the file, as the game would find it. */
const words = (model: OdysseyModel) => Buffer.from(save(model).mdl).toString('latin1').split(/[^\w]+/).filter((word) => word.length > 3);

describe('names in saved models', () => {
  const model = () => open(save(parseOdysseyModelAscii(text())));

  it('are saved as the file spelled them, and looked up in lower case', () => {
    const read = model();
    expect(words(read)).toEqual(expect.arrayContaining(['M01_Room', 'S_Female03', 'Wall_A', 'Lamp', 'LM_Wall', 'FX_Flare08', 'Spin', 'NULL']));
    expect(words(read)).not.toEqual(expect.arrayContaining(['m01_room']));
    expect(read.nodes.has('wall_a')).toBe(true);
    const wall = read.nodes.get('wall_a') as OdysseyModelNodeMesh;
    expect([wall.name, wall.textureMap1, wall.textureMap2]).toEqual(['wall_a', '', 'lm_wall']);
    expect((read.nodes.get('lamp') as OdysseyModelNodeLight).flare.textures).toEqual(['fx_flare08']);
    expect(Buffer.compare(save(read).mdl, save(open(save(read))).mdl)).toBe(0);
  });

  it('go through text unchanged', () => {
    const exported = exportOdysseyModelAscii(model());
    for (const line of ['newmodel M01_Room', 'setsupermodel M01_Room S_Female03', 'node trimesh Wall_A', 'parent M01_Room', 'bitmap NULL', 'texture1 LM_Wall', 'FX_Flare08', 'newanim Spin M01_Room']) {
      expect(exported).toContain(line);
    }
    expect(words(parseOdysseyModelAscii(exported)).sort()).toEqual(words(model()).sort());
  });

  it('take a new texture, and leave the others', () => {
    const read = model();
    (read.nodes.get('wall_a') as OdysseyModelNodeMesh).textureMap1 = 'new_wall';
    expect(words(read)).toEqual(expect.arrayContaining(['new_wall', 'LM_Wall']));
  });

  it('say NULL for a first texture that is taken away', () => {
    const read = model();
    const wall = read.nodes.get('wall_a') as OdysseyModelNodeMesh;
    wall.textureMap1 = 'new_wall';
    const again = open(save(read));
    (again.nodes.get('wall_a') as OdysseyModelNodeMesh).textureMap1 = '';
    expect(words(again)).toContain('NULL');
    expect(words(again)).not.toContain('new_wall');
  });

  it('follow a renamed node, spelled as it was typed', () => {
    const read = model();
    renameNode(read, read.nodes.get('wall_a')!, 'Big_Door');
    expect(words(read)).toContain('Big_Door');
    expect(words(read)).not.toContain('Wall_A');
    expect(read.nodes.has('big_door')).toBe(true);
  });

  it('follow a renamed model', () => {
    const read = open(save(parseOdysseyModelAscii(text().replaceAll('Wall_A', 'M01_RoomWall'))));
    renameModel(read, 'm02_hall');
    expect(words(read)).toEqual(expect.arrayContaining(['m02_hall', 'm02_hallWall', 'LM_Wall']));
    expect(words(read).join(' ')).not.toMatch(/m01_room/i);
  });

  it('come along with copied nodes and animations', () => {
    const from = model(), to = open(save(parseOdysseyModelAscii(text('Other').replaceAll('Wall_A', 'Floor').replaceAll('Spin', 'Turn'))));
    pasteNodeTree(to, to.rootNode, copyNodeTree(from, from.nodes.get('wall_a')!), 'wall_a');
    expect(words(to)).toContain('Wall_A');
    const clipTo = open(save(parseOdysseyModelAscii(text('Other').replaceAll('Wall_A', 'Floor'))));
    copyAnimation(clipTo, from, from.animations[0].name, 'spin2');
    expect(words(clipTo)).toContain('Wall_A');
    duplicateNode(from, from.nodes.get('wall_a')!);
    expect(words(from).filter((word) => /^wall_a/i.test(word)).length).toBeGreaterThan(1);
  });

  it('are not brought back once changed', () => {
    expect([asWritten('a', 'A'), asWritten('b', 'A'), asWritten('', 'NULL'), asWritten('', 'A'), asWritten('NULL', 'NULL'), asWritten('a', undefined)])
      .toEqual(['A', 'b', 'NULL', '', 'NULL', 'a']);
  });
});
