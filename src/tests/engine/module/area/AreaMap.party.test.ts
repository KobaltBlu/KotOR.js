/**
 * What the area map keeps of the party, the size of its fog grid, and which
 * saved fog it takes back.
 * @jest-environment node
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ApplicationProfile } from '@core/utility/ApplicationProfile';
import { AreaMap } from '@engine/module/area/AreaMap';

const before = ApplicationProfile.GameKey;
afterEach(() => { ApplicationProfile.GameKey = before; });

/** A map whose picture spans world 0..100 both ways. */
const makeMap = (resX = 20) => {
  const map = new AreaMap();
  Object.assign(map, { mapResX: resX, worldPt1X: 0, worldPt1Y: 100, worldPt2X: 100, worldPt2Y: 0, mapPt1X: 0, mapPt1Y: 0, mapPt2X: 1, mapPt2Y: 1 });
  map.prepareForPlay();
  return map;
};
const at = (x: number, y: number) => ({ position: { x, y } });

describe('the party on the area map', () => {
  it('clears the fog round every member', () => {
    const map = makeMap();
    map.updateParty([at(10, 10), at(90, 90)]);
    expect(map.isMapPositionExplored(10, 10)).toBe(true);
    expect(map.isMapPositionExplored(90, 90)).toBe(true);
    expect(map.isMapPositionExplored(50, 50)).toBe(false);
  });

  it('keeps the last place on the map for someone who walks off it', () => {
    const map = makeMap();
    map.updateParty([at(50, 50), at(-40, 50)]);
    const middle = map.getPartyMapCoordinates(0)!.clone();
    expect(middle.x).toBeCloseTo(0.5, 2);
    expect(map.getPartyMapCoordinates(1)).toBeUndefined();
    map.updateParty([at(500, 50), at(25, 50)]);
    expect(map.getPartyMapCoordinates(0)).toEqual(middle);
    expect(map.getPartyMapCoordinates(1)!.x).toBeCloseTo(0.25, 2);
  });
});

describe('the fog grid', () => {
  it.each([[0, 88, false], [120, 88, true], [40, 40, true]])('a resolution of %i plays as %i', (given, used, hasMap) => {
    const map = makeMap(given);
    expect(map.mapResX).toBe(used);
    expect(map.available).toBe(hasMap);
  });

  it('is no map while its picture is missing', () => {
    const map = makeMap();
    map.pictureMissing = true;
    expect(map.available).toBe(false);
  });

  it('takes saved fog back only for a map of the same size', () => {
    const played = makeMap();
    played.updateParty([at(30, 30)]);
    const saved = played.exportData();
    const same = makeMap();
    same.loadDataStruct(saved);
    expect(same.isMapPositionExplored(30, 30)).toBe(true);
    const other = makeMap(24);
    other.loadDataStruct(saved);
    expect(other.mapResX).toBe(24);
    expect(other.isMapPositionExplored(30, 30)).toBe(false);
  });

  it('fills whole words with one to spare, and still reads a save without the spare', () => {
    // 32 cells across, so any number of rows ends on a whole word.
    const map = makeMap(31);
    expect((map.mapResX + 1) * (map.mapResY + 1) % 32).toBe(0);
    expect(map.dataSize).toBe(((map.mapResX + 1) * (map.mapResY + 1) / 32 + 1) * 4);
    map.updateParty([at(30, 30)]);
    const saved = map.exportData();
    const field = saved.getFieldByLabel('AreaMapData')!;
    field.setData(field.getVoid().slice(0, map.dataSize - 4));
    const again = makeMap(31);
    again.loadDataStruct(saved);
    expect(again.isMapPositionExplored(30, 30)).toBe(true);
    expect(again.data.length).toBe(map.dataSize);
  });
});

describe('map points', () => {
  it.each([[GameEngineType.KOTOR, 440, 256], [GameEngineType.TSL, 588, 294]])('%s rounds them to the nearest pixel', (game, width, height) => {
    ApplicationProfile.GameKey = game;
    const map = makeMap();
    map.mapPt1X = 10.6 / width;
    map.mapPt1Y = 20.6 / height;
    const pixel = map.toMapPixels(map.worldPt1X, map.worldPt1Y);
    expect([pixel.x, pixel.y]).toEqual([11, 21]);
  });
});
