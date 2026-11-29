// General-purpose material: colour x optional texture x optional vertex
// colour, optional sun/ambient lighting, linear fog.
#include <common>
#include <fog>
#include <objects>

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

#ifdef USE_MAP
@group(2) @binding(0) var mapTexture: texture_2d<f32>;
@group(2) @binding(1) var mapSampler: sampler;
#endif

override USE_LIGHTING: bool = true;

struct VertexInput {
  @builtin(instance_index) instance: u32,
  @location(0) position: vec3<f32>,
#ifdef USE_NORMAL
  @location(1) normal: vec3<f32>,
#endif
#ifdef USE_UV
  @location(2) uv: vec2<f32>,
#endif
#ifdef USE_COLOR
  @location(3) color: vec4<f32>,
#endif
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) worldPosition: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) color: vec4<f32>,
  @location(4) @interpolate(flat) materialIndex: u32,
};

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  let object = objects[input.instance];
  let world = object.model * vec4<f32>(input.position, 1.0);
  var out: VertexOutput;
  out.position = frame.viewProjection * world;
  out.worldPosition = world.xyz;
  out.normal = vec3<f32>(0.0, 0.0, 1.0);
  out.uv = vec2<f32>(0.0);
  out.color = vec4<f32>(1.0);
  out.materialIndex = object.materialIndex;
#ifdef USE_NORMAL
  out.normal = normalize((object.normal * vec4<f32>(input.normal, 0.0)).xyz);
#endif
#ifdef USE_UV
  out.uv = input.uv;
#endif
#ifdef USE_COLOR
  out.color = input.color;
#endif
  return out;
}

@fragment
fn fs_main(input: VertexOutput, @builtin(front_facing) frontFacing: bool) -> @location(0) vec4<f32> {
  let material = materials[input.materialIndex];
  var color = material.color * input.color;
#ifdef USE_MAP
  color = color * textureSample(mapTexture, mapSampler, input.uv);
#endif
  if (material.params0.x > 0.0 && color.a < material.params0.x) { discard; }

  var rgb = color.rgb;
#ifdef USE_NORMAL
  if (USE_LIGHTING) {
    let n = select(-input.normal, input.normal, frontFacing);
    var light = frame.ambientColor.rgb;
    if (frame.sunDirection.w > 0.5) {
      light += frame.sunColor.rgb * max(dot(normalize(n), normalize(frame.sunDirection.xyz)), 0.0);
    }
    rgb = rgb * light;
  }
#endif

  let distance = length(input.worldPosition - frame.cameraPosition.xyz);
  rgb = apply_fog(rgb, input.position.xy, distance);
  return vec4<f32>(rgb, color.a);
}
