/**
 * Which model an item lying in the world, or in a hand, uses.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { MDLLoader } from '@engine/loaders';
import { Item } from '@engine/module/Item';

let files: string[] = [];
const item = (itemClass: string, defaultModel: string, modelVariation: number) =>
  Object.assign(Object.create(Item.prototype), { baseItem: { itemClass, defaultModel }, modelVariation }) as Item;

describe('item models', () => {
  beforeEach(() => {
    jest.spyOn(MDLLoader.loader, 'load').mockImplementation(async (name: string) => {
      if(!files.includes(name)) throw new Error(name);
      return name as any;
    });
  });

  it('uses the item\'s own model, even when its kind has a different default', async () => {
    files = ['w_warblade_001', 'w_shortswrd_001'];
    expect(await item('w_warblade', 'w_Shortswrd_001', 1).loadModelData()).toBe('w_warblade_001');
  });

  it('falls back to the default as written, whatever the variation', async () => {
    files = ['it_bag_001'];
    expect(await item('w_SbrCrstl', 'it_bag_001', 4).loadModelData()).toBe('it_bag_001');
  });
});
