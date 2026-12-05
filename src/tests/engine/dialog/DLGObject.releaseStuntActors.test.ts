/**
 * A dialog's scripts can destroy one of its stunt participants (TSL 152HAR
 * medbay camera recording, sion_cut). Releasing the stunt actors at the end
 * of the dialog skips a destroyed one instead of reaching into it, and still
 * releases the others.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { group: { stunt: { children: [] as any[], remove(){ this.children.shift(); } } } },
}));

import { DLGObject } from '@engine/dialog/DLGObject';

function makeActor(destroyed = false){
  return {
    destroyed,
    actionQueue: destroyed ? undefined : { clear: jest.fn() },
    clearAllActions: jest.fn(function(this: any){ this.actionQueue.clear(); }),
    setCutsceneMode: jest.fn(),
  };
}

describe('DLGObject.releaseStuntActors', () => {
  it('skips a destroyed participant and releases the rest', () => {
    const dlg = Object.create(DLGObject.prototype) as DLGObject;
    const gone = makeActor(true);
    const live = makeActor();
    (dlg as any).stuntActors = new Map<string, any>([
      ['inviso_sion', { participant: 'inviso_sion', gameObject: gone }],
      ['player', { participant: 'PLAYER', gameObject: live }],
      ['missing', { participant: 'missing' }],
    ]);

    expect(() => dlg.releaseStuntActors()).not.toThrow();

    expect(gone.clearAllActions).not.toHaveBeenCalled();
    expect(gone.setCutsceneMode).not.toHaveBeenCalled();
    expect(live.clearAllActions).toHaveBeenCalled();
    expect(live.setCutsceneMode).toHaveBeenCalledWith(false);
    expect((dlg as any).stuntActors.size).toBe(0);
  });
});
