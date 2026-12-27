/**
 * dialogF.tlk words lines for a female character in translated games.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { TLKStringFlags } from '@core/enums/resource/TLKStringFlags';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { TLKManager } from '@core/managers/TLKManager';
import { CExoLocString } from '@core/resource/CExoLocString';
import { GFFField } from '@core/resource/GFFField';
import { GFFStruct } from '@core/resource/GFFStruct';
import { TLKObject } from '@core/resource/TLKObject';
import { TLKString } from '@core/resource/TLKString';
import { DLGNode } from '@engine/dialog/DLGNode';
import { GameState } from '@engine/runtime/GameState';

const table = (language: number, lines: string[]) => {
  const tlk = new TLKObject();
  tlk.LanguageID = language;
  for(const line of lines){
    const entry = TLKString.createEmpty();
    entry.Value = line;
    entry.flags = TLKStringFlags.TEXT_PRESENT;
    tlk.appendString(entry);
  }
  return tlk.toExportBuffer();
};

const install = async (files: Record<string, Uint8Array>) => {
  jest.spyOn(GameFileSystem, 'exists').mockImplementation(async (name) => name in files);
  jest.spyOn(GameFileSystem, 'readFile').mockImplementation(async (name) => files[name]);
  await TLKManager.LoadTalkTable(true);
};

const party = GameState.PartyManager;
afterEach(() => { jest.restoreAllMocks(); (GameState as any).PartyManager = party; });

describe('dialogF.tlk', () => {
  it('is read for gender 1, with the normal table behind it', async () => {
    await install({ 'dialog.tlk': table(1, ['pr\u00EAt', 'oui']), 'dialogF.tlk': table(1, ['pr\u00EAte']) });
    expect(new CExoLocString(0).getValue()).toBe('pr\u00EAt');
    expect(new CExoLocString(0).getValue(1)).toBe('pr\u00EAte');
    expect(new CExoLocString(1).getValue(1)).toBe('oui');
    expect(TLKManager.GetStringById(0, 1).getDisplayText()).toBe('pr\u00EAte');
  });

  it('is not used in English, and may be absent', async () => {
    await install({ 'dialog.tlk': table(0, ['ready']), 'dialogF.tlk': table(0, ['other']) });
    expect(new CExoLocString(0).getValue(1)).toBe('ready');
    await install({ 'dialog.tlk': table(1, ['oui']) });
    expect(new CExoLocString(0).getValue(1)).toBe('oui');
  });

  it.each([[0, 'pr\u00EAt'], [1, 'pr\u00EAte']])('words a conversation for the player (gender %s)', async (gender, line) => {
    await install({ 'dialog.tlk': table(1, ['pr\u00EAt']), 'dialogF.tlk': table(1, ['pr\u00EAte']) });
    const player = new GFFStruct();
    player.addField(new GFFField(GFFDataType.BYTE, 'Gender', gender));
    (GameState as any).PartyManager = { ActualPlayerTemplate: player };
    const struct = new GFFStruct();
    struct.addField(new GFFField(GFFDataType.CEXOLOCSTRING, 'Text', new CExoLocString(0)));
    expect(DLGNode.FromDialogStruct(struct, { } as any).text).toBe(line);
  });
});
