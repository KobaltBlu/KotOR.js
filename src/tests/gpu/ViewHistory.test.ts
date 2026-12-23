import { describe, expect, it } from '@jest/globals';
import { ViewHistory } from '@gpu/render/ViewHistory';

const texture = () => ({ freed: 0, dispose() { this.freed++; } });

class Effect {
  history: ReturnType<typeof texture> | null = null;
  pair: Array<ReturnType<typeof texture>> | null = null;
  shared: ReturnType<typeof texture> | null = null;
  frame = 0;
  other = 'kept';
  readonly views = new ViewHistory(this, () => ({ history: null, pair: null, shared: null, frame: 0 }), ['shared']);
}

describe('ViewHistory', () => {
  it('gives each camera its own frames', () => {
    const effect = new Effect();
    const first = texture();
    Object.assign(effect, { history: first, frame: 7 });
    effect.views.swap();
    expect([effect.history, effect.frame, effect.other]).toEqual([null, 0, 'kept']);
    effect.frame = 2;
    effect.views.swap();
    expect(effect.history).toBe(first);
    expect(effect.frame).toBe(7);
    effect.views.swap();
    expect(effect.frame).toBe(2);
  });

  it('frees what is put aside, but not what is in use or borrowed', () => {
    const effect = new Effect();
    const mine = texture(), pair = [texture(), texture()], shared = texture(), current = texture();
    Object.assign(effect, { history: mine, pair, shared });
    effect.views.swap();
    effect.history = current;
    effect.views.release();
    expect([mine.freed, pair[0].freed, pair[1].freed, shared.freed, current.freed]).toEqual([1, 1, 1, 0, 0]);
    effect.views.release();
    expect(mine.freed).toBe(1);
    effect.views.swap();
    expect(effect.history).toBeNull();
  });
});
