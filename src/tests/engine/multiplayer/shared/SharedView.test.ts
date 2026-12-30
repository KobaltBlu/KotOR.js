import { describe, expect, it } from '@jest/globals';
import { decodeShared, encodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { SharedView } from '@engine/multiplayer/shared/SharedView';
import type { SharedTopic } from '@engine/multiplayer/shared/SharedView';

const topic = (key: string, mark: string): SharedTopic => ({ key, mark, kind: SharedEvent.Stock, encode: () => new Uint8Array([mark.length]) });

describe('SharedView', () => {
  it('sends each change once', () => {
    const view = new SharedView();
    const sent: SharedEvent[] = [];
    const send = (kind: SharedEvent) => { sent.push(kind); };
    view.update([topic('stock', 'a')], send);
    view.update([topic('stock', 'a')], send);
    expect(sent).toHaveLength(1);
    view.update([topic('stock', 'b')], send);
    expect(sent).toHaveLength(2);
  });

  it('skips what the snapshot held, without tying copies together', () => {
    const first = new SharedView();
    first.update([topic('stock', 'a')], () => undefined);
    const guest = first.copy();
    let sent = 0;
    guest.update([topic('stock', 'a')], () => { sent++; });
    expect(sent).toBe(0);
    guest.forget();
    guest.update([topic('stock', 'a')], () => { sent++; });
    expect(sent).toBe(1);
    first.update([topic('stock', 'a')], () => { sent++; });
    expect(sent).toBe(1);
  });
});

describe('shared events', () => {
  it('survive the trip', () => {
    const dialog = {
      open: true, conversation: 3, resref: 'dan13_zhar', owner: 5, listener: 6, speaker: 6, line: 2, entry: 14, waiting: true, replies: [3, 9],
      voting: true, seconds: 12, voters: [{ player: 1, picked: true }], skips: [0], leaves: [1], costly: [1], payer: -1, camera: 22,
    };
    expect(decodeShared(SharedEvent.Dialog, encodeShared(SharedEvent.Dialog, dialog))).toEqual(dialog);
    const stock = { gold: 500, chemicals: 0, components: 0, items: [{ id: 9, stack: 3, data: new Uint8Array([1, 2]) }] };
    const back = decodeShared(SharedEvent.Stock, encodeShared(SharedEvent.Stock, stock));
    expect(back.items[0]).toMatchObject({ id: 9, stack: 3 });
    expect([...back.items[0].data]).toEqual([1, 2]);
  });
});
