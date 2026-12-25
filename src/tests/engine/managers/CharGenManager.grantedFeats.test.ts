/**
 * The feats a new character starts with: the class's first-level feats, and in
 * TSL the feats only the player character gets.
 * @jest-environment node
 */
import { describe, expect, it, beforeAll, beforeEach } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { CharGenManager } from '@engine/managers/CharGenManager';
import { GameEngineType } from '@core/enums/engine';

const feat = (status: number, granted: number, player = false) => ({
  constant: 'FEAT', status, granted, isPlayerGranted: () => player,
});
const feats: any[] = [];
feats[1] = feat(3, 1);
feats[2] = feat(3, 4);
feats[3] = feat(1, -1, true);
feats[4] = feat(1, -1);

const guardian: any = {
  getFeatStatus: (f: any) => f.status,
  getFeatGrantedLevel: (f: any) => f.granted,
};
const newCreature = (): any => {
  const ids: number[] = [];
  return { ids, getHasFeat: (id: number) => ids.includes(id), addFeat: (f: any) => ids.push(f.id), getTotalClassLevel: () => 1 };
};

describe('CharGenManager.applyGrantedFeats', () => {
  beforeAll(() => { (GameState as any).SWRuleSet = { feats }; });
  beforeEach(() => { GameState.GameKey = GameEngineType.TSL; });

  it('adds the class feats, the player-only feats and War Veteran in TSL', () => {
    const creature = newCreature();
    expect(CharGenManager.applyGrantedFeats(creature, guardian)).toEqual([1, 3, 206]);
    expect(creature.ids).toEqual([1, 3, 206]);
  });

  it('adds nothing twice', () => {
    const creature = newCreature();
    CharGenManager.applyGrantedFeats(creature, guardian);
    expect(CharGenManager.applyGrantedFeats(creature, guardian)).toEqual([]);
  });

  it('does not add War Veteran in K1', () => {
    GameState.GameKey = GameEngineType.KOTOR;
    expect(CharGenManager.applyGrantedFeats(newCreature(), guardian)).not.toContain(206);
  });
});
