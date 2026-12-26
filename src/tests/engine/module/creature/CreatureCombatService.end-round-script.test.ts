/**
 * TSL's end-of-round script outside of rounds.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameKey: 'TSL' } }));
jest.mock('@engine/render/odyssey', () => ({ OdysseyFace3: class {}, OdysseyModel3D: class {}, OdysseyObject3D: class {} }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/nwscript/NWScriptInstance', () => ({ NWScriptInstance: class {} }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));

import { CreatureCombatService } from '@engine/module/creature/CreatureCombatService';
import { GameState } from '@engine/runtime/GameState';

function fighter(combatState = true): any {
  return { combatData: { combatState }, isDead: () => false, endRoundScriptTimer: 3000, runEndRoundScript: jest.fn() };
}
function run(host: any, seconds: number){
  const service = new CreatureCombatService(host, {} as any);
  for(let t = 0; t < seconds * 10; t++) service.updateEndRoundScript(0.1);
}

describe('end-of-round script timer', () => {
  beforeEach(() => { (GameState as any).GameKey = 'TSL'; });

  it('runs every 3 seconds of combat', () => {
    const host = fighter();
    run(host, 10);
    expect(host.runEndRoundScript).toHaveBeenCalledTimes(3);
  });

  it('stands still out of combat', () => {
    const host = fighter(false);
    run(host, 10);
    expect(host.runEndRoundScript).not.toHaveBeenCalled();
    expect(host.endRoundScriptTimer).toBe(3000);
  });

  it('does not exist in K1', () => {
    (GameState as any).GameKey = 'KOTOR';
    const host = fighter();
    run(host, 10);
    expect(host.runEndRoundScript).not.toHaveBeenCalled();
  });
});
