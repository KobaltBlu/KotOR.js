/**
 * Dev Tools area map pins land where each game draws its map art:
 * K1 draws the 512×256 art 1:1 with a 440×256 grid hanging from its top-left;
 * TSL stretches the art across a 588×294 grid. The debugger runs apart from
 * the game, so its own profile must not pick the grid.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/loaders', () => ({ TextureLoader: {} }));
jest.mock('@core/resource/TPCObject', () => ({ TPCObject: class {} }));

import { ApplicationProfile } from '@core/utility/ApplicationProfile';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { MapNorthAxis } from '@core/enums/engine/MapNorthAxis';
import { AREA_MAP_LOGICAL_SIZE_K1, AREA_MAP_LOGICAL_SIZE_TSL } from '@engine/module/area/AreaMap';
import { emptyAreaMapOverlay, worldToOverlayMapPoint, type AreaMapOverlaySnapshot } from '@engine/debug/inspect/areaMapOverlay';

/** K1 Endar Spire command deck (end_m01aa), WEST. */
const K1_ENDAR: AreaMapOverlaySnapshot = {
  ...emptyAreaMapOverlay(),
  available: true,
  textureWidth: 512,
  textureHeight: 256,
  logicalWidth: AREA_MAP_LOGICAL_SIZE_K1.width,
  logicalHeight: AREA_MAP_LOGICAL_SIZE_K1.height,
  stretchToGrid: false,
  northAxis: MapNorthAxis.WEST,
  worldPt1X: 15.399999618530273,
  worldPt1Y: 16.799999237060547,
  worldPt2X: 34.400001525878906,
  worldPt2Y: 158,
  mapPt1X: 0.08179999887943268,
  mapPt1Y: 0.32589998841285706,
  mapPt2X: 0.9363999962806702,
  mapPt2Y: 0.5073999762535095,
};

/** TSL Harbinger (152har), SOUTH. */
const TSL_HARBINGER: AreaMapOverlaySnapshot = {
  ...emptyAreaMapOverlay(),
  available: true,
  textureWidth: 512,
  textureHeight: 256,
  logicalWidth: AREA_MAP_LOGICAL_SIZE_TSL.width,
  logicalHeight: AREA_MAP_LOGICAL_SIZE_TSL.height,
  stretchToGrid: true,
  northAxis: MapNorthAxis.SOUTH,
  worldPt1X: 8.14999961853027,
  worldPt1Y: 35.1399993896484,
  worldPt2X: 76.8499984741211,
  worldPt2Y: -42.1399993896484,
  mapPt1X: 0.307000011205673,
  mapPt1Y: 0.705999970436096,
  mapPt2X: 0.635999977588654,
  mapPt2Y: 0.120999999344349,
};

/**
 * Where a calibration corner sits on the art, in TopDownMap space (texture
 * pixels, y up from the bottom edge).
 */
function cornerOnArt(snap: AreaMapOverlaySnapshot, mapPtX: number, mapPtY: number){
  const spanX = snap.stretchToGrid ? snap.textureWidth : snap.logicalWidth;
  const spanY = snap.stretchToGrid ? snap.textureHeight : snap.logicalHeight;
  return { x: mapPtX * spanX, y: snap.textureHeight - mapPtY * spanY };
}

const original = ApplicationProfile.GameKey;
afterEach(() => { ApplicationProfile.GameKey = original; });

describe.each([
  ['K1 Endar Spire', K1_ENDAR, GameEngineType.TSL],
  ['TSL Harbinger', TSL_HARBINGER, GameEngineType.KOTOR],
])('%s pins', (_name, snap, otherGame) => {
  it.each([
    ['first corner', 1],
    ['second corner', 2],
  ])('put the %s on the art, whichever game the debugger thinks it is', (_c, n) => {
    // The debugger's own profile names the other game; it must not matter.
    ApplicationProfile.GameKey = otherGame;
    const world = n === 1 ? { x: snap.worldPt1X, y: snap.worldPt1Y } : { x: snap.worldPt2X, y: snap.worldPt2Y };
    const expected = n === 1 ? cornerOnArt(snap, snap.mapPt1X, snap.mapPt1Y) : cornerOnArt(snap, snap.mapPt2X, snap.mapPt2Y);
    const pin = worldToOverlayMapPoint(snap, world.x, world.y);
    expect(pin.valid).toBe(true);
    expect(Math.abs(pin.x - expected.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(pin.y - expected.y)).toBeLessThanOrEqual(2);
  });
});

describe('K1 pins', () => {
  it('stay on the 440 columns the art uses, not across all 512', () => {
    const pin = worldToOverlayMapPoint(K1_ENDAR, K1_ENDAR.worldPt2X, K1_ENDAR.worldPt2Y);
    // 0.9364 × 440 ≈ 412; the old texture-wide rule put it at ≈ 479.
    expect(pin.x).toBeGreaterThan(408);
    expect(pin.x).toBeLessThan(416);
  });
});
