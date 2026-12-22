/**
 * GetName on every object type: areas give an empty name without a warning, as
 * in the game; waypoints, stores, sounds and encounters give their localized name.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/runtime/GameState';
import { Area } from '@engine/module/area/Area';
import { Waypoint } from '@engine/module/Waypoint';
import { Store } from '@engine/module/Store';
import { Sound } from '@engine/module/Sound';
import { Encounter } from '@engine/module/encounter/Encounter';
import { CExoLocString } from '@core/resource/CExoLocString';

afterEach(() => jest.restoreAllMocks());

function loc(text: string){
  const value = new CExoLocString();
  value.addSubString(text, 0);
  return value;
}

function make<T extends object>(cls: { prototype: T }, fields: Record<string, any>): T {
  return Object.assign(Object.create(cls.prototype), fields);
}

describe('getName', () => {
  it('an area has an empty name and does not warn', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const area = make(Area, { tag: 'tel_202', areaName: loc('Residential 082 East') });
    expect(area.getName()).toBe('');
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['waypoint', () => make(Waypoint, { localizedName: loc('Hangar') }), 'Hangar'],
    ['waypoint (LocName only)', () => make(Waypoint, { locName: loc('Entry') }), 'Entry'],
    ['store', () => make(Store, { locName: loc('Opo Chano') }), 'Opo Chano'],
    ['sound', () => make(Sound, { name: 'Ambient Hum' }), 'Ambient Hum'],
    ['encounter', () => make(Encounter, { localizedName: loc('Mines') }), 'Mines'],
    ['encounter (plain string)', () => make(Encounter, { localizedName: 'Droids' }), 'Droids'],
    ['encounter (unnamed)', () => make(Encounter, { localizedName: undefined }), ''],
  ])('a %s gives its localized name', (_label, build, expected) => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect((build() as any).getName()).toBe(expected);
    expect(warn).not.toHaveBeenCalled();
  });
});
