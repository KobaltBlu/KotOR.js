/**
 * Machinima presets, shot builders and graphics overrides.
 */
import { validateTrack, type MachinimaTrack } from '@engine/machinima/MachinimaTrack';
import { evaluateCamera, isCut } from '@engine/machinima/trackEval';
import { MACHINIMA_PRESETS } from '@engine/machinima/presets';
import { ALL_ENHANCED, GRAPHICS_KEYS, applyGraphics, restoreGraphics, type IniStore } from '@engine/machinima/graphicsOverrides';
import { buildTrack, dolly, dollyZoom, fovFor, orbit, sequence, around } from '@engine/machinima/shots';

class MemoryIni implements IniStore {
  values = new Map<string, unknown>();
  getProperty(key: string) { return this.values.get(key); }
  setProperty(key: string, value: unknown) { this.values.set(key, value); }
  deleteProperty(key: string) { this.values.delete(key); }
}

describe('presets', () => {
  it('are all valid tracks with a module and graphics', () => {
    expect(MACHINIMA_PRESETS.length).toBeGreaterThan(0);
    for (const { track } of MACHINIMA_PRESETS) {
      const result = validateTrack(track);
      expect({ name: track.name, errors: result.errors }).toEqual({ name: track.name, errors: [] });
      expect(track.module).toBeTruthy();
      expect(track.description).toBeTruthy();
      expect(track.graphics).toEqual(ALL_ENHANCED);
      if (track.camera === 'game') continue;
      expect(track.mark).toBeTruthy();
      expect(track.duration).toBeCloseTo(track.cameraKeys[track.cameraKeys.length - 1].t, 6);
    }
  });

  it('films the played shots with the game camera and the HUD up', () => {
    const played = MACHINIMA_PRESETS.filter((p) => p.track.camera === 'game');
    expect(played.map((p) => p.track.name)).toEqual(['Endar Spire firefight', 'Taris upper city run', 'Leviathan bridge cutscene']);
    for (const { track } of played) {
      expect(track.cameraKeys).toEqual([]);
      expect(track.options?.hideHud).toBe(false);
      expect(track.duration).toBeGreaterThan(0);
    }
  });

  it('have unique names', () => {
    const names = MACHINIMA_PRESETS.map((p) => p.track.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('shots', () => {
  it('sequence joins shots with hard cuts', () => {
    const a = dolly({ from: [0, 0, 0], to: [10, 0, 0], look: [0, 10, 0], duration: 3 });
    const b = dolly({ from: [50, 0, 0], to: [60, 0, 0], look: [0, 10, 0], duration: 2 });
    const s = sequence(a, b);
    expect(s.duration).toBe(5);
    const cutAt = a.keys.length - 1;
    expect(s.keys[cutAt].t).toBe(3);
    expect(s.keys[cutAt + 1].t).toBe(3);
    expect(isCut(s.keys, cutAt)).toBe(true);
    expect(isCut(s.keys, 0)).toBe(false);
  });

  it('cuts do not bend the path on either side', () => {
    const shot = sequence(
      dolly({ from: [0, 0, 0], to: [10, 0, 0], look: [0, 10, 0], duration: 2, ease: 'linear' }),
      dolly({ from: [100, 50, 0], to: [110, 50, 0], look: [0, 10, 0], duration: 2, ease: 'linear' }),
    );
    const track = buildTrack({ name: 'cut', shot });
    // Halfway through each dolly the camera stays on its own straight line.
    const first = evaluateCamera(track, 1).position;
    expect(first.y).toBeCloseTo(0, 5);
    expect(first.x).toBeCloseTo(5, 5);
    const second = evaluateCamera(track, 3).position;
    expect(second.y).toBeCloseTo(50, 5);
    expect(second.x).toBeCloseTo(105, 5);
    // Just after the cut it is at the second shot's start.
    expect(evaluateCamera(track, 2.0001).position.x).toBeCloseTo(100, 1);
  });

  it('fovFor frames a height at a distance', () => {
    const fov = fovFor(2, 1);
    expect(fov).toBeCloseTo(90, 6);
    expect(fovFor(1.6, 14)).toBeLessThan(fovFor(1.6, 2.6));
  });

  it('dollyZoom keeps the subject the same size', () => {
    const subject: [number, number, number] = [0, 0, 1.5];
    const shot = dollyZoom({ subject, deg: 90, fromDistance: 2, toDistance: 12, frameHeight: 1.6, duration: 4 });
    for (const key of shot.keys) {
      const d = Math.hypot(key.pos[0] - subject[0], key.pos[1] - subject[1], key.pos[2] - subject[2]);
      const framed = 2 * d * Math.tan(((key.fov ?? 0) * Math.PI) / 360);
      expect(framed).toBeCloseTo(1.6, 1);
    }
    expect(shot.keys[0].fov!).toBeGreaterThan(shot.keys[shot.keys.length - 1].fov!);
  });

  it('orbit keeps its radius and steps at most 20 degrees', () => {
    const center: [number, number, number] = [5, 5, 0];
    const shot = orbit({ center, radius: 4, height: 2, fromDeg: 0, sweepDeg: 90, duration: 3, ease: 'linear' });
    expect(shot.keys.length).toBeGreaterThanOrEqual(6);
    for (const key of shot.keys) {
      expect(Math.hypot(key.pos[0] - 5, key.pos[1] - 5)).toBeCloseTo(4, 2);
      expect(key.pos[2]).toBeCloseTo(2, 2);
    }
    const start = around(center, 0, 4, 2);
    const end = around(center, 90, 4, 2);
    shot.keys[0].pos.forEach((v, i) => expect(v).toBeCloseTo(start[i], 2));
    shot.keys[shot.keys.length - 1].pos.forEach((v, i) => expect(v).toBeCloseTo(end[i], 2));
  });
});

describe('graphics overrides', () => {
  it('applies and restores, removing keys that were unset', () => {
    const ini = new MemoryIni();
    ini.setProperty(GRAPHICS_KEYS.bloom, 0);
    const snapshot = applyGraphics(ini, { bloom: 1, temporalAA: 1 });
    expect(ini.getProperty(GRAPHICS_KEYS.bloom)).toBe(1);
    expect(ini.getProperty(GRAPHICS_KEYS.temporalAA)).toBe(1);
    restoreGraphics(ini, snapshot);
    expect(ini.getProperty(GRAPHICS_KEYS.bloom)).toBe(0);
    expect(ini.values.has(GRAPHICS_KEYS.temporalAA)).toBe(false);
  });

  it('ignores unknown names and does nothing without overrides', () => {
    const ini = new MemoryIni();
    expect(applyGraphics(ini, undefined)).toEqual([]);
    expect(applyGraphics(ini, { nope: 1 } as any)).toEqual([]);
    expect(ini.values.size).toBe(0);
  });

  it('validateTrack rejects bad graphics', () => {
    const base: MachinimaTrack = { version: 1, name: 'g', cameraKeys: [{ t: 0, pos: [0, 0, 0], look: { point: [1, 0, 0] } }] };
    expect(validateTrack({ ...base, graphics: { bloom: 1 } }).errors).toEqual([]);
    expect(validateTrack({ ...base, graphics: { sparkles: 1 } }).errors.length).toBeGreaterThan(0);
    expect(validateTrack({ ...base, graphics: { bloom: -1 } }).errors.length).toBeGreaterThan(0);
    expect(validateTrack({ ...base, graphics: 'all' }).errors.length).toBeGreaterThan(0);
  });
});
