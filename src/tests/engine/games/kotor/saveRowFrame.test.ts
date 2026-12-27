/**
 * KotOR frames its saves in blue and the picked one in yellow, though the
 * layout names white for both.
 * @jest-environment node
 */
import { beforeEach, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GUIControlType } from '@core/enums/gui/GUIControlType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GUISaveGameItem } from '@engine/games/kotor/gui/GUISaveGameItem';
import { GUIListBox } from '@engine/gui';
import { GUIControlFactory } from '@engine/gui/GUIControlFactory';
import { createGuiControlStruct } from '@engine/gui/guiControlSchema';
import { GUIGroup } from '@engine/gui/GUINode';
import { TextureLoader } from '@engine/loaders';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
const WHITE = { x: 1, y: 1, z: 1 };

beforeEach(() => {
  jest.spyOn(TextureLoader, 'enQueue').mockImplementation(((): undefined => undefined) as any);
  jest.spyOn(TextureLoader, 'LoadQueue').mockImplementation((async (): Promise<undefined> => undefined) as any);
  G.GameKey = GameEngineType.KOTOR;
  G.TLKManager = { TLKStrings: {}, GetStringById: () => ({ Value: '' }) };
  G.MenuManager = { pulseOpacity: 1 };
});

it('draws every save in a blue frame and the picked one in yellow', () => {
  const menu: any = { gui_resref: 'saveload', scale: 1, width: 640, height: 480, factory: GUIControlFactory, gameStringParse: (text: string) => text };
  menu.tGuiPanel = { control: createGuiControlStruct({ width: 640, height: 480 }), widget: new GUIGroup(), extent: { left: 0, top: 0, width: 640, height: 480 } };
  const struct = createGuiControlStruct({ type: GUIControlType.Listbox, width: 260, height: 320 });
  struct.fields = struct.fields.filter((field: any) => field.label !== 'PROTOITEM');
  struct.addField(new GFFField(GFFDataType.STRUCT, 'PROTOITEM')).addChildStruct(
    createGuiControlStruct({ type: GUIControlType.Button, width: 240, height: 50, borderColor: WHITE, highlightColor: WHITE }));
  const list = new GUIListBox(menu, struct, menu.tGuiPanel, false);
  list.setProtoBuilder(GUISaveGameItem as any);
  list.setItems([{ getFullName: () => 'Quick Save' }, { getFullName: () => 'Game 1' }], { selectIndex: 0 } as any);

  expect(list.children).toHaveLength(2);
  for(const row of list.children){
    const { diffuse, highlightDiffuse } = row.chrome.material.uniforms;
    [0, 0.66, 0.98].forEach((v, i) => expect(diffuse.value.toArray()[i]).toBeCloseTo(v, 2));
    [1, 1, 0].forEach((v, i) => expect(highlightDiffuse.value.toArray()[i]).toBeCloseTo(v, 2));
  }
});
