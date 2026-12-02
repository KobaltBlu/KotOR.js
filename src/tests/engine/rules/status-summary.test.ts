import {
  GUI_SOUND_DARK_SIDE, GUI_SOUND_LIGHT_SIDE, GUI_SOUND_NEW_QUEST, StatusRow, StatusSummaryState, StatusUpdate,
  TLK_CREDITS_LOST, TLK_CREDITS_RECEIVED, TLK_INFLUENCE_GAINED, TLK_INFLUENCE_NAMES, TLK_ITEMS_RECEIVED,
  TLK_NET_CHANGE, TLK_NET_LIGHT_SHIFT, TLK_XP_RECEIVED, VFX_IMP_DARK_SIDE,
} from '@engine/rules/statusSummary';

const text = (strRef: number, token?: string) => token === undefined ? `[${strRef}]` : `[${strRef}:${token}]`;

describe('StatusSummaryState', () => {
  it('has nothing pending until something changes', () => {
    const s = new StatusSummaryState();
    expect(s.pending).toBe(false);
    expect(s.rows(text)).toEqual([]);
  });

  it('adds up credits and experience', () => {
    const s = new StatusSummaryState();
    s.update(StatusUpdate.CREDITS, 50);
    s.update(StatusUpdate.CREDITS, 25);
    s.update(StatusUpdate.XP, 100);
    expect(s.displayPending).toBe(true);
    expect(s.rows(text)).toEqual([
      { row: StatusRow.CREDITS, text: `[${TLK_CREDITS_RECEIVED}:75]` },
      { row: StatusRow.XP, text: `[${TLK_XP_RECEIVED}:100]` },
    ]);
  });

  it('reports lost credits, and a net change when gains and losses mix', () => {
    const lost = new StatusSummaryState();
    lost.update(StatusUpdate.CREDITS, -40);
    expect(lost.rows(text)).toEqual([{ row: StatusRow.CREDITS, text: `[${TLK_CREDITS_LOST}:40]` }]);

    const mixed = new StatusSummaryState();
    mixed.update(StatusUpdate.CREDITS, 100);
    mixed.update(StatusUpdate.CREDITS, -30);
    expect(mixed.rows(text)).toEqual([
      { row: StatusRow.CREDITS, text: `[${TLK_NET_CHANGE}][${TLK_CREDITS_RECEIVED}:70]` },
    ]);
  });

  it('ignores zero credit and experience changes', () => {
    const s = new StatusSummaryState();
    s.update(StatusUpdate.CREDITS, 0);
    s.update(StatusUpdate.XP, 0);
    expect(s.pending).toBe(false);
  });

  it('tracks light and dark shifts, the net shift and the alignment sound', () => {
    const s = new StatusSummaryState();
    s.update(StatusUpdate.LIGHT_SIDE, 3);
    s.update(StatusUpdate.DARK_SIDE, -1);
    expect(s.lightShift).toBe(3);
    expect(s.darkShift).toBe(1);
    expect(s.rows(text)).toEqual([
      { row: StatusRow.DARK_SIDE },
      { row: StatusRow.LIGHT_SIDE },
      { row: StatusRow.NET_SHIFT, text: `[${TLK_NET_LIGHT_SHIFT}]` },
    ]);
    expect(s.pendingSounds()).toEqual([GUI_SOUND_LIGHT_SIDE]);
  });

  it('plays no alignment sound when the shifts even out', () => {
    const s = new StatusSummaryState();
    s.update(StatusUpdate.DARK_SIDE, -2);
    expect(s.pendingSounds()).toEqual([GUI_SOUND_DARK_SIDE]);
    expect(s.pendingAlignmentVfx()).toBe(VFX_IMP_DARK_SIDE);
    s.update(StatusUpdate.LIGHT_SIDE, 2);
    expect(s.pendingSounds()).toEqual([]);
    expect(s.rows(text).map((r) => r.row)).toEqual([StatusRow.DARK_SIDE, StatusRow.LIGHT_SIDE]);
  });

  it('keeps a quest sound pending through an even alignment', () => {
    const s = new StatusSummaryState();
    s.update(StatusUpdate.NEW_QUEST_SOUND);
    s.update(StatusUpdate.DARK_SIDE, -1);
    s.update(StatusUpdate.LIGHT_SIDE, 1);
    expect(s.pending).toBe(true);
    expect(s.pendingSounds()).toEqual([GUI_SOUND_NEW_QUEST]);
  });

  it('lists received items by name', () => {
    const s = new StatusSummaryState();
    s.itemsReceived.push('Blaster Pistol', 'Medpac');
    s.update(StatusUpdate.ITEM_RECEIVED);
    expect(s.rows(text)).toEqual([
      { row: StatusRow.ITEM_RECEIVED, text: `[${TLK_ITEMS_RECEIVED}:Blaster Pistol\nMedpac\n]` },
    ]);
  });

  it('names companions whose influence changed', () => {
    const s = new StatusSummaryState();
    s.update(StatusUpdate.INFLUENCE_GAINED, 0);
    s.update(StatusUpdate.INFLUENCE_GAINED, 6);
    expect(s.rows(text)).toEqual([
      { row: StatusRow.INFLUENCE_GAINED, text: `[${TLK_INFLUENCE_GAINED}:[${TLK_INFLUENCE_NAMES[0]}], [${TLK_INFLUENCE_NAMES[6]}]]` },
    ]);
  });

  it('a journal update shows its row', () => {
    const s = new StatusSummaryState();
    s.update(StatusUpdate.JOURNAL);
    expect(s.rows(text)).toEqual([{ row: StatusRow.JOURNAL }]);
  });

  it('sound-only updates are pending without a panel', () => {
    const s = new StatusSummaryState();
    s.update(StatusUpdate.LEVEL_UP_SOUND);
    expect(s.pending).toBe(true);
    expect(s.displayPending).toBe(false);
  });

  it('suppression drops the next updates and is replaced, not added', () => {
    const s = new StatusSummaryState();
    s.suppressed = 2;
    s.update(StatusUpdate.XP, 10);
    s.update(StatusUpdate.CREDITS, 10);
    expect(s.pending).toBe(false);
    s.update(StatusUpdate.XP, 10);
    expect(s.xp).toBe(10);
  });

  it('reset clears everything shown but keeps the suppression count', () => {
    const s = new StatusSummaryState();
    s.update(StatusUpdate.XP, 10);
    s.update(StatusUpdate.LIGHT_SIDE, 1);
    s.itemsReceived.push('Medpac');
    s.suppressed = 3;
    s.reset();
    expect(s.pending).toBe(false);
    expect(s.rows(text)).toEqual([]);
    expect(s.suppressed).toBe(3);
  });
});
