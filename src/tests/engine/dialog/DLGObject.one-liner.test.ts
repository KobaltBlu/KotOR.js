/**
 * SpeakOneLinerConversation speaks the first starting line that names no
 * speaker, whose condition passes and that has no replies. The Wookiee
 * kas22_xkomad_01 opens with a line that has a reply; its one-liner is the next.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/managers/PartyManager', () => ({ PartyManager: {} }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: { addResolution: () => {} } }));
jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => true }));

import { DLGObject } from '@engine/dialog/DLGObject';

type Start = { speaker?: string; active?: boolean; replies?: number };

function dialog(starts: Start[]){
  const dlg = Object.create(DLGObject.prototype) as any;
  dlg.entryList = starts.map((s, i) => ({ id: i, speakerTag: s.speaker ?? '', replies: new Array(s.replies ?? 0).fill({}) }));
  dlg.startingList = starts.map((s, i) => ({ index: i, runActiveScripts: jest.fn(() => s.active ?? true) }));
  return dlg;
}

describe('DLGObject.getOneLinerEntry', () => {
  it('passes over a line with replies', () => {
    expect(dialog([{ replies: 1 }, {}]).getOneLinerEntry()?.id).toBe(1);
  });

  it('passes over a line with a named speaker without running its condition', () => {
    const dlg = dialog([{ speaker: 'Kreia' }, {}]);
    expect(dlg.getOneLinerEntry()?.id).toBe(1);
    expect(dlg.startingList[0].runActiveScripts).not.toHaveBeenCalled();
  });

  it('passes over a line whose condition fails', () => {
    expect(dialog([{ active: false }, {}, {}]).getOneLinerEntry()?.id).toBe(1);
  });

  it('says nothing when only full conversations are left', () => {
    expect(dialog([{ replies: 2 }, { active: false }]).getOneLinerEntry()).toBeUndefined();
  });
});
