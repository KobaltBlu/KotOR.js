import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { HostedLobby, joinHostedLobby } from '@engine/multiplayer/lobby/LobbyClient';

jest.mock('@engine/multiplayer/transport/PeerTransport', () => ({ PeerTransport: {} }));

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: any[] = [];
  constructor(public url: string){ super(); FakeSocket.all.push(this); }
  send(text: string){ this.sent.push(text === 'ping' ? text : JSON.parse(text)); }
  open(){ this.readyState = 1; this.dispatchEvent(new Event('open')); }
  hear(message: object){ this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(message) })); }
  close(){ if(this.readyState === 3) return; this.readyState = 3; this.dispatchEvent(new Event('close')); }
}

const real = globalThis.WebSocket;
const newest = () => FakeSocket.all[FakeSocket.all.length - 1];
let codes: string[];

beforeEach(() => {
  jest.useFakeTimers();
  FakeSocket.all = [];
  codes = [];
  (globalThis as any).WebSocket = FakeSocket;
});
afterEach(() => { jest.useRealTimers(); globalThis.WebSocket = real; });

async function hosting(): Promise<HostedLobby> {
  const opened = HostedLobby.open('wss://lobby.test/live', () => {}, (code) => { codes.push(code); });
  newest().open();
  newest().hear({ type: 'hosting', code: 'ABCD2345', token: 'secret' });
  return opened;
}

it('takes its code back whenever the link to the service ends', async () => {
  const lobby = await hosting();
  expect(newest().url).toBe('wss://lobby.test/live');
  expect(newest().sent).toEqual([{ type: 'host', code: '', token: '' }]);
  for(const count of [2, 3]){
    newest().close();
    jest.advanceTimersByTime(5000);
    expect(FakeSocket.all).toHaveLength(count);
    newest().open();
    expect(newest().sent).toEqual([{ type: 'host', code: 'ABCD2345', token: 'secret' }]);
    newest().hear({ type: 'hosting', code: 'ABCD2345', token: 'secret' });
  }
  expect(codes).toEqual(['ABCD2345']);
  lobby.stop();
});

it('gets a new code when the old one is gone', async () => {
  const lobby = await hosting();
  newest().close();
  jest.advanceTimersByTime(5000);
  newest().open();
  newest().hear({ type: 'error', reason: 'notFound' });
  newest().close();
  jest.advanceTimersByTime(5000);
  newest().open();
  expect(newest().sent).toEqual([{ type: 'host', code: '', token: '' }]);
  newest().hear({ type: 'hosting', code: 'WXYZ6789', token: 'other' });
  expect(codes).toEqual(['ABCD2345', 'WXYZ6789']);
  lobby.stop();
  jest.advanceTimersByTime(60000);
  expect(FakeSocket.all).toHaveLength(3);
});

it('keeps an idle link in use, more often than the service lets go of one', async () => {
  const lobby = await hosting();
  jest.advanceTimersByTime(10 * 60 * 1000 - 1);
  expect(newest().sent.filter((m) => m === 'ping').length).toBeGreaterThanOrEqual(2);
  lobby.stop();
});

it('says so when no link can be opened, rather than wait for one', async () => {
  const found = jest.fn();
  const joined = joinHostedLobby('wss://lobby.test', 'ABCD2345', found);
  newest().open();
  // The stand-in for the link has nothing to start one with.
  newest().hear({ type: 'joined', iceServers: [] });
  await expect(joined).rejects.toThrow('This computer could not open a connection.');
  expect(found).toHaveBeenCalledTimes(1);
});

it('gives up at once when the service can\'t be reached to begin with', async () => {
  const opened = HostedLobby.open('wss://lobby.test', () => {}, () => {});
  newest().close();
  await expect(opened).rejects.toThrow('The lobby service could not be reached.');
  jest.advanceTimersByTime(60000);
  expect(FakeSocket.all).toHaveLength(1);
});
