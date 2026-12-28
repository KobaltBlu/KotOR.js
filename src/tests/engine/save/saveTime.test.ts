/**
 * TSL saves keep the time on the player's clock, with no time zone. Everything
 * here holds in any time zone.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, describe, expect, it, jest } from '@jest/globals';

const mockFiles = new Map<string, Uint8Array>();
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@core/filesystem/GameFileSystem', () => ({
  ...(jest.requireActual('@core/filesystem/GameFileSystem') as object),
  GameFileSystem: { readFile: async (name: string) => mockFiles.get(name.replace(/\\/g, '/')), exists: async () => false },
}));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GUISaveGameItem } from '@engine/games/tsl/gui/GUISaveGameItem';
import { GameState } from '@engine/runtime/GameState';
import { SaveGame } from '@engine/save/SaveGame';
import { PartyManager } from '@engine/managers/PartyManager';
import { saveTimeAt, saveTimeToTicks } from '@engine/save/saveTime';

/** 09:05:03 on 8 February 2005, on whatever clock the player had. */
const TICKS = 127523271030000000n;
const G = GameState as any;
G.GameKey = GameEngineType.TSL;

afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

function rowText(save: SaveGame): string {
  G.TLKManager = { GetStringById: (id: number) => ({ Value: id === 49126 ? '<CUSTOM0> <CUSTOM1>, <CUSTOM2> - <CUSTOM3>:<CUSTOM4>:<CUSTOM5>' : 'Quick Save' }) };
  const row = Object.create(GUISaveGameItem.prototype);
  row.node = save;
  return row.getNodeName();
}

async function load(ticks: bigint): Promise<SaveGame> {
  const nfo = new GFFObject();
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, ticks, true);
  nfo.RootNode.addField(new GFFField(GFFDataType.DWORD64, 'TIMESTAMP')).setData(bytes);
  mockFiles.set('Saves/000000 - QUICKSAVE/savenfo.res', nfo.getExportBuffer());
  const save = new SaveGame('000000 - QUICKSAVE', { loadNFO: false });
  await save.loadNFO();
  return save;
}

describe('the time of a save', () => {
  it("is the player's own clock, winter and summer", () => {
    expect(saveTimeToTicks(saveTimeAt(new Date(2005, 1, 8, 9, 5, 3)))).toBe(TICKS);
    expect(saveTimeAt(new Date(2005, 6, 8, 23, 59, 59)).toISOString()).toBe('2005-07-08T23:59:59.000Z');
  });

  it('is shown as it was stored', async () => {
    expect(rowText(await load(TICKS))).toBe('Quick Save\nFeb 08, 2005 - 09:05:03');
  });

  it('is now for a save without one during play, and blank on the title screen', async () => {
    const save = await load(0n);
    jest.useFakeTimers().setSystemTime(new Date(2005, 1, 8, 9, 5, 3));
    G.module = {};
    expect(rowText(save)).toBe('Quick Save\nFeb 08, 2005 - 09:05:03');
    G.module = undefined;
    expect(rowText(save)).toBe('Quick Save\n');
  });

  it('is written that way into savenfo.res', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }).setSystemTime(new Date(2005, 1, 8, 9, 5, 3));
    G.GameKey = GameEngineType.TSL;
    G.Flags = {};
    G.module = { filename: '101per', area: { areaName: { getValue: () => 'Peragus' } } };
    G.PartyManager = PartyManager;
    PartyManager.party = [];
    jest.spyOn(PartyManager, 'GetPlayerName').mockReturnValue('Meetra');
    let written: GFFObject | undefined;
    jest.spyOn(GFFObject.prototype, 'export').mockImplementation(async function(this: GFFObject){ written = this; return this; } as any);
    await SaveGame.ExportSaveNFO('Saves/000000 - QUICKSAVE', '');
    const copy = new GFFObject(written!.getExportBuffer());
    expect(copy.getFieldByLabel('TIMESTAMP').getValue()).toBe(TICKS);
  });
});
