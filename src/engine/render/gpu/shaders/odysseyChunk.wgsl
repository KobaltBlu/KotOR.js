// MDL chunk emitters: each live particle draws one copy of the chunk model's
// mesh, scaled by the size curve, spun about the emitter's Z by
// particleRot * age, oriented with the emitter (resting chunks turn +Z onto
// the surface they stopped on) and lit by the sun and
// ambient. Colour follows the colour curve (tinted emitters take the area
// ambient). Free slots collapse outside the clip volume.
//
// Group 1: binding 0 instance params (unused), binding 1 the emitter's
// particle buffer (params header + records). Group 2: 'map'.
#include <common>

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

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

struct Particle {
  position: vec4<f32>,
  velocity: vec4<f32>,
  tail: vec4<f32>,
  inherit: vec4<f32>,
};

struct ParticleBuffer {
  emitter: EmitterParams,
  particles: array<Particle>,
};

@group(1) @binding(0) var<uniform> instanceParams: InstanceParams;
@group(1) @binding(1) var<storage, read> buffer: ParticleBuffer;

@group(2) @binding(MAP_BINDING) var mapTexture: texture_2d<f32>;
@group(2) @binding(MAP_BINDING + 1) var mapSampler: sampler;

struct VertexInput {
  @builtin(instance_index) instance: u32,
  @location(0) position: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) color: vec3<f32>,
};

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

// Rotate v by the shortest arc taking +Z onto unit n.
fn arc_from_z(n: vec3<f32>, v: vec3<f32>) -> vec3<f32> {
  let c = n.z;
  if (c < -0.9999) { return vec3<f32>(v.x, -v.y, -v.z); }
  let k = vec3<f32>(-n.y, n.x, 0.0);
  return v * c + cross(k, v) + k * dot(k, v) / (1.0 + c);
}

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  let e = buffer.emitter;
  let p = buffer.particles[input.instance];
  var out: VertexOutput;
  out.uv = input.uv;
  out.color = vec3<f32>(0.0);
  if (p.inherit.w < 0.5) {
    out.position = vec4<f32>(2.0, 2.0, 2.0, 1.0);
    return out;
  }
  let age = p.position.w;
  let maxAge = p.velocity.w;
  let percents = e.percents.xyz;
  let lifeT = select(age / maxAge, age, maxAge == -1.0);
  let size = max(over_life(select(lifeT, 1.0, maxAge == -1.0), e.sizes.xyz, percents), 0.001);
  var axisX = e.axisX.xyz;
  var axisY = e.axisY.xyz;
  var axisZ = e.axisZ.xyz;
  var spin = e.opacity.w * age;
  if (p.inherit.w > 2.5) {
    // Resting: the chunk's +Z turns onto the contact normal (velocity.xyz).
    let n = normalize(p.velocity.xyz + vec3<f32>(0.0, 0.0, 1e-6));
    axisX = arc_from_z(n, vec3<f32>(1.0, 0.0, 0.0));
    axisY = arc_from_z(n, vec3<f32>(0.0, 1.0, 0.0));
    axisZ = n;
    spin = 0.0;
  }
  let c = cos(spin);
  let s = sin(spin);
  let local = vec3<f32>(c * input.position.x - s * input.position.y, s * input.position.x + c * input.position.y, input.position.z);
  let localNormal = vec3<f32>(c * input.normal.x - s * input.normal.y, s * input.normal.x + c * input.normal.y, input.normal.z);
  let world = p.position.xyz + (axisX * local.x + axisY * local.y + axisZ * local.z) * size;
  let normal = normalize(axisX * localNormal.x + axisY * localNormal.y + axisZ * localNormal.z);
  out.position = frame.viewProjection * vec4<f32>(world, 1.0);

  let rgb = vec3<f32>(
    over_life(lifeT, vec3<f32>(e.colorStart.x, e.colorMid.x, e.colorEnd.x), percents),
    over_life(lifeT, vec3<f32>(e.colorStart.y, e.colorMid.y, e.colorEnd.y), percents),
    over_life(lifeT, vec3<f32>(e.colorStart.z, e.colorMid.z, e.colorEnd.z), percents));
  let tint = select(vec3<f32>(1.0), e.tint.rgb, e.axisZ.w > 0.5);
  let sun = frame.sunColor.rgb * max(dot(normal, frame.sunDirection.xyz), 0.0) * frame.sunDirection.w;
  out.color = rgb * tint * (frame.ambientColor.rgb + sun) * e.colorStart.w;
  return out;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  let texel = textureSample(mapTexture, mapSampler, input.uv);
  if (texel.a < 0.5) { discard; }
#ifdef DISTORTION_MASK
  return vec4<f32>(1.0);
#else
  return vec4<f32>(input.color * texel.rgb, 1.0);
#endif
}
