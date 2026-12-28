/**
 * Pointing at any Enhanced Graphics row describes it, checkbox rows included,
 * and so does coming back to the row that is still selected.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GUIControlType } from '@core/enums/gui/GUIControlType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GUIEnhancedGraphicsRow } from '@engine/games/kotor/gui/GUIEnhancedGraphicsRow';
import { MenuEnhancedGraphics } from '@engine/games/kotor/menu/MenuEnhancedGraphics';
import { GameMenu, GUIListBox } from '@engine/gui';
import { createGuiControlStruct } from '@engine/gui/guiControlSchema';
import { GUIControlFactory } from '@engine/gui/GUIControlFactory';
import { GUIGroup } from '@engine/gui/GUINode';
import { TextureLoader } from '@engine/loaders';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;

beforeEach(() => {
  for(const method of ['error', 'log', 'warn'] as const) jest.spyOn(console, method).mockImplementation(() => {});
  jest.spyOn(TextureLoader, 'enQueue').mockImplementation(((): undefined => undefined) as any);
  jest.spyOn(TextureLoader, 'LoadQueue').mockImplementation((async (): Promise<undefined> => undefined) as any);
  G.GameKey = GameEngineType.KOTOR;
  G.TLKManager = { TLKStrings: {}, GetStringById: () => ({ Value: '' }) };
  G.MenuManager = { pulseOpacity: 1 };
  G.guiAudioEmitter = { playSoundFireAndForget: () => {} };
});

function openList(){
  const menu: any = Object.create(GameMenu.prototype);
  Object.assign(menu, { activeControls: [], scale: 1, width: 640, height: 480, factory: GUIControlFactory, gameStringParse: (text: string) => text });
  menu.tGuiPanel = { control: createGuiControlStruct({ width: 640, height: 480 }), widget: new GUIGroup(), extent: { left: 0, top: 0, width: 640, height: 480 } };
  const struct = createGuiControlStruct({ type: GUIControlType.Listbox, width: 270, height: 290 });
  struct.fields = struct.fields.filter((field: any) => field.label !== 'PROTOITEM');
  struct.addField(new GFFField(GFFDataType.STRUCT, 'PROTOITEM')).addChildStruct(createGuiControlStruct({ type: GUIControlType.CheckBox, width: 250, height: 36 }));
  const list = new GUIListBox(menu, struct, menu.tGuiPanel, false);
  list.GUIProtoItemClass = GUIEnhancedGraphicsRow as any;
  const described: string[] = [];
  const node = (label: string, extra = {}) => ({ label, values: ['Off', 'On'], selector: false, value: 0, onSet(){}, onHover: () => { described.push(label); }, ...extra });
  list.setItems([
    node('checkbox'),
    node('selector', { selector: true, values: ['Low', 'Medium', 'High'] }),
    node('slider', { slider: true, values: ['0%', '50%', '100%'], disabled: true }),
  ]);
  return { menu: menu as GameMenu, list, rows: list.children, described };
}

describe('an Enhanced Graphics row', () => {
  it('describes itself when pointed at, whatever its control and even when greyed out', () => {
    const { menu, rows, described } = openList();
    for(const row of rows) menu.setWidgetHoverActive(row, true);
    expect(described).toEqual(['checkbox', 'selector', 'slider']);
  });

  it('describes itself again when the pointer comes back, though it stayed selected', () => {
    const { menu, list, rows, described } = openList();
    list.setSelectedControl(0);
    menu.setWidgetHoverActive(rows[0], true);
    list.clearHoverTree();
    menu.setWidgetHoverActive(rows[0], true);
    expect(described).toEqual(['checkbox', 'checkbox']);
  });
});

it('the menu describes the row the pad or the keys select, and the one it returns to', async () => {
  const { list, described } = openList();
  jest.spyOn(GameMenu.prototype, 'menuControlInitializer').mockImplementation(async () => undefined as any);
  const menu: any = Object.create(MenuEnhancedGraphics.prototype);
  const button = () => ({ addEventListener(){} });
  Object.assign(menu, { LB_OPTIONS: list, BTN_CANCEL: button(), BTN_BACK: button(), BTN_DEFAULT: button() });
  await menu.menuControlInitializer();
  list.setSelectedControl(1, true);
  expect(described).toEqual(['selector']);
  list.processEventListener('hover');
  expect(described).toEqual(['selector', 'selector']);
});
