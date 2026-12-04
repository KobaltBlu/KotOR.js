// How bright a cube map is as a reflective surface sees it: the mean
// luminance of 256 directions spread evenly over the sphere, or over the
// hemisphere around job.normal when job.normal.w is 1. Each texel counts at
// most 1, as an 8-bit envmap holds. Sampled at the mip whose faces are about
// 8 texels across, so a few bright texels do not swing the answer.
//
// Writes (weighted luminance sum, weight sum) to results[job.slot].
struct MeasureJob {
  normal: vec4<f32>,
  slot: vec4<u32>,
};

@group(0) @binding(0) var cube: texture_cube<f32>;
@group(0) @binding(1) var cubeSampler: sampler;
@group(0) @binding(2) var<uniform> job: MeasureJob;
@group(0) @binding(3) var<storage, read_write> results: array<vec2<f32>>;

const COUNT = 256u;
const GOLDEN_ANGLE = 2.39996323;
const LUMINANCE = vec3<f32>(0.2126, 0.7152, 0.0722);

var<workgroup> sums: array<vec2<f32>, 256>;

@compute @workgroup_size(256)
fn main(@builtin(local_invocation_index) i: u32) {
  let z = 1.0 - (f32(i) + 0.5) * 2.0 / f32(COUNT);
  let ring = sqrt(max(0.0, 1.0 - z * z));
  let phi = f32(i) * GOLDEN_ANGLE;
  let d = vec3<f32>(cos(phi) * ring, sin(phi) * ring, z);
  let size = f32(textureDimensions(cube).x);
  let level = clamp(log2(size / 8.0), 0.0, f32(textureNumLevels(cube) - 1u));
  let c = min(textureSampleLevel(cube, cubeSampler, d, level).rgb, vec3<f32>(1.0));
  let w = select(1.0, select(0.0, 1.0, dot(d, job.normal.xyz) > 0.0), job.normal.w > 0.5);
  sums[i] = vec2<f32>(dot(c, LUMINANCE) * w, w);
  workgroupBarrier();
  for (var stride = COUNT / 2u; stride > 0u; stride = stride / 2u) {
    if (i < stride) { sums[i] = sums[i] + sums[i + stride]; }
    workgroupBarrier();
  }
  if (i == 0u) { results[job.slot.x] = sums[0]; }
}
