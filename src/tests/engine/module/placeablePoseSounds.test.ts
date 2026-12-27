/**
 * @jest-environment node
 *
 * What a placeable sounds like when it breaks, is switched, or is a loot bag.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModulePlaceableAnimState } from '@core/enums/module/ModulePlaceableAnimState';
import { ModulePlaceableObjectSound } from '@core/enums/module/ModulePlaceableObjectSound';
import { Placeable } from '@engine/module/Placeable';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
const { DEFAULT, ACTIVATE, DEACTIVATE, OPEN, DEAD } = ModulePlaceableAnimState;
const names: Record<number, string> = { [DEFAULT]: 'default', [ACTIVATE]: 'on', [DEACTIVATE]: 'off', [DEAD]: 'dead' };

function makePlaceable(clips: string[], over: any = {}){
  const p: any = Object.create(Placeable.prototype);
  return Object.assign(p, {
    animStateInfo: { currentAnimState: DEFAULT },
    isCorpse: false, isBodyBag: false, isBodyBagVisible: true,
    model: { odysseyAnimationMap: new Map(clips.map((name) => [name, {}])), stopAnimation: jest.fn() },
    animationConstantToAnimation: (state: number) => ({ name: names[state] }),
    setOpenState: jest.fn(),
    playObjectSound: jest.fn(),
  }, over);
}
const played = (p: any) => p.playObjectSound.mock.calls.map((call: any[]) => call[0]);

describe('placeable pose sounds', () => {
  it('breaks with its Destroyed sound', () => {
    const crate = makePlaceable([]);
    crate.setAnimationState(DEAD);
    expect(played(crate)).toEqual([ModulePlaceableObjectSound.DESTROYED]);
  });

  it('plays its Used sound once each time it is switched', () => {
    const lever = makePlaceable(['default', 'on', 'off']);
    lever.setAnimationState(ACTIVATE);
    lever.setAnimationState(ACTIVATE);
    expect(played(lever)).toHaveLength(1);
    lever.setAnimationState(DEACTIVATE);
    lever.setAnimationState(DEFAULT);
    expect(played(lever)).toEqual(Array(3).fill(ModulePlaceableObjectSound.USED));
  });

  it('stays silent without the clip, as a corpse, before its model is there, and when it opens', () => {
    const still = makePlaceable(['default']);
    still.setAnimationState(ACTIVATE);
    still.setAnimationState(DEFAULT);
    const corpse = makePlaceable(['on'], { isCorpse: true });
    corpse.setAnimationState(ACTIVATE);
    const loading = makePlaceable([], { model: undefined });
    loading.setAnimationState(DEAD);
    const box = makePlaceable(['default', 'on']);
    box.setAnimationState(OPEN);
    for(const p of [still, corpse, loading, box]) expect(played(p)).toEqual([]);
  });
});

describe('a loot bag whose corpse is still there', () => {
  const rows: any[] = [];
  rows[8] = { closed: 'pl_bag_close' };
  rows[53] = { closed: 'pl_corpse_close' };
  const bag = (corpseThere: boolean) => makePlaceable([], {
    isBodyBag: true, isBodyBagVisible: false, sourceCreatureId: 7,
    placeableAppearance: { soundapptype: 8 },
    area: { corpseCache: { hasSourceCreatureId: () => corpseThere } },
  });
  beforeEach(() => { G.TwoDAManager = { datatables: new Map([['placeableobjsnds', { rows }]]) }; });

  it('sounds like the corpse in K1 only', () => {
    G.GameKey = GameEngineType.KOTOR;
    expect(bag(true).getObjectSounds().closed).toBe('pl_corpse_close');
    expect(bag(false).getObjectSounds().closed).toBe('pl_bag_close');
    G.GameKey = GameEngineType.TSL;
    expect(bag(true).getObjectSounds().closed).toBe('pl_bag_close');
  });
});
