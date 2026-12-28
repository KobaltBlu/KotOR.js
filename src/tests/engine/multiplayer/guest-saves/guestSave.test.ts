import { describe, expect, it } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { ERFObject } from '@core/resource/ERFObject';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { makeGuestSave } from '@engine/multiplayer/guest-saves/guestSave';
import type { GuestSaveRequest, SaveFiles } from '@engine/multiplayer/guest-saves/guestSave';
import { readTips, writeTips } from '@engine/multiplayer/guest-saves/seenTips';
import { newMultiplayerFile, numberOf, readMultiplayerFile, replaceList, setField, setText, structsIn, textOf } from '@engine/multiplayer/guest-saves/multiplayerFile';

const HOST_ID = 0x7ffffff9;
const HERO_ID = 545;

const struct = (texts: Record<string, string> = {}, numbers: Record<string, number> = {}, type = 0): GFFStruct => {
  const out = new GFFStruct(type);
  for(const [label, value] of Object.entries(texts)) setText(out, label, value);
  for(const [label, value] of Object.entries(numbers)) setField(out, GFFDataType.DWORD, label, value);
  return out;
};
const list = (owner: GFFStruct, label: string, items: GFFStruct[]) => {
  const field = owner.addField(new GFFField(GFFDataType.LIST, label));
  for(const item of items) field.addChildStruct(item);
};
const fileOf = (root: GFFStruct): Uint8Array => GFFObject.FromStruct(root).getExportBuffer();
const item = (tag: string, plot = 0) => struct({ Tag: tag }, { Plot: plot });

const player = (at: number, name = 'Hostname') => struct(
  { FirstName: name, Mod_CommntyName: 'Bad StrRef', Tag: name },
  { ObjectId: HOST_ID, IsPC: 1, Min1HP: 1, Mod_IsPrimaryPlr: 1, XPosition: at, HostOnly: 7 }, 0xbead);

const areaFile = (who: GFFStruct): Uint8Array => {
  const info = new GFFStruct();
  list(info, 'Mod_PlayerList', [who]);
  const area = new ERFObject();
  area.addResource('module', ResourceTypes.ifo, fileOf(info));
  const layout = new GFFStruct();
  const crate = struct({ Tag: 'crate' });
  list(crate, 'ItemList', [item('shared_loot')]);
  list(layout, 'Placeable List', [crate]);
  area.addResource('m01aa', ResourceTypes.git, fileOf(layout));
  return area.getExportBuffer();
};

/** A host's save with two visited areas; the party is in the first. */
function hostSave(standIn = false, host = player(10), stocked = [item('host_rifle'), item('story_key', 1)]): SaveFiles {
  const info = struct({ LASTMODULE: 'END_M01AA', SAVEGAMENAME: 'mine', PORTRAIT0: 'po_carth', PORTRAIT1: 'po_host', PCNAME: 'Hostname' }, { TIMEPLAYED: 40 });
  const files: SaveFiles = new Map([['savenfo.res', fileOf(info)], ['GLOBALVARS.res', new Uint8Array([9])]]);

  const table = struct({ PT_PCNAME: 'Hostname' }, { PT_GOLD: 500 });
  setField(table, GFFDataType.INT, 'PT_CONTROLLED_NPC', standIn ? 2 : -1);
  list(table, 'PT_MEMBERS', [struct({}, { PT_MEMBER_ID: 2, PT_IS_LEADER: 1 })]);
  files.set('PARTYTABLE.res', fileOf(table));

  const stock = new GFFStruct();
  list(stock, 'ItemList', stocked);
  const world = new ERFObject();
  world.addResource('end_m01aa', ResourceTypes.sav, areaFile(standIn ? player(10, 'Carth') : host));
  world.addResource('end_m01ab', ResourceTypes.sav, areaFile(player(20)));
  world.addResource('inventory', ResourceTypes.res, fileOf(stock));
  if(standIn) world.addResource('pc', ResourceTypes.utc, fileOf(player(30)));
  files.set('SAVEGAME.sav', world.getExportBuffer());

  const hero = struct({ FirstName: 'Guestname', Tag: 'Guestname' }, { ObjectId: HERO_ID, IsPC: 0, Min1HP: 0, XPosition: 12 });
  list(hero, 'EffectList', [struct({}, { CreatorId: HERO_ID }), struct({}, { CreatorId: 99 })]);
  const entry = struct({ Owner: 'Anna', Module: 'end_m01aa' });
  entry.addField(new GFFField(GFFDataType.STRUCT, 'Character')).addChildStruct(hero);
  list(entry, 'ItemList', [item('guest_sword')]);
  const extra = newMultiplayerFile(files.get('savenfo.res')!);
  list(extra.RootNode, 'Heroes', [entry]);
  files.set('MULTIPLAYER.res', extra.getExportBuffer());
  return files;
}

const request: GuestSaveRequest = {
  hero: 0, heroName: 'Guestname', heroPortrait: 'po_guest', hostName: 'Ben', hostPortrait: 1, origin: 'game 3', title: 'mine',
};
const rootOf = (data: Uint8Array | undefined) => new GFFObject(data!).RootNode;
const openArchive = async (data: Uint8Array) => { const erf = new ERFObject(data); await erf.load(); return erf; };
const mainIn = async (files: SaveFiles, area: string) => {
  const world = await openArchive(files.get('SAVEGAME.sav')!);
  const inside = await openArchive(await world.getResourceBufferByResRef(area, ResourceTypes.sav));
  return structsIn(rootOf(await inside.getResourceBufferByResRef('module', ResourceTypes.ifo)), 'Mod_PlayerList');
};
const stockIn = async (files: SaveFiles) => {
  const world = await openArchive(files.get('SAVEGAME.sav')!);
  return structsIn(rootOf(await world.getResourceBufferByResRef('inventory', ResourceTypes.res)), 'ItemList').map((i) => textOf(i, 'Tag'));
};
const mentions = (files: SaveFiles, word: string) =>
  [...files].filter(([name, data]) => name !== 'MULTIPLAYER.res' && Buffer.from(data).includes(word)).map(([name]) => name);
const extraIn = (files: SaveFiles) => readMultiplayerFile(files.get('MULTIPLAYER.res')!, files.get('savenfo.res')!)!;

describe('a guest\'s own save', () => {
  it('has their hero as the main character everywhere, and no trace of the host\'s', async () => {
    const save = await makeGuestSave(hostSave(), request);
    for(const area of ['end_m01aa', 'end_m01ab']){
      const [main, ...others] = await mainIn(save, area);
      expect(others).toEqual([]);
      expect(main.type).toBe(0xbead);
      expect([textOf(main, 'FirstName'), numberOf(main, 'ObjectId'), numberOf(main, 'IsPC'), numberOf(main, 'Min1HP'), numberOf(main, 'Mod_IsPrimaryPlr')])
        .toEqual(['Guestname', HOST_ID, 1, 1, 1]);
      expect(main.hasField('HostOnly')).toBe(false);
    }
    expect([...mentions(save, 'Hostname'), ...mentions(save, 'host_rifle'), ...mentions(save, 'po_host')]).toEqual([]);
  });

  it('has the story as it is for them, and the host\'s way of it in the extra file', async () => {
    const host = hostSave();
    const globals = new GFFObject();
    list(globals.RootNode, 'CatNumber', [struct({ Name: 'PLOT' }), struct({ Name: 'PATH' })]);
    globals.RootNode.addField(new GFFField(GFFDataType.VOID, 'ValBoolean')).setData(new Uint8Array(1));
    globals.RootNode.addField(new GFFField(GFFDataType.VOID, 'ValNumber')).setData(new Uint8Array([4, 1]));
    host.set('GLOBALVARS.res', globals.getExportBuffer());
    const extra = GFFObject.FromStruct(extraIn(host));
    extra.FileType = 'MPS ';
    list(structsIn(extra.RootNode, 'Heroes')[0], 'Globals', [struct({ Name: 'PATH', Type: 'Number', Value: '3' })]);
    host.set('MULTIPLAYER.res', extra.getExportBuffer());

    const save = await makeGuestSave(host, request);
    expect([...rootOf(save.get('GLOBALVARS.res')).getFieldByLabel('ValNumber').getVoid()]).toEqual([4, 3]);
    const [hostEntry] = structsIn(extraIn(save), 'Heroes');
    expect(structsIn(hostEntry, 'Globals').map((g) => [textOf(g, 'Name'), textOf(g, 'Value')])).toEqual([['PATH', '1']]);
    expect([...rootOf(host.get('GLOBALVARS.res')).getFieldByLabel('ValNumber').getVoid()]).toEqual([4, 1]);
  });

  it('puts them where they stood, and where the host was in areas they missed', async () => {
    const save = await makeGuestSave(hostSave(), request);
    expect(numberOf((await mainIn(save, 'end_m01aa'))[0], 'XPosition')).toBe(12);
    expect(numberOf((await mainIn(save, 'end_m01ab'))[0], 'XPosition')).toBe(20);
  });

  it('has their things and the story items, and all the credits', async () => {
    const save = await makeGuestSave(hostSave(), request);
    expect(await stockIn(save)).toEqual(['guest_sword', 'story_key']);
    expect(numberOf(rootOf(save.get('PARTYTABLE.res')), 'PT_GOLD')).toBe(500);
  });

  it('has them in the main character\'s own file too, when one was left from a companion\'s turn', async () => {
    const files = hostSave();
    const world = await openArchive(files.get('SAVEGAME.sav')!);
    await world.loadAllResourceData();
    world.addResource('pc', ResourceTypes.utc, fileOf(player(30)));
    files.set('SAVEGAME.sav', world.getExportBuffer());
    const save = await makeGuestSave(files, request);
    const after = await openArchive(save.get('SAVEGAME.sav')!);
    expect(textOf(rootOf(await after.getResourceBufferByResRef('pc', ResourceTypes.utc)), 'FirstName')).toBe('Guestname');
    expect(mentions(save, 'Hostname')).toEqual([]);
    expect(numberOf(structsIn(structsIn(extraIn(save), 'Heroes')[0], 'Character')[0], 'XPosition')).toBe(10);
  });

  it('keeps what they did to themselves theirs', async () => {
    const [main] = await mainIn(await makeGuestSave(hostSave(), request), 'end_m01aa');
    expect(structsIn(main, 'EffectList').map((e) => numberOf(e, 'CreatorId'))).toEqual([HOST_ID, 99]);
  });

  it('is listed with their portrait first and led by them', async () => {
    const save = await makeGuestSave(hostSave(), request);
    const info = rootOf(save.get('savenfo.res'));
    expect(['PORTRAIT0', 'PORTRAIT1', 'PCNAME', 'SAVEGAMENAME'].map((label) => textOf(info, label))).toEqual(['po_guest', 'po_carth', 'Guestname', 'mine']);
    expect(structsIn(rootOf(save.get('PARTYTABLE.res')), 'PT_MEMBERS').map((m) => numberOf(m, 'PT_IS_LEADER'))).toEqual([0]);
  });

  it('holds the host\'s hero and things in the extra file only, ready to join', async () => {
    const extra = extraIn(await makeGuestSave(hostSave(), request));
    expect(textOf(extra, 'Origin')).toBe('game 3');
    const [entry, ...others] = structsIn(extra, 'Heroes');
    expect(others).toEqual([]);
    const [hero] = structsIn(entry, 'Character');
    expect([textOf(entry, 'Owner'), textOf(hero, 'FirstName'), numberOf(hero, 'ObjectId'), numberOf(hero, 'IsPC'), hero.hasField('Mod_IsPrimaryPlr')])
      .toEqual(['Ben', 'Hostname', HERO_ID, 0, false]);
    expect(structsIn(entry, 'ItemList').map((i) => textOf(i, 'Tag'))).toEqual(['host_rifle']);
  });

  it('holds only the credits of the player it is for', async () => {
    const files = hostSave();
    const extra = GFFObject.FromStruct(extraIn(files));
    extra.FileType = 'MPS ';
    setField(structsIn(extra.RootNode, 'Heroes')[0], GFFDataType.DWORD, 'Credits', 75);
    files.set('MULTIPLAYER.res', extra.getExportBuffer());
    const save = await makeGuestSave(files, request);
    expect(numberOf(rootOf(save.get('PARTYTABLE.res')), 'PT_GOLD')).toBe(75);
    expect(numberOf(structsIn(extraIn(save), 'Heroes')[0], 'Credits')).toBe(500);
    expect(numberOf(rootOf(files.get('PARTYTABLE.res')), 'PT_GOLD')).toBe(500);
  });

  it('has the tutorial messages its own player has seen', async () => {
    const files = hostSave();
    const table = GFFObject.FromStruct(rootOf(files.get('PARTYTABLE.res')));
    writeTips(table.RootNode, 'PT_TUT_WND_SHOWN', new Set([1, 42]), 6);
    files.set('PARTYTABLE.res', table.getExportBuffer());
    const extra = GFFObject.FromStruct(extraIn(files));
    extra.FileType = 'MPS ';
    writeTips(structsIn(extra.RootNode, 'Heroes')[0], 'Tips', new Set([9]));
    files.set('MULTIPLAYER.res', extra.getExportBuffer());
    const save = await makeGuestSave(files, request);
    const own = rootOf(save.get('PARTYTABLE.res'));
    expect([...readTips(own, 'PT_TUT_WND_SHOWN')]).toEqual([9]);
    expect(own.getFieldByLabel('PT_TUT_WND_SHOWN').getVoid().length).toBe(6);
    expect([...readTips(structsIn(extraIn(save), 'Heroes')[0], 'Tips')]).toEqual([1, 42]);
    expect([...readTips(rootOf(files.get('PARTYTABLE.res')), 'PT_TUT_WND_SHOWN')]).toEqual([1, 42]);
  });

  it('has the host still in the area that both of them were in', async () => {
    const files = hostSave();
    const extra = GFFObject.FromStruct(extraIn(files));
    extra.FileType = 'MPS ';
    setText(structsIn(extra.RootNode, 'Heroes')[0], 'EnteredIn', 'end_m01aa');
    files.set('MULTIPLAYER.res', extra.getExportBuffer());
    const [entry] = structsIn(extraIn(await makeGuestSave(files, request)), 'Heroes');
    expect(textOf(entry, 'EnteredIn')).toBe('end_m01aa');
  });

  it('gives everyone the companion they came with', async () => {
    const files = hostSave();
    const table = rootOf(files.get('PARTYTABLE.res'));
    replaceList(table, 'PT_MEMBERS', [struct({}, { PT_MEMBER_ID: 5 }), struct({}, { PT_MEMBER_ID: 2 })]);
    files.set('PARTYTABLE.res', fileOf(table));
    const extra = GFFObject.FromStruct(extraIn(files));
    extra.FileType = 'MPS ';
    setField(structsIn(extra.RootNode, 'Heroes')[0], GFFDataType.INT, 'Companion', 5);
    files.set('MULTIPLAYER.res', extra.getExportBuffer());
    const save = await makeGuestSave(files, request);
    expect(structsIn(extraIn(save), 'Heroes').map((entry) => numberOf(entry, 'Companion', -1))).toEqual([2]);
    expect(structsIn(rootOf(save.get('PARTYTABLE.res')), 'PT_MEMBERS').map((m) => numberOf(m, 'PT_MEMBER_ID'))).toEqual([5, 2]);
  });

  it('says the host\'s hero has their Jedi gear once the lightsaber is built', async () => {
    const givenTo = async (classId: number, things: GFFStruct[]) => {
      const host = player(10);
      list(host, 'ClassList', [struct({}, { Class: 0 }), struct({}, { Class: classId })]);
      const [entry] = structsIn(extraIn(await makeGuestSave(hostSave(false, host, things), request)), 'Heroes');
      return [numberOf(entry, 'HasRobe'), numberOf(entry, 'HasLightsaber')];
    };
    expect(await givenTo(3, [])).toEqual([1, 1]);
    expect(await givenTo(3, [item('dan13_plotcrys', 1)])).toEqual([0, 0]);
    expect(await givenTo(1, [])).toEqual([0, 0]);
  });

  it('leaves the host\'s save as it was, without the guest outside the extra file', async () => {
    const host = hostSave();
    const before = new Map([...host].map(([name, data]) => [name, Buffer.from(data).toString('hex')]));
    await makeGuestSave(host, request);
    expect(new Map([...host].map(([name, data]) => [name, Buffer.from(data).toString('hex')]))).toEqual(before);
    expect([...mentions(host, 'Guestname'), ...mentions(host, 'guest_sword')]).toEqual([]);
  });

  it('keeps a companion in the lead while the story has one stand in', async () => {
    const save = await makeGuestSave(hostSave(true), { ...request, hostPortrait: -1 });
    const world = await openArchive(save.get('SAVEGAME.sav')!);
    expect(textOf(rootOf(await world.getResourceBufferByResRef('pc', ResourceTypes.utc)), 'FirstName')).toBe('Guestname');
    expect(textOf((await mainIn(save, 'end_m01aa'))[0], 'FirstName')).toBe('Carth');
    expect(textOf((await mainIn(save, 'end_m01ab'))[0], 'FirstName')).toBe('Guestname');
    expect(structsIn(rootOf(save.get('PARTYTABLE.res')), 'PT_MEMBERS').map((m) => numberOf(m, 'PT_IS_LEADER'))).toEqual([1]);
    expect(textOf(structsIn(structsIn(extraIn(save), 'Heroes')[0], 'Character')[0], 'FirstName')).toBe('Hostname');
  });

  it('leaves the bag to a companion who is on their own', async () => {
    const save = await makeGuestSave(hostSave(true, player(10), [item('found_spikes'), item('story_key', 1)]), { ...request, hostPortrait: -1 });
    expect(await stockIn(save)).toEqual(['guest_sword', 'found_spikes', 'story_key']);
    expect(structsIn(structsIn(extraIn(save), 'Heroes')[0], 'ItemList')).toEqual([]);
  });

  it('is not made from an extra file that belongs to another save', async () => {
    const host = hostSave();
    host.set('savenfo.res', fileOf(struct({ LASTMODULE: 'END_M01AA' }, { TIMEPLAYED: 41 })));
    await expect(makeGuestSave(host, request)).rejects.toThrow('no such hero');
  });
});
