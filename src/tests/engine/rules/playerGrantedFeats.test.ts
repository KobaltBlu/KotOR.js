/**
 * TSL feats only the player character starts with, read from feat.2da rows.
 */
import { describe, expect, it } from '@jest/globals';
import '@engine/runtime/GameState';
import { TalentFeat } from '@engine/talents/TalentFeat';
import { CreatureClass } from '@engine/combat/CreatureClass';

const guardian: CreatureClass = Object.create(CreatureClass.prototype);
guardian.featstable = 'JGD';

const feat = (list: string, playerGranted: string): TalentFeat =>
  TalentFeat.From2DA({ __index: 5, jgd_list: list, jgd_granted: '-1', jgd_pc_granted: playerGranted });

describe('TalentFeat.isPlayerGranted', () => {
  it('is true for a marked feat on the class list', () => {
    expect(feat('1', '1').isPlayerGranted(guardian)).toBe(true);
    expect(feat('1', '-1').isPlayerGranted(guardian)).toBe(false);
  });

  it('is false for a marked feat the class cannot have', () => {
    expect(feat('4', '1').isPlayerGranted(guardian)).toBe(false);
  });
});
