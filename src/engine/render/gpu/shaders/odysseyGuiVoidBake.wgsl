// The menu void's noise volume: far, mid and near metal fog fields baked
// over one loop period (depth is time). Needs simplexNoise.wgsl.

struct BakeParams {
  // y: period (s), z: loop blend start (phase); x and w unused.
  timing: vec4<f32>,
  // xy: p extent, zw: slice size.
  extent: vec4<f32>,
};

@group(0) @binding(0) var<uniform> bake: BakeParams;
@group(0) @binding(1) var bakeOut: texture_storage_3d<rgba8unorm, write>;

fn fogFar(p: vec2<f32>, t: f32) -> f32 {
  let q = vec3<f32>(p * vec2<f32>(0.85, 1.25) + vec2<f32>(t * 0.006, -t * 0.004), t * 0.018);
  return simplex3d(q * 2.0 + 2.0);
}

fn fogMid(p: vec2<f32>, t: f32) -> f32 {
  let q = vec3<f32>(p * vec2<f32>(1.6, 2.3) + vec2<f32>(-t * 0.014, t * 0.009), t * 0.028);
  return simplex3dFractal(q * 2.6 + 6.0);
}

fn fogNear(p: vec2<f32>, t: f32) -> f32 {
  let q = vec3<f32>(p * vec2<f32>(2.8, 3.6) + vec2<f32>(t * 0.02, t * 0.012), t * 0.04);
  return simplex3d(q * ROT1 + 10.0);
}

fn fogField(p: vec2<f32>, t: f32) -> vec3<f32> {
  return vec3<f32>(fogFar(p, t), fogMid(p, t), fogNear(p, t));
}

@compute @workgroup_size(8, 8, 1)
fn bake_main(@builtin(global_invocation_id) id: vec3<u32>) {
  let size = vec2<u32>(bake.extent.zw);
  if (id.x >= size.x || id.y >= size.y) { return; }
  let uv = (vec2<f32>(id.xy) + 0.5) / vec2<f32>(size);
  let p = uv * bake.extent.xy;
  let period = bake.timing.y;
  let t = f32(id.z) / f32(textureDimensions(bakeOut).z) * period;
  let phase = t / period;
  var value = fogField(p, t);
  // Simplex fields are not periodic in time: crossfade toward t - period
  // near the end so the volume wraps along depth without a seam.
  if (phase > bake.timing.z) {
    value = mix(value, fogField(p, t - period), smoothstep(bake.timing.z, 1.0, phase));
  }
  textureStore(bakeOut, id, vec4<f32>(clamp(value * 0.5 + 0.5, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0));
}

