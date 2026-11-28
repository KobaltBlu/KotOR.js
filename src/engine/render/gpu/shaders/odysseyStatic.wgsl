// Odyssey geometry: diffuse texture times baked lightmap (area rooms), or,
// with USE_LIGHTING, times the irradiance of the area ambient, the sun and
// the object's selected point lights, plus self-illumination (OpenGL FFP
// style: (direct + indirect) * albedo + selfIllum * albedo). Unlit diffuse
// otherwise. With USE_SHADOWS (rooms, doors) the result is darkened by the
// frame's shadow maps.
//
// USE_ENVMAP adds a cube map reflection (world-space reflect of the view
// ray) masked by the diffuse texture's alpha: rgb += env * (1 - texAlpha).
// USE_ANIMATED_UV scrolls UVs by the MDL animated-UV offset and jitter.
//
// Material params: params0 x alphaTest, y lightmap layer, z 1 = ignore the
// diffuse texture's alpha; params1 rgb self-illumination colour, w envmap
// alpha; params2 xy animated UV offset, z jitter, w jitter phase.
//
// Bind group 2 holds the material's textures sorted by slot name:
// 'envMap' (texture_cube), 'lightmap' (texture_2d_array), then 'map'.
#include <common>
#include <objects>
#ifdef USE_LIGHTING
#include <lights>
#endif
#ifdef USE_SHADOWS
#include <shadows>
#endif

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

#ifdef USE_ENVMAP
@group(2) @binding(0) var envTexture: texture_cube<f32>;
@group(2) @binding(1) var envSampler: sampler;
#ifdef USE_LIGHTMAP
@group(2) @binding(2) var lightmapTexture: texture_2d_array<f32>;
@group(2) @binding(3) var lightmapSampler: sampler;
@group(2) @binding(4) var mapTexture: texture_2d<f32>;
@group(2) @binding(5) var mapSampler: sampler;
#else
@group(2) @binding(2) var mapTexture: texture_2d<f32>;
@group(2) @binding(3) var mapSampler: sampler;
#endif
#else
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
#endif

#ifdef USE_ANIMATED_UV
fn uv_rand(co: vec2<f32>) -> f32 {
  return fract(sin(dot(co, vec2<f32>(12.9898, 78.233))) * 43758.5453);
}

// MDL animated UVs: scroll by the accumulated offset, plus a jitter that
// eases between random offsets per whole phase step.
fn animate_uv(p: vec2<f32>, params: vec4<f32>) -> vec2<f32> {
  let base = p + params.xy;
  let jitter = params.z;
  if (jitter == 0.0) { return base; }
  let step = floor(params.w);
  let a = vec2<f32>(uv_rand(p + step), uv_rand(p.yx + step));
  let b = vec2<f32>(uv_rand(p + step + 1.0), uv_rand(p.yx + step + 1.0));
  return base + (mix(a, b, fract(params.w)) * jitter - jitter * 0.5);
}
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
#ifdef USE_ANIMATED_UV
  out.uv = animate_uv(input.uv, materials[object.materialIndex].params2);
#endif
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
  // Diffuse alpha before it is ignored or multiplied: the envmap mask.
  var textureAlpha = 1.0;
#ifdef USE_MAP
  var texel = textureSample(mapTexture, mapSampler, input.uv);
  textureAlpha = texel.a;
  if (material.params0.z > 0.5) { texel.a = 1.0; }
  color = color * texel;
#endif
#ifdef USE_ENVMAP
  let viewRay = normalize(input.worldPosition - frame.cameraPosition.xyz);
  let reflected = reflect(viewRay, normalize(input.normal));
  let env = textureSample(envTexture, envSampler, reflected).rgb;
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
#ifdef USE_ENVMAP
  rgb = rgb + env * (1.0 - textureAlpha);
  color.a = color.a * material.params1.w;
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
