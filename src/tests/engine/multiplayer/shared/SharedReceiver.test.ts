import { expect, it, jest } from '@jest/globals';
import { encodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { SharedReceiver } from '@engine/multiplayer/shared/SharedReceiver';
import { GameState } from '@engine/runtime/GameState';

it('shows a script\'s message box, and leaves out one whose line this game does not have', () => {
  const fromStringRef = jest.fn();
  (GameState as any).MenuManager = { InGameConfirm: { fromStringRef } };
  (GameState as any).InventoryManager = { inventory: [] };
  (GameState as any).PartyManager = { party: [] };
  (GameState as any).TLKManager = { GetStringById: (id: number) => ({ Value: id === 7 ? 'The droid does not answer.' : '' }) };
  const receiver = new SharedReceiver({} as any, {} as any);
  const show = (strRef: number) => receiver.apply(SharedEvent.MessageBox, encodeShared(SharedEvent.MessageBox, { strRef, icon: 'po_t3m4' }));
  show(8);
  expect(fromStringRef).not.toHaveBeenCalled();
  show(7);
  expect(fromStringRef).toHaveBeenCalledWith(7, undefined, 'po_t3m4');
});
