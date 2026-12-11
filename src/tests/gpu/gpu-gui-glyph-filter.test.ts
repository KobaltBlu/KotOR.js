/**
 * @jest-environment node
 *
 * Font atlases pack their glyphs edge to edge (rows 10 or 19 texels tall,
 * glyphs side by side), so a filtered sample near a glyph's edge, or any
 * mip level, would pick up texels of the next glyph. Text draws filtered in
 * the GUI shader's glyph mode, which keeps every bilinear tap inside the
 * glyph's own rect and box-filters taps when the text is drawn small.
 *
 * The atlases here are generated (never game files). Text is laid out by
 * GUIFont, emitted by the GUI draw list, rasterised on the CPU at GUI scales
 * from 0.25 to 4, and each pixel is sampled the way the shader's glyph mode
 * does; every texel a tap reads with any weight must belong to the glyph.
 */
import { describe, expect, it } from "@jest/globals";
import { TXI } from "@core/resource/TXI";
import { GUIFont } from "@engine/gui/GUIFont";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import { GUI_MODE_GLYPH, GUI_VERTEX_FLOATS, GpuGuiDrawList, type GuiSceneNode } from "@engine/render/gpu/GpuGuiDrawList";
import guiSource from "@engine/render/gpu/shaders/odysseyGui.wgsl";

/** A packed atlas: `cols` glyphs a row, glyph widths varying, rows `rowHeight` texels apart with no gap. */
function packedFontTxi(size: number, rowHeight: number, cols: number, cellWidth: number): string {
  const ul: string[] = [], lr: string[] = [];
  for (let i = 0; i < 256; i++) {
    const row = Math.floor(i / cols), col = i % cols;
    // Proportional glyphs: some fill the cell edge to edge, others leave room.
    const width = cellWidth - (i % 3);
    const x0 = col * cellWidth, y0 = row * rowHeight;
    ul.push(`${x0 / size} ${1 - y0 / size} 0`);
    lr.push(`${(x0 + width) / size} ${1 - (y0 + rowHeight) / size} 0`);
  }
  return [
    "mipmap 0", "filter 0", "numchars 256",
    `fontheight ${rowHeight / 100}`, `baselineheight ${rowHeight / 100}`,
    `texturewidth ${size / 100}`, "spacingR 0", "spacingB 0",
    "upperleftcoords 256", ...ul, "lowerrightcoords 256", ...lr, "",
  ].join("\n");
}

function font(txi: string, size: number): GUIFont {
  return new GUIFont({ txi: new TXI(txi), image: { width: size, height: size } } as any);
}

const v = <T>(value: T) => ({ value });

/** Draw list vertices for `text` drawn at `scale` screen pixels per GUI unit, offset by a fraction of a pixel. */
function emit(guiFont: GUIFont, text: string, scale: number, offset: number, width: number, height: number, snap = false): Float32Array {
  const layout = guiFont.buildGeometry(null, text, GUIControlAlignment.HorizontalLeft);
  const node: GuiSceneNode = { renderOrder: 0, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } };
  node.userData = { guiText: { layout, material: { uniforms: { map: v({ name: "fnt_test" }), diffuse: v({ r: 1, g: 1, b: 1 }), opacity: v(1) } } } };
  // GUI units to NDC: x right, y up from the text's line origin near the top-left.
  const sx = (2 * scale) / width, sy = (2 * scale) / height;
  const projection = [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, 1, 0, -1 + (2 * (4 + offset)) / width, 1 - (2 * (4 + offset)) / height, 0, 1];
  const list = new GpuGuiDrawList();
  if (snap) list.pixelGrid = { width, height };
  list.build({ children: [node] }, projection);
  return list.vertices.slice(0, list.vertexCount * GUI_VERTEX_FLOATS);
}

type Vec2 = [number, number];
type Rect = [number, number, number, number];

/** The shader's glyph mode, step for step: the texel taps one pixel reads. */
function glyphTaps(uv: Vec2, rect: Rect, dx: Vec2, dy: Vec2, size: number): Vec2[] {
  const lo = [0, 1].map((k) => Math.round(Math.min(rect[k], rect[k + 2]) * size) / size);
  const hi = [0, 1].map((k) => Math.round(Math.max(rect[k], rect[k + 2]) * size) / size);
  const inset = 0.5 / size;
  const a = [0, 1].map((k) => Math.min(lo[k] + inset, (lo[k] + hi[k]) * 0.5));
  const b = [0, 1].map((k) => Math.max(hi[k] - inset, a[k]));
  const footprint = [0, 1].map((k) => (Math.abs(dx[k]) + Math.abs(dy[k])) * size);
  const taps = footprint.map((f) => Math.min(Math.max(Math.ceil(f), 1), 4));
  const spacing = [0, 1].map((k) => footprint[k] / taps[k] / size);
  const start = [0, 1].map((k) => uv[k] - spacing[k] * (taps[k] - 1) * 0.5);
  const out: Vec2[] = [];
  for (let y = 0; y < taps[1]; y++) {
    for (let x = 0; x < taps[0]; x++) {
      const p = [start[0] + spacing[0] * x, start[1] + spacing[1] * y].map((q, k) => Math.min(Math.max(q, a[k]), b[k]));
      out.push(p as Vec2);
    }
  }
  return out;
}

/** Texel indices a bilinear tap reads with non-zero weight (one axis). */
function bilinearTexels(p: number, size: number): number[] {
  const t = p * size - 0.5;
  const i0 = Math.floor(t), f = t - i0;
  const clampIndex = (i: number) => Math.min(Math.max(i, 0), size - 1);
  const out: number[] = [];
  if (1 - f > 1e-6) out.push(clampIndex(i0));
  if (f > 1e-6) out.push(clampIndex(i0 + 1));
  return out;
}

interface Glyph { rect: Rect; corners: { px: Vec2; uv: Vec2; o: number }[] }

function glyphs(vertices: Float32Array, width: number, height: number): Glyph[] {
  const out: Glyph[] = [];
  const at = (i: number) => {
    const o = i * GUI_VERTEX_FLOATS;
    return { px: [(vertices[o] + 1) * 0.5 * width, (1 - vertices[o + 1]) * 0.5 * height] as Vec2, uv: [vertices[o + 2], vertices[o + 3]] as Vec2, o };
  };
  for (let i = 0; i < vertices.length / GUI_VERTEX_FLOATS; i += 6) {
    const first = at(i);
    expect(vertices[first.o + 12]).toBe(GUI_MODE_GLYPH);
    const rect: Rect = [vertices[first.o + 8], vertices[first.o + 9], vertices[first.o + 10], vertices[first.o + 11]];
    out.push({ rect, corners: [0, 1, 2, 3, 4, 5].map((k) => at(i + k)) });
  }
  return out;
}

/**
 * Rasterise each glyph quad at pixel centres, sample it with `sample`, and
 * collect every texel read that lies outside the glyph's own texels.
 */
function strayTexels(vertices: Float32Array, width: number, height: number, size: number, clamped: boolean): string[] {
  const stray: string[] = [];
  for (const glyph of glyphs(vertices, width, height)) {
    const [p0, p1, p2] = glyph.corners;
    // Affine map pixel -> uv from the quad's first triangle.
    const e1 = [p1.px[0] - p0.px[0], p1.px[1] - p0.px[1]], e2 = [p2.px[0] - p0.px[0], p2.px[1] - p0.px[1]];
    const det = e1[0] * e2[1] - e1[1] * e2[0];
    const du1 = [p1.uv[0] - p0.uv[0], p1.uv[1] - p0.uv[1]], du2 = [p2.uv[0] - p0.uv[0], p2.uv[1] - p0.uv[1]];
    const dx: Vec2 = [(du1[0] * e2[1] - du2[0] * e1[1]) / det, (du1[1] * e2[1] - du2[1] * e1[1]) / det];
    const dy: Vec2 = [(du2[0] * e1[0] - du1[0] * e2[0]) / det, (du2[1] * e1[0] - du1[1] * e2[0]) / det];
    const xs = glyph.corners.map((c) => c.px[0]), ys = glyph.corners.map((c) => c.px[1]);
    const texLo = [0, 1].map((k) => Math.round(Math.min(glyph.rect[k], glyph.rect[k + 2]) * size));
    const texHi = [0, 1].map((k) => Math.round(Math.max(glyph.rect[k], glyph.rect[k + 2]) * size) - 1);
    for (let py = Math.floor(Math.min(...ys)); py < Math.ceil(Math.max(...ys)); py++) {
      for (let px = Math.floor(Math.min(...xs)); px < Math.ceil(Math.max(...xs)); px++) {
        const cx = px + 0.5, cy = py + 0.5;
        if (cx < Math.min(...xs) || cx >= Math.max(...xs) || cy < Math.min(...ys) || cy >= Math.max(...ys)) continue;
        const ox = cx - p0.px[0], oy = cy - p0.px[1];
        const uv: Vec2 = [p0.uv[0] + dx[0] * ox + dy[0] * oy, p0.uv[1] + dx[1] * ox + dy[1] * oy];
        const taps = clamped ? glyphTaps(uv, glyph.rect, dx, dy, size) : [uv];
        for (const tap of taps) {
          for (const tx of bilinearTexels(tap[0], size)) {
            for (const ty of bilinearTexels(tap[1], size)) {
              if (tx < texLo[0] || tx > texHi[0] || ty < texLo[1] || ty > texHi[1]) stray.push(`${tx},${ty}`);
            }
          }
        }
      }
    }
  }
  return stray;
}

// Layouts like the shipped fonts: rows packed 10, 16 and 19 texels apart.
const ATLASES = [
  { name: "256 atlas, 10-texel rows", size: 256, rowHeight: 10, cols: 16, cellWidth: 16 },
  { name: "128 console-style atlas, 8x16 cells", size: 128, rowHeight: 16, cols: 16, cellWidth: 8 },
  { name: "512 atlas, 19-texel rows", size: 512, rowHeight: 19, cols: 16, cellWidth: 32 },
];
const SCALES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const TEXT = "Qg|_W@#Mjy0^,";

describe("font glyph filtering", () => {
  it("passes each glyph's atlas rect to the shader's glyph mode", () => {
    const f = font(packedFontTxi(256, 10, 16, 16), 256);
    const vertices = emit(f, "AB", 1, 0, 256, 256);
    const [a, b] = glyphs(vertices, 256, 256);
    const A = f.getChar(65), B = f.getChar(66);
    expect(Math.round(Math.min(a.rect[0], a.rect[2]) * 256)).toBe(Math.round(A.ul.x * 256));
    expect(Math.round(Math.max(a.rect[1], a.rect[3]) * 256)).toBe(Math.round(A.ul.y * 256));
    expect(Math.round(Math.min(b.rect[1], b.rect[3]) * 256)).toBe(Math.round(B.lr.y * 256));
    // Every vertex of a glyph carries the same rect.
    for (const c of a.corners) expect(Array.from(vertices.slice(c.o + 8, c.o + 12))).toEqual(a.rect);
  });

  for (const atlas of ATLASES) {
    it(`never reads a neighbouring glyph at any GUI scale (${atlas.name})`, () => {
      const f = font(packedFontTxi(atlas.size, atlas.rowHeight, atlas.cols, atlas.cellWidth), atlas.size);
      for (const scale of SCALES) {
        for (const offset of [0, 0.3, 0.5]) {
          const vertices = emit(f, TEXT, scale, offset, 1024, 512);
          expect({ scale, offset, stray: strayTexels(vertices, 1024, 512, atlas.size, true).slice(0, 4) }).toEqual({ scale, offset, stray: [] });
        }
      }
    });
  }

  it("puts text on whole pixels, so unscaled glyphs map texel to pixel", () => {
    const f = font(packedFontTxi(128, 16, 16, 8), 128);
    // An odd target height leaves the GUI half a pixel off the grid.
    for (const offset of [0.5, 0.3, 0.7]) {
      const vertices = emit(f, "Qg_", 1, offset, 640, 481, true);
      for (const glyph of glyphs(vertices, 640, 481)) {
        for (const c of glyph.corners) {
          expect(Math.abs(c.px[0] - Math.round(c.px[0]))).toBeLessThan(1e-3);
          expect(Math.abs(c.px[1] - Math.round(c.px[1]))).toBeLessThan(1e-3);
        }
      }
      expect(strayTexels(vertices, 640, 481, 128, true)).toEqual([]);
    }
  });

  it("detects bleed: an unclamped bilinear sample does read neighbours", () => {
    const atlas = ATLASES[0];
    const f = font(packedFontTxi(atlas.size, atlas.rowHeight, atlas.cols, atlas.cellWidth), atlas.size);
    const vertices = emit(f, TEXT, 2, 0.3, 1024, 512);
    expect(strayTexels(vertices, 1024, 512, atlas.size, false).length).toBeGreaterThan(0);
  });

  it("the shader's glyph mode samples the way this test does", () => {
    // Keep the CPU model above honest: these are the shader's own lines.
    for (const line of [
      "let lo = round(min(rect.xy, rect.zw) * size) / size;",
      "let hi = round(max(rect.xy, rect.zw) * size) / size;",
      "let inset = 0.5 / size;",
      "let a = min(lo + inset, (lo + hi) * 0.5);",
      "let b = max(hi - inset, a);",
      "let footprint = (abs(uvDx) + abs(uvDy)) * size;",
      "let taps = clamp(vec2<u32>(ceil(footprint)), vec2<u32>(1u), vec2<u32>(u32(GLYPH_MAX_TAPS)));",
      "let spacing = footprint / vec2<f32>(taps) / size;",
      "let start = uv - spacing * (vec2<f32>(taps) - 1.0) * 0.5;",
      "let p = clamp(start + spacing * vec2<f32>(f32(x), f32(y)), a, b);",
      "let s = textureSampleLevel(borderMap, guiSampler, p, 0.0);",
      "const GLYPH_MAX_TAPS = 4;",
      `if (mode > ${GUI_MODE_GLYPH - 0.5}) {`,
    ]) {
      expect(guiSource).toContain(line);
    }
  });
});
