// Depth of field, from the opaque scene depth, in four passes:
//
// prepare:   half-size scene colour, with each texel's signed blur radius in
//            alpha (below zero in front of the focus, above it behind).
// gather:    a disc of taps per texel into two layers. The far layer takes
//            only what is blurred and behind, so nothing sharp smears into
//            the background. The near layer is what spreads out of blurred
//            things in front, with how much of the texel they cover.
// fill:      a small tent over both layers, closing the gaps between taps.
// composite: full size: the sharp picture, the far layer by the pixel's own
//            blur, then the near layer over both.
//
// Blur radii are in full-size pixels in `composite`, half-size texels elsewhere.

struct Params {
  // x, y turn depth into distance: y / (depth + x); z focus distance, w sharp depth each side of it (metres)
  lens: vec4<f32>,
  // x largest blur radius in full-size pixels
  blur: vec4<f32>,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var depthMap: texture_depth_2d;
@group(0) @binding(3) var colorMap: texture_2d<f32>;
@group(0) @binding(4) var farMap: texture_2d<f32>;
@group(0) @binding(5) var nearMap: texture_2d<f32>;

const RINGS = 4;
const RING_TAPS = 8;

struct Layers {
  // rgb colour, a the texel's own blur radius
  @location(0) far: vec4<f32>,
  // rgb colour times coverage, a coverage
  @location(1) near: vec4<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
  let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

// The signed blur radius at a depth, as a share of the largest.
fn blur_at(depth: f32) -> f32 {
  let distance = abs(params.lens.y) / max(abs(depth + params.lens.x), 1e-7);
  let off = distance - params.lens.z;
  let outside = max(abs(off) - params.lens.w, 0.0);
  return sign(off) * min(outside / max(distance, 1e-3), 1.0);
}

fn load_blur(texel: vec2<i32>) -> f32 {
  let last = vec2<i32>(textureDimensions(depthMap)) - 1;
  return blur_at(textureLoad(depthMap, clamp(texel, vec2<i32>(0), last), 0));
}

@fragment
fn prepare(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let base = vec2<i32>(position.xy) * 2;
  let last = vec2<i32>(textureDimensions(colorMap)) - 1;
  var blurs = array<f32, 4>();
  var farthest = -2.0;
  for (var i = 0; i < 4; i++) {
    blurs[i] = load_blur(base + vec2<i32>(i & 1, i >> 1));
    farthest = max(farthest, blurs[i]);
  }
  // Across an edge, keep to the farther side: the nearer one has its own sharp pixels.
  var sum = vec3<f32>(0.0);
  var total = 0.0;
  for (var i = 0; i < 4; i++) {
    let weight = max(1.0 - (farthest - blurs[i]) * 8.0, 0.0);
    sum += textureLoad(colorMap, min(base + vec2<i32>(i & 1, i >> 1), last), 0).rgb * weight;
    total += weight;
  }
  return vec4<f32>(sum / total, farthest * params.blur.x * 0.5);
}

@fragment
fn gather(@builtin(position) position: vec4<f32>) -> Layers {
  let texel = 1.0 / vec2<f32>(textureDimensions(colorMap));
  let uv = position.xy * texel;
  let reach = max(params.blur.x * 0.5, 1.0);
  let center = textureSampleLevel(colorMap, linearSampler, uv, 0.0);
  let own = center.a;

  var far = vec3<f32>(0.0);
  var farTotal = 0.0;
  if (own > 0.5) { far = center.rgb; farTotal = 1.0; }
  var near = vec3<f32>(0.0);
  var nearTotal = 0.0;
  var cover = 0.0;
  if (own < -0.5) {
    let weight = reach * reach / (own * own);
    near = center.rgb * weight; nearTotal = weight; cover = weight;
  }
  var taps = 1.0;
  for (var ring = 1; ring <= RINGS; ring++) {
    let radius = f32(ring) / f32(RINGS) * reach;
    let count = ring * RING_TAPS;
    for (var i = 0; i < count; i++) {
      let angle = (f32(i) + 0.5 * f32(ring & 1)) / f32(count) * 6.2831853;
      let tap = textureSampleLevel(colorMap, linearSampler, uv + vec2<f32>(cos(angle), sin(angle)) * radius * texel, 0.0);
      taps += 1.0;
      if (tap.a < -0.5) {
        // A thing in front spreads its light over a disc of its own blur.
        let weight = smoothstep(radius - 1.0, radius + 1.0, -tap.a) * reach * reach / (tap.a * tap.a);
        near += tap.rgb * weight; nearTotal += weight; cover += weight;
      }
      if (own > 0.5) {
        // Something farther back spreads no wider here than this texel does.
        let size = min(tap.a, own);
        if (tap.a > 0.5) {
          let weight = smoothstep(radius - 1.0, radius + 1.0, size);
          far += tap.rgb * weight; farTotal += weight;
        }
      } else if (tap.a > own + 0.5) {
        // Sharp or in front: the far layer holds what lies behind, for the edges.
        let weight = 1.0 / (1.0 + radius * radius);
        far += tap.rgb * weight; farTotal += weight;
      }
    }
  }
  var out: Layers;
  out.far = vec4<f32>(select(center.rgb, far / max(farTotal, 1e-5), farTotal > 0.0), own);
  let coverage = clamp(cover / taps, 0.0, 1.0);
  out.near = vec4<f32>(near / max(nearTotal, 1e-5) * coverage, coverage);
  return out;
}

@fragment
fn fill(@builtin(position) position: vec4<f32>) -> Layers {
  let texel = 1.0 / vec2<f32>(textureDimensions(farMap));
  let uv = position.xy * texel;
  let gap = max(params.blur.x * 0.5 / f32(RINGS) * 0.5, 0.5);
  let own = textureSampleLevel(farMap, linearSampler, uv, 0.0).a;
  let farGap = min(gap, abs(own));
  var far = vec3<f32>(0.0);
  var farTotal = 0.0;
  var near = vec4<f32>(0.0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let at = vec2<f32>(f32(x), f32(y));
      let weight = f32((2 - abs(x)) * (2 - abs(y)));
      near += textureSampleLevel(nearMap, linearSampler, uv + at * gap * texel, 0.0) * weight / 16.0;
      let tap = textureSampleLevel(farMap, linearSampler, uv + at * farGap * texel, 0.0);
      // Blurred background never takes in the sharp or nearer texels beside it.
      let same = select(1.0, step(0.5, tap.a), own > 0.5);
      far += tap.rgb * weight * same;
      farTotal += weight * same;
    }
  }
  var out: Layers;
  out.far = vec4<f32>(far / max(farTotal, 1e-5), own);
  out.near = near;
  return out;
}

@fragment
fn composite(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let pixel = vec2<i32>(position.xy);
  let uv = position.xy / vec2<f32>(textureDimensions(colorMap));
  let source = textureLoad(colorMap, pixel, 0);
  // Depth steps from one thing to the next in a single pixel. Averaged over the
  // pixels around, the outline keeps the smooth edge the scene colour has.
  var blurred = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let own = abs(load_blur(pixel + vec2<i32>(x, y))) * params.blur.x;
      blurred += smoothstep(0.5, 2.0, own) * f32((2 - abs(x)) * (2 - abs(y))) / 16.0;
    }
  }
  let far = textureSampleLevel(farMap, linearSampler, uv, 0.0).rgb;
  let near = textureSampleLevel(nearMap, linearSampler, uv, 0.0);
  let base = mix(source.rgb, far, blurred);
  return vec4<f32>(base * (1.0 - near.a) + near.rgb, source.a);
}
