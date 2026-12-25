import { beforeEach, describe, expect, it } from '@jest/globals';
import { companionGearPlaces, forgetCompanionGear, readPlaces, watchLocker } from '@engine/multiplayer/hero/companionGear';
import { GameState } from '@engine/runtime/GameState';

let locker: any;

beforeEach(() => {
  (GameState as any).module = undefined;
  forgetCompanionGear();
  locker = { getTag: () => 'lev40_ptylocker', inventory: [] };
  (GameState as any).module = { filename: 'LEV_M40AA', area: { placeables: [{ getTag: () => 'crate', inventory: [{}] }, locker] } };
});

describe('the gear of the companion who escapes', () => {
  it('is what comes into the locker once they stand in for the player', () => {
    locker.inventory.push({ tag: 'robe' }, { tag: 'medpac' });
    watchLocker(false);
    locker.inventory.push({ tag: 'belt' });
    watchLocker(true);
    expect(companionGearPlaces()).toEqual([2]);
    locker.inventory.shift();
    expect(companionGearPlaces()).toEqual([1]);
  });

  it('is still known after loading', () => {
    const { module } = GameState;
    (GameState as any).module = undefined;
    forgetCompanionGear(readPlaces('1'));
    (GameState as any).module = module;
    locker.inventory.push({ tag: 'robe' }, { tag: 'belt' });
    watchLocker(true);
    expect(companionGearPlaces()).toEqual([1]);
  });

  it('is not mixed up when a save is loaded while the cells are still open', () => {
    locker.inventory.push({ tag: 'robe' }, { tag: 'belt' });
    forgetCompanionGear([1]);
    // The old area runs on for a moment.
    watchLocker(false);
    const loaded = { getTag: () => 'lev40_ptylocker', inventory: [{ tag: 'robe' }, { tag: 'belt' }] };
    (GameState as any).module = { filename: 'LEV_M40AA', area: { placeables: [loaded] } };
    watchLocker(true);
    expect(companionGearPlaces()).toEqual([1]);
  });

  it('is still known after leaving and coming back', () => {
    locker.inventory.push({ tag: 'robe' });
    watchLocker(false);
    locker.inventory.push({ tag: 'belt' });
    watchLocker(true);
    const again = { getTag: () => 'lev40_ptylocker', inventory: [{ tag: 'robe' }, { tag: 'belt' }] };
    (GameState as any).module.area = { placeables: [again] };
    watchLocker(false);
    expect(companionGearPlaces()).toEqual([1]);
  });

  it('is nothing outside the cells', () => {
    (GameState as any).module.filename = 'lev_m40ab';
    watchLocker(true);
    expect(companionGearPlaces()).toEqual([]);
    expect(readPlaces('')).toEqual([]);
  });
});
