/**
 * Aboard the Ebon Hawk KotOR's character screens go through the companions
 * standing around, without changing the leader.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { CrewSwitcher } from '@engine/games/crewSwitcher';

const gs = GameState as any;
const player = { name: 'player', getPortraitResRef: () => 'po_player' };

/** `available` have joined; `here` of them are standing in the area. */
function aboard(available: number[], here = available, module = 'ebo_m12aa', game = GameEngineType.KOTOR){
  gs.GameKey = game;
  gs.module = { filename: module };
  gs.PartyManager = {
    party: [player],
    IsAvailable: (slot: number) => available.includes(slot),
    findSpawnedNPC: (slot: number) => here.includes(slot) ? { name: 'npc' + slot, getPortraitResRef: () => 'po_npc' + slot } : undefined,
  };
}

const opened = () => {
  const crew = new CrewSwitcher();
  crew.reset();
  crew.refresh();
  return crew;
};
const name = (crew: CrewSwitcher) => (crew.creature() as any).name;

describe('crew switching', () => {
  beforeEach(() => aboard([0, 1, 2, 3]));

  it('is for KotOR\'s crew areas only', () => {
    expect(opened().isActive()).toBe(true);
    aboard([0], [0], 'tar_m02af');
    expect(opened().isActive()).toBe(true);
    aboard([0], [0], 'danm13');
    expect(opened().isActive()).toBe(false);
    aboard([0], [0], 'ebo_m12aa', GameEngineType.TSL);
    expect(opened().isActive()).toBe(false);
  });

  it('starts on the leader and offers the first two companions who are here', () => {
    aboard([0, 1, 2, 3], [1, 3]);
    const crew = opened();
    expect(name(crew)).toBe('player');
    expect([crew.first, crew.second]).toEqual([1, 3]);
    expect(crew.crewMember()).toBeUndefined();
  });

  it('shows a picked companion and leaves the party alone', () => {
    const crew = opened();
    expect(crew.pick(1)).toBe(true);
    expect(name(crew)).toBe('npc0');
    expect(gs.PartyManager.party).toEqual([player]);
    expect([crew.first, crew.second]).toEqual([1, 2]);
  });

  it('reaches everyone through the first button and offers the leader on the second after the last', () => {
    const crew = opened();
    const seen: string[] = [];
    for(let i = 0; i < 3; i++){
      crew.pick(1);
      seen.push(name(crew));
    }
    expect(seen).toEqual(['npc0', 'npc1', 'npc2']);
    expect([crew.first, crew.second]).toEqual([3, -1]);
    crew.pick(2);
    expect(name(crew)).toBe('player');
  });

  it('works with a single companion aboard', () => {
    aboard([4]);
    const crew = opened();
    expect([crew.first, crew.second]).toEqual([4, -2]);
    expect(crew.pick(2)).toBe(false);
    crew.pick(1);
    expect(name(crew)).toBe('npc4');
    crew.pick(1);
    expect(name(crew)).toBe('player');
  });

  it('moves the two on offer along with the side arrows', () => {
    const crew = opened();
    crew.scrollRight();
    expect([crew.first, crew.second]).toEqual([1, 2]);
    crew.scrollRight();
    crew.scrollRight();
    expect([crew.first, crew.second]).toEqual([3, 0]);
    crew.scrollLeft();
    expect([crew.first, crew.second]).toEqual([2, 3]);
  });

  it('steps through the crew and back to the leader with the change-character key', () => {
    aboard([0, 1, 2], [0, 2]);
    const crew = opened();
    const seen: string[] = [];
    for(let i = 0; i < 4; i++){
      crew.next();
      seen.push(name(crew));
    }
    expect(seen).toEqual(['npc0', 'npc2', 'player', 'npc0']);
  });
});
