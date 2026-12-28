/**
 * @jest-environment node
 *
 * A module's rooms copied under the project's own names: models renamed,
 * walkmeshes kept, and the layout, VIS and ARE pointed at the copies.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { LYTObject } from '@core/resource/LYTObject';
import { ResourceTypes } from '@core/resource/ResourceTypes';
jest.mock('@apps/forge/KotOR', () => jest.requireActual('@engine/odyssey/edit/editRoomModel'));

import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import { copyModuleRooms, renameLeadingRoomNames } from '@apps/forge/module-editor/room/copyModuleRooms';
import { buildTestModelBuffers } from '@/tests/helpers/testOdysseyModel';

const text = (s: string) => new TextEncoder().encode(s);
const read = (b: Uint8Array | undefined) => new TextDecoder().decode(b);

const LYT = `#MAXLAYOUT ASCII
filedependancy m01aa.max
beginlayout
   roomcount 2
      m01aa_01a 10 20 0
      m01aa_02a 30 20 0
   trackcount 0
   obstaclecount 0
   doorhookcount 1
      m01aa_02a door_01 0 30 25 0 0 0 0 1
donelayout
`;

const VIS = 'm01aa_01a 2\r\n  m01aa_01a\r\n  m01aa_02a\r\nm01aa_02a 2\r\n  m01aa_02a\r\n  m01aa_01a';

function areWithRooms(names: string[]): Uint8Array {
  const are = new GFFObject();
  are.FileType = 'ARE ';
  const list = new GFFField(GFFDataType.LIST, 'Rooms');
  for(const name of names){
    const room = new GFFStruct(0);
    room.addField(new GFFField(GFFDataType.CEXOSTRING, 'RoomName', name));
    room.addField(new GFFField(GFFDataType.FLOAT, 'AmbientScale', 1));
    list.addChildStruct(room);
  }
  are.RootNode.addField(list);
  return are.getExportBuffer();
}

function memoryFiles(project: Record<string, Uint8Array>, game: Record<string, Uint8Array>) {
  const typeExt = new Map(Object.entries(ResourceTypes).filter(([, v]) => typeof v === 'number').map(([k, v]) => [v as number, k]));
  return {
    project,
    files: {
      exists: async (path: string) => path in project,
      readFile: async (path: string) => project[path],
      writeFile: async (path: string, data: Uint8Array) => { project[path] = data; return true; },
      unlink: async (path: string) => { delete project[path]; return true; },
      readGame: async (resRef: string, type: number) => game[`${resRef}.${typeExt.get(type)}`],
      gameHasRoom: (name: string) => `${name}.mdl` in game,
    },
  };
}

describe('copying a module\'s rooms', () => {
  it('renames only the room names that lead a line', () => {
    const renamed = new Map([['m01aa_01a', 'newmod_01a']]);
    expect(renameLeadingRoomNames('m01aa_01a 1\n  m01aa_01a\nother m01aa_01a', renamed))
      .toBe('newmod_01a 1\n  newmod_01a\nother m01aa_01a');
  });

  it('copies each room under the prefix and points the area at the copies', async () => {
    const one = buildTestModelBuffers({ name: 'm01aa_01a', meshName: 'm01aa_01aa', texture: 'lmy_floor' });
    const two = buildTestModelBuffers({ name: 'm01aa_02a', meshName: 'floor', texture: 'lmy_wall' });
    const wok = new Uint8Array([1, 2, 3, 4]);
    const game = {
      'm01aa_01a.mdl': one.mdl, 'm01aa_01a.mdx': one.mdx, 'm01aa_01a.wok': wok,
      'm01aa_02a.mdl': two.mdl, 'm01aa_02a.mdx': two.mdx,
      'm01aa.vis': text(VIS),
    };
    const { project, files } = memoryFiles({
      'm01aa.lyt': text(LYT),
      'm01aa.are': areWithRooms(['m01aa_01a', 'm01aa_02a']),
      // A room model the module carried itself: it moves to the copy's name.
      'm01aa_02a.wok': new Uint8Array([9, 9]),
    }, game);

    const result = await copyModuleRooms({ area: 'm01aa', prefix: 'newmod', files });

    expect([...result.renamed]).toEqual([['m01aa_01a', 'newmod_01a'], ['m01aa_02a', 'newmod_02a']]);
    expect(result.skipped).toEqual([]);
    const model = OdysseyModel.FromBuffers(project['newmod_01a.mdl'], project['newmod_01a.mdx'], { preserveSourceBinary: false });
    expect(model.geometryHeader.modelName).toBe('newmod_01a');
    expect(model.rootNode.children[0].name).toBe('newmod_01aa');
    expect([...project['newmod_01a.wok']]).toEqual([1, 2, 3, 4]);
    expect([...project['newmod_02a.wok']]).toEqual([9, 9]);
    expect('m01aa_02a.wok' in project).toBe(false);

    const layout = new LYTObject(project['m01aa.lyt']);
    expect(layout.rooms.map((r) => r.name)).toEqual(['newmod_01a', 'newmod_02a']);
    expect(layout.rooms[0].position.x).toBe(10);
    expect(layout.doorhooks[0].room).toBe('newmod_02a');
    expect(read(project['m01aa.lyt'])).toContain('filedependancy m01aa.max');

    expect(read(project['m01aa.vis'])).toBe(VIS.replace(/m01aa_/g, 'newmod_'));

    const are = new GFFObject(project['m01aa.are']);
    const rooms = are.RootNode.getFieldByLabel('Rooms').getChildStructs();
    expect(rooms.map((s) => s.getFieldByLabel('RoomName').getValue())).toEqual(['newmod_01a', 'newmod_02a']);
    expect(rooms[0].getFieldByLabel('AmbientScale').getValue()).toBe(1);
  });

  it('skips names the game or the project already has', async () => {
    const one = buildTestModelBuffers({ name: 'm01aa_01a', meshName: 'floor', texture: 'lmy_floor' });
    const { project, files } = memoryFiles({
      'm01aa.lyt': text(LYT.replace('roomcount 2', 'roomcount 1').replace(/      m01aa_02a 30 20 0\n/, '')),
      'newmod_01a.mdl': new Uint8Array([0]),
    }, { 'm01aa_01a.mdl': one.mdl, 'm01aa_01a.mdx': one.mdx, 'newmod_01b.mdl': one.mdl });
    const result = await copyModuleRooms({ area: 'm01aa', prefix: 'newmod', files });
    expect(result.renamed.get('m01aa_01a')).toBe('newmod_02a');
    expect('newmod_02a.mdl' in project).toBe(true);
  });

  it.each([
    ['newmod_01a.mdx', 'the room is left as it was'],
    ['m01aa.lyt', 'every room is left as it was'],
    ['m01aa.are', 'every room is left as it was'],
  ])('when %s can\'t be saved, %s', async (bad) => {
    const one = buildTestModelBuffers({ name: 'm01aa_01a', meshName: 'floor', texture: 'lmy_floor' });
    const start = {
      'm01aa.lyt': text(LYT.replace('roomcount 2', 'roomcount 1').replace(/ +m01aa_02a 30 20 0\n/, '')),
      'm01aa.are': areWithRooms(['m01aa_01a']),
      'm01aa_01a.mdl': one.mdl, 'm01aa_01a.mdx': one.mdx, 'm01aa_01a.wok': new Uint8Array([1]),
    };
    const { project, files } = memoryFiles({ ...start }, { 'm01aa.vis': text(VIS) });
    const write = files.writeFile;
    let failed = false;
    files.writeFile = async (path, data) => {
      if(path === bad && !failed){ failed = true; return false; }
      return write(path, data);
    };
    const result = await copyModuleRooms({ area: 'm01aa', prefix: 'newmod', files });
    expect(result.renamed.size).toBe(0);
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]).toContain(bad);
    expect(Object.keys(project).sort()).toEqual(Object.keys(start).sort());
    for(const [path, data] of Object.entries(start)) expect(read(project[path])).toBe(read(data));
  });
});
