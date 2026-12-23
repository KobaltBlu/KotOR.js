/**
 * How one shot gives way to the next: which shots show at a time, and how
 * transitions fare when shots are edited.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { evaluateShot } from '@engine/machinima/cameraEval';
import { shotFocus } from '@engine/machinima/focus';
import { validateSequence } from '@engine/machinima/MachinimaSequence';
import { copyItems, pasteItems } from '@engine/machinima/sequenceItems';
import { duplicateShot, moveShots, setShotLength, shotRanges, splitShot, trimShotStart } from '@engine/machinima/sequenceShots';
import { newTransition, setTransitionLength, shotViews, transitionInto, transitionName, transitionProblem, transitionSide, type ShotTransition } from '@engine/machinima/transitions';
import { key, make, shot, shotsOf } from './fixtures';

/** Two four-second shots with this transition between them; the first one's camera moves for six. */
const two = (transition: ShotTransition, first = {}, second = {}) =>
  make({ interp: 'linear', shots: [shot(4, [key(0, 0), key(6, 6)], { id: 'a', ...first }), shot(4, [key(0, 100)], { id: 'b', transition, ...second })] });
const seen = (s: ReturnType<typeof two>, t: number) => {
  const views = shotViews(s, t)!;
  return { main: views.main.range.id, into: +views.main.into.toFixed(3), under: views.under?.range.id, underInto: views.under && +views.under.into.toFixed(3), progress: +views.progress.toFixed(3) };
};

describe('shotViews', () => {
  it('shows one shot outside a transition', () => {
    const s = two(newTransition('dissolve', 2));
    expect(seen(s, 3.999)).toEqual({ main: 'a', into: 3.999, under: undefined, underInto: undefined, progress: 0 });
    expect(seen(s, 6)).toEqual({ main: 'b', into: 2, under: undefined, underInto: undefined, progress: 0 });
    expect(shotViews(null, 1)).toBeNull();
  });

  it('starts at the cut, with the old shot carrying on underneath', () => {
    const s = two(newTransition('dissolve', 2));
    expect(seen(s, 4)).toEqual({ main: 'b', into: 0, under: 'a', underInto: 4, progress: 0 });
    expect(seen(s, 5)).toEqual({ main: 'b', into: 1, under: 'a', underInto: 5, progress: 0.5 });
    // Its camera keeps moving past the shot's end.
    const { under } = shotViews(s, 5)!;
    expect(evaluateShot(s, under!.range.shot, under!.into)!.position.x).toBeCloseTo(5);
  });

  it('dips with one shot at a time, each for half of it', () => {
    const s = two(newTransition('dip', 2));
    expect(seen(s, 4.9)).toEqual({ main: 'a', into: 4.9, under: undefined, underInto: undefined, progress: 0.45 });
    expect(seen(s, 5)).toEqual({ main: 'b', into: 1, under: undefined, underInto: undefined, progress: 0.5 });
  });

  it('dips out of what was last seen of a shot the game films', () => {
    for (const camera of ['game', undefined]) {
      const s = two(newTransition('dip', 2), { camera: 'game' }, { camera });
      expect(seen(s, 4.9)).toMatchObject({ main: 'b', under: 'a', progress: 0.45 });
      expect(seen(s, 5)).toMatchObject({ main: 'b', under: undefined, progress: 0.5 });
    }
  });

  it('shows both shots at once when the game films both, too', () => {
    for (const type of ['dissolve', 'wipe', 'push', 'clock', 'iris', 'blur'] as const) {
      const games = two(newTransition(type, 2), { camera: 'game' }, { camera: 'game' });
      expect(seen(games, 5)).toMatchObject({ main: 'b', under: 'a', progress: 0.5 });
      expect(transitionProblem(shotRanges(games), shotRanges(games)[1])).toBeUndefined();
    }
  });

  it('eases a push at both ends', () => {
    const s = two(newTransition('push', 2));
    expect([4, 4.5, 5, 5.5].map((t) => seen(s, t).progress)).toEqual([0, 0.156, 0.5, 0.844]);
  });

  it('lasts no longer than its shot', () => {
    const s = two(newTransition('dissolve', 9));
    expect(transitionInto(shotRanges(s)[1])!.length).toBe(4);
    expect(seen(s, 6).progress).toBe(0.5);
  });

  it('is a cut where there is nothing to show underneath, and says why', () => {
    const why = (s: ReturnType<typeof two>) => transitionProblem(shotRanges(s), shotRanges(s)[1]);
    expect(why(two(newTransition('dissolve')))).toBeUndefined();
    const bare = two(newTransition('dissolve'));
    shotsOf(bare)[0].keys = [];
    expect(shotViews(bare, 4.5)!.transition).toBeUndefined();
    expect(why(bare)).toMatch(/no camera keys/);
    const first = two(newTransition('dissolve'));
    shotsOf(first)[0].transition = newTransition('wipe');
    expect(shotViews(first, 0.5)!.transition).toBeUndefined();
    expect(transitionProblem(shotRanges(first), shotRanges(first)[0])).toMatch(/first shot/);
  });

  it('keeps each shot\u2019s own focus', () => {
    const s = two(newTransition('dissolve', 2), { focus: { distance: 3, amount: 1 } }, { focus: null });
    const { main, under } = shotViews(s, 5)!;
    expect(shotFocus(s, main.range.shot, main.into, () => undefined).amount).toBe(0);
    expect(shotFocus(s, under!.range.shot, under!.into, () => undefined).amount).toBeGreaterThan(0);
  });
});

describe('editing shots with transitions', () => {
  const three = () => make({ shots: [shot(4, [key(0)], { id: 'a' }), shot(4, [key(0)], { id: 'b', transition: newTransition('wipe', 2) }), shot(4, [key(0)], { id: 'c' })] });
  const kinds = (s: ReturnType<typeof three>) => shotsOf(s).map((x) => x.transition?.type ?? '-');

  it('goes along when its shot moves', () => {
    const s = three();
    moveShots(s, ['b'], 2);
    expect(shotsOf(s).map((x) => x.id)).toEqual(['a', 'c', 'b']);
    expect(kinds(s)).toEqual(['-', '-', 'wipe']);
  });

  it('stays on the first half of a split, and off a copy', () => {
    const split = three();
    splitShot(split, 5);
    expect(kinds(split)).toEqual(['-', 'wipe', '-', '-']);
    expect(shotsOf(split)[1].transition!.length).toBe(1);
    const doubled = three();
    duplicateShot(doubled, 'b');
    expect(kinds(doubled)).toEqual(['-', 'wipe', '-', '-']);
  });

  it('is copied only along with the shot it comes from', () => {
    const paste = (...ids: string[]) => {
      const s = three();
      pasteItems(s, copyItems(s, { shots: ids, keys: [], clips: [] }), 0, 2);
      return kinds(s).slice(3);
    };
    expect(paste('b')).toEqual(['-']);
    expect(paste('a', 'b')).toEqual(['-', 'wipe']);
  });

  it('keeps its length through trims, and shows less of it in a shorter shot', () => {
    const s = three();
    trimShotStart(s, 'b', 1);
    expect(shotsOf(s)[1].transition!.length).toBe(2);
    setShotLength(s, 'b', 1);
    expect(transitionInto(shotRanges(s)[1])!.length).toBe(1);
    setShotLength(s, 'b', 4);
    expect(transitionInto(shotRanges(s)[1])!.length).toBe(2);
  });

  it('sets a length within the shot', () => {
    const s = three();
    const [, b, c] = shotsOf(s);
    setTransitionLength(b, 9);
    expect(b.transition!.length).toBe(4);
    setTransitionLength(b, 0);
    expect(b.transition!.length).toBe(0.1);
    setTransitionLength(b, NaN);
    expect(b.transition!.length).toBe(0.1);
    setTransitionLength(c, 1);
    expect(c.transition).toBeUndefined();
  });
});

describe('transition settings', () => {
  it('names them, a dip by its colour', () => {
    expect(['dissolve', 'wipe', 'push', 'dip'].map((type) => transitionName({ type } as ShotTransition))).toEqual(['Dissolve', 'Wipe', 'Push', 'Dip to black']);
    expect(transitionName({ type: 'dip', color: [1, 1, 1] })).toBe('Dip to white');
    expect(transitionName({ type: 'dip', color: [1, 0, 0] })).toBe('Dip to a colour');
  });

  it('wipes from the left and pushes from the right unless told otherwise', () => {
    expect([transitionSide(newTransition('wipe')), transitionSide(newTransition('push')), transitionSide({ ...newTransition('push'), from: 'top' })]).toEqual(['left', 'right', 'top']);
  });

  it('refuses what it cannot play', () => {
    const errorsOf = (transition: unknown) => validateSequence({ version: 2, name: 'x', tracks: [{ kind: 'camera', shots: [shot(2), { ...shot(2), transition }] }] }).errors;
    expect(errorsOf({ type: 'push', length: 1, from: 'top' })).toEqual([]);
    expect(errorsOf({ type: 'dip', length: 1, color: [1, 1, 1] })).toEqual([]);
    expect(errorsOf({ type: 'iris', length: 1, reverse: true, softness: 0.4 })).toEqual([]);
    expect(errorsOf({ type: 'clock', length: 1, reverse: 'yes', softness: 2 })).toHaveLength(2);
    expect(errorsOf('dissolve')).toHaveLength(1);
    expect(errorsOf({ type: 'spin', length: 0, from: 'behind', color: [2, 0, 0] })).toHaveLength(4);
  });
});
