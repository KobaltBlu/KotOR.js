// MDL chunk emitters: each live particle draws one copy of the chunk model's
// mesh, scaled by the size curve, spun about the emitter's Z by
// particleRot x time, oriented with the emitter (resting chunks turn +Z onto
// the surface they stopped on) and lit by the sun and
// ambient. Colour follows the colour curve. Free slots collapse outside the clip volume.
//
// Group 1: binding 0 instance params (unused), binding 1 the emitter's
// particle buffer (params header + records). Group 2: 'map'.
#include <common>

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
#include <odyssey_particle_records>

struct InstanceParams {
  objectIndex: u32,
  count: u32,
  pad0: u32,
  pad1: u32,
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
  let life = e.axisZ.w;
  let percents = e.percents.xyz;
  let lifeT = life_fraction(age, life);
  let size = max(over_life(lifeT, life, e.sizes.xyz, percents), 0.001);
  var axisX = e.axisX.xyz;
  var axisY = e.axisY.xyz;
  var axisZ = e.axisZ.xyz;
  var spin = p.spin.x;
  if (p.inherit.w > 2.5) {
    // Resting: the chunk's +Z turns onto the surface.
    axisX = quat_rotate(p.rotation, vec3<f32>(1.0, 0.0, 0.0));
    axisY = quat_rotate(p.rotation, vec3<f32>(0.0, 1.0, 0.0));
    axisZ = quat_rotate(p.rotation, vec3<f32>(0.0, 0.0, 1.0));
    spin = 0.0;
  }
  let c = cos(spin);
  let s = sin(spin);
  let local = vec3<f32>(c * input.position.x - s * input.position.y, s * input.position.x + c * input.position.y, input.position.z);
  let localNormal = vec3<f32>(c * input.normal.x - s * input.normal.y, s * input.normal.x + c * input.normal.y, input.normal.z);
  let world = p.position.xyz + (axisX * local.x + axisY * local.y + axisZ * local.z) * size;
  let normal = normalize(axisX * localNormal.x + axisY * localNormal.y + axisZ * localNormal.z);
  out.position = frame.viewProjection * vec4<f32>(world, 1.0);

  let rgb = clamp(vec3<f32>(
    over_life(lifeT, life, vec3<f32>(e.colorStart.x, e.colorMid.x, e.colorEnd.x), percents),
    over_life(lifeT, life, vec3<f32>(e.colorStart.y, e.colorMid.y, e.colorEnd.y), percents),
    over_life(lifeT, life, vec3<f32>(e.colorStart.z, e.colorMid.z, e.colorEnd.z), percents)), vec3<f32>(0.0), vec3<f32>(1.0));
  let sun = frame.sunColor.rgb * max(dot(normal, frame.sunDirection.xyz), 0.0) * frame.sunDirection.w;
  out.color = rgb * (frame.ambientColor.rgb + sun) * e.colorStart.w;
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
