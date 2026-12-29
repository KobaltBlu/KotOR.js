/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';
import { PassCache, coveringPass, overlayingPass } from '@gpu/render/PassCache';

const view = (name: string) => ({ name }) as unknown as GPUTextureView;

describe('PassCache', () => {
  it('describes a pass once per pair of views', () => {
    let made = 0;
    const cache = new PassCache((first, second) => { made++; return { colorAttachments: [first, second].map((v) => ({ view: v!, loadOp: 'load', storeOp: 'store' })) }; });
    const color = view('color'), a = view('a'), b = view('b');
    // Two histories in turn, as temporal effects write them.
    const first = [cache.into(a, color), cache.into(b, color)];
    for (let i = 0; i < 4; i++) expect(cache.into(i % 2 ? b : a, color)).toBe(first[i % 2]);
    expect(made).toBe(2);
    // The target was made anew: nothing of the old one may be drawn into.
    const resized = view('color');
    const [next, target] = [...cache.into(a, resized).colorAttachments] as GPURenderPassColorAttachment[];
    expect(next.view).toBe(a);
    expect(target.view).toBe(resized);
    expect(made).toBe(3);
  });

  it('clears what is covered and keeps what is drawn over', () => {
    const one = view('one'), two = view('two');
    expect([...coveringPass('x').into(one).colorAttachments]).toEqual([{ view: one, loadOp: 'clear', storeOp: 'store' }]);
    expect([...coveringPass('x').into(one, two).colorAttachments].map((a) => a!.view)).toEqual([one, two]);
    expect([...overlayingPass('x').into(one).colorAttachments]).toEqual([{ view: one, loadOp: 'load', storeOp: 'store' }]);
  });
});
