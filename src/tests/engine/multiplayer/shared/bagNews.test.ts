import { afterEach, beforeEach, expect, it } from '@jest/globals';
import { UIIconTimerType } from '@engine/enums/engine/UIIconTimerType';
import { InventoryManager } from '@engine/managers/InventoryManager';
import { StatusSummaryManager } from '@engine/managers/StatusSummaryManager';
import { setBagOwners, withBag } from '@engine/multiplayer/bags/guestBags';
import type { BagNews } from '@engine/multiplayer/multiplayerRole';
import { setMultiplayerRole, tellBagOwner } from '@engine/multiplayer/multiplayerRole';
import { showBagNews } from '@engine/multiplayer/shared/bagNews';
import { decodeShared, encodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { StatusUpdate } from '@engine/rules/StatusSummary';
import { GameState } from '@engine/runtime/GameState';
import { BaseItemType } from '@core/enums/combat/BaseItemType';

class Credits {
  getBaseItemId(){ return BaseItemType.CREDITS; }
  getStackSize(){ return 25; }
  initProperties(){}
  setInfinite(){}
}

const bag = { items: [] as any[], credits: 10 };
let icons: UIIconTimerType[];
let told: BagNews[];

beforeEach(() => {
  icons = [];
  told = [];
  Object.assign(GameState as any, {
    InventoryManager, StatusSummaryManager, isLoadingSave: false,
    Module: { Area: { Item: Credits } },
    PartyManager: { Gold: 500, AddGold(amount: number){ this.Gold += amount; } },
    UINotificationManager: { EnableUINotificationIconType: (icon: UIIconTimerType) => { icons.push(icon); } },
    FeedbackMessageManager: { AddStrRef: (): void => undefined },
  });
  StatusSummaryManager.Reset();
  setBagOwners(new Map([[7, bag]]));
  setMultiplayerRole('host', { gained: (_bag, news) => { told.push(news); } });
});
afterEach(() => {
  setBagOwners(new Map());
  setMultiplayerRole('single');
});

it('shows the host an icon for their own credits only', () => {
  withBag(bag, () => InventoryManager.addItem(new Credits() as any));
  expect([icons, bag.credits]).toEqual([[], 35]);
  InventoryManager.addItem(new Credits() as any);
  expect(icons).toEqual([UIIconTimerType.CREDITS_RECEIVED]);
});

it('tells the owner of the bag instead of the host', () => {
  expect(tellBagOwner(undefined, StatusUpdate.ITEM_RECEIVED, 0, 'Medpac')).toBe(false);
  expect(tellBagOwner(bag, StatusUpdate.ITEM_RECEIVED, 0, 'Medpac')).toBe(true);
  expect(told).toEqual([{ update: StatusUpdate.ITEM_RECEIVED, value: 0, name: 'Medpac' }]);
  expect(StatusSummaryManager.state.pending).toBe(false);
});

it('keeps quiet when a script asks for it', () => {
  StatusSummaryManager.Suppress(1);
  tellBagOwner(bag, StatusUpdate.CREDITS, 50);
  tellBagOwner(bag, StatusUpdate.CREDITS, -20);
  expect(told).toEqual([{ update: StatusUpdate.CREDITS, value: -20, name: '' }]);
});

it('gives a guest the icon and a line in the summary', () => {
  const send = (news: BagNews) => showBagNews(decodeShared(SharedEvent.BagNews, encodeShared(SharedEvent.BagNews, news)));
  send({ update: StatusUpdate.ITEM_RECEIVED, value: 0, name: 'Medpac' });
  send({ update: StatusUpdate.CREDITS, value: -20, name: '' });
  expect(StatusSummaryManager.state.itemsReceived).toEqual(['Medpac']);
  expect(StatusSummaryManager.state.credits).toBe(-20);
  expect(icons).toEqual([UIIconTimerType.ITEM_RECEIVED]);
});
