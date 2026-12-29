import { describe, expect, it } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { addPartyPortraits, dockPartyPortraits, hidePartyPortraits, PARTY_PORTRAITS } from '@engine/games/partyPortraits';
import { findGuiControl, getGuiControlExtent, getGuiControlsField, getGuiControlTag } from '@engine/gui/guiLayoutEdit';

type Spot = [tag: string, left: number, top: number];

function layout(spots: Spot[]): GFFObject {
  const gff = new GFFObject();
  const controls = gff.RootNode.addField(new GFFField(GFFDataType.LIST, 'CONTROLS'));
  spots.forEach(([tag, left, top], id) => {
    const control = new GFFStruct();
    control.addField(new GFFField(GFFDataType.CEXOSTRING, 'TAG', tag));
    control.addField(new GFFField(GFFDataType.INT, 'ID', id));
    const extent = new GFFStruct();
    for(const [label, value] of Object.entries({ LEFT: left, TOP: top, WIDTH: 31, HEIGHT: 31 })) extent.addField(new GFFField(GFFDataType.INT, label, value));
    control.addField(new GFFField(GFFDataType.STRUCT, 'EXTENT')).addChildStruct(extent);
    controls!.addChildStruct(control);
  });
  return gff;
}

const at = (gff: GFFObject, tag: string) => {
  const { left, top } = getGuiControlExtent(findGuiControl(gff, tag)!);
  return [left, top];
};

describe('portraits for guests\' heroes', () => {
  it('carries the row on with copies of the last one', () => {
    const gff = layout([['LBL_BACK2', 127, 560], ['LBL_CHAR3', 80, 562], ['LBL_CHAR2', 128, 562], ['LBL_QUEUE2', 368, 541]]);
    addPartyPortraits(gff, 2, { x: 48, y: 0 });
    expect(at(gff, 'LBL_BACK4')).toEqual([175, 560]);
    expect(at(gff, 'LBL_CHAR4')).toEqual([176, 562]);
    expect(at(gff, 'LBL_CHAR5')).toEqual([224, 562]);
    expect(at(gff, 'LBL_CHAR2')).toEqual([128, 562]);
    const controls = getGuiControlsField(gff)!.getChildStructs();
    expect(controls.map(getGuiControlTag).filter((tag) => /[45]$/.test(tag))).toEqual(['LBL_BACK4', 'LBL_CHAR4', 'LBL_BACK5', 'LBL_CHAR5']);
    expect(new Set(controls.map((c) => c.getFieldByLabel('ID')?.getValue())).size).toBe(controls.length);
  });

  it('brings a fourth one the layout keeps off the screen into the row', () => {
    const gff = layout([['LBL_CHAR3', 545, 305], ['LBL_CHAR4', 651, 305]]);
    addPartyPortraits(gff, 3, { x: 0, y: -36 });
    expect(at(gff, 'LBL_CHAR4')).toEqual([545, 269]);
    expect(at(gff, 'LBL_CHAR5')).toEqual([545, 233]);
    expect(getGuiControlsField(gff)!.getChildStructs()).toHaveLength(3);
  });

  it('starts with only the added ones out of sight', () => {
    const hidden: string[] = [];
    hidePartyPortraits({ getControlByName: (name: string) => ({ hide: () => hidden.push(name) }) } as any);
    expect(hidden).toEqual(expect.arrayContaining(['LBL_CHAR4', 'LBL_CHAR5', 'PB_VIT5']));
    expect(hidden.some((name) => /[1-3]$/.test(name))).toBe(false);
  });

  it('keeps them at the same edge of the screen', () => {
    const controls: Record<string, any> = {};
    for(const n of [2, 4, 5]) controls['PB_FORCE' + n] = { anchor: n, recalculate(){ this.moved = true; } };
    dockPartyPortraits({ getControlByName: (name: string) => controls[name] } as any, 2);
    expect(PARTY_PORTRAITS).toBe(5);
    expect(controls.PB_FORCE4).toMatchObject({ anchor: 2, moved: true });
    expect(controls.PB_FORCE5).toMatchObject({ anchor: 2, moved: true });
  });
});
