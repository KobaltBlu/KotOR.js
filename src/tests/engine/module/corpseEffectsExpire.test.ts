/**
 * A creature waiting to be destroyed (a corpse) still runs its effect list,
 * so timed effects kept through death, such as beams, run out instead of
 * staying on the body. Nothing else runs for it.
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { module: {}, PartyManager: { party: [] as any[] }, GameObjectManager: {}, Mode: 0 } }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/runtime/ModuleLoadCoordinator', () => ({ ModuleLoadCoordinator: {} }));
jest.mock('@core/filesystem/ConfigClient', () => ({ ConfigClient: { get: jest.fn(() => false) } }));

import { GameObject } from '@engine/module/game-object/GameObject';

function fakeObject(state: { willDestroy?: boolean, destroyed?: boolean }){
  const self: any = {
    willDestroy: !!state.willDestroy,
    destroyed: !!state.destroyed,
    deferEventUpdate: false,
    actionQueue: { length: 1, clear: jest.fn() },
    scriptService: { updateHeartbeat: jest.fn() },
    effects: [] as any[],
    endingVisuals: [] as any[],
    updateEffects: (GameObject.prototype as any).updateEffects,
  };
  const beam: any = {
    update: jest.fn(() => { self.effects.splice(self.effects.indexOf(beam), 1); }),
  };
  const other: any = { update: jest.fn() };
  self.effects.push(beam, other);
  return { self, beam, other };
}

describe('GameObject.aiUpdate on a corpse', () => {
  it('ticks effects while waiting to be destroyed, but runs no heartbeat', () => {
    const { self, beam, other } = fakeObject({ willDestroy: true });
    GameObject.prototype.aiUpdate.call(self, 0.5);
    expect(beam.update).toHaveBeenCalledWith(0.5);
    // The beam removing itself must not skip the next effect.
    expect(other.update).toHaveBeenCalledWith(0.5);
    expect(self.scriptService.updateHeartbeat).not.toHaveBeenCalled();
    expect(self.actionQueue.clear).toHaveBeenCalled();
  });

  it('leaves a destroyed object alone', () => {
    const { self, beam } = fakeObject({ willDestroy: true, destroyed: true });
    GameObject.prototype.aiUpdate.call(self, 0.5);
    expect(beam.update).not.toHaveBeenCalled();
  });
});
