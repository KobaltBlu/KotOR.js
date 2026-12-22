/**
 * The right stick turns and tilts the chase camera in play and while paused.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { padCameraLookAllowed } from '@engine/controls/padCameraLook';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { EngineState } from '@engine/enums/engine/EngineState';

describe('right stick camera look', () => {
  it('works in play', () => {
    expect(padCameraLookAllowed(EngineState.RUNNING, EngineMode.INGAME, true)).toBe(true);
  });

  it('works while paused', () => {
    expect(padCameraLookAllowed(EngineState.PAUSED, EngineMode.INGAME, true)).toBe(true);
  });

  it('is off while another menu has focus', () => {
    expect(padCameraLookAllowed(EngineState.RUNNING, EngineMode.INGAME, false)).toBe(false);
    expect(padCameraLookAllowed(EngineState.PAUSED, EngineMode.INGAME, false)).toBe(false);
  });

  it('is off outside normal play', () => {
    expect(padCameraLookAllowed(EngineState.PAUSED, EngineMode.DIALOG, true)).toBe(false);
    expect(padCameraLookAllowed(EngineState.RUNNING, EngineMode.GUI, true)).toBe(false);
    expect(padCameraLookAllowed(EngineState.RUNNING, EngineMode.FREELOOK, true)).toBe(false);
  });
});
