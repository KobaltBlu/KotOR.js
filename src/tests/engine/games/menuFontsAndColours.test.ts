/**
 * Fonts, colours and button text the menus set for themselves: tutorials, the
 * credits, TSL's key rows, KotOR's shop notice and TSL's party model.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { InGameConfirm } from '@engine/games/kotor/menu/InGameConfirm';
import { MenuCredits } from '@engine/games/kotor/menu/MenuCredits';
import { GUIKeyMapItem } from '@engine/games/tsl/gui/GUIKeyMapItem';
import { MenuPartySelection } from '@engine/games/tsl/menu/MenuPartySelection';
import { MenuPartySelection as K1_MenuPartySelection } from '@engine/games/kotor/menu/MenuPartySelection';
import { GameMenu } from '@engine/gui';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
const bare = (type: any, fields: object): any => Object.assign(Object.create(type.prototype), fields);

beforeEach(() => {
  jest.restoreAllMocks();
  G.GameKey = GameEngineType.KOTOR;
  G.TLKManager = { GetStringById: (id: number) => ({ Value: `tlk ${id}` }) };
});

describe('message box', () => {
  function messageBox(){
    jest.spyOn(GameMenu.prototype, 'open').mockImplementation(() => {});
    jest.spyOn(GameMenu.prototype, 'close').mockImplementation(() => {});
    const list = {
      font: 'dialogfont16x16', extent: {}, children: [{ textSize: { y: 40 } }], shownIn: '',
      setRowFont(font: string){ const former = this.font; this.font = font; return former; },
      setItem(){ this.shownIn = this.font; }, resizeControl(){}, updateList(){},
    };
    return bare(InGameConfirm, {
      tutorialRow: -1, tutorialPage: 0, LB_MESSAGE: list,
      BTN_OK: { text: '', setText(text: string){ this.text = text; } }, resizeModal(){}, recalculatePosition(){},
    });
  }

  it('shows tutorials in their own font, and nothing else', () => {
    G.TwoDAManager = { datatables: new Map([['tutorial', { rows: [{ message0: '100', message1: '101' }] }]]) };
    const box = messageBox();
    box.showTutorialPage(0, 0);
    expect(box.LB_MESSAGE.shownIn).toBe('fnt_d16x16');
    box.showTutorialPage(0, 1);
    expect(box.LB_MESSAGE.shownIn).toBe('fnt_d16x16');
    box.fromString('Ordinary');
    expect(box.LB_MESSAGE.shownIn).toBe('dialogfont16x16');
  });

  it('can name its button, for that box only', () => {
    const box = messageBox();
    box.fromStringRef(41950, 1582);
    expect(box.BTN_OK.text).toBe('tlk 1582');
    box.fromStringRef(41950);
    expect(box.BTN_OK.text).toBe('tlk 1580');
  });
});

it('the credits fill the screen but for a margin, in their own font', () => {
  const list: any = { resizeControl(){}, recalculate(){}, setRowFont: jest.fn() };
  for(const side of ['Left', 'Top', 'Width', 'Height']) list['setExtent' + side] = (value: number) => { list[side] = value; };
  const menu = bare(MenuCredits, { LB_CREDITS: list, tGuiPanel: { extent: { width: 640, height: 480 } } });
  menu.layOutList();
  expect([list.Left, list.Top, list.Width, list.Height]).toEqual([40, 40, 560, 400]);
  expect(list.setRowFont).toHaveBeenCalledWith('fnt_credits');
});

it("TSL's key rows are orange once changed, dark teal before, and grey where fixed", () => {
  G.GameKey = GameEngineType.TSL;
  const button = () => ({
    setBorderColor(...c: number[]){ (this as any).border = c; }, setHighlightColor(...c: number[]){ (this as any).highlight = c; }, setTextColor(){},
  } as any);
  const row = bare(GUIKeyMapItem, { node: { remappable: true, editDirty: true }, buttonLabel: button(), buttonKey: button() });
  row.applyBindingColors();
  for(const part of [row.buttonLabel, row.buttonKey]) expect([part.border, part.highlight]).toEqual([[0.95, 0.66, 0.3], [0.95, 0.66, 0.3]]);
  row.node.editDirty = false;
  row.applyBindingColors();
  expect([row.buttonKey.border, row.buttonKey.highlight]).toEqual([[0.05, 0.35, 0.27], [0.7, 0.7, 0.6]]);
  row.node.remappable = false;
  row.applyBindingColors();
  expect([row.buttonLabel.border, row.buttonLabel.highlight]).toEqual([[0.35, 0.35, 0.35], [0.35, 0.35, 0.35]]);
});

it("TSL's party model goes when another button is pointed at and comes back with its portrait", () => {
  jest.spyOn(GameMenu.prototype, 'setWidgetHoverActive').mockImplementation(() => undefined as any);
  jest.spyOn(K1_MenuPartySelection.prototype, 'onHoverNpc').mockImplementation(() => {});
  const menu = bare(MenuPartySelection, { selectedNPC: 3, previewLoadToken: 5, previewLeft: false, clearPreview: jest.fn(), onEnterNPC: jest.fn() });
  menu.setWidgetHoverActive({ name: 'BTN_NPC3' }, true);
  menu.setWidgetHoverActive({ name: 'BTN_NPC3' }, false);
  menu.onHoverNpc(3);
  expect([menu.clearPreview.mock.calls.length, menu.onEnterNPC.mock.calls.length]).toEqual([0, 0]);
  menu.setWidgetHoverActive({ name: 'BTN_DONE' }, true);
  menu.setWidgetHoverActive({ name: 'BTN_DONE' }, true);
  // A model still loading is dropped as well.
  expect([menu.clearPreview.mock.calls.length, menu.previewLoadToken]).toEqual([1, 6]);
  menu.onHoverNpc(3);
  expect(menu.onEnterNPC).toHaveBeenCalledWith(3);
});
