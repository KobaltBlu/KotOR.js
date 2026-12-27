import { describe, expect, it } from '@jest/globals';
import { scissorRect } from '@engine/render/gpu/GpuGUIRenderer';
import { orthoViewProjection } from '@engine/render/gpu/GpuGUI2DView';
import { movieRect } from '@engine/render/gpu/GpuMovie';
import { GUI_VERTEX_FLOATS, GpuGUIDrawList, type GUITextSource, type GUISceneNode } from '@engine/render/gpu/GpuGUIDrawList';

const v = <T>(value: T) => ({ value });
const white = { r: 1, g: 1, b: 1 };
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function translate(x: number, y: number, z = 0) {
  return { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1] };
}

function chromeState(over: Record<string, unknown> = {}): any {
  return {
    edgeMap: v({ name: 'EDGE' }), cornerMap: v({ name: 'corner' }), fillMap: v({ name: 'fill' }),
    highlightEdgeMap: v({ name: 'hedge' }), highlightCornerMap: v(null), highlightFillMap: v(null),
    hasEdgeMap: v(1), hasCornerMap: v(1), hasFillMap: v(1),
    hasHighlightEdgeMap: v(1), hasHighlightCornerMap: v(0), hasHighlightFillMap: v(0),
    diffuse: v({ r: 1, g: 0, b: 0 }), highlightDiffuse: v({ r: 0, g: 1, b: 0 }), fillDiffuse: v(white),
    opacity: v(0.5), edgeOpacity: v(1), fillOpacity: v(0.25),
    hovered: v(0), hoverMode: v(0), enableFrame: v(1), enableFill: v(1), fillFlipY: v(0),
    ...over,
  };
}

function control(order: number, state: any, z = 0, text?: { mesh: GUISceneNode } & GUITextSource, quads?: any[], uvs?: number[]): GUISceneNode {
  const widget: GUISceneNode = { children: [] };
  const mesh: GUISceneNode = { renderOrder: order, matrixWorld: translate(0, 0, z) };
  mesh.userData = { guiChrome: { state, uvs, quads: quads ?? [
    { minX: -10, maxX: 10, minY: -5, maxY: 5, rotateZ: 0, region: 2 },
    { minX: -10, maxX: -8, minY: -5, maxY: 5, rotateZ: 0, region: 0 },
  ] } };
  widget.children!.push(mesh);
  if (text) {
    text.mesh.userData = { guiText: text };
    widget.children!.push(text.mesh);
  }
  return widget;
}

describe('GpuGUIDrawList', () => {
  it('emits chrome pieces with their tints and batches by texture', () => {
    const list = new GpuGUIDrawList();
    list.build({ children: [control(1, chromeState())] }, identity);
    expect(list.batches.map((b) => [b.border, b.highlight, b.count])).toEqual([['fill', null, 6], ['edge', null, 6]]);
    const d = list.vertices;
    // first vertex: fill TL, white tint at fill opacity, mode 0, opacity 0.5
    expect(Array.from(d.slice(0, GUI_VERTEX_FLOATS))).toEqual([-10, 5, 0, 1, 1, 1, 1, 0.25, 1, 1, 1, 0, 0, 0.5]);
    // edge vertex: border tint
    expect(Array.from(d.slice(6 * GUI_VERTEX_FLOATS + 4, 6 * GUI_VERTEX_FLOATS + 8))).toEqual([1, 0, 0, 1]);
  });

  it('uses the highlight map while hovered and drops disabled regions', () => {
    const list = new GpuGUIDrawList();
    list.build({ children: [control(1, chromeState({ hovered: v(1), hoverMode: v(1), enableFill: v(0) }))] }, identity);
    expect(list.batches.map((b) => [b.border, b.highlight])).toEqual([['edge', 'hedge']]);
    expect(list.vertices[12]).toBe(2);
  });

  it('flips the fill v and sorts by render order then depth', () => {
    const list = new GpuGUIDrawList();
    const a = control(5, chromeState({ fillFlipY: v(1), enableFrame: v(0) }), 1);
    const b = control(5, chromeState({ fillMap: v({ name: 'back' }), enableFrame: v(0) }), -1);
    const c = control(2, chromeState({ fillMap: v({ name: 'first' }), enableFrame: v(0) }));
    list.build({ children: [a, b, c] }, identity);
    expect(list.batches.map((x) => x.border)).toEqual(['first', 'back', 'fill']);
    expect(list.vertices[list.batches[2].first * GUI_VERTEX_FLOATS + 3]).toBe(0);
  });

  it('writes every piece whole wherever it lands in the draw order', () => {
    const list = new GpuGUIDrawList();
    const fills = [7, 2, 3, 9, 1, 4, 5, 8, 6].map((order) => control(order, chromeState({ fillDiffuse: v({ r: order, g: 0, b: 0 }) }), 0, undefined, [
      { minX: order * 100, maxX: order * 100 + 10, minY: 0, maxY: 5, rotateZ: 0, region: 2 },
    ]));
    list.build({ children: fills }, identity);
    expect(list.vertexCount).toBe(54);
    for (let i = 0; i < 9; i++) {
      const order = i + 1, left = order * 100, right = left + 10;
      const vertices = Array.from({ length: 6 }, (_, k) => Array.from(list.vertices.slice((i * 6 + k) * GUI_VERTEX_FLOATS, (i * 6 + k + 1) * GUI_VERTEX_FLOATS)));
      expect(vertices.map((x) => [x[0], x[1]])).toEqual([[left, 5], [left, 0], [right, 5], [left, 0], [right, 0], [right, 5]]);
      expect(vertices.map((x) => x[4])).toEqual(Array(6).fill(order));
      expect(vertices[3]).toEqual(vertices[1]);
      expect(vertices[5]).toEqual(vertices[2]);
    }
  });

  it('emits text glyphs through the GUI camera and skips hidden subtrees', () => {
    const list = new GpuGUIDrawList();
    const text = {
      mesh: { renderOrder: 5, matrixWorld: translate(4, 2) } as GUISceneNode,
      layout: { positions: new Float32Array([0, 0, 0, -8, 8, -8, 8, 0]), uvs: new Float32Array([0, 1, 0, 0.9, 0.1, 0.9, 0.1, 1]), indices: new Uint16Array([0, 1, 2, 0, 2, 3]) },
      material: { uniforms: { map: v({ name: 'fnt_d16x16' }), diffuse: v({ r: 0.5, g: 0.5, b: 1 }), opacity: v(0.75) } },
    };
    const hidden = control(1, chromeState());
    hidden.visible = false;
    const shown = control(9, chromeState({ enableFrame: v(0), enableFill: v(0) }), 0, text);
    // 2D ortho: x / 100, y / 50
    const projection = [0.01, 0, 0, 0, 0, 0.02, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    list.build({ children: [hidden, shown] }, projection);
    expect(list.batches).toEqual([{ border: 'fnt_d16x16', highlight: null, first: 0, count: 6, clip: null, pixelated: false }]);
    const d = list.vertices;
    expect(d[0]).toBeCloseTo(0.04);
    expect(d[1]).toBeCloseTo(0.04);
    expect(Array.from(d.slice(4, 8))).toEqual([0.5, 0.5, 1, 0.75]);
  });

  it('follows a control whose pieces are replaced', () => {
    const list = new GpuGUIDrawList();
    const mesh = control(1, chromeState({ enableFrame: v(0) }));
    const chrome = mesh.children![0].userData!.guiChrome!;
    list.build({ children: [mesh] }, identity);
    expect(list.vertices[0]).toBe(-10);
    chrome.quads = [{ minX: 30, maxX: 40, minY: 0, maxY: 5, rotateZ: 0, region: 2 }];
    list.build({ children: [mesh] }, identity);
    expect([list.vertexCount, list.vertices[0]]).toEqual([6, 30]);
  });

  it('draws outlined text in black off each corner before the text itself', () => {
    const list = new GpuGUIDrawList();
    const text = {
      mesh: { renderOrder: 5, matrixWorld: translate(0, 0) } as GUISceneNode,
      outline: true,
      layout: { positions: new Float32Array([0, 0, 0, -8, 8, -8, 8, 0]), uvs: new Float32Array(8), indices: new Uint16Array([0, 1, 2, 0, 2, 3]) },
      material: { uniforms: { map: v({ name: 'fnt_d16x16' }), diffuse: v({ r: 0.5, g: 0.5, b: 1 }), opacity: v(1) } },
    };
    list.build({ children: [control(1, chromeState({ enableFrame: v(0), enableFill: v(0) }), 0, text)] }, identity);
    const first = [0, 1, 2, 3, 4].map((pass) => {
      const at = pass * 6 * GUI_VERTEX_FLOATS;
      return [list.vertices[at], list.vertices[at + 1], ...list.vertices.slice(at + 4, at + 7)];
    });
    expect(first).toEqual([[-1, 1, 0, 0, 0], [1, 1, 0, 0, 0], [1, -1, 0, 0, 0], [-1, -1, 0, 0, 0], [0, 0, 0.5, 0.5, 1]]);
  });

  it('takes a single fill piece and its uv override (progress bars)', () => {
    const list = new GpuGUIDrawList();
    const quad = { minX: 0, maxX: 4, minY: 0, maxY: 8, rotateZ: 0, region: 2 };
    list.build({ children: [control(1, chromeState(), 0, undefined, [quad], [0, 1, 1, 0.3, 0, 0, 1, 0])] }, identity);
    expect(list.vertexCount).toBe(6);
    // vertex 5 is corner 1 (TR)
    expect(list.vertices[5 * GUI_VERTEX_FLOATS + 3]).toBeCloseTo(0.3);
  });

  it('draws a portal scene through its quad, clipped and in the quad slot', () => {
    const list = new GpuGUIDrawList();
    const fillOnly = (name: string) => chromeState({ fillMap: v({ name }), enableFrame: v(0) });
    const inner: GUISceneNode = { children: [control(50, fillOnly('row'))] };
    const quad: GUISceneNode = { renderOrder: 3, matrixWorld: translate(20, 0), userData: { guiPortal: { root: inner, left: -5, right: 5, top: 4, bottom: -4 } } };
    const projection = [0.01, 0, 0, 0, 0, 0.02, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    list.build({ children: [control(1, fillOnly('under')), quad, control(9, fillOnly('over'))] }, projection);
    expect(list.batches.map((b) => b.border)).toEqual(['under', 'row', 'over']);
    const row = list.batches[1];
    expect(row.clip![0]).toBeCloseTo(0.15);
    expect(row.clip![2]).toBeCloseTo(0.25);
    expect(row.clip![1]).toBeCloseTo(-0.08);
    expect(row.clip![3]).toBeCloseTo(0.08);
    // the row's TL (-10, 5) lands through the quad's transform
    expect(list.vertices[row.first * GUI_VERTEX_FLOATS]).toBeCloseTo(0.1);
    expect(list.batches[0].clip).toBeNull();
  });
});

describe('GpuGUIDrawList render targets', () => {
  it('flips v for renderer-drawn textures', () => {
    const list = new GpuGUIDrawList();
    const quad = { minX: 0, maxX: 4, minY: 0, maxY: 8, rotateZ: 0, region: 2 };
    const state = chromeState({ fillMap: v({ name: '__gui_rt_3dview_0' }), enableFrame: v(0) });
    list.build({ children: [control(1, state, 0, undefined, [quad])] }, identity);
    // vertex 0 is corner 0 (TL), uv v = 1 → 0
    expect(list.vertices[3]).toBe(0);
  });
});

describe('GpuGUIDrawList panel edge fade', () => {
  const quad = { minX: 0, maxX: 4, minY: 0, maxY: 8, rotateZ: 0, region: 2 };
  const build = (edgeFade?: number, over: Record<string, unknown> = {}) => {
    const list = new GpuGUIDrawList();
    const node = control(1, chromeState({ enableFrame: v(0), ...over }), 0, undefined, [quad]);
    Object.assign((node.children![0].userData as any).guiChrome, { edgeFade, time: 7 });
    list.build({ children: [node] }, identity);
    return list.vertices;
  };

  it('fades a fill over the void: its place across the fill, the clock and the band', () => {
    const d = build(0.12);
    // TL: across (0, 1), time 7, band 0.12, mode 4
    expect(Array.from(d.slice(8, 13))).toEqual([0, 1, 7, expect.closeTo(0.12, 6), 4]);
    // vertex 5 is TR: across (1, 1)
    expect(Array.from(d.slice(5 * GUI_VERTEX_FLOATS + 8, 5 * GUI_VERTEX_FLOATS + 10))).toEqual([1, 1]);
  });

  it('leaves the fill hard without a band, and while hovered with a highlight', () => {
    expect(build(undefined)[12]).toBe(0);
    expect(build(0)[12]).toBe(0);
    expect(build(0.12, { hovered: v(1), hoverMode: v(1), hasHighlightFillMap: v(1), highlightFillMap: v({ name: 'hfill' }) })[12]).toBe(2);
  });
});

describe('GpuGUIDrawList sprites', () => {
  it('draws a fog sprite tiled with its mask uv flipped', () => {
    const list = new GpuGUIDrawList();
    const mask = { name: '__gui_mask_fog', data: new Uint8Array(4), width: 2, height: 2, revision: 0 };
    const sprite = { texture: 'blackdot', color: white, opacity: 1, minX: -1, maxX: 1, minY: -1, maxY: 1, mask, tileX: 8, tileY: 4 };
    const node: GUISceneNode = { matrixWorld: translate(0, 0), userData: { guiSprite: sprite } as any };
    list.build({ children: [node] }, identity);
    expect(list.batches).toEqual([{ border: 'blackdot', highlight: '__gui_mask_fog', first: 0, count: 6, clip: null, pixelated: false }]);
    const d = list.vertices;
    // TL: uv (0, 4) tiled, mask uv (0, 0), mode 3
    expect([d[2], d[3], d[8], d[9], d[12]]).toEqual([0, 4, 0, 0, 3]);
  });

  it('draws a copy at each set grid point, centred on it, and none for those outside the target', () => {
    const list = new GpuGUIDrawList();
    // Three by three points over the target: the top left, the middle and the bottom right one.
    const cells = { data: Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255]), columns: 3, rows: 3, span: 1 };
    const sprite = { texture: 'blackdot', color: white, opacity: 1, minX: -1, maxX: 1, minY: -1, maxY: 1, cells };
    const centres = (x: number) => {
      list.build({ children: [{ matrixWorld: translate(x, 0), userData: { guiSprite: sprite } as any }] }, identity);
      const found: number[][] = [];
      for(let v = 0; v < list.vertexCount; v += 6){
        const at = [...Array(6).keys()].map((i) => list.vertices.subarray((v + i) * GUI_VERTEX_FLOATS, (v + i) * GUI_VERTEX_FLOATS + 2));
        const mid = (axis: number) => (Math.min(...at.map((p) => p[axis])) + Math.max(...at.map((p) => p[axis]))) / 2;
        found.push([mid(0), mid(1)]);
      }
      return found;
    };
    expect(centres(0)).toEqual([[-1, 1], [0, 0], [1, -1]]);
    expect(centres(1)).toEqual([[0, 1], [1, 0]]);
    expect(list.batches).toEqual([{ border: 'blackdot', highlight: null, first: 0, count: 12, clip: null, pixelated: false }]);
  });

  it('keeps a pixelated sprite (the cursor) in a batch of its own', () => {
    const list = new GpuGUIDrawList();
    const quad = (pixelated: boolean): GUISceneNode => ({
      matrixWorld: translate(0, 0),
      userData: { guiSprite: { texture: 'gui_mp_defaultu', color: white, opacity: 1, minX: -1, maxX: 1, minY: -1, maxY: 1, pixelated } } as any,
    });
    list.build({ children: [quad(false), quad(true)] }, identity);
    expect(list.batches.map((b) => b.pixelated)).toEqual([false, true]);
  });
});

describe('orthoViewProjection', () => {
  it('maps the camera frustum around its position to NDC', () => {
    const m = orthoViewProjection({ left: -50, right: 50, top: 25, bottom: -25, position: { x: 100, y: 10 } });
    expect(m[0] * 150 + m[12]).toBeCloseTo(1);
    expect(m[0] * 50 + m[12]).toBeCloseTo(-1);
    expect(m[5] * 35 + m[13]).toBeCloseTo(1);
  });
});

describe('scissorRect', () => {
  it('maps NDC to pixels with y down and drops empty rectangles', () => {
    expect(scissorRect(null, 800, 600)).toEqual([0, 0, 800, 600]);
    expect(scissorRect([-0.5, 0, 0.5, 1], 800, 600)).toEqual([200, 0, 400, 300]);
    expect(scissorRect([2, 0, 3, 1], 800, 600)).toBeNull();
  });
});

describe('GpuGUIDrawList world sprites', () => {
  const sprite = (x: number, y: number, z: number, s: number): GUISceneNode => ({
    matrixWorld: { elements: [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, x, y, z, 1] },
    userData: { guiSprite: { texture: 'Reticle', color: { r: 1, g: 1, b: 1 }, opacity: 1, minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5 } },
  });
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  // w = -z (perspective-style), x and y unscaled.
  const projection = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0, 0];

  it('draws camera-facing quads beneath the GUI and skips ones behind the camera', () => {
    const list = new GpuGUIDrawList();
    list.build(undefined, identity, { nodes: [sprite(1, 0, -2, 2), sprite(0, 0, 3, 1)], view: identity, projection });
    expect(list.vertexCount).toBe(6);
    expect(list.batches[0].border).toBe('reticle');
    const xs: number[] = [];
    for (let i = 0; i < 6; i++) xs.push(list.vertices[i * GUI_VERTEX_FLOATS]);
    // Centre x 1 / w 2 = 0.5, half-size 1 / w 2 = 0.5.
    expect(Math.min(...xs)).toBeCloseTo(0);
    expect(Math.max(...xs)).toBeCloseTo(1);
  });
});

describe('movieRect', () => {
  it('fits the picture inside the target at its aspect', () => {
    expect(movieRect(640, 480, 1920, 1080)).toEqual([0.75, 1]);
    const [x, y] = movieRect(1920, 800, 800, 600);
    expect(x).toBe(1);
    expect(y).toBeCloseTo((4 / 3) / 2.4);
  });
});
