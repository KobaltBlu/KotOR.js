import { afterEach, describe, expect, it } from '@jest/globals';
import { BroadcastChannel as NodeChannel } from 'worker_threads';
import { WindowTransport } from '@engine/multiplayer/transport/WindowTransport';

const settle = () => new Promise((r) => setTimeout(r, 30));
(globalThis as any).BroadcastChannel ??= NodeChannel;

describe('WindowTransport', () => {
  let stop: (() => void) | undefined;
  afterEach(() => stop?.());

  it('carries messages both ways, each to its own window only', async () => {
    const links: WindowTransport[] = [];
    stop = WindowTransport.listen('a', (link) => links.push(link));
    const one = await WindowTransport.connect('a');
    const two = await WindowTransport.connect('a');
    const got: string[] = [];
    links[0].onMessage = (d) => got.push(`host1:${d[0]}`);
    links[1].onMessage = (d) => got.push(`host2:${d[0]}`);
    one.onMessage = (d) => got.push(`one:${d[0]}`);
    two.onMessage = (d) => got.push(`two:${d[0]}`);
    one.send(new Uint8Array([1]));
    await settle();
    links[1].send(new Uint8Array([2]));
    await settle();
    expect(got).toEqual(['host1:1', 'two:2']);
    let reason = '';
    two.onClose = (r) => { reason = r; };
    links[1].close('bye');
    await settle();
    expect([reason, two.isOpen, one.isOpen]).toEqual(['bye', false, true]);
    one.close();
  });
});
