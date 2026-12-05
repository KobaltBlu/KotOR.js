// The menu void's baked textures. Needs periodicNoise.wgsl.
//
// bake_fog: the fog volume, far / mid / near metal fog in R / G / B over one
// tile (one unit of p; p spans the screen's width) and one loop of time along
// depth. Every layer repeats across the tile and around the loop, so the void
// scrolls each layer on its own and wraps in time without a seam.
//
// bake_rays: the god ray shafts in R, three angular shaft families with a
// radial falloff and some breakup; the void turns them at runtime.
//
// bake_edge: the noise a menu background's edges fade and warp with, tiling
// across one unit of the background's width: R / G a smoke warp, B and A two
// unrelated edge fields. The GUI scrolls two copies past each other, which
// reads as the noise slowly changing.

struct BakeParams {
  // xyz: output size.
  size: vec4<f32>,
};

@group(0) @binding(0) var<uniform> bake: BakeParams;
@group(0) @binding(1) var fogOut: texture_storage_3d<rgba8unorm, write>;
@group(0) @binding(2) var raysOut: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(3) var edgeOut: texture_storage_2d<rgba8unorm, write>;

// Cells per tile (x, y) and per loop (z) of each layer.
const FAR_PERIOD = vec3<f32>(2.0, 3.0, 2.0);
const MID_PERIOD = vec3<f32>(4.0, 6.0, 5.0);
const NEAR_PERIOD = vec3<f32>(3.0, 4.0, 3.0);

@compute @workgroup_size(4, 4, 4)
fn bake_fog(@builtin(global_invocation_id) id: vec3<u32>) {
  let size = vec3<u32>(bake.size.xyz);
  if (any(id >= size)) { return; }
  let uvw = vec3<f32>(id) / vec3<f32>(size);
  let far = periodicNoise3(uvw * FAR_PERIOD, FAR_PERIOD, 1u);
  let mid = periodicFractal3(uvw * MID_PERIOD, MID_PERIOD, 2u);
  let near = periodicNoise3(uvw * NEAR_PERIOD, NEAR_PERIOD, 3u);
  let value = vec3<f32>(far, mid, near);
  textureStore(fogOut, id, vec4<f32>(clamp(value * 0.5 + 0.5, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0));
}

// The map spans ±RAY_EXTENT around the shafts' centre.
const RAY_EXTENT = 1.4;

fn rayHash(x: i32, y: i32) -> f32 {
  var n = bitcast<u32>(x) * 374761393u + bitcast<u32>(y) * 668265263u;
  n = (n ^ (n >> 13u)) * 1274126177u;
  n ^= n >> 16u;
  return f32(n) / 4294967295.0;
}

fn rayValueNoise(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = p - i;
  let s = f * f * (3.0 - 2.0 * f);
  let ix = i32(i.x);
  let iy = i32(i.y);
  let ab = mix(rayHash(ix, iy), rayHash(ix + 1, iy), s.x);
  let cd = mix(rayHash(ix, iy + 1), rayHash(ix + 1, iy + 1), s.x);
  return mix(ab, cd, s.y);
}

@compute @workgroup_size(8, 8, 1)
fn bake_rays(@builtin(global_invocation_id) id: vec3<u32>) {
  let size = vec2<u32>(bake.size.xy);
  if (any(id.xy >= size)) { return; }
  let p = ((vec2<f32>(id.xy) + 0.5) / vec2<f32>(size) * 2.0 - 1.0) * RAY_EXTENT;
  let dist = length(p);
  let angle = atan2(p.y, p.x);
  let shafts = min(1.0,
    pow(max(0.0, sin(angle * 10.0)), 6.0)
    + pow(max(0.0, sin(angle * 16.0 + 1.7)), 8.0) * 0.65
    + pow(max(0.0, sin(angle * 7.0)), 4.0) * 0.4);
  let falloff = exp(-dist * 1.55) * (1.0 - smoothstep(0.05, RAY_EXTENT, dist));
  let breakup = 0.72 + (rayValueNoise(p * 3.0 + vec2<f32>(17.0, 31.0)) * 0.65 + rayValueNoise(p * 7.0 + vec2<f32>(53.0, 11.0)) * 0.35) * 0.38;
  textureStore(raysOut, id.xy, vec4<f32>(clamp(shafts * falloff * breakup, 0.0, 1.0), 0.0, 0.0, 1.0));
}

const EDGE_WARP_PERIOD = vec3<f32>(3.0, 3.0, 1.0);
const EDGE_PERIOD = vec3<f32>(8.0, 8.0, 1.0);

@compute @workgroup_size(8, 8, 1)
fn bake_edge(@builtin(global_invocation_id) id: vec3<u32>) {
  let size = vec2<u32>(bake.size.xy);
  if (any(id.xy >= size)) { return; }
  // Off the lattice's z planes, where Perlin noise flattens.
  let uv = vec3<f32>(vec2<f32>(id.xy) / vec2<f32>(size), 0.37);
  let value = vec4<f32>(
    periodicFractal3(uv * EDGE_WARP_PERIOD, EDGE_WARP_PERIOD, 11u),
    periodicFractal3(uv * EDGE_WARP_PERIOD, EDGE_WARP_PERIOD, 12u),
    periodicFractal3(uv * EDGE_PERIOD, EDGE_PERIOD, 13u),
    periodicFractal3(uv * EDGE_PERIOD, EDGE_PERIOD, 14u),
  );
  textureStore(edgeOut, id.xy, clamp(value * 0.5 + 0.5, vec4<f32>(0.0), vec4<f32>(1.0)));
}
