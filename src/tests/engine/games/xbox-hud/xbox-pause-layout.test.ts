/**
 * The console pause banner keeps its 640x480 layout spot, scaled like the
 * Xbox HUD: TSL's pause_x sits at the top, right of centre.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { TSL_PAUSE_X_RECT, xboxPauseAnchor, xboxPausePlacement } from '@engine/games/xbox-hud/xbox-pause-layout';

// TSL pause_x.gui
const PAUSE_X = { left: 277, top: 38, width: 231, height: 66 };

describe('xboxPausePlacement', () => {
  it('keeps the layout spot on a 640x480 screen', () => {
    const at = xboxPausePlacement(PAUSE_X, 640, 480);
    expect(at.scale).toBe(1);
    // Centre 392.5 across, 71 down: right of centre, near the top.
    expect(at.x).toBeCloseTo(72.5);
    expect(at.y).toBeCloseTo(169);
  });

  it('scales by height on a widescreen viewport and stays right of centre', () => {
    const at = xboxPausePlacement(PAUSE_X, 1920, 1080);
    expect(at.scale).toBe(2.25);
    expect(at.x).toBeCloseTo(72.5 * 2.25);
    // Top edge 38 layout pixels down from the top of the screen.
    expect(1080 / 2 - at.y - (PAUSE_X.height / 2) * at.scale).toBeCloseTo(38 * 2.25);
  });

  it('scales by width on a narrow viewport', () => {
    const at = xboxPausePlacement(PAUSE_X, 960, 1080);
    expect(at.scale).toBe(1.5);
  });

  it('reads the TSL rect it documents', () => {
    expect(TSL_PAUSE_X_RECT).toEqual(PAUSE_X);
  });
});

describe('xboxPauseAnchor', () => {
  it('gives the console spot for a banner of any size', () => {
    const at = xboxPauseAnchor(1920, 1080);
    expect(at.centerX).toBeCloseTo(72.5 * 2.25);
    expect(at.top).toBeCloseTo(38 * 2.25);
  });

  it('matches the layout on a 640x480 screen', () => {
    expect(xboxPauseAnchor(640, 480)).toEqual({ centerX: 72.5, top: 38 });
  });
});
