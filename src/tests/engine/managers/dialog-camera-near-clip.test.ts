/**
 * The dialog camera clips at 0.1 like the game's cameras. At 0.01 the comm
 * panel standing in front of end_m01ab camera 2 filled Carth's comm shots.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';
import { DIALOG_CAMERA_NEAR, ANIMATED_CAMERA_NEAR } from '@engine/managers/cutscene/dialog-camera';

describe('dialog camera near clip', () => {
  it('is 0.1, the same as the animated camera', () => {
    expect(DIALOG_CAMERA_NEAR).toBe(0.1);
    expect(DIALOG_CAMERA_NEAR).toBe(ANIMATED_CAMERA_NEAR);
  });

  it('is the near plane camera_dialog is built with', () => {
    const src = fs.readFileSync(srcPath('engine', 'runtime', 'GameRuntimeBootstrap.ts'), 'utf8');
    const line = src.split('\n').find((l) => l.includes('GameState.camera_dialog = new PerspectiveCamera'));
    expect(line).toBeDefined();
    expect(line).toMatch(/,\s*DIALOG_CAMERA_NEAR,\s*15000\s*\)/);
  });
});
