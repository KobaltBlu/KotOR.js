// Gradient noise that tiles: the lattice wraps every `period` cells on each
// axis, so a texture baked from it repeats without a seam in space and, along
// a time axis, loops without a crossfade.

fn periodicHash(c: vec3<u32>) -> u32 {
  var v = c * 1664525u + vec3<u32>(1013904223u);
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v ^= v >> vec3<u32>(16u);
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  return v.x ^ v.y ^ v.z;
}

// One of the 12 cube-edge gradients (plus 4 repeats), dotted with f.
fn periodicGrad(h: u32, f: vec3<f32>) -> f32 {
  let k = h & 15u;
  let u = select(f.y, f.x, k < 8u);
  let v = select(select(f.z, f.x, k == 12u || k == 14u), f.y, k < 4u);
  return select(-u, u, (k & 1u) == 0u) + select(-v, v, (k & 2u) == 0u);
}

fn periodicCorner(cell: vec3<f32>, f: vec3<f32>, offset: vec3<f32>, period: vec3<f32>, seed: u32) -> f32 {
  let c = cell + offset;
  let wrapped = c - floor(c / period) * period;
  return periodicGrad(periodicHash(vec3<u32>(wrapped) + vec3<u32>(seed, seed * 7u, seed * 13u)), f - offset);
}

// Perlin noise in about [-1, 1], repeating every `period` (whole numbers) on
// each axis; a different `seed` gives an unrelated field.
fn periodicNoise3(p: vec3<f32>, period: vec3<f32>, seed: u32) -> f32 {
  let cell = floor(p);
  let f = p - cell;
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let c000 = periodicCorner(cell, f, vec3<f32>(0.0, 0.0, 0.0), period, seed);
  let c100 = periodicCorner(cell, f, vec3<f32>(1.0, 0.0, 0.0), period, seed);
  let c010 = periodicCorner(cell, f, vec3<f32>(0.0, 1.0, 0.0), period, seed);
  let c110 = periodicCorner(cell, f, vec3<f32>(1.0, 1.0, 0.0), period, seed);
  let c001 = periodicCorner(cell, f, vec3<f32>(0.0, 0.0, 1.0), period, seed);
  let c101 = periodicCorner(cell, f, vec3<f32>(1.0, 0.0, 1.0), period, seed);
  let c011 = periodicCorner(cell, f, vec3<f32>(0.0, 1.0, 1.0), period, seed);
  let c111 = periodicCorner(cell, f, vec3<f32>(1.0, 1.0, 1.0), period, seed);
  let x00 = mix(c000, c100, u.x);
  let x10 = mix(c010, c110, u.x);
  let x01 = mix(c001, c101, u.x);
  let x11 = mix(c011, c111, u.x);
  return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
}

// Four octaves, each twice the frequency (and period) of the last and seeded
// apart so they do not line up.
fn periodicFractal3(p: vec3<f32>, period: vec3<f32>, seed: u32) -> f32 {
  return 0.5333333 * periodicNoise3(p, period, seed)
    + 0.2666667 * periodicNoise3(p * 2.0, period * 2.0, seed + 101u)
    + 0.1333333 * periodicNoise3(p * 4.0, period * 4.0, seed + 211u)
    + 0.0666667 * periodicNoise3(p * 8.0, period * 8.0, seed + 307u);
}
