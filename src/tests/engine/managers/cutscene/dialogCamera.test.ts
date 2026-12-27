/**
 * TSL dialog-camera appearance / placeable override gating.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { Quaternion, Vector3 } from "@math";
import {
  getCameraAnimationName,
  getCutsceneClipName,
  isAspyrCarthDialogCameraHack,
  applyAspyrPlaceableCameraHack,
  computeDialogCameraShot,
  resolveAspyrAppearanceCameraOverrides,
  isLoopingDialogStuntAnimation,
} from '@engine/managers/cutscene/dialogCamera';

describe('cutscene clip names', () => {
  it('actors play cut029; only the camera of that number is another one', () => {
    expect([1028, 1228, 1428, 1628].map(getCutsceneClipName)).toEqual(['cut029', 'cut029w', 'cut029l', 'cut029wl']);
    expect([1028, 1228, 1428, 1628].map(getCameraAnimationName)).toEqual(['cut039', 'cut039w', 'cut039l', 'cut039wl']);
    expect([1000, 1127, 1429].map(getCameraAnimationName)).toEqual(['cut001', 'cut128', 'cut030l']);
    expect([999, 1128, 10002].map(getCutsceneClipName)).toEqual(['none', 'none', 'none']);
  });
});

describe('isLoopingDialogStuntAnimation', () => {
  it('is false for base and w CUT bands', () => {
    expect(isLoopingDialogStuntAnimation(1000)).toBe(false);
    expect(isLoopingDialogStuntAnimation(1200)).toBe(false);
    expect(isLoopingDialogStuntAnimation(0x577)).toBe(false);
  });

  it('is true for l and wl CUT bands (1401..1727)', () => {
    expect(isLoopingDialogStuntAnimation(1401)).toBe(true);
    expect(isLoopingDialogStuntAnimation(0x578)).toBe(true);
    expect(isLoopingDialogStuntAnimation(1600)).toBe(true);
    expect(isLoopingDialogStuntAnimation(0x6bf - 1)).toBe(true);
  });

  it('is false outside the valid looping window', () => {
    expect(isLoopingDialogStuntAnimation(0)).toBe(false);
    expect(isLoopingDialogStuntAnimation(999)).toBe(false);
    expect(isLoopingDialogStuntAnimation(0x6c0)).toBe(false);
    expect(isLoopingDialogStuntAnimation(0x2772)).toBe(false);
  });
});

describe('isAspyrCarthDialogCameraHack', () => {
  it('matches the engine "carth" conversation (case-insensitive)', () => {
    expect(isAspyrCarthDialogCameraHack('carth')).toBe(true);
    expect(isAspyrCarthDialogCameraHack('Carth')).toBe(true);
    expect(isAspyrCarthDialogCameraHack('CARTH')).toBe(true);
  });

  it('does not match any other dialog resref', () => {
    expect(isAspyrCarthDialogCameraHack('')).toBe(false);
    expect(isAspyrCarthDialogCameraHack(undefined)).toBe(false);
    expect(isAspyrCarthDialogCameraHack('carth_end')).toBe(false);
    expect(isAspyrCarthDialogCameraHack('end_m01aa')).toBe(false);
  });
});

describe('applyAspyrPlaceableCameraHack', () => {
  const basePos = () => new Vector3(1, 2, 3);
  const baseQuat = () => new Quaternion(0, 0, 0.6343932151794434, 0.7730104327201843);

  it('is a no-op when vanilla hacks are disabled (non-carth dialog)', () => {
    const pos = basePos();
    const quat = baseQuat();
    const { position, quaternion } = applyAspyrPlaceableCameraHack(
      pos, quat, false, false, pos, quat
    );
    expect(position.x).toBeCloseTo(1, 6);
    expect(position.y).toBeCloseTo(2, 6);
    expect(position.z).toBeCloseTo(3, 6);
    expect(quaternion.z).toBeCloseTo(0.6343932151794434, 6);
    expect(quaternion.w).toBeCloseTo(0.7730104327201843, 6);
  });

  it('is a no-op when the game is modded even if vanilla flag is set', () => {
    const pos = basePos();
    const quat = baseQuat();
    const { position } = applyAspyrPlaceableCameraHack(
      pos, quat, true, true, pos, quat
    );
    expect(position.x).toBeCloseTo(1, 6);
    expect(position.y).toBeCloseTo(2, 6);
    expect(position.z).toBeCloseTo(3, 6);
  });

  it('applies the +2/-6/+0.5 offset and +110 pitch only for the carth hack', () => {
    const pos = basePos();
    const quat = baseQuat();
    const { position } = applyAspyrPlaceableCameraHack(
      pos, quat, false, true, pos, quat
    );
    expect(position.x).toBeCloseTo(3, 6);
    expect(position.y).toBeCloseTo(-4, 6);
    expect(position.z).toBeCloseTo(3.5, 6);
  });
});

describe('resolveAspyrAppearanceCameraOverrides', () => {
  it('returns empty overrides when vanilla hacks are disabled', () => {
    // 0x121 speaker / 0x122 listener / type 3 would otherwise override.
    const overrides = resolveAspyrAppearanceCameraOverrides(0x121, 0x122, 3, false, false);
    expect(overrides).toEqual({ lookFraction: 0, pullBack: 0, angleDeg: 0 });
  });

  it('applies the appearance-pair override when enabled', () => {
    const overrides = resolveAspyrAppearanceCameraOverrides(0x121, 0x122, 3, false, true);
    expect(overrides).toEqual({ lookFraction: 0, pullBack: 1, angleDeg: 70 });
  });

  it('replaces the shot constants, still mirrored for side 2', () => {
    const speaker = new Vector3(0, 0, 1.7);
    const listener = new Vector3(0, 3, 1.7);
    const over = resolveAspyrAppearanceCameraOverrides(0x122, 0x121, 2, false, true);
    const frame = (side: number) => computeDialogCameraShot(2, speaker, listener, new Vector3(), new Vector3(), {
      side, lookFractionOverride: over.lookFraction, pullBackOverride: over.pullBack, yawOverrideDeg: over.angleDeg,
    });
    const { position, lookAt } = frame(1);
    // Looks 0.8 of the way to the speaker from 0.6 of their distance, plus 0.15, 120 degrees round.
    expect(lookAt.y).toBeCloseTo(0.6, 5);
    const flat = new Vector3(position.x - lookAt.x, position.y - lookAt.y, 0);
    expect(flat.length()).toBeCloseTo(3 * 0.6 + 0.15, 2);
    expect(Math.abs(Math.atan2(flat.x, flat.y) * 180 / Math.PI)).toBeCloseTo(120, 1);
    expect(frame(2).position.x).toBeCloseTo(-position.x, 5);
  });
});
