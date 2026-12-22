/**
 * Loading a save replaces the party inventory with the save's items. Loading
 * over a running game (or the same save twice) must not keep, and so double,
 * what the party already carried.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@core/filesystem/GameFileSystem', () => {
  const actual = jest.requireActual('@core/filesystem/GameFileSystem') as any;
  return {
    ...actual,
    GameFileSystem: {
      exists: jest.fn(async () => true),
      readFile: jest.fn(async () => new Uint8Array()),
    },
  };
});

import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { GameState } from '@engine/runtime/GameState';
import { SaveGame } from '@engine/save/SaveGame';
import { InventoryManager } from '@engine/managers/InventoryManager';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFField } from '@core/resource/GFFField';
import { GFFStruct } from '@core/resource/GFFStruct';
import { GFFDataType } from '@core/enums/resource/GFFDataType';

function inventoryBuffer(count: number): Uint8Array {
  const gff = new GFFObject();
  gff.FileType = 'INV ';
  const list = gff.RootNode.addField(new GFFField(GFFDataType.LIST, 'ItemList'));
  for(let i = 0; i < count; i++){
    const item = new GFFStruct(0);
    item.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag')).setValue('part_' + i);
    list.addChildStruct(item);
  }
  return gff.getExportBuffer();
}

let G: any;
beforeEach(() => {
  G = GameState as any;
  InventoryManager.inventory.length = 0;
  G.InventoryManager = {
    inventory: InventoryManager.inventory,
    clearInventory: InventoryManager.clearInventory,
    addItem: jest.fn((gff: GFFObject) => {
      InventoryManager.inventory.push({ tag: gff.RootNode.getFieldByLabel('Tag')?.getValue() } as any);
    }),
  };
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  (GameFileSystem.readFile as jest.Mock).mockImplementation(async () => inventoryBuffer(2));
});
afterEach(() => { jest.restoreAllMocks(); });

describe('SaveGame.loadInventory', () => {
  it('replaces what the party carried before the load', async () => {
    InventoryManager.inventory.push({ tag: 'from_before' } as any);
    await new SaveGame().loadInventory();
    expect(InventoryManager.inventory.map((i: any) => i.tag)).toEqual(['part_0', 'part_1']);
  });

  it('gives the same inventory when the save is loaded twice', async () => {
    await new SaveGame().loadInventory();
    await new SaveGame().loadInventory();
    expect(InventoryManager.inventory).toHaveLength(2);
  });
});

describe('InventoryManager.clearInventory', () => {
  it('empties the inventory in place', () => {
    const ref = InventoryManager.inventory;
    ref.push({} as any);
    InventoryManager.clearInventory();
    expect(InventoryManager.inventory).toBe(ref);
    expect(ref).toHaveLength(0);
  });
});
