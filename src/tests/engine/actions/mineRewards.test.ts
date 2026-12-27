/**
 * Disarming a mine on a door or placeable takes the mine away, and in TSL
 * dealing with a mine earns the party experience.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const GiveXP = jest.fn();
jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameKey: 'TSL',
    PartyManager: { Player: { getTotalClassLevel: () => 10 }, GiveXP: (n: number) => GiveXP(n) },
  },
}));
for(const kind of ['Creature', 'Door', 'Placeable', 'Trigger']){
  jest.doMock(`@engine/module/guards/is${kind}`, () => ({ [`is${kind}`]: (o: any) => o?.kind === kind }));
}

import type * as MinedObject from '@engine/actions/minedObject';
import type * as MineSkill from '@engine/actions/mineSkill';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';

const { disarmMinedObject } = require('@engine/actions/minedObject') as typeof MinedObject;
const { awardMineExperience } = require('@engine/actions/mineSkill') as typeof MineSkill;

const member = (party = true) => ({ isPartyMember: () => party }) as any;

beforeEach(() => {
  GiveXP.mockReset();
  (GameState as any).GameKey = GameEngineType.TSL;
});

describe('a disarmed door or placeable', () => {
  it.each(['Door', 'Placeable'])('has no mine left (%s)', (kind) => {
    const run = jest.fn();
    const shown = { kind: 'Trigger', setFadeOutTime: jest.fn(), setDelayUntilDestroy: jest.fn(), setWillDestroy: jest.fn() };
    const object: any = { kind, trapFlag: true, linkedToObject: shown, getScriptInstance: () => ({ run }) };
    disarmMinedObject(object);
    expect(object.trapFlag).toBe(false);
    expect(object.linkedToObject).toBeUndefined();
    expect(shown.setWillDestroy).toHaveBeenCalledWith(true);
    expect(run).toHaveBeenCalledTimes(1);

    disarmMinedObject(object); // already safe: the script does not run again
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('experience for a mine', () => {
  it('is ten times the player level, fifteen for a mine 20 or more above it', () => {
    awardMineExperience(member(), 29);
    awardMineExperience(member(), 30);
    expect(GiveXP.mock.calls).toEqual([[100], [150]]);
  });

  it('is for the party only', () => {
    awardMineExperience(member(false), 30);
    expect(GiveXP).not.toHaveBeenCalled();
  });

  it('is not given in K1', () => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    awardMineExperience(member(), 30);
    expect(GiveXP).not.toHaveBeenCalled();
  });
});
