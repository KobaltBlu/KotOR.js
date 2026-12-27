/**
 * The journal icon pulses while a quest is new.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { pulseJournalMark } from '@engine/games/journalMark';
import { JournalManager } from '@engine/managers/JournalManager';
import { GameState } from '@engine/runtime/GameState';

function icon(hovered = 0){
  return { setPulsingAlpha: jest.fn(), chrome: { material: { uniforms: { hovered: { value: hovered } } } } } as any;
}

describe('journal mark', () => {
  beforeEach(() => {
    (GameState as any).JournalManager = JournalManager;
    JournalManager.Entries = [{ isNew: false }, { isNew: true }] as any;
  });

  it('pulses the fill alone until every quest was looked at', () => {
    const mark = icon();
    pulseJournalMark(mark);
    expect(mark.setPulsingAlpha).toHaveBeenLastCalledWith(true, false, true);
    JournalManager.Entries[1].isNew = false;
    pulseJournalMark(mark);
    expect(mark.setPulsingAlpha).toHaveBeenLastCalledWith(false, false, true);
  });

  it('holds still while highlighted', () => {
    const mark = icon(1);
    pulseJournalMark(mark);
    expect(mark.setPulsingAlpha).toHaveBeenLastCalledWith(false, false, true);
  });
});
