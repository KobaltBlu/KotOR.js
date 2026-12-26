import { describe, expect, it, jest } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { replaceList, setText } from '@engine/multiplayer/guest-saves/multiplayerFile';
import { describeGlobals, GLOBALS_FIELD, readGlobals, swapGlobals } from '@engine/multiplayer/guest-saves/ownGlobals';
import type { OwnGlobals } from '@engine/multiplayer/private-talks/privateTalk';

const named = (label: string, texts: string[]): GFFStruct[] => texts.map((text) => {
  const entry = new GFFStruct();
  setText(entry, label, text);
  return entry;
});

/** Nine yes-or-no globals, so the last one is in the second byte. */
function globalsFile(): Uint8Array {
  const file = new GFFObject();
  const root = file.RootNode;
  replaceList(root, 'CatBoolean', named('Name', ['B0', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'DONE']));
  replaceList(root, 'CatNumber', named('Name', ['PLOT', 'PATH']));
  replaceList(root, 'CatString', named('Name', ['WHO']));
  replaceList(root, 'ValString', named('String', ['host']));
  root.addField(new GFFField(GFFDataType.VOID, 'ValBoolean')).setData(new Uint8Array([0b01000000, 0b10000000]));
  root.addField(new GFFField(GFFDataType.VOID, 'ValNumber')).setData(new Uint8Array([5, 0xff]));
  return file.getExportBuffer();
}

const mine: OwnGlobals = new Map([
  ['done', { type: 'Boolean', name: 'DONE', value: false }],
  ['path', { type: 'Number', name: 'PATH', value: 3 }],
  ['who', { type: 'String', name: 'WHO', value: 'guest' }],
]);

describe('a player\'s own globals in saves', () => {
  it('change places with the ones in the save, and nothing else changes', () => {
    const { data, before } = swapGlobals(globalsFile(), mine);
    expect([...before.values()].map(({ value }) => value)).toEqual([true, -1, 'host']);
    const { RootNode } = new GFFObject(data);
    expect([...RootNode.getFieldByLabel('ValBoolean').getVoid()]).toEqual([0b01000000, 0]);
    expect([...RootNode.getFieldByLabel('ValNumber').getVoid()]).toEqual([5, 3]);
    const back = swapGlobals(data, before);
    expect(new Map([...back.before])).toEqual(mine);
    expect([...new GFFObject(back.data).RootNode.getFieldByLabel('ValNumber').getVoid()]).toEqual([5, 0xff]);
  });

  it('are left out when the game has no such global', () => {
    const { before } = swapGlobals(globalsFile(), new Map([['gone', { type: 'Number', name: 'GONE', value: 1 }]]));
    expect(before.size).toBe(0);
  });

  it('come back from a hero\'s entry', () => {
    const entry = new GFFStruct();
    replaceList(entry, GLOBALS_FIELD, describeGlobals(mine));
    expect(readGlobals(GFFObject.FromStruct(entry).RootNode)).toEqual(mine);
  });

  it('are skipped when they can\'t be read, so the game\'s own count', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const entry = new GFFStruct();
    const bad = describeGlobals(mine);
    setText(bad[0], 'Value', 'maybe');
    setText(bad[1], 'Type', 'constructor');
    replaceList(entry, GLOBALS_FIELD, bad);
    expect([...readGlobals(entry).keys()]).toEqual(['who']);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
    expect(readGlobals(new GFFStruct()).size).toBe(0);
  });
});
