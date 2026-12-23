import { NOTHING, itemCount, onlyOne, pick, pickTrack, pickTransition, stillThere, toggle } from '@/apps/game/components/machinima/selection';

describe('machinima selection', () => {
  it('knows when there is only one thing', () => {
    expect(onlyOne(pick('keys', 'a'), 'keys')).toBe('a');
    expect(onlyOne(pick('keys', 'a'), 'clips')).toBeUndefined();
    expect(onlyOne(pick('keys', 'a', 'b'), 'keys')).toBeUndefined();
    expect(itemCount(pickTrack('t'))).toBe(0);
  });

  it('drops what is gone, and is the same object when nothing is', () => {
    const picked = pick('clips', 'a', 'b');
    expect(stillThere(picked, () => true)).toBe(picked);
    expect(stillThere(picked, (_, id) => id === 'b').clips).toEqual(['b']);
    expect(stillThere(pickTrack('t'), () => false).track).toBeUndefined();
    expect(stillThere(NOTHING, () => false)).toBe(NOTHING);
    const transition = pickTransition('b');
    expect(stillThere(transition, () => true)).toBe(transition);
    expect(stillThere(transition, (kind) => kind !== 'transition').transition).toBeUndefined();
    expect(itemCount(transition)).toBe(0);
  });

  it('adds and takes away with a click', () => {
    const both = toggle(pick('keys', 'a'), 'clips', 'b');
    expect([both.keys, both.clips]).toEqual([['a'], ['b']]);
    expect(itemCount(toggle(both, 'keys', 'a'))).toBe(1);
  });
});
