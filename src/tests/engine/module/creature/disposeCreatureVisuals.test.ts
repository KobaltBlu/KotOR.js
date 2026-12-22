/**
 * Destroying a creature destroys what it carries. A destroyed item leaves the
 * slot it is in, so the slot must be empty first: unequipping armor that way
 * reloaded the dying creature's body model (TSL 151HAR briefing-room holograms
 * tried to load a missing body and threw). Every inventory item is destroyed,
 * not every other one.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/render/sceneNode', () => ({ isSceneNode: () => false }));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: class {} }));
jest.mock('@engine/rules/SWBodyBag', () => ({ SWBodyBag: class {} }));
jest.mock('@engine/module/Placeable', () => ({ Placeable: class {} }));
jest.mock('@engine/module/game-object/GameObject', () => ({ GameObject: class {} }));
jest.mock('@engine/module/guards/isEncounter', () => ({ isEncounter: () => false }));
jest.mock('@engine/module/guards/isPlaceable', () => ({ isPlaceable: () => false }));
jest.mock('@engine/runtime/GameState', () => ({
  GameState: { FactionManager: { RemoveCreatureFromFaction: () => {} } },
}));
jest.mock('@engine/runtime/context', () => ({ getDefaultRuntimeContext: () => ({}) }));

import { CreatureDeathCorpseService } from '@engine/module/creature/CreatureDeathCorpseService';

const SLOTS = [
  'HEAD', 'ARMOR', 'ARMS', 'RIGHTHAND', 'RIGHTHAND2', 'LEFTHAND', 'LEFTHAND2', 'LEFTARMBAND',
  'RIGHTARMBAND', 'IMPLANT', 'BELT', 'CLAW1', 'CLAW2', 'CLAW3', 'HIDE',
];

/** An item whose destroy behaves like Item.removeFromPossessor. */
function makeItem(host: any, name: string, destroyed: string[]){
  const item: any = { name };
  item.destroy = () => {
    destroyed.push(name);
    const index = host.inventory.indexOf(item);
    if(index >= 0) host.inventory.splice(index, 1);
    for(const slot of Object.keys(host.equipment)){
      if(host.equipment[slot] === item) host.unequipSlot(slot);
    }
  };
  return item;
}

function makeHost(){
  const host: any = { equipment: {}, inventory: [], head: undefined };
  for(const slot of SLOTS) host.equipment[slot] = undefined;
  host.unequipSlot = jest.fn((slot: string) => {
    host.equipment[slot] = undefined;
    host.loadModel();
  });
  host.loadModel = jest.fn();
  return host;
}

describe('disposeCreatureVisuals', () => {
  it('empties each slot before destroying its item, so no body reload', () => {
    const destroyed: string[] = [];
    const host = makeHost();
    host.equipment.ARMOR = makeItem(host, 'armor', destroyed);
    host.equipment.RIGHTHAND = makeItem(host, 'blaster', destroyed);
    host.equipment.HIDE = makeItem(host, 'hide', destroyed);

    new CreatureDeathCorpseService(host).disposeCreatureVisuals();

    expect(destroyed.sort()).toEqual(['armor', 'blaster', 'hide']);
    expect(host.unequipSlot).not.toHaveBeenCalled();
    expect(host.loadModel).not.toHaveBeenCalled();
    for(const slot of SLOTS) expect(host.equipment[slot]).toBeUndefined();
  });

  it('destroys every inventory item', () => {
    const destroyed: string[] = [];
    const host = makeHost();
    for(const name of ['a', 'b', 'c', 'd', 'e']) host.inventory.push(makeItem(host, name, destroyed));

    new CreatureDeathCorpseService(host).disposeCreatureVisuals();

    expect(destroyed).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(host.inventory).toEqual([]);
  });
});
