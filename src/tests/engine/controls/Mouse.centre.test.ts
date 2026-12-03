/**
 * The game's cursor waits in the middle of the view until the mouse moves:
 * left at 0,0 it sits on the screen's left edge and edge-turns the camera.
 * @jest-environment node
 */
import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';

const mockHost = {
  getBoundingClientRect: () => ({ left: 100, top: 50, width: 800, height: 600, right: 900, bottom: 650, x: 100, y: 50, toJSON: () => ({}) }),
} as unknown as HTMLElement;

jest.mock('@engine/managers/ResolutionManager', () => ({
  ResolutionManager: {
    viewportHost: null as HTMLElement | null,
    screenResolution: { width: 800, height: 600, isDynamicRes: true },
    windowResolution: { width: 800, height: 600 },
    vpScaleFactor: 1,
  },
}));

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { canvas: undefined as HTMLCanvasElement | undefined, iniConfig: undefined as unknown },
}));

import { ResolutionManager } from '@engine/managers/ResolutionManager';
import { Mouse } from '@engine/controls/Mouse';

describe('Mouse.centre', () => {
  beforeEach(() => {
    (ResolutionManager as any).viewportHost = mockHost;
    Mouse.placed = false;
  });

  afterEach(() => {
    (ResolutionManager as any).viewportHost = null;
  });

  test('puts the cursor in the middle of the game view, far from the turning edges', () => {
    Mouse.centre();
    expect(Mouse.positionViewport.x).toBe(400);
    expect(Mouse.positionViewport.y).toBe(300);
    expect(Mouse.positionWindow.x).toBe(500);
    expect(Mouse.positionWindow.y).toBe(350);
    expect(Mouse.positionUI.x).toBe(0);
    expect(Mouse.positionUI.y).toBe(-0);
  });

  test('does not count as placed, so it keeps waiting in the middle until the mouse moves', () => {
    Mouse.centre();
    expect(Mouse.placed).toBe(false);
    Mouse.Update(120, 60);
    expect(Mouse.placed).toBe(true);
    expect(Mouse.positionViewport.x).toBe(20);
  });
});
