// Odyssey geometry: diffuse texture times baked lightmap (area rooms), or,
// with USE_LIGHTING, times the irradiance of the area ambient, the sun and
// the object's selected point lights, plus self-illumination (OpenGL FFP
// style: (direct + indirect) * albedo + selfIllum * albedo). Unlit diffuse
// otherwise. With USE_SHADOWS (rooms, doors) the result is darkened by the
// frame's shadow maps.
//
// Material params: params0 x alphaTest, y lightmap layer, z 1 = ignore the
// diffuse texture's alpha; params1 rgb self-illumination colour.
//
// Bind group 2 holds the material's textures sorted by slot name:
// 'lightmap' (texture_2d_array) then 'map'.
#include <common>
#include <objects>
#ifdef USE_LIGHTING
#include <lights>
#endif
#ifdef USE_SHADOWS
#include <shadows>
#endif

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

#ifdef USE_LIGHTMAP
@group(2) @binding(0) var lightmapTexture: texture_2d_array<f32>;
@group(2) @binding(1) var lightmapSampler: sampler;
#ifdef USE_MAP
@group(2) @binding(2) var mapTexture: texture_2d<f32>;
@group(2) @binding(3) var mapSampler: sampler;
#endif
#else
#ifdef USE_MAP
@group(2) @binding(0) var mapTexture: texture_2d<f32>;
@group(2) @binding(1) var mapSampler: sampler;
#endif
#endif

struct VertexInput {
  @builtin(instance_index) instance: u32,
  @location(0) position: vec3<f32>,
#ifdef USE_NORMAL
  @location(1) normal: vec3<f32>,
#endif
#ifdef USE_UV
  @location(2) uv: vec2<f32>,
#endif
#ifdef USE_LIGHTMAP
  @location(3) uv1: vec2<f32>,
#endif
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) worldPosition: vec3<f32>,
  @location(1) uv: vec2<f32>,
  @location(2) uv1: vec2<f32>,
  @location(3) @interpolate(flat) materialIndex: u32,
  @location(4) normal: vec3<f32>,
  @location(5) @interpolate(flat) instance: u32,
};

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  let object = objects[input.instance];
  let world = object.model * vec4<f32>(input.position, 1.0);
  var out: VertexOutput;
  out.position = frame.viewProjection * world;
  out.worldPosition = world.xyz;
  out.uv = vec2<f32>(0.0);
  out.uv1 = vec2<f32>(0.0);
  out.materialIndex = object.materialIndex;
  out.instance = input.instance;
  out.normal = vec3<f32>(0.0, 0.0, 1.0);
#ifdef USE_NORMAL
  out.normal = (object.normal * vec4<f32>(input.normal, 0.0)).xyz;
#endif
#ifdef USE_UV
  out.uv = input.uv;
#endif
#ifdef USE_LIGHTMAP
  out.uv1 = input.uv1;
#endif
  return out;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  let material = materials[input.materialIndex];
  var color = material.color;
  // Sample everything before any discard (derivatives need uniform control flow).
#ifdef USE_MAP
  var texel = textureSample(mapTexture, mapSampler, input.uv);
  if (material.params0.z > 0.5) { texel.a = 1.0; }
  color = color * texel;
#endif
#ifdef USE_LIGHTMAP
  let layer = i32(material.params0.y + 0.5);
  let irradiance = textureSample(lightmapTexture, lightmapSampler, input.uv1, layer).rgb;
#endif
  if (material.params0.x > 0.0 && color.a < material.params0.x) { discard; }

  var rgb = color.rgb;
#ifdef USE_LIGHTMAP
  rgb = rgb * irradiance;
#else
#ifdef USE_LIGHTING
  let object = objects[input.instance];
  let n = normalize(input.normal);
  var light = frame.ambientColor.rgb;
  if (frame.sunDirection.w > 0.5) {
    light += frame.sunColor.rgb * max(dot(n, normalize(frame.sunDirection.xyz)), 0.0);
  }
  light += object_light_irradiance(object, input.worldPosition, n);
  rgb = rgb * (light + material.params1.rgb);
#endif
#endif
#ifdef USE_SHADOWS
  var flatLightmapped = false;
#ifdef USE_LIGHTMAP
  flatLightmapped = true;
#endif
  rgb = rgb * shadow_factor(input.worldPosition, normalize(input.normal), flatLightmapped);
#endif
  let distance = length(input.worldPosition - frame.cameraPosition.xyz);
  rgb = mix(rgb, frame.fogColor.rgb, fog_factor(frame, distance));
  return vec4<f32>(rgb, color.a);
}
