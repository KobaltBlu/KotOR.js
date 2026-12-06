/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    scene_gui: undefined as any,
    ResolutionManager: { getViewportWidth: () => 800, getViewportHeight: () => 600 },
  },
}));
jest.mock('@engine/loaders/TextureLoader', () => ({
  TextureLoader: { Load: () => Promise.resolve(undefined) },
}));

import { GameState } from '@engine/runtime/GameState';
import { GuiScene } from '@engine/gui/GuiNode';
import { GUI_IMAGES } from '@engine/gui/GuiDrawState';
import { PAD_OVERLAY_RENDER_ORDER, PadOverlayLayer } from '@engine/controls/PadOverlayLayer';
import { padGlyphTextureName } from '@engine/controls/padGlyphArt';

describe('PadOverlayLayer', () => {
  it('draws into the GUI scene in centred, y-up GUI space', () => {
    const scene = new GuiScene();
    (GameState as any).scene_gui = scene;
    const layer = new PadOverlayLayer();
    layer.begin();
    layer.rect(0, 0, 100, 50, { r: 0, g: 0, b: 0 }, 0.5);
    layer.end();
    expect(layer.root.parent).toBe(scene);
    expect(layer.root.visible).toBe(true);
    const node = layer.root.children[0];
    // Top-left (0, 0) of an 800 × 600 view: centre (50, 25) → (-350, 275).
    expect(node.position.x).toBe(-350);
    expect(node.position.y).toBe(275);
    expect(node.scale.x).toBe(100);
    expect(node.scale.y).toBe(50);
    expect(node.renderOrder).toBe(PAD_OVERLAY_RENDER_ORDER);
    expect(node.userData.guiSolid.opacity).toBe(0.5);
  });

  it('reuses nodes and hides the ones a frame leaves out', () => {
    (GameState as any).scene_gui = new GuiScene();
    const layer = new PadOverlayLayer();
    layer.begin();
    layer.rect(0, 0, 10, 10, { r: 1, g: 1, b: 1 }, 1);
    layer.rect(20, 0, 10, 10, { r: 1, g: 1, b: 1 }, 1);
    layer.end();
    layer.begin();
    layer.rect(0, 0, 10, 10, { r: 1, g: 1, b: 1 }, 1);
    layer.end();
    expect(layer.root.children).toHaveLength(2);
    expect(layer.root.children.map((n) => n.visible)).toEqual([true, false]);
    layer.begin();
    layer.end();
    expect(layer.root.visible).toBe(false);
  });

  it('draws a symbol once its art is painted', () => {
    (GameState as any).scene_gui = new GuiScene();
    const layer = new PadOverlayLayer();
    layer.begin();
    expect(layer.glyph('a', 'xbox', 0, 0, 20)).toBe(false);
    GUI_IMAGES.set(padGlyphTextureName('a', 'xbox'), { pixels: new Uint8Array(4), width: 1, height: 1 });
    expect(layer.glyph('a', 'xbox', 0, 0, 20)).toBe(true);
    layer.end();
    expect(layer.root.children[0].userData.guiSprite.texture).toBe('padglyph_xbox_a');
  });
});
