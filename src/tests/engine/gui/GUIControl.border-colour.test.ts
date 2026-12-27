/**
 * Frames take the colour their layout names, white included.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GUIControl } from '@engine/gui/GUIControl';
import { createGuiControlStruct } from '@engine/gui/guiControlSchema';
import type { GFFStruct } from '@core/resource/GFFStruct';

(GameState as any).TLKManager = { TLKStrings: [] };
const menu = { width: 640, height: 480, scale: 1, gameStringParse: (s: string) => s } as any;
const rgb = (c: any) => [c.r, c.g, c.b];

function control(change?: (struct: GFFStruct) => void, options = {}){
  const struct = createGuiControlStruct({ width: 100, height: 20, borderColor: { x: 1, y: 1, z: 1 }, highlightColor: { x: 1, y: 1, z: 1 }, ...options });
  change?.(struct);
  return new GUIControl(menu, struct, undefined as any, false);
}

function expectColours(c: GUIControl, border: number[], highlight: number[]){
  const u = c.chrome.material.uniforms;
  for(const [got, want] of [[c.border.color, border], [u.diffuse.value, border], [u.fillDiffuse.value, border], [c.highlight.color, highlight], [u.highlightDiffuse.value, highlight]] as const){
    rgb(got).forEach((v, i) => expect(v).toBeCloseTo(want[i], 5));
  }
}

describe('frame colours from the layout', () => {
  it('keeps white white', () => expectColours(control(), [1, 1, 1], [1, 1, 1]));

  it('draws a frame with no colour white', () => {
    const c = control((struct) => {
      for(const nest of ['BORDER', 'HILIGHT']){
        const frame = struct.getFieldByLabel(nest).getChildStructs()[0];
        frame.fields = frame.fields.filter((f: any) => f.label !== 'COLOR');
      }
    });
    expectColours(c, [1, 1, 1], [1, 1, 1]);
  });

  it('keeps every other colour', () => {
    expectColours(control(undefined, { borderColor: { x: 0, y: 0.66, z: 0.98 }, highlightColor: { x: 0.8, y: 0.8, z: 0.7 } }), [0, 0.66, 0.98], [0.8, 0.8, 0.7]);
  });
});
