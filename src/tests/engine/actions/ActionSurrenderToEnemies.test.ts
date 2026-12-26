/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { PartyManager: { getCurrentPlayer: jest.fn() } } }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));

import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionSurrenderToEnemies } from '@engine/actions/ActionSurrenderToEnemies';
import { GameState } from '@engine/runtime/GameState';

function surrender(owner: any){
  const action = new ActionSurrenderToEnemies();
  action.owner = owner;
  return action.update();
}
const creature = () => ({ plot: true, surrenderToEnemies: jest.fn(), setCommandable: jest.fn() });

describe('ActionSurrenderToEnemies', () => {
  it('works on plot creatures and leaves them able to take orders', () => {
    const boss = creature();
    expect(surrender(boss)).toBe(ActionStatus.COMPLETE);
    expect(boss.surrenderToEnemies).toHaveBeenCalled();
    expect(boss.setCommandable).not.toHaveBeenCalled();
  });

  it('is refused by the controlled character', () => {
    const leader = creature();
    (GameState.PartyManager.getCurrentPlayer as jest.Mock).mockReturnValue(leader);
    expect(surrender(leader)).toBe(ActionStatus.FAILED);
    expect(leader.surrenderToEnemies).not.toHaveBeenCalled();
  });
});
