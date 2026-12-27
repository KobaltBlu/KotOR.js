/**
 * A weapon put on, off and on again while its model still loads is held once.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { ModuleCreatureArmorSlot as Slot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { CreatureEquipmentService } from '@engine/module/creature/CreatureEquipmentService';
import { GpuOdysseyModel } from '@engine/render/gpu/GpuOdysseyModel';
import { createTestRuntimeContext } from '@engine/runtime/context';
import { GameState } from '@engine/runtime/GameState';

let loading: (() => void)[];
let held: Set<unknown>;
let service: any;

const makeModel = (): any => Object.assign(Object.create(GpuOdysseyModel.prototype), {
  scale: { setScalar: () => {} }, setLightPriority: () => {},
});

const makeWeapon = (): any => {
  const item: any = {
    onUnEquip: () => {},
    onEquip: () => item,
    loadModel: () => new Promise<unknown>((done) => loading.push(() => done(item.model = makeModel()))),
  };
  return item;
};

/** Finish the loads under way, in the order given. */
const finish = async (order: (loads: (() => void)[]) => (() => void)[]) => {
  for(const done of order(loading.splice(0))){
    done();
    await new Promise((resolve) => setImmediate(resolve));
  }
};

beforeEach(() => {
  loading = [];
  held = new Set();
  Object.assign(GameState as any, { module: undefined, PartyManager: { party: [] }, TwoDAManager: { datatables: new Map() } });
  const host: any = {
    equipment: {},
    unequipSlot: (slot: number, reload: boolean) => service.unequipSlot(slot, reload),
    model: { attachToHook: (_hook: string, model: unknown) => held.add(model), detachFromHook: (model: unknown) => held.delete(model) },
  };
  service = new CreatureEquipmentService(host, createTestRuntimeContext());
});

describe('a weapon whose model is still loading', () => {
  it.each([
    ['first to last', (loads: (() => void)[]) => loads],
    ['last to first', (loads: (() => void)[]) => loads.reverse()],
  ])('is in the hand once when the loads finish %s', async (_name, order) => {
    const [sword, axe] = [makeWeapon(), makeWeapon()];
    for(const item of [sword, axe, sword]) void service.equipItem(Slot.RIGHTHAND, item);
    await finish(order);
    expect([...held]).toEqual([sword.model]);
    service.unequipSlot(Slot.RIGHTHAND);
    expect(held.size).toBe(0);
  });

  it('goes to the hand it ends up in', async () => {
    const sword = makeWeapon();
    void service.equipItem(Slot.RIGHTHAND, sword);
    service.unequipSlot(Slot.RIGHTHAND);
    void service.equipItem(Slot.LEFTHAND, sword);
    await finish((loads) => loads);
    expect([...held]).toEqual([sword.model]);
  });
});
