import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import type { Order } from '@engine/multiplayer/orders/Order';
import { unpackWork } from '@engine/multiplayer/orders/workOrders';
import { TradeScreen } from '@engine/multiplayer/trade/TradeScreen';
import { TRADE_OFFER, TradeMove, TradeStage } from '@engine/multiplayer/trade/tradeTypes';
import type { TradeLook } from '@engine/multiplayer/trade/tradeTypes';
import { GameState } from '@engine/runtime/GameState';

const medpac: any = { id: 7, stackSize: 14, getStackSize(){ return this.stackSize; } };
const look = (fields: Partial<TradeLook> = {}): TradeLook => ({
  stage: TradeStage.Trading, serial: 1, partner: 'Anna', revision: 1, edit: 0, items: [], credits: 0, accepted: false,
  theirs: [], theirCredits: 0, theyAccepted: false, ...fields,
});

let sent: Order[];
let screen: TradeScreen;
let box: any;
let window: any;
let hasWindow: boolean;
const moves = () => sent.map(({ value }) => TradeMove[value]);
const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

beforeEach(() => {
  sent = [];
  hasWindow = true;
  const menu = () => { const m: any = { isOpen: false, isVisible: () => m.isOpen, close: jest.fn(() => { m.isOpen = false; }), refresh: jest.fn() }; return m; };
  box = menu();
  box.showConfirmString = jest.fn((_text: string, onOk: () => void, onCancel: () => void): void => { Object.assign(box, { isOpen: true, onOk, onCancel }); });
  box.fromString = jest.fn();
  window = menu();
  Object.assign(GameState as any, {
    Mode: EngineMode.INGAME, InventoryManager: { getNonQuestInventory: () => [medpac] }, PartyManager: { Gold: 200 },
    MenuManager: { InGameConfirm: box, MenuTrade: window, openTrade: jest.fn(async () => { window.isOpen = hasWindow; return hasWindow; }) },
  });
  screen = new TradeScreen((order) => { sent.push(order); });
});

describe('the question', () => {
  it('is asked once, when no menu is in the way', () => {
    screen.show(look({ stage: TradeStage.Asked }));
    (GameState as any).Mode = EngineMode.GUI;
    screen.update();
    expect(box.showConfirmString).not.toHaveBeenCalled();
    (GameState as any).Mode = EngineMode.INGAME;
    screen.update();
    box.isOpen = false;
    screen.update();
    expect(box.showConfirmString).toHaveBeenCalledTimes(1);
    box.onOk();
    box.onCancel();
    expect(moves()).toEqual(['Yes', 'No']);
  });

  it('goes away when it is taken back, but leaves other boxes alone', () => {
    screen.show(look({ stage: TradeStage.Asked }));
    screen.update();
    screen.show(look({ stage: TradeStage.None }));
    expect(box.isOpen).toBe(false);
    box.onOk();
    expect(sent.length).toBe(1);
    screen.show(look({ stage: TradeStage.Asked, serial: 2 }));
    screen.update();
    Object.assign(box, { onOk: (): void => undefined, isOpen: true });
    screen.show(look({ stage: TradeStage.None, serial: 0 }));
    expect(box.isOpen).toBe(true);
  });
});

describe('the window', () => {
  const open = async () => { screen.show(look()); screen.update(); await settle(); screen.update(); };

  it('leaves the trade when it is closed, and closes when the trade is over', async () => {
    await open();
    window.isOpen = false;
    screen.update();
    screen.update();
    expect(moves()).toEqual(['Leave']);
    screen.show(look({ serial: 2 }));
    screen.update();
    await settle();
    screen.show(look({ stage: TradeStage.None, serial: 0 }));
    expect(window.isOpen).toBe(false);
    screen.update();
    expect(moves()).toEqual(['Leave']);
  });

  it('tells how it went once the player is out of the menu', async () => {
    const barkFromString = jest.fn();
    (GameState as any).MenuManager.InGameBark = { barkFromString };
    await open();
    (GameState as any).Mode = EngineMode.GUI;
    screen.tell({ words: 'You traded with Anna.', received: false });
    screen.update();
    expect(barkFromString).not.toHaveBeenCalled();
    (GameState as any).Mode = EngineMode.INGAME;
    screen.update();
    screen.update();
    expect(barkFromString.mock.calls).toEqual([['You traded with Anna.']]);
  });

  it('leaves the trade when the mod with the window is missing', async () => {
    hasWindow = false;
    await open();
    expect(moves()).toEqual(['Leave']);
    expect(box.fromString).toHaveBeenCalled();
  });

  it('keeps showing its own changes until the host has them', async () => {
    await open();
    screen.offer.add(7, 5);
    screen.changed();
    screen.offer.add(7, 1);
    screen.changed();
    expect(unpackWork(TRADE_OFFER, sent[1].data)).toEqual({ edit: 2, items: [{ id: 7, count: 6 }], credits: 0 });
    screen.show(look({ edit: 1, revision: 2, items: [{ id: 7, count: 5 }] }));
    expect(screen.offer.entries).toEqual([{ id: 7, count: 6 }]);
    // The host allows less than was asked for.
    screen.show(look({ edit: 2, revision: 3, items: [{ id: 7, count: 4 }] }));
    expect(screen.offer.entries).toEqual([{ id: 7, count: 4 }]);
  });

  it('agrees only to a revision that has its own latest change in it', async () => {
    await open();
    screen.accept();
    expect(sent.at(-1)).toMatchObject({ value: TradeMove.Accept, item: 1, extra: 1 });
    screen.changed();
    screen.accept();
    expect(moves()).toEqual(['Accept', 'Offer']);
    screen.show(look({ edit: 1, revision: 2, accepted: true }));
    expect(screen.accepted).toBe(true);
    screen.accept();
    expect(sent.at(-1)).toMatchObject({ value: TradeMove.Accept, extra: 2 });
  });
});
