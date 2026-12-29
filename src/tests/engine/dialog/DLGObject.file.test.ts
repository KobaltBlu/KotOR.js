/**
 * A conversation file, written out and read back the way the game loads one.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/managers/PartyManager', () => ({ PartyManager: {} }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: { addResolution: () => {} } }));
jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => true }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { DLGObject } from '@engine/dialog/DLGObject';
import { StatusUpdate } from '@engine/rules/StatusSummary';
import { GameState } from '@engine/runtime/GameState';

type Link = { index?: number; active?: string };
type Line = { links?: Link[]; fields?: [GFFDataType, string, any][] };

function linkStruct(link: Link, i: number){
  const struct = new GFFStruct(i);
  if(link.index !== undefined) struct.addField(new GFFField(GFFDataType.DWORD, 'Index')).setValue(link.index);
  struct.addField(new GFFField(GFFDataType.RESREF, 'Active')).setValue(link.active ?? '');
  return struct;
}

function list(root: GFFStruct, label: string, structs: GFFStruct[]){
  const field = root.addField(new GFFField(GFFDataType.LIST, label));
  structs.forEach((struct) => field.addChildStruct(struct));
}

function load(file: { starts: Link[]; entries: Line[]; replies?: Line[]; root?: [GFFDataType, string, any][] }){
  const gff = new GFFObject();
  gff.FileType = 'DLG ';
  const root = gff.RootNode;
  for(const [type, label, value] of file.root ?? []) root.addField(new GFFField(type, label)).setValue(value);
  const lines = (from: Line[], links: string) => from.map((line, i) => {
    const struct = new GFFStruct(i);
    for(const [type, label, value] of line.fields ?? []) struct.addField(new GFFField(type, label)).setValue(value);
    list(struct, links, (line.links ?? []).map(linkStruct));
    return struct;
  });
  list(root, 'EntryList', lines(file.entries, 'RepliesList'));
  list(root, 'ReplyList', lines(file.replies ?? [], 'EntriesList'));
  list(root, 'StartingList', file.starts.map(linkStruct));
  return DLGObject.FromBuffer(gff.getExportBuffer(), 'test');
}

const GiveXP = jest.fn();
const UpdateStatus = jest.fn();

beforeEach(() => {
  GiveXP.mockClear();
  UpdateStatus.mockClear();
  Object.assign(GameState as any, {
    GameKey: GameEngineType.KOTOR,
    NWScript: { Load: (): any => undefined },
    PartyManager: { GiveXP },
    StatusSummaryManager: { UpdateStatus },
    SWRuleSet: { GetPlotByIndex: (index: number) => index === 3 ? { xp: 1000 } : undefined },
  });
});

describe('a conversation file', () => {
  it('passes over an opening whose condition script is missing', () => {
    // Tar'eelok's conversation opens with four such links before the plain ones.
    const dlg = load({ starts: [{ index: 0, active: 'k_pdan_taree04' }, { index: 1 }], entries: [{}, {}] });
    expect(dlg.startingList[0].runActiveScripts()).toBe(false);
    expect(dlg.startingList[1].runActiveScripts()).toBe(true);
  });

  it('is refused when a link has no index or points past the list', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const entries = [{ links: [{ index: 0 }] }];
    const replies = [{ links: [{ index: 0 }] }];
    expect(load({ starts: [{ index: 0 }], entries, replies })).toBeDefined();
    expect(load({ starts: [{}], entries, replies })).toBeUndefined();
    expect(load({ starts: [{ index: 2 }], entries, replies })).toBeUndefined();
    expect(load({ starts: [{ index: 0 }], entries: [{ links: [{ index: 9 }] }], replies })).toBeUndefined();
    expect(load({ starts: [{ index: 0 }], entries, replies: [{ links: [{ index: 9 }] }] })).toBeUndefined();
    warn.mockRestore();
  });

  it('gives replies the entry delay, and lines without plot fields no plot', () => {
    const held: Line = { fields: [[GFFDataType.DWORD, 'Delay', 0xffffffff], [GFFDataType.DWORD, 'WaitFlags', 1]] };
    const dlg = load({
      root: [[GFFDataType.DWORD, 'DelayEntry', 3], [GFFDataType.DWORD, 'DelayReply', 7]],
      starts: [{ index: 0 }],
      entries: [held],
      replies: [held],
    });
    expect(dlg.entryList[0].delay).toBe(3);
    expect(dlg.replyList[0].delay).toBe(3);
    expect(dlg.entryList[0].plotXPPercentage).toBe(0);
    expect(dlg.entryList[0].plotIndex).toBe(0);
  });

  it('speaks what Sound names in the first game only', () => {
    const file = { starts: [{ index: 0 }], entries: [{ fields: [[GFFDataType.RESREF, 'Sound', '001comp_voc002']] as any }] };
    expect(load(file).entryList[0].sound).toBe('001comp_voc002');
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(load(file).entryList[0].sound).toBe('');
  });

  it.each([
    [GameEngineType.KOTOR, 0.1, 110],
    [GameEngineType.TSL, 0.1, 100],
    [GameEngineType.KOTOR, 0.3, 310],
    [GameEngineType.TSL, 0.05, 50],
    [GameEngineType.TSL, 0.2, 200],
  ])('game %s: a %s share of 1000 plot XP pays %s and is listed in the summary', (game, share, award) => {
    (GameState as any).GameKey = game;
    const dlg = load({ starts: [{ index: 0 }], entries: [{ fields: [[GFFDataType.INT, 'PlotIndex', 3], [GFFDataType.FLOAT, 'PlotXPPercentage', share]] }] });
    dlg.entryList[0].awardPlotIndexXP();
    expect(GiveXP.mock.calls[0][0]).toBe(award);
    expect(UpdateStatus).toHaveBeenCalledWith(StatusUpdate.XP, award);
  });
});
