/**
 * Screen-edge camera turning only while the game holds pointer lock: without
 * it the browser's cursor crosses the edge on its way out of the window or
 * onto a page panel (the machinima studio).
 * @jest-environment node
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import { Mouse } from '@engine/controls/Mouse';

afterEach(() => {
  Mouse.pointerLock = false;
  Mouse.pointerLockMode = null;
});

describe('Mouse.lockedForGame', () => {
  it('is true only while the game holds the lock for play', () => {
    expect(Mouse.lockedForGame()).toBe(false);
    Mouse.pointerLock = true;
    Mouse.pointerLockMode = 'game';
    expect(Mouse.lockedForGame()).toBe(true);
  });

  it('is false while the mouse is locked only for a camera drag', () => {
    Mouse.pointerLock = true;
    Mouse.pointerLockMode = 'look';
    expect(Mouse.lockedForGame()).toBe(false);
  });

  it('is false when the lock was wanted but has gone', () => {
    Mouse.pointerLock = false;
    Mouse.pointerLockMode = 'game';
    expect(Mouse.lockedForGame()).toBe(false);
  });
});

describe('screen-edge camera turn wiring', () => {
  const fs = require('fs') as typeof import('fs');
  const { srcPath } = require('@/tests/helpers/paths');
  it('returns before turning unless the game holds pointer lock', () => {
    const src: string = fs.readFileSync(srcPath('engine', 'controls', 'IngameControls.ts'), 'utf8');
    const body = src.match(/\r?\n {2}updateScreenEdgeCameraTurn\(\)\{[\s\S]*?\r?\n {2}\}\r?\n/)?.[0] ?? '';
    const gate = body.indexOf('if(!Mouse.lockedForGame()){');
    expect(gate).toBeGreaterThan(-1);
    expect(gate).toBeLessThan(body.indexOf('FollowerCamera.turning = true'));
  });
});
