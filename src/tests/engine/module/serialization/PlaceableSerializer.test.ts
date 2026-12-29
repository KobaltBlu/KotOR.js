/**
 * Placeable inventory hydration remains pending until the facade realizes Items.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { ModulePlaceableAnimState } from '@core/enums/module/ModulePlaceableAnimState';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { placeableSerializer } from '@engine/module/serialization/PlaceableSerializer';

describe('PlaceableSerializer', () => {
  it('keeps a saved pose, and shows a saved open one open', () => {
    const poses = (fields: Record<string, number>) => {
      const gff = new GFFObject();
      for(const [name, value] of Object.entries(fields)){
        gff.RootNode.addField(new GFFField(name === 'Animation' ? GFFDataType.INT : GFFDataType.BYTE, name)).setValue(value);
      }
      const target: any = {
        isOpen: () => false, setOpenState: jest.fn(), position: { set: jest.fn() }, rotation: { z: 0 }, scriptResRefs: {}, effects: [],
        animState: 10000, setAnimationState: jest.fn((state: number) => { target.animState = state; }),
      };
      placeableSerializer.deserialize(target, gff);
      return target.animState;
    };
    const { DEFAULT, OPEN, CLOSE } = ModulePlaceableAnimState;
    expect(poses({ Animation: DEFAULT })).toBe(DEFAULT);
    expect(poses({ Animation: CLOSE, Open: 1 })).toBe(OPEN);
    expect(poses({ AnimationState: 0 })).toBe(CLOSE);
  });

  it('captures ItemList as pending inventory entries', () => {
    const gff = new GFFObject();
    const list = gff.RootNode.addField(new GFFField(GFFDataType.LIST, 'ItemList'));
    const item = new GFFStruct(0);
    item.addField(new GFFField(GFFDataType.DWORD, 'ObjectId')).setValue(0x7007);
    list.addChildStruct(item);

    const target: any = {
      initialized: false,
      animState: 1,
      isOpen: () => true,
      setAnimationState: jest.fn(),
      setOpenState: jest.fn(),
      position: { x: 0, y: 0, z: 0, set: jest.fn() },
      rotation: { z: 0 },
      scriptResRefs: {},
      effects: [],
    };
    placeableSerializer.deserialize(target, gff);

    expect(target._pendingInventoryEntries).toHaveLength(1);
    expect(target._pendingInventoryEntries[0].objectId).toBe(0x7007);
    expect(target._pendingInventoryEntries[0].struct).toBe(item);
    expect(target.inventory).toBeUndefined();
  });
});
