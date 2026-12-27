/**
 * Items lying in an area: laid out by the module itself, or kept in a save.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { ResourceLoader } from '@engine/loaders';
import { Item } from '@engine/module/Item';
import { AreaObjectSceneLoader } from '@engine/module/area/AreaObjectSceneLoader';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
const kept = { TwoDAManager: state.TwoDAManager, SWRuleSet: state.SWRuleSet };

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  state.TwoDAManager = { datatables: new Map() };
  state.SWRuleSet = { itemPropsDef: [], costTables: [], weaponSounds: [] };
  jest.spyOn(Item.prototype, 'loadModel').mockResolvedValue(undefined as any);
});
afterEach(() => { Object.assign(state, kept); jest.restoreAllMocks(); });

/** A crystal's own file. */
function crystalFile(): Uint8Array {
  const uti = new GFFObject();
  uti.RootNode.addField(new GFFField(GFFDataType.RESREF, 'TemplateResRef')).setValue('g_w_sbrcrstl11');
  uti.RootNode.addField(new GFFField(GFFDataType.INT, 'BaseItem')).setValue(11);
  uti.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag')).setValue('g_w_sbrcrstl11');
  uti.RootNode.addField(new GFFField(GFFDataType.WORD, 'StackSize')).setValue(1);
  uti.RootNode.addField(new GFFField(GFFDataType.BYTE, 'ModelVariation')).setValue(2);
  return uti.getExportBuffer();
}

/** The entry a module's own list holds for it. */
function laidOut(): GFFStruct {
  const struct = new GFFStruct(0);
  struct.addField(new GFFField(GFFDataType.FLOAT, 'XPosition')).setValue(114.125);
  struct.addField(new GFFField(GFFDataType.FLOAT, 'YPosition')).setValue(191.625);
  struct.addField(new GFFField(GFFDataType.FLOAT, 'ZPosition')).setValue(8.5);
  struct.addField(new GFFField(GFFDataType.FLOAT, 'XOrientation')).setValue(0);
  struct.addField(new GFFField(GFFDataType.FLOAT, 'YOrientation')).setValue(1);
  struct.addField(new GFFField(GFFDataType.RESREF, 'TemplateResRef')).setValue('g_w_sbrcrstl11');
  return struct;
}

async function load(struct: GFFStruct): Promise<Item[]> {
  const area: any = {
    items: [new Item(GFFObject.FromStruct(struct), true)],
    detachObject(item: Item){ this.items.splice(this.items.indexOf(item), 1); },
  };
  await AreaObjectSceneLoader.loadItems(area, { getSceneGroups: () => ({ placeables: {} }) } as any);
  return area.items;
}

describe('an item a module lays out', () => {
  it('is the item its template describes, where the module puts it', async () => {
    const read = jest.spyOn(ResourceLoader, 'loadCachedResource').mockReturnValue(crystalFile() as any);
    const [item] = await load(laidOut());
    expect(read.mock.calls[0][1]).toBe('g_w_sbrcrstl11');
    expect(item.getTag()).toBe('g_w_sbrcrstl11');
    expect(item.getBaseItemId()).toBe(11);
    expect(item.getStackSize()).toBe(1);
    expect(item.modelVariation).toBe(2);
    expect(item.position.toArray()).toEqual([114.125, 191.625, 8.5]);
  });

  it('is left out when its template is missing', async () => {
    jest.spyOn(ResourceLoader, 'loadCachedResource').mockReturnValue(undefined as any);
    expect(await load(laidOut())).toEqual([]);
  });
});
