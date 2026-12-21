// How bright a glass reflection is, as a fallback for glass whose room has
// no measured probe: the mean luminance of every texel of one small mip (at
// most 64 across) that the reflection drew. Texels left black (nothing
// drawn there: rooms the glass does not see) are left out, so the share of
// the view the window takes up does not move the answer. Each texel counts
// at most 1, as an 8-bit envmap holds.
//
// Writes (luminance sum, texels counted) to results[job.x], from mip job.y.

@group(0) @binding(0) var reflection: texture_2d<f32>;
@group(0) @binding(1) var<uniform> job: vec4<u32>;
@group(0) @binding(2) var<storage, read_write> results: array<vec2<f32>>;

const THREADS = 64u;
const LUMINANCE = vec3<f32>(0.2126, 0.7152, 0.0722);
// Below this a texel counts as not drawn.
const UNDRAWN = 1e-3;

var<workgroup> sums: array<vec2<f32>, 64>;

@compute @workgroup_size(64)
fn main(@builtin(local_invocation_index) i: u32) {
  let level = job.y;
  let size = textureDimensions(reflection, level);
  let count = size.x * size.y;
  var sum = vec2<f32>(0.0);
  for (var t = i; t < count; t = t + THREADS) {
    let l = dot(min(textureLoad(reflection, vec2<u32>(t % size.x, t / size.x), level).rgb, vec3<f32>(1.0)), LUMINANCE);
    if (l >= UNDRAWN) { sum = sum + vec2<f32>(l, 1.0); }
  }
  sums[i] = sum;
  workgroupBarrier();
  for (var stride = THREADS / 2u; stride > 0u; stride = stride / 2u) {
    if (i < stride) { sums[i] = sums[i] + sums[i + stride]; }
    workgroupBarrier();
  }
  if (i == 0u) { results[job.x] = sums[0]; }
}
