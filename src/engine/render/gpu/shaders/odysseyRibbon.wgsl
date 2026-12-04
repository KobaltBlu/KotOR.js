// MDL linked-trail and lightning ribbons: one instance per segment between
// neighbouring samples, a unit quad (corners in [-0.5, 0.5]) whose lower
// edge sits on sample i and upper edge on sample i + 1. A segment leaving
// the last sample of a strip collapses outside the clip volume.
//
// Each edge faces the camera: it spans size * 0.5 * sizeScale either side of
// the sample, across the strip's tangent, and is pulled back along the
// tangent by sizeY * 0.25 * sizeScale. Size, colour and alpha follow the
// emitter's start / mid / end keys over the sample's life value, clamped to
// 0..1 and kept to 8 bits. PARTICLE_ALPHA_TEST (punch-through) drops texels
// whose alpha is not above colorEnd.w; PARTICLE_FOG fogs by view distance.
//
// Group 1: binding 0 instance params (unused), binding 1 the emitter's
// ribbon buffer (params header + samples). Group 2: 'map'.
#include <common>

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
#include <odyssey_soft_particles>
#include <fog>

struct InstanceParams {
  objectIndex: u32,
  count: u32,
  pad0: u32,
  pad1: u32,
};

// Same header as odysseyParticle.wgsl.
struct EmitterParams {
  colorStart: vec4<f32>,
  colorMid: vec4<f32>,
  colorEnd: vec4<f32>,
  opacity: vec4<f32>,
  sizes: vec4<f32>,
  sizesY: vec4<f32>,
  percents: vec4<f32>,
  grid: vec4<f32>,
  axisX: vec4<f32>,
  axisY: vec4<f32>,
  axisZ: vec4<f32>,
  tint: vec4<f32>,
};

struct Sample {
  // xyz world centre, w life (0..1)
  center: vec4<f32>,
  // x size scale, y 1 = last sample of its strip, z texture v
  extra: vec4<f32>,
};

struct RibbonBuffer {
  emitter: EmitterParams,
  samples: array<Sample>,
};

@group(1) @binding(0) var<uniform> instanceParams: InstanceParams;
@group(1) @binding(1) var<storage, read> buffer: RibbonBuffer;

@group(2) @binding(MAP_BINDING) var mapTexture: texture_2d<f32>;
@group(2) @binding(MAP_BINDING + 1) var mapSampler: sampler;

struct VertexInput {
  @builtin(instance_index) instance: u32,
  @location(0) position: vec3<f32>,
  @location(2) uv: vec2<f32>,
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) color: vec4<f32>,
  @location(2) @interpolate(flat) alphaTest: f32,
  // Soft-particle fade distance (0 = hard).
  @location(3) @interpolate(flat) softness: f32,
  // Distance from the camera (fog).
  @location(4) distance: f32,
};

// A colour channel as an 8-bit vertex colour holds it.
fn to_byte(v: f32) -> f32 {
  return round(clamp(v, 0.0, 1.0) * 255.0) / 255.0;
}

fn over_life(t: f32, keys: vec3<f32>, percents: vec3<f32>) -> f32 {
  let u = clamp(t, 0.0, 1.0);
  if (percents.x >= 254.5) { return mix(keys.x, keys.z, u); }
  if (u >= percents.z) { return keys.z; }
  if (u < percents.y) {
    if (u < percents.x) { return keys.x; }
    let d = percents.y - percents.x;
    return mix(keys.x, keys.y, select(1.0, clamp((u - percents.x) / d, 0.0, 1.0), d > 1e-6));
  }
  let d = percents.z - percents.y;
  return mix(keys.y, keys.z, select(1.0, clamp((u - percents.y) / d, 0.0, 1.0), d > 1e-6));
}

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  let e = buffer.emitter;
  let first = buffer.samples[input.instance];
  var out: VertexOutput;
  out.uv = vec2<f32>(0.0);
  out.color = vec4<f32>(0.0);
  out.alphaTest = 0.0;
  out.softness = 0.0;
  out.distance = 0.0;
  if (first.extra.y > 0.5) {
    out.position = vec4<f32>(2.0, 2.0, 2.0, 1.0);
    return out;
  }
  let second = buffer.samples[input.instance + 1u];
  let upper = input.position.y > 0.0;
  let s = buffer.samples[select(input.instance, input.instance + 1u, upper)];
  let center = s.center.xyz;

  // Strip tangent at this sample: towards the next sample, or from the
  // previous one at the strip's end.
  var tangent = second.center.xyz - first.center.xyz;
  if (upper && second.extra.y < 0.5) {
    tangent = buffer.samples[input.instance + 2u].center.xyz - second.center.xyz;
  }
  let tangentLen = length(tangent);
  tangent = select(vec3<f32>(0.0, 0.0, 1.0), tangent / max(tangentLen, 1e-6), tangentLen > 1e-6);

  let percents = e.percents.xyz;
  let life = s.center.w;
  let scale = s.extra.x;
  let size = over_life(life, e.sizes.xyz, percents);
  let sizeY = select(size, over_life(life, e.sizesY.xyz, percents), e.sizes.w > 0.5);
  let toCam = normalize(frame.cameraPosition.xyz - center);
  var side = cross(tangent, toCam);
  if (length(side) < 1e-6) {
    side = cross(tangent, select(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(1.0, 0.0, 0.0), abs(tangent.z) > 0.9));
  }
  side = normalize(side);
  let world = center + side * (sign(input.position.x) * size * 0.5 * scale) - tangent * (sizeY * 0.25 * scale);
  out.position = frame.viewProjection * vec4<f32>(world, 1.0);
  out.distance = distance(world, frame.cameraPosition.xyz);

  let alpha = clamp(over_life(life, e.opacity.xyz, percents), 0.0, 1.0) * e.colorStart.w;
  let rgb = vec3<f32>(
    over_life(life, vec3<f32>(e.colorStart.x, e.colorMid.x, e.colorEnd.x), percents),
    over_life(life, vec3<f32>(e.colorStart.y, e.colorMid.y, e.colorEnd.y), percents),
    over_life(life, vec3<f32>(e.colorStart.z, e.colorMid.z, e.colorEnd.z), percents));
  let tint = select(vec3<f32>(1.0), e.tint.rgb, e.axisZ.w > 0.5);
  out.color = vec4<f32>(vec3<f32>(to_byte(rgb.r), to_byte(rgb.g), to_byte(rgb.b)) * tint, to_byte(alpha));
  out.uv = vec2<f32>(input.uv.x, 1.0 - s.extra.z);
  out.alphaTest = e.colorEnd.w;
  out.softness = e.tint.w;
  return out;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  let texel = textureSample(mapTexture, mapSampler, input.uv);
  let alpha = texel.a * input.color.a * soft_particle_fade(input.position, input.softness);
#ifdef PARTICLE_ALPHA_TEST
  if (alpha <= input.alphaTest) { discard; }
#endif
#ifdef DISTORTION_MASK
  return vec4<f32>(1.0);
#else
  var rgb = input.color.rgb * texel.rgb;
#ifdef PARTICLE_FOG
  rgb = apply_fog(rgb, input.position.xy, input.distance);
#endif
  return vec4<f32>(rgb, alpha);
#endif
}
