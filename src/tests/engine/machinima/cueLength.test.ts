/**
 * How long cues last on the timeline, changing it, and snapping.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { cueLength, setCueLength, snapPoint } from '@engine/machinima/cueLength';
import { defaultCue } from '@engine/machinima/cueEdit';
import { validateTrack } from '@engine/machinima/MachinimaTrack';

const cue = (fields: Record<string, unknown>) => ({ t: 1, ...fields }) as any;

describe('the length of a cue', () => {
  it('is its own, or what it takes when left out', () => {
    expect(cueLength(cue({ type: 'fade', dir: 'out', duration: 3 }))).toBe(3);
    expect(['fade', 'letterbox', 'filter', 'focus', 'lookAtTag', 'timeScale'].map((type) => cueLength(cue({ type })))).toEqual([1, 0.75, 1, 1, 0.75, 0]);
    expect(cueLength(cue({ type: 'timeScale', value: 0.5, ramp: 2 }))).toBe(2);
    expect(cueLength(cue({ type: 'lookAtTag', tag: 'pc', blend: 0 }))).toBe(0);
  });

  it('is not known for an animation that plays once, or a cue with none', () => {
    expect(cueLength(cue({ type: 'anim', tag: 'pc', anim: 106 }))).toBeUndefined();
    expect(cueLength(cue({ type: 'flourish', tag: 'pc' }))).toBeUndefined();
    expect(cueLength(cue({ type: 'walkTo', tag: 'pc' }))).toBeUndefined();
  });

  it('is kept in the field of its type, and still passes the check', () => {
    for (const [type, field] of [['fade', 'duration'], ['letterbox', 'duration'], ['filter', 'duration'], ['focus', 'duration'], ['lookAtTag', 'blend'], ['timeScale', 'ramp'], ['flourish', 'hold'], ['anim', 'duration']] as const) {
      const c = defaultCue(type, 1) as any;
      setCueLength(c, 2.34567);
      expect([type, c[field]]).toEqual([type, 2.346]);
      expect(cueLength(c)).toBe(2.346);
      expect(validateTrack({ name: 'x', cameraKeys: [{ t: 0, pos: [0, 0, 0], look: { point: [1, 1, 1] } }], cues: [c] }).errors).toEqual([]);
    }
  });

  it('goes back to playing once at an animation\u2019s own length, and to a cut for a speed with no ramp', () => {
    const anim = cue({ type: 'anim', tag: 'pc', anim: 106, duration: 5 });
    setCueLength(anim, 2.6664, 2.6664);
    expect('duration' in anim).toBe(false);
    setCueLength(anim, -1, 2.6664);
    expect(anim.duration).toBe(0.1);
    const speed = cue({ type: 'timeScale', value: 0.5, ramp: 1 });
    setCueLength(speed, 0);
    expect('ramp' in speed).toBe(false);
  });

  it('does nothing to a cue with no length', () => {
    const walk = cue({ type: 'walkTo', tag: 'pc' });
    setCueLength(walk, 3);
    expect(walk).toEqual({ t: 1, type: 'walkTo', tag: 'pc' });
  });
});

describe('snapping', () => {
  it('takes the nearest point in reach', () => {
    expect(snapPoint(2.04, [0, 2, 2.1, 5], 0.1)).toBe(2);
    expect(snapPoint(2.07, [0, 2, 2.1, 5], 0.1)).toBe(2.1);
    expect(snapPoint(3, [0, 2, 2.1, 5], 0.1)).toBeUndefined();
  });
});
