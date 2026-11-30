/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { GuiTextGeometry } from '@engine/gui/GuiNode';

describe('GuiTextGeometry', () => {
  it('bounds the xy glyph positions with z at 0', () => {
    const geo = new GuiTextGeometry();
    geo.setLayout({
      positions: new Float32Array([0, 0, 10, 0, 10, -5, 0, -5]),
      uvs: new Float32Array(8),
      indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
    });
    expect(geo.boundingBox.min.toArray()).toEqual([0, -5, 0]);
    expect(geo.boundingBox.max.toArray()).toEqual([10, 0, 0]);
    expect(geo.indexCount).toBe(6);
  });

  it('is empty with no glyphs', () => {
    const geo = new GuiTextGeometry();
    geo.setLayout({ positions: new Float32Array(0), uvs: new Float32Array(0), indices: new Uint16Array(0) });
    expect(geo.boundingBox.isEmpty()).toBe(true);
    expect(geo.indexCount).toBe(0);
  });
});
