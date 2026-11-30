/**
 * Data for the menu void (the steel fog behind full-screen menus): the god
 * ray shafts baked on the CPU and the layout of the fog volume the WebGPU
 * GUI bakes.
 */

const pixelCache: Map<number, Uint8Array> = new Map<number, Uint8Array>();

/**
 * Configuration for the baked GUI fog volume (far + mid + near).
 *
 * Mid matches the original procedural expression:
 *
 *   vec3 pMid = vec3(
 *     p * vec2(1.6, 2.3) + vec2(-t * 0.014, t * 0.009),
 *     t * 0.028
 *   );
 *   simplex3d_fractal(pMid * 2.6 + 6.0);
 *
 * Far / near match the runtime metalFog coordinate expressions.
 *
 * Noise is evaluated by the WebGPU bake (odysseyGuiVoidBake.wgsl).
 */
export const GUI_FOG_VOLUME = Object.freeze({
  /**
   * 160 samples per horizontal p-unit.
   */
  sliceWidth: 160,

  /**
   * p.y may exceed 1.0 when the viewport is taller than wide.
   *
   * 240 / 160 = 1.5, giving identical texel density on X/Y.
   */
  sliceHeight: 240,

  pExtentX: 1.0,
  pExtentY: 1.5,

  /**
   * 32 animation frames along the volume depth axis.
   *
   * Runtime uses hardware linear filtering between adjacent slices.
   */
  frameCount: 32,

  /**
   * The baked animation repeats after this many seconds.
   *
   * 64 seconds / 32 frames = 2 seconds between baked states.
   */
  periodSeconds: 64.0,

  /**
   * The procedural field is untouched through most of the cycle.
   * Only the final 12.5% crossfades toward t - period so the volume
   * loops without popping under RepeatWrapping on Z.
   */
  loopBlendStart: 0.875,
});

/**
 * The god ray shafts as one byte per texel (size × size, rows bottom-up).
 * @param size - The size of the map.
 */
export const getGodRayPixels = (size: number = 256): Uint8Array => {

  const cached = pixelCache.get(size);
  if(cached){
    return cached;
  }

  const data = new Uint8Array(size * size);

  // Must match the shader.
  const extent = 1.4;

  const smoothstep = (
    edge0: number,
    edge1: number,
    x: number
  ): number => {

    x = Math.max(
      0,
      Math.min(
        1,
        (x - edge0) / (edge1 - edge0)
      )
    );

    return x * x * (3 - 2 * x);
  };

  /*
   * Cheap deterministic value noise.
   *
   * This is CPU-side and runs once, so we're free to spend a little more
   * time here than we would in the fragment shader.
   */
  const hash = (
    x: number,
    y: number
  ): number => {

    let n = (
      Math.imul(x, 374761393) +
      Math.imul(y, 668265263)
    ) | 0;

    n = Math.imul(
      n ^ (n >>> 13),
      1274126177
    );

    n ^= n >>> 16;

    return (n >>> 0) / 4294967295;
  };

  const valueNoise = (
    x: number,
    y: number
  ): number => {

    const ix = Math.floor(x);
    const iy = Math.floor(y);

    const fx = x - ix;
    const fy = y - iy;

    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);

    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);

    const ab = a + (b - a) * sx;
    const cd = c + (d - c) * sx;

    return ab + (cd - ab) * sy;
  };

  for(let y = 0; y < size; y++){

    const v = (
      (y + 0.5) / size
    );

    // Convert texture coordinate into the same coordinate domain
    // consumed by godRays.
    const py = (
      (v * 2.0 - 1.0) *
      extent
    );

    for(let x = 0; x < size; x++){

      const u = (
        (x + 0.5) / size
      );

      const px = (
        (u * 2.0 - 1.0) *
        extent
      );

      const dist = Math.sqrt(
        px * px +
        py * py
      );

      /*
       * atan is expensive in a fragment shader.
       *
       * Here it doesn't matter because this runs once.
       */
      const angle = Math.atan2(
        py,
        px
      );

      /*
       * Recreate the three angular shaft families from your
       * existing shader.
       *
       * No time term here. Animation comes from rotating the
       * texture coordinates.
       */
      let shaft1 = Math.sin(
        angle * 10.0
      );

      shaft1 = Math.pow(
        Math.max(0, shaft1),
        6.0
      );

      let shaft2 = Math.sin(
        angle * 16.0 + 1.7
      );

      shaft2 = Math.pow(
        Math.max(0, shaft2),
        8.0
      ) * 0.65;

      let shaft3 = Math.sin(
        angle * 7.0
      );

      shaft3 = Math.pow(
        Math.max(0, shaft3),
        4.0
      ) * 0.4;

      let shafts = Math.min(
        1.0,
        shaft1 +
        shaft2 +
        shaft3
      );

      /*
       * Bake the original radial falloff into the texture.
       *
       * Original shader:
       *
       * exp(-dist * 1.55)
       * *
       * smoothstep(1.4, 0.05, dist)
       *
       * Rewritten here without reversed smoothstep edges.
       */
      const radialGate =
        1.0 -
        smoothstep(
          0.05,
          1.4,
          dist
        );

      const falloff =
        Math.exp(
          -dist * 1.55
        ) *
        radialGate;

      /*
       * Bake some spatial breakup into the ray texture.
       *
       * This replaces the runtime simplex3d call.
       *
       * Use a combination of angular and Cartesian noise so the
       * shafts don't look like perfectly clean spokes.
       */
      const noiseA = valueNoise(
        px * 3.0 + 17.0,
        py * 3.0 + 31.0
      );

      const noiseB = valueNoise(
        px * 7.0 + 53.0,
        py * 7.0 + 11.0
      );

      const breakup =
        0.72 +
        (
          noiseA * 0.65 +
          noiseB * 0.35
        ) * 0.38;

      let value =
        shafts *
        falloff *
        breakup;

      value = Math.max(
        0,
        Math.min(1, value)
      );

      data[y * size + x] = Math.round(
        value * 255
      );
    }
  }

  pixelCache.set(size, data);

  return data;
}
