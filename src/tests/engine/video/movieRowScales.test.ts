/**
 * A movie's planes are padded below the picture: a 640x360 Bink frame has 360
 * luma rows but 184 chroma rows for 180 rows of picture. Each plane is sampled
 * over its picture rows only, so colour stays on the pixels it belongs to
 * (stretching the padded chroma pushed a subtitle's blue tint above the text).
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';
import { movieRowScales } from '@engine/video/MovieFrame';
import { computeBinkFrameLayout } from '@engine/video/BinkVideoDecoder';

describe('movieRowScales', () => {
  it('samples only the picture rows of the padded chroma plane', () => {
    const { yBh, cBh } = computeBinkFrameLayout(640, 360);
    expect(cBh).toBe(184);
    const [luma, chroma] = movieRowScales({ height: 360, yHeight: yBh, cHeight: cBh });
    expect(luma).toBe(1);
    expect(chroma * cBh).toBeCloseTo(180);
  });

  it('handles odd and block-aligned heights', () => {
    const odd = computeBinkFrameLayout(320, 241);
    const [luma, chroma] = movieRowScales({ height: 241, yHeight: odd.yBh, cHeight: odd.cBh });
    expect(luma * odd.yBh).toBeCloseTo(241);
    expect(chroma * odd.cBh).toBeCloseTo(121);
    const even = computeBinkFrameLayout(640, 480);
    expect(movieRowScales({ height: 480, yHeight: even.yBh, cHeight: even.cBh })).toEqual([1, 1]);
  });

  it('is applied to the rows the movie shader samples', () => {
    const wgsl = fs.readFileSync(srcPath('engine/render/gpu/shaders/odysseyMovie.wgsl'), 'utf8');
    expect(wgsl).toContain('in.uv.y * movie.params.y');
    expect(wgsl).toContain('in.uv.y * movie.params.z');
  });
});
