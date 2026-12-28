/**
 * Machinima presets, shot builders and graphics overrides.
 */
import { sequenceDuration, sequenceOptions, validateSequence } from '@engine/machinima/MachinimaSequence';
import { evaluateCamera } from '@engine/machinima/cameraEval';
import { MACHINIMA_PRESETS } from '@engine/machinima/presets';
import { ALL_ENHANCED, GRAPHICS_KEYS, applyGraphics, restoreGraphics, type INIStore } from '@engine/machinima/graphicsOverrides';
import { around, buildSequence, dolly, dollyZoom, fovFor, orbit } from '@engine/machinima/shots';
import { make, shot, shotsOf } from './fixtures';

class MemoryINI implements INIStore {
  values = new Map<string, unknown>();
  getProperty(key: string) { return this.values.get(key); }
  setProperty(key: string, value: unknown) { this.values.set(key, value); }
  deleteProperty(key: string) { this.values.delete(key); }
}

describe('presets', () => {
  it('are all valid sequences with a module and graphics', () => {
    expect(MACHINIMA_PRESETS.length).toBeGreaterThan(0);
    for (const { sequence } of MACHINIMA_PRESETS) {
      const { name } = sequence;
      expect({ name, errors: validateSequence(sequence).errors }).toEqual({ name, errors: [] });
      expect(sequence.module).toBeTruthy();
      expect(sequence.description).toBeTruthy();
      expect(sequence.graphics).toEqual(ALL_ENHANCED);
      expect(sequenceDuration(sequence)).toBeGreaterThan(0);
      if (shotsOf(sequence)[0].camera !== 'game') expect(sequence.mark).toBeTruthy();
    }
  });

  it('films the played shots with the game camera and the HUD up', () => {
    const played = MACHINIMA_PRESETS.filter((p) => shotsOf(p.sequence)[0].camera === 'game');
    expect(played.map((p) => p.sequence.name)).toEqual(['Endar Spire firefight', 'Taris upper city run', 'Leviathan bridge cutscene']);
    for (const { sequence } of played) {
      expect(shotsOf(sequence)[0].keys).toEqual([]);
      expect(sequence.options?.hideHud).toBe(false);
    }
  });

  it('films the whole Leviathan cutscene, and stops before the next module loads', () => {
    const { sequence } = MACHINIMA_PRESETS.find((p) => p.sequence.name === 'Leviathan bridge cutscene')!;
    // The last line ends in black at 68.8 seconds; the game moves on at 72.6.
    expect(sequenceDuration(sequence)).toBeGreaterThan(68.8);
    expect(sequenceDuration(sequence) + sequenceOptions(sequence).tail).toBeLessThan(72.6);
  });

  it('have unique names', () => {
    const names = MACHINIMA_PRESETS.map((p) => p.sequence.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('shots', () => {
  it('go end to end, and a cut does not bend the path on either side', () => {
    const sequence = buildSequence({
      name: 'cut',
      shots: [
        dolly({ from: [0, 0, 0], to: [10, 0, 0], look: [0, 10, 0], duration: 2, ease: 'linear' }),
        dolly({ from: [100, 50, 0], to: [110, 50, 0], look: [0, 10, 0], duration: 2, ease: 'linear' }),
      ],
      actors: { pc: [{ t: 1, type: 'flourish' }] },
    });
    expect(sequenceDuration(sequence)).toBe(4);
    expect(sequence.tracks.map((t) => t.kind)).toEqual(['camera', 'actor']);
    // Halfway through each dolly the camera stays on its own straight line.
    const at = (t: number) => evaluateCamera(sequence, t)!.position.toArray();
    expect(at(1)[0]).toBeCloseTo(5, 5);
    expect(at(1)[1]).toBeCloseTo(0, 5);
    expect(at(3)[0]).toBeCloseTo(105, 5);
    expect(at(3)[1]).toBeCloseTo(50, 5);
    expect(at(2.0001)[0]).toBeCloseTo(100, 1);
  });

  it('fovFor frames a height at a distance', () => {
    const fov = fovFor(2, 1);
    expect(fov).toBeCloseTo(90, 6);
    expect(fovFor(1.6, 14)).toBeLessThan(fovFor(1.6, 2.6));
  });

  it('dollyZoom keeps the subject the same size', () => {
    const subject: [number, number, number] = [0, 0, 1.5];
    const move = dollyZoom({ subject, deg: 90, fromDistance: 2, toDistance: 12, frameHeight: 1.6, duration: 4 });
    for (const key of move.keys) {
      const d = Math.hypot(key.pos[0] - subject[0], key.pos[1] - subject[1], key.pos[2] - subject[2]);
      const framed = 2 * d * Math.tan(((key.fov ?? 0) * Math.PI) / 360);
      expect(framed).toBeCloseTo(1.6, 1);
    }
    expect(move.keys[0].fov!).toBeGreaterThan(move.keys[move.keys.length - 1].fov!);
  });

  it('orbit keeps its radius and steps at most 20 degrees', () => {
    const center: [number, number, number] = [5, 5, 0];
    const move = orbit({ center, radius: 4, height: 2, fromDeg: 0, sweepDeg: 90, duration: 3, ease: 'linear' });
    expect(move.keys.length).toBeGreaterThanOrEqual(6);
    for (const key of move.keys) {
      expect(Math.hypot(key.pos[0] - 5, key.pos[1] - 5)).toBeCloseTo(4, 2);
      expect(key.pos[2]).toBeCloseTo(2, 2);
    }
    const start = around(center, 0, 4, 2);
    const end = around(center, 90, 4, 2);
    move.keys[0].pos.forEach((v, i) => expect(v).toBeCloseTo(start[i], 2));
    move.keys[move.keys.length - 1].pos.forEach((v, i) => expect(v).toBeCloseTo(end[i], 2));
  });
});

describe('graphics overrides', () => {
  it('applies and restores, removing keys that were unset', () => {
    const ini = new MemoryINI();
    ini.setProperty(GRAPHICS_KEYS.bloom, 0);
    const snapshot = applyGraphics(ini, { bloom: 1, temporalAA: 1 });
    expect(ini.getProperty(GRAPHICS_KEYS.bloom)).toBe(1);
    expect(ini.getProperty(GRAPHICS_KEYS.temporalAA)).toBe(1);
    restoreGraphics(ini, snapshot);
    expect(ini.getProperty(GRAPHICS_KEYS.bloom)).toBe(0);
    expect(ini.values.has(GRAPHICS_KEYS.temporalAA)).toBe(false);
  });

  it('ignores unknown names and does nothing without overrides', () => {
    const ini = new MemoryINI();
    expect(applyGraphics(ini, undefined)).toEqual([]);
    expect(applyGraphics(ini, { nope: 1 } as any)).toEqual([]);
    expect(ini.values.size).toBe(0);
  });

  it('validateSequence rejects bad graphics', () => {
    const base = make({ shots: [shot(1)] });
    expect(validateSequence({ ...base, graphics: { bloom: 1 } }).errors).toEqual([]);
    expect(validateSequence({ ...base, graphics: { sparkles: 1 } }).errors.length).toBeGreaterThan(0);
    expect(validateSequence({ ...base, graphics: { bloom: -1 } }).errors.length).toBeGreaterThan(0);
    expect(validateSequence({ ...base, graphics: 'all' }).errors.length).toBeGreaterThan(0);
  });
});
