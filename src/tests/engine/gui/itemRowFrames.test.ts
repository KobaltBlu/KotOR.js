/**
 * Every row of an item list frames its name at the row's own height, picked or
 * not. The layout's sample row has another height, which the first row must not take.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GUIControlType } from '@core/enums/gui/GUIControlType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GUIGroup } from '@engine/gui/GUINode';
import { GUIListBox } from '@engine/gui';
import { createGuiControlStruct } from '@engine/gui/guiControlSchema';
import { GUIControlFactory } from '@engine/gui/GUIControlFactory';
import { GUIInventoryItem } from '@engine/gui/proto-item/GUIInventoryItem';
import { TextureLoader } from '@engine/loaders';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;

beforeEach(() => {
  for(const method of ['error', 'log', 'warn'] as const) jest.spyOn(console, method).mockImplementation(() => {});
  jest.spyOn(TextureLoader, 'enQueue').mockImplementation(((): undefined => undefined) as any);
  jest.spyOn(TextureLoader, 'LoadQueue').mockImplementation((async (): Promise<undefined> => undefined) as any);
  G.TLKManager = { TLKStrings: {}, GetStringById: () => ({ Value: '' }) };
  G.MenuManager = { pulseOpacity: 1 };
});

const [K1, TSL] = [GameEngineType.KOTOR, GameEngineType.TSL];
/** Screen, game, height of the layout's sample row, height of an item row. */
const LISTS: [string, GameEngineType, number, number][] = [
  ['inventory', K1, 50, 56], ['store', K1, 50, 56], ['container', K1, 39, 56], ['equip', K1, 52, 56], ['upgradeitems', K1, 50, 56],
  ['inventory_p', TSL, 50, 36], ['store_p', TSL, 50, 36], ['container_p', TSL, 39, 36], ['equip_p', TSL, 62, 36], ['upgradeitems_p', TSL, 50, 36],
];

describe('item rows', () => {
  it.each(LISTS)('of %s (%s) are framed alike, the picked first one too', (resref, game, sample, height) => {
    G.GameKey = game;
    const menu: any = { gui_resref: resref, scale: 1, width: 640, height: 480, factory: GUIControlFactory, gameStringParse: (text: string) => text };
    menu.tGuiPanel = { control: createGuiControlStruct({ width: 640, height: 480 }), widget: new GUIGroup(), extent: { left: 0, top: 0, width: 640, height: 480 } };
    const struct = createGuiControlStruct({ type: GUIControlType.Listbox, width: 318, height: 329 });
    struct.fields = struct.fields.filter((field: any) => field.label !== 'PROTOITEM');
    struct.addField(new GFFField(GFFDataType.STRUCT, 'PROTOITEM')).addChildStruct(createGuiControlStruct({ type: GUIControlType.Button, width: 270, height: sample }));
    const list = new GUIListBox(menu, struct, menu.tGuiPanel, false);
    list.setProtoBuilder(GUIInventoryItem as any);
    const item = (name: string) => ({ getName: () => name, getStackSize: () => 1, getIcon: () => '' });
    list.setItems([item('Survey Gear'), item('Vibroblade'), item('Medpac')], { selectIndex: 0 } as any);

    const rows = list.children as unknown as GUIInventoryItem[];
    expect(rows.map((row) => !!row.selected)).toEqual([true, false, false]);
    const heights = rows.map(({ buttonLabel }) => {
      const quads = (buttonLabel as any).chrome.quads;
      return Math.max(...quads.map((q: any) => q.maxY)) - Math.min(...quads.map((q: any) => q.minY));
    });
    expect(heights).toEqual([height, height, height]);
  });

  it.each([['inventory_p', false], ['upgrade_p', true]])('in %s: an upgrade that did not fit the last item is greyed: %s', (resref, greyed) => {
    G.GameKey = TSL;
    const menu: any = { gui_resref: resref, scale: 1, width: 640, height: 480, factory: GUIControlFactory, gameStringParse: (text: string) => text };
    menu.tGuiPanel = { control: createGuiControlStruct({ width: 640, height: 480 }), widget: new GUIGroup(), extent: { left: 0, top: 0, width: 640, height: 480 } };
    const list = new GUIListBox(menu, createGuiControlStruct({ type: GUIControlType.Listbox, width: 318, height: 329 }), menu.tGuiPanel, false);
    list.setProtoBuilder(GUIInventoryItem as any);
    const item = (locked: boolean) => ({ __upgradeLocked: locked, getName: () => 'Crystal', getStackSize: () => 1, getIcon: () => '' });
    list.setItems([item(false), item(true)], { selectIndex: 0 } as any);
    const [plain, locked] = (list.children as any[]).map((row) => row.defaultColor.toArray());
    expect(locked).not.toEqual(greyed ? plain : [0.4, 0.4, 0.3]);
    if(!greyed) expect(locked).toEqual(plain);
  });
});
