/**
 * A mine planted on open ground is a new game object in both games: it gets
 * its own object id before it joins the area, so recover / disarm / examine
 * actions aimed at it can resolve it.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: { Load: (): undefined => undefined } }));
jest.mock('@engine/module/game-object/trapGroundGeometry', () => ({
  applyTrapGroundGeometry: (): void => undefined,
  trapKitResRefFromRow: (): string => 'g_i_trapkit001',
}));

import { GameObjectTrapService } from '@engine/module/game-object/GameObjectTrapService';
import { createTestRuntimeContext } from '@engine/runtime/context/createTestRuntimeContext';

function makeTrigger(): any {
  return {
    scripts: [],
    position: { set(x: number, y: number, z: number) { Object.assign(this, { x, y, z }); } },
    load: jest.fn(),
  };
}

describe('plantGroundTrap', () => {
  it('registers the planted mine as a game object before adding it to the area', () => {
    const order: string[] = [];
    let nextId = 500;
    const trigger = makeTrigger();
    const runtime = createTestRuntimeContext({
      getTrapRow: () => ({ name: 1, detectdcmod: 0, disarmdcmod: 0, trapscript: '****' }),
      createTrigger: () => trigger,
      register: (obj: any) => { order.push('register'); if (obj.id == null) obj.id = nextId++; },
    });
    const area: any = { attachObject: () => order.push('attach') };
    const owner: any = { getSkillLevel: () => 6, factionId: 0, isPartyMember: () => true };

    const planted = GameObjectTrapService.plantGroundTrap(area, 3, { x: 1, y: 2, z: 0 }, owner, runtime);

    expect(planted).toBe(trigger);
    expect(planted.id).toBe(500);
    expect(order).toEqual(['register', 'attach']);
  });
});
