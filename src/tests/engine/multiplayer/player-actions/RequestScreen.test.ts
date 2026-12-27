import { beforeEach, expect, it, jest } from '@jest/globals';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { OrderKind } from '@engine/multiplayer/orders/Order';
import type { Order } from '@engine/multiplayer/orders/Order';
import { RequestScreen } from '@engine/multiplayer/player-actions/RequestScreen';
import { GameState } from '@engine/runtime/GameState';

let sent: Order[];
let screen: RequestScreen;
let box: any;
let askAmount: jest.Mock<(question: any) => Promise<void>>;
let barkFromString: jest.Mock;
const asks = (serial: number, question = 'Trade?') => screen.show({ serial, question });
const none = () => asks(0, '');

beforeEach(() => {
  sent = [];
  box = { isOpen: false, isVisible: () => box.isOpen, close: () => { box.isOpen = false; } };
  box.showConfirmString = jest.fn((_text: string, onOk: () => void, onCancel: () => void): void => { Object.assign(box, { isOpen: true, onOk, onCancel }); });
  box.addEventListener = (_name: string, listener: (e: any) => void) => { box.onKey = listener; };
  box.BTN_OK = { click: () => box.onOk() };
  askAmount = jest.fn(async () => undefined);
  barkFromString = jest.fn();
  Object.assign(GameState as any, {
    Mode: EngineMode.INGAME, PartyManager: { Gold: 200 }, MenuManager: { InGameConfirm: box, InGameBark: { barkFromString }, askAmount },
  });
  screen = new RequestScreen((order) => { sent.push(order); });
});

it('asks once, when no menu is in the way', () => {
  asks(1);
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
  expect(sent.map(({ kind, item, value }) => [kind, item, value])).toEqual([[OrderKind.Answer, 1, 1], [OrderKind.Answer, 1, 0]]);
});

it('takes Enter as a yes, but only for its own question', () => {
  asks(1);
  screen.update();
  const press = (code: string, repeat = false) => box.onKey({ code, repeat, preventDefault: jest.fn() });
  press('KeyW');
  press('Enter', true);
  expect(sent).toEqual([]);
  press('Enter');
  expect(sent.map(({ item, value }) => [item, value])).toEqual([[1, 1]]);
  Object.assign(box, { onOk: jest.fn() });
  press('Enter');
  expect(box.onOk).not.toHaveBeenCalled();
});

it('takes the question away again, but leaves other boxes alone', () => {
  asks(1);
  screen.update();
  none();
  expect(box.isOpen).toBe(false);
  box.onOk();
  expect(sent).toEqual([]);
  asks(2);
  screen.update();
  Object.assign(box, { onOk: (): void => undefined, isOpen: true });
  none();
  expect(box.isOpen).toBe(true);
});

it('tells how it went once the player is out of the menu', () => {
  (GameState as any).Mode = EngineMode.GUI;
  screen.tell({ words: 'You traded with Anna.', received: false });
  screen.update();
  expect(barkFromString).not.toHaveBeenCalled();
  (GameState as any).Mode = EngineMode.INGAME;
  screen.update();
  screen.update();
  expect(barkFromString.mock.calls).toEqual([['You traded with Anna.']]);
});

it('has the player pick a wager from nothing to all they have, and starts from that next time', () => {
  screen.askWager({ player: 1, name: 'Anna' });
  screen.update();
  screen.update();
  expect(askAmount).toHaveBeenCalledTimes(1);
  const [question] = askAmount.mock.calls[0];
  expect([question.least, question.most(), question.first]).toEqual([0, 200, 10]);
  question.onPicked(75);
  expect(sent[0]).toMatchObject({ kind: OrderKind.Challenge, value: 1, extra: 75 });
  screen.askWager({ player: 1, name: 'Anna' });
  screen.update();
  expect(askAmount.mock.calls[1][0].first).toBe(75);
});

it('closes the wager box when another screen takes over', () => {
  const amount: any = { isOpen: false, isVisible: () => amount.isOpen, close: jest.fn(() => { amount.isOpen = false; }) };
  amount.isAsking = (question: any): boolean => amount.isOpen && question === amount.question;
  askAmount.mockImplementation(async (question) => { Object.assign(amount, { isOpen: true, question }); });
  (GameState.MenuManager as any).MenuAmount = amount;
  screen.askWager({ player: 1, name: 'Anna' });
  screen.update();
  screen.update();
  expect(amount.isOpen).toBe(true);
  (GameState as any).Mode = EngineMode.GUI;
  screen.update();
  expect(amount.isOpen).toBe(false);
  // One that something else opened stays.
  Object.assign(amount, { isOpen: true, question: {} });
  screen.update();
  expect(amount.isOpen).toBe(true);
});
