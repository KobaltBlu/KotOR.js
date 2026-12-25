import { describe, expect, it } from '@jest/globals';
import { MemoryTransport } from '@engine/multiplayer/transport/MemoryTransport';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('MemoryTransport', () => {
  it('delivers copies in order, never inside send', async () => {
    const [a, b] = MemoryTransport.pair();
    const got: number[] = [];
    b.onMessage = (data) => got.push(data[0]);
    const data = new Uint8Array([1]);
    a.send(data);
    data[0] = 2;
    a.send(data);
    expect(got).toEqual([]);
    await settle();
    expect(got).toEqual([1, 2]);
  });

  it('delivers a parting message before the close, and nothing after', async () => {
    const [a, b] = MemoryTransport.pair();
    const log: string[] = [];
    a.onClose = (reason) => log.push(`a:${reason}`);
    b.onMessage = (data) => log.push(`msg:${data[0]}`);
    b.onClose = (reason) => log.push(`b:${reason}`);
    a.send(new Uint8Array([5]));
    a.close('leaving');
    a.close('again');
    a.send(new Uint8Array([6]));
    await settle();
    expect(log).toEqual(['a:leaving', 'msg:5', 'b:leaving']);
    expect(b.isOpen).toBe(false);
  });
});
