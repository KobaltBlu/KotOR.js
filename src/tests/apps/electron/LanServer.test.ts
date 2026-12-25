/**
 * @jest-environment node
 */
import { afterEach, describe, expect, it } from "@jest/globals";
import { lanAddresses, LanServer } from "@apps/electron/LanServer";
import { WebSocket } from "ws";

let server: LanServer | undefined;
const sockets: WebSocket[] = [];

afterEach(() => {
  for(const socket of sockets.splice(0)) socket.terminate();
  server?.stop();
});

async function listen(){
  const seen: string[] = [];
  const got: Uint8Array[] = [];
  let sent = 0;
  server = await LanServer.listen(0, {
    opened: (link) => seen.push(`open ${link}`),
    message: (link, data) => { got.push(data); server?.send(link, Uint8Array.of(...data, 9)); },
    sent: (_link, bytes) => { sent += bytes; },
    closed: (link) => seen.push(`closed ${link}`),
  });
  return { seen, got, sent: () => sent };
}

function connect(): Promise<WebSocket> {
  const socket = new WebSocket(`ws://127.0.0.1:${server?.port}`);
  sockets.push(socket);
  return new Promise((resolve, reject) => { socket.on('open', () => resolve(socket)); socket.on('error', reject); });
}

const closed = (socket: WebSocket) => new Promise<number>((resolve) => socket.on('close', resolve));

describe('LanServer', () => {
  it('carries bytes both ways and says when they have left', async () => {
    const log = await listen();
    const socket = await connect();
    const answer = new Promise<Buffer>((resolve) => socket.on('message', (data) => resolve(data as Buffer)));
    socket.send(Uint8Array.of(1, 2));
    expect([...await answer]).toEqual([1, 2, 9]);
    expect([...log.got[0]]).toEqual([1, 2]);
    expect(log.sent()).toBe(3);
  });

  it('turns away the fifth link from one computer', async () => {
    await listen();
    for(let i = 0; i < 4; i++) await connect();
    expect(await closed(await connect())).toBe(1013);
  });

  it('drops a link that sends too much at once', async () => {
    await listen();
    const socket = await connect();
    socket.send(new Uint8Array(300 * 1024));
    expect(await closed(socket)).toBe(1009);
  });

  it('lists only addresses others can reach', () => {
    const at = (address: string, internal = false, family = 'IPv4') => ({ address, internal, family }) as never;
    expect(lanAddresses({ a: [at('127.0.0.1', true), at('192.168.1.5')], b: [at('169.254.3.3'), at('fe80::1', false, 'IPv6')] })).toEqual(['192.168.1.5']);
    expect(lanAddresses({ Tailscale: [at('100.78.0.1')], 'vEthernet (WSL)': [at('172.31.240.1')], Ethernet: [at('192.168.1.5')] })).toEqual(['192.168.1.5', '100.78.0.1']);
  });
});
