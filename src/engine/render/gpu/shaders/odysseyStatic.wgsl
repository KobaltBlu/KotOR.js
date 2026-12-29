// Odyssey geometry: diffuse texture times baked lightmap (area rooms), or,
// with USE_LIGHTING, times the irradiance of the area ambient, the sun and
// the object's selected point lights, plus self-illumination (OpenGL FFP
// style: (direct + indirect) * albedo + selfIllum * albedo). Unlit diffuse
// otherwise. With USE_SHADOWS (rooms) the result is darkened by the
// frame's shadow map.
//
// USE_ENVMAP adds a cube map reflection (world-space reflect of the view
// ray) masked by the diffuse texture's alpha: rgb += env * (1 - texAlpha).
// USE_ANIMATED_UV scrolls UVs by the MDL animated-UV offset and jitter.
// USE_NORMALMAP (tangent-space normal map) / USE_BUMPMAP (height map)
// perturb the normal reflections use. A normal map leans along the directions
// the model stores (USE_BUMP_FRAME) or ones from screen-space derivatives.
// BUMPED also shades and shines the scene's bump light through it.
// USE_WATER draws only the reflection, as strong as the water alpha, or (at a
// water alpha of 1) the texture with the reflection added; the result is
// premultiplied and blended over the scene, with the fog over both. With
// USE_WATER_ENHANCED (the Enhanced Water option) the same water shades with
// moving waves, Fresnel reflection, sun glints and depth-based clarity and
// shore foam instead (odysseyWater.wgsl; reads the frame's scene depth).
// USE_PLANAR_REFLECTION (water, the Water Reflections option) takes the
// reflection from 'reflectionMap', the scene rendered from the camera
// mirrored in the water plane (params5: normal xyz, constant w), at this
// pixel mirrored left to right and rippled by the water normal, in place of
// the envmap, where the water lies in that plane. Glass (not water, the Glass
// Reflections option) takes it the same way, unrippled and all over: it gets
// the reflection only when all of it lies in the mirrored plane, scaled by
// params3.y (unused by glass) to the brightness of the envmap it stands in for.
// USE_HOLOGRAM (creature Hologram flag) replaces the result with the grey of
// the diffuse times the hologram texture ('holoMap'), looked up by the
// reflected view direction and added over a scene dimmed by its alpha.
// USE_ENVMAP_SPHERE (with USE_ENVMAP): the envmap is a flat picture.
// USE_ENVMAP_MIX mixes the texture and its envmap by the texture's alpha
// instead of adding the envmap to it.
// USE_FORCE_SHIELD pushes vertices 0.02 out along their normals (the
// bumped-out force shield shell drawn over a body part).
// USE_LIGHTMAP_LIGHTING (with USE_LIGHTMAP and USE_LIGHTING: runtime-baked
// placeables) adds the object's point lights and self-illumination to the
// baked irradiance, saturating at white. Otherwise lightmapped surfaces add the frame's
// lightmap light set (faded dynamic-only lights) to the bake.
// USE_ROOM_LIGHTS (lit static geometry) shades with the frame's global light
// set instead of the object's.
// USE_STATIC_LIGHT (area room meshes without a lightmap) multiplies the
// diffuse by the per-vertex light baked from the scene's static lights
// ('staticLight' attribute, self-illumination included, saturated at white).
// USE_DYNAMIC_ONLY_LIGHTS (room meshes without a lightmap that no static
// light reaches) shades with the frame's faded dynamic-only lights alone, no
// ambient, saturated at white.
// USE_DIRT (TSL) adds or subtracts the area dirt volume from the diffuse
// colour before lighting, sampled at the scrambled world position or at the
// local position offset by the UVs.
// USE_TINT (TSL's coloured doors and placeables) adds params11.rgb, -1 to 1
// per channel, to the light the surface takes.
//
// Material params: params0 x alphaTest, y lightmap layer, z 1 = ignore the
// diffuse texture's alpha; params1 rgb self-illumination colour, w envmap
// alpha; params2 xy animated UV offset, z jitter, w jitter steps; params3 x
// bump scale, y water alpha, z 1 = worldspace dirt, w dirt +1 add / -1 subtract;
// params0 w Force Sight flags (1 glow, 2 blended at 0.75), params4 rgb glow
// colour, a glow alpha.
//
// Bind group 2 holds the material's textures; the renderer passes each
// slot's binding as <SLOT>_BINDING (texture) and <SLOT>_BINDING + 1
// (sampler): 'bumpMap', 'dirtMap', 'envMap' (cube), 'lightmap' (2d array),
// 'map', 'reflectionMap'.
#include <common>
#ifndef IGNORE_FOG
#include <fog>
#endif
#include <objects>
#ifdef USE_LIGHTING
#include <lights>
#else
#ifdef USE_LIGHTMAP
#include <lights>
#else
#ifdef USE_DYNAMIC_ONLY_LIGHTS
#include <lights>
#endif
#endif
#endif
#ifdef USE_SHADOWS
#include <shadows>
#endif

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

#ifdef USE_MAP
@group(2) @binding(MAP_BINDING) var mapTexture: texture_2d<f32>;
@group(2) @binding(MAP_BINDING + 1) var mapSampler: sampler;
#endif
#ifdef USE_LIGHTMAP
@group(2) @binding(LIGHTMAP_BINDING) var lightmapTexture: texture_2d_array<f32>;
@group(2) @binding(LIGHTMAP_BINDING + 1) var lightmapSampler: sampler;
#endif
#ifdef USE_ENVMAP
#ifdef USE_ENVMAP_SPHERE
@group(2) @binding(ENVMAP_BINDING) var envTexture: texture_2d<f32>;

// Where a reflected direction falls on a flat envmap: the picture of a
// mirrored ball in front of the camera.
fn sphere_map(direction: vec3<f32>) -> vec2<f32> {
  let r = normalize((frame.view * vec4<f32>(direction, 0.0)).xyz);
  let m = 2.0 * sqrt(max(r.x * r.x + r.y * r.y + (r.z + 1.0) * (r.z + 1.0), 1e-8));
  return r.xy / m + 0.5;
}
#else
@group(2) @binding(ENVMAP_BINDING) var envTexture: texture_cube<f32>;
#endif
@group(2) @binding(ENVMAP_BINDING + 1) var envSampler: sampler;

// A room reflection probe in place of the envmap (Enhanced Graphics):
// params5 xyz box min, w brightness scale (to the envmap's); params6 xyz box
// max, w mip bias (blurrier for bumpy surfaces; 0 for envmaps); params7 xyz
// where the probe was captured, w 1 = probe. The reflection ray is followed to the room box and
// looked up from the capture point, so nearby walls reflect in the right
// place.
fn probe_direction(p: vec3<f32>, r: vec3<f32>, lo: vec4<f32>, hi: vec4<f32>, origin: vec4<f32>) -> vec3<f32> {
  if (origin.w < 0.5) { return r; }
  let tiny = vec3<f32>(1e-5);
  let ray = select(r, select(-tiny, tiny, r >= vec3<f32>(0.0)), abs(r) < tiny);
  let far = max((hi.xyz - p) / ray, (lo.xyz - p) / ray);
  let t = max(min(min(far.x, far.y), far.z), 0.0);
  return p + r * t - origin.xyz;
}
#endif
#ifdef USE_PLANAR_REFLECTION
@group(2) @binding(REFLECTIONMAP_BINDING) var reflectionTexture: texture_2d<f32>;
@group(2) @binding(REFLECTIONMAP_BINDING + 1) var reflectionSampler: sampler;

// The mirrored camera is a standard one, so its image is the reflection
// flipped left to right on screen.
fn planar_reflection(fragment: vec2<f32>, n: vec3<f32>) -> vec3<f32> {
  let screen = fragment * frame.viewport.zw;
  let uv = clamp(vec2<f32>(1.0 - screen.x, screen.y) + n.xy * 0.04, vec2<f32>(0.0), vec2<f32>(1.0));
  return textureSampleLevel(reflectionTexture, reflectionSampler, uv, 0.0).rgb;
}

#ifndef USE_WATER
// From this gain glass fades to its envmap; at GLASS_MAX_GAIN only the
// envmap shows (glassBrightness.ts: GLASS_FULL_GAIN, GLASS_MAX_GAIN).
const GLASS_FULL_GAIN = 4.0;
const GLASS_MAX_GAIN = 8.0;

// Glass reflects the room as brightly as its envmap did: params3.y is the
// gain for that, worked out on the CPU from steady measurements and eased
// (below 0 before it is known: the reflection shows as drawn). Never past a
// white envmap texel; a reflection too dark to be brought up to the envmap
// fades to the envmap (or probe).
fn glass_reflection(reflection: vec3<f32>, envmap: vec3<f32>, gain: f32) -> vec3<f32> {
  if (gain < 0.0) { return reflection; }
  let shown = min(reflection * gain, vec3<f32>(1.0));
  return mix(shown, envmap, smoothstep(GLASS_FULL_GAIN, GLASS_MAX_GAIN, gain));
}
#endif

// How much of the planar reflection applies: none on water turned away from
// the reflected plane or off it (banks and other levels share the material).
fn planar_weight(position: vec3<f32>, surface: vec3<f32>, plane: vec4<f32>) -> f32 {
  let facing = smoothstep(0.9, 0.98, dot(surface, plane.xyz));
  let onPlane = 1.0 - smoothstep(0.1, 0.3, abs(dot(plane.xyz, position) + plane.w));
  return facing * onPlane;
}
#endif
#ifdef USE_DIRT
@group(2) @binding(DIRTMAP_BINDING) var dirtTexture: texture_3d<f32>;
@group(2) @binding(DIRTMAP_BINDING + 1) var dirtSampler: sampler;
#endif
#ifdef USE_NORMALMAP
@group(2) @binding(BUMPMAP_BINDING) var bumpTexture: texture_2d<f32>;
@group(2) @binding(BUMPMAP_BINDING + 1) var bumpSampler: sampler;
#endif
#ifdef USE_BUMPMAP
@group(2) @binding(BUMPMAP_BINDING) var bumpTexture: texture_2d<f32>;
@group(2) @binding(BUMPMAP_BINDING + 1) var bumpSampler: sampler;
#endif

#ifdef USE_DIRT
// Where a vertex samples the dirt volume (which repeats every unit): its
// world position, scaled and mixed across axes so the volume never lines up
// with the walls; or its local position offset by its UVs.
fn dirt_coord(local: vec3<f32>, world: vec3<f32>, uv: vec2<f32>, worldspace: bool) -> vec3<f32> {
  if (!worldspace) {
    return local + vec3<f32>(uv, 0.0);
  }
  var p = world * 1.5;
  p = p * 0.25 + p.yzx;
  p = p * 0.125 + p.zxy;
  return p * 1.0675;
}
#endif
#ifdef USE_NORMALMAP
// A bump map's red leans the surface along the texture's v and its green
// along minus u. The model stores those directions per vertex (with the
// surface's own as the third); without them they come from how position and
// UV change across the screen.
#ifdef USE_BUMP_FRAME
fn perturb_normal_map(x: vec3<f32>, y: vec3<f32>, z: vec3<f32>, mapN: vec3<f32>) -> vec3<f32> {
  return normalize(x * mapN.x + y * mapN.y + z * mapN.z);
}
#else
fn perturb_normal_map(position: vec3<f32>, n: vec3<f32>, uv: vec2<f32>, mapN: vec3<f32>) -> vec3<f32> {
  let q0 = dpdx(position);
  let q1 = dpdy(position);
  let st0 = dpdx(uv);
  let st1 = dpdy(uv);
  let q1perp = cross(q1, n);
  let q0perp = cross(n, q0);
  let alongU = q1perp * st0.x + q0perp * st1.x;
  let alongV = q1perp * st0.y + q0perp * st1.y;
  let det = max(dot(alongU, alongU), dot(alongV, alongV));
  // Screen y runs down, which turns both directions around.
  let scale = select(inverseSqrt(det), 0.0, det == 0.0) * sign(dot(q0, q1perp));
  return normalize(alongV * (mapN.x * scale) - alongU * (mapN.y * scale) + n * mapN.z);
}
#endif
#endif

#ifdef USE_BUMPMAP
// Height-map bump: slope of the scaled height along the screen derivatives.
fn perturb_bump(position: vec3<f32>, n: vec3<f32>, height: f32, heightX: f32, heightY: f32, scale: f32) -> vec3<f32> {
  let dBx = scale * (heightX - height);
  let dBy = scale * (heightY - height);
  let sigmaX = dpdx(position);
  let sigmaY = dpdy(position);
  let r1 = cross(sigmaY, n);
  let r2 = cross(n, sigmaX);
  let det = dot(sigmaX, r1);
  let grad = sign(det) * (dBx * r1 + dBy * r2);
  return normalize(abs(det) * n - grad);
}
#endif

#ifdef USE_WATER_ENHANCED
#include <odyssey_soft_particles>
#include <odyssey_water>
#endif

#ifdef USE_HOLOGRAM
#ifdef USE_HOLO_TEXTURE
@group(2) @binding(HOLOMAP_BINDING) var holoTexture: texture_2d<f32>;
@group(2) @binding(HOLOMAP_BINDING + 1) var holoSampler: sampler;
#endif

// Premultiplied: the light it adds, and how much of the scene behind it hides.
fn hologram(albedo: vec3<f32>, holo: vec4<f32>, forceSight: bool) -> vec4<f32> {
  let light = dot(albedo, LUMINANCE) * holo.rgb;
  if (forceSight) {
    // Force Sight only adds its grey to the scene.
    return vec4<f32>(vec3<f32>(dot(light, LUMINANCE) * holo.a * 0.75), 0.0);
  }
  return vec4<f32>(light, 1.0 - holo.a);
}
#endif

#ifdef USE_ANIMATED_UV
// A random number in [0, 1) for a vertex at one step of its walk.
fn uv_rand(vertex: u32, step: u32, axis: u32) -> f32 {
  var h = vertex * 747796405u + step * 2891336453u + axis * 277803737u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  h = (h >> 22u) ^ h;
  return f32(h >> 8u) / 16777216.0;
}

// How many steps of a vertex's walk are replayed. Each step can cross half
// the range, so where the walk is now hardly depends on where it was this
// many steps ago.
const UV_WALK_STEPS = 12u;

// MDL animated UVs: scroll by the accumulated offset, and let each vertex
// wander about it as the game does: a random walk that moves by up to half
// the jitter either way per step and stays within half the jitter of the
// scrolled UV. The walk is replayed from a hash of the vertex and step, so
// it needs no state; between whole steps it eases from one to the next.
fn animate_uv(p: vec2<f32>, params: vec4<f32>, vertex: u32) -> vec2<f32> {
  let base = p + params.xy;
  let jitter = params.z;
  if (jitter == 0.0) { return base; }
  let half = jitter * 0.5;
  let now = u32(params.w);
  let first = now - UV_WALK_STEPS;
  var walk = (vec2<f32>(uv_rand(vertex, first, 0u), uv_rand(vertex, first, 1u)) - 0.5) * jitter;
  var previous = walk;
  for (var i = 1u; i <= UV_WALK_STEPS + 1u; i = i + 1u) {
    previous = walk;
    let step = first + i;
    let nudge = (vec2<f32>(uv_rand(vertex, step, 0u), uv_rand(vertex, step, 1u)) - 0.5) * jitter;
    walk = clamp(walk + nudge, vec2<f32>(-half), vec2<f32>(half));
  }
  return base + mix(previous, walk, fract(params.w));
}
#endif

// Force Sight greyscale weights.
const LUMINANCE = vec3<f32>(0.3, 0.59, 0.11);

struct VertexInput {
  @builtin(instance_index) instance: u32,
  @builtin(vertex_index) vertex: u32,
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
#ifdef USE_STATIC_LIGHT
  @location(4) staticLight: vec3<f32>,
#endif
#ifdef USE_BUMP_FRAME
  @location(5) bumpX: vec3<f32>,
  @location(6) bumpY: vec3<f32>,
  @location(7) bumpZ: vec3<f32>,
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
#ifdef USE_DIRT
  @location(6) dirtCoord: vec3<f32>,
#endif
#ifdef USE_STATIC_LIGHT
  @location(7) staticLight: vec3<f32>,
#endif
#ifdef USE_BUMP_FRAME
  @location(8) bumpX: vec3<f32>,
  @location(9) bumpY: vec3<f32>,
  @location(10) bumpZ: vec3<f32>,
#endif
};

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  let object = objects[input.instance];
  var position = input.position;
#ifdef USE_FORCE_SHIELD
#ifdef USE_NORMAL
  position = position + input.normal * 0.02;
#endif
#endif
  let world = object.model * vec4<f32>(position, 1.0);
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
#ifdef USE_BUMP_FRAME
  out.bumpX = (object.normal * vec4<f32>(input.bumpX, 0.0)).xyz;
  out.bumpY = (object.normal * vec4<f32>(input.bumpY, 0.0)).xyz;
  out.bumpZ = (object.normal * vec4<f32>(input.bumpZ, 0.0)).xyz;
#endif
#ifdef USE_UV
  out.uv = input.uv;
#ifdef USE_ANIMATED_UV
  out.uv = animate_uv(input.uv, materials[object.materialIndex].params2, input.vertex);
#endif
#endif
#ifdef USE_LIGHTMAP
  out.uv1 = input.uv1;
#endif
#ifdef USE_STATIC_LIGHT
  out.staticLight = input.staticLight;
#endif
#ifdef USE_DIRT
  out.dirtCoord = dirt_coord(position, world.xyz, out.uv, materials[object.materialIndex].params3.z > 0.5);
#endif
  return out;
}

// The surface normal and reflectivity shade_fragment settles on, for the
// scene normals target (WRITE_NORMALS).
// Normal change per pixel (radians, roughly) over which screen-space
// reflections fade out (screenReflectivity.ts: SSR_CURVATURE_START, _END).
const SSR_CURVATURE_START = 0.03;
const SSR_CURVATURE_END = 0.12;
var<private> surfaceNormal: vec3<f32>;
var<private> surfaceReflectivity: f32;
// How bright the envmap is around the reflected direction (luminance of a
// soft mip): screen-space reflections are held to it.
var<private> surfaceEnvLight: f32;
// The envmap mip it is read from: soft enough to follow the envmap's light,
// not its texels (GpuScreenSpace.ts: ENV_LIGHT_LEVEL).
const ENV_LIGHT_LEVEL = 4.0;

// The surface's own glow: its self-illumination colour, or white for decals.
fn surface_emission(material: MaterialData) -> vec3<f32> {
  return select(material.params1.rgb, vec3<f32>(1.0), material.params8.w > 0.5);
}

#ifdef BUMPED
struct BumpLight {
  diffuse: vec3<f32>,
  shine: vec3<f32>,
};

// The scene's bump light through the bump map: what it adds to the surface's
// light, and its shine toward the eye. `exponent` narrows the shine.
fn bump_light(input: VertexOutput, material: MaterialData, bump: vec3<f32>, exponent: f32) -> BumpLight {
  var sum = BumpLight(vec3<f32>(0.0), vec3<f32>(0.0));
  let eye = normalize(frame.cameraPosition.xyz - input.worldPosition);
  for (var i = 0u; i < frame.bumpLights.y; i++) {
    let light = lights[light_list_index(frame.bumpLights.x, i)];
    let toLight = light.position.xyz - input.worldPosition;
    let d = length(toLight);
    let color = light.color.rgb * select(0.0, 1.0 / (1.0 + light.position.w * d * d), light.position.w > 0.0);
    var l = toLight / max(d, 1e-5);
    var h = eye + l;
#ifdef USE_BUMP_FRAME
    l = vec3<f32>(dot(input.bumpX, l), dot(input.bumpY, l), dot(input.bumpZ, l));
    h = vec3<f32>(dot(input.bumpX, h), dot(input.bumpY, h), dot(input.bumpZ, h));
#endif
    sum.diffuse += color * clamp(dot(bump, l / max(length(l), 1e-5)), 0.0, 1.0);
    sum.shine += color * pow(clamp(dot(bump, h / max(length(h), 1e-5)), 0.0, 1.0), exponent);
  }
  sum.diffuse *= material.params8.rgb * material.params9.w;
  sum.shine *= material.params10.rgb;
  return sum;
}
#endif

fn shade_fragment(input: VertexOutput) -> vec4<f32> {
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
  var n = normalize(input.normal);
  // The mesh normal without bumps: every light but the scene's bump light shades with it.
  let flatNormal = n;
#ifdef USE_NORMALMAP
  let mapN = textureSample(bumpTexture, bumpSampler, input.uv).xyz * 2.0 - 1.0;
#ifdef USE_BUMP_FRAME
  n = perturb_normal_map(input.bumpX, input.bumpY, input.bumpZ, mapN);
#else
  n = perturb_normal_map(input.worldPosition, n, input.uv, mapN);
#endif
#endif
#ifdef USE_BUMPMAP
  let dSTdx = dpdx(input.uv);
  let dSTdy = dpdy(input.uv);
  let height = textureSample(bumpTexture, bumpSampler, input.uv).x;
  let heightX = textureSample(bumpTexture, bumpSampler, input.uv + dSTdx).x;
  let heightY = textureSample(bumpTexture, bumpSampler, input.uv + dSTdy).x;
  n = perturb_bump(input.worldPosition, n, height, heightX, heightY, material.params3.x);
#endif
#ifdef USE_WATER_ENHANCED
  // Moving waves replace the still bump.
  let waterSurface = water_surface(input.worldPosition, normalize(input.normal), input.uv, frame.time.x);
  n = waterSurface.normal;
#endif
  // Lights shade with the plain normal; Enhanced Water's waves are its shape.
  var litNormal = flatNormal;
#ifdef USE_WATER_ENHANCED
  litNormal = n;
#endif
#ifdef BUMPED
  // What the lights are measured against: the bump map's own texel where the
  // model says which way it leans.
  var bump = n;
#ifdef USE_NORMALMAP
#ifdef USE_BUMP_FRAME
  bump = mapN;
#endif
#endif
#endif
#ifdef USE_HOLOGRAM
  var holo = vec4<f32>(1.0);
#ifdef USE_HOLO_TEXTURE
  let holoRay = reflect(normalize(input.worldPosition - frame.cameraPosition.xyz), flatNormal);
  holo = textureSample(holoTexture, holoSampler, holoRay.xy);
#endif
#endif
  surfaceNormal = n;
  surfaceReflectivity = 0.0;
  surfaceEnvLight = 0.0;
#ifdef USE_ENVMAP
  // How fast the surface turns across a pixel, from the mesh normal (bumps
  // left out): measured before any discard (derivatives need uniform control flow).
  let curvature = length(fwidth(normalize(input.normal)));
  // The envmap mask: how much of the surface is a reflection.
  surfaceReflectivity = 1.0 - textureAlpha;
  // Screen-space reflections only where they can hold still: not on models
  // that opt out (creatures), and fading out on tightly curved surfaces,
  // whose rays scatter across the screen from one pixel to the next.
  if ((u32(material.params0.w + 0.5) & 4u) != 0u) { surfaceReflectivity = 0.0; }
  surfaceReflectivity = surfaceReflectivity * (1.0 - smoothstep(SSR_CURVATURE_START, SSR_CURVATURE_END, curvature));
  let viewRay = normalize(input.worldPosition - frame.cameraPosition.xyz);
#ifdef USE_ENVMAP_SPHERE
  let reflected = sphere_map(reflect(viewRay, n));
#else
  let reflected = probe_direction(input.worldPosition, reflect(viewRay, n), material.params5, material.params6, material.params7);
#endif
  var env = textureSampleBias(envTexture, envSampler, reflected, material.params6.w).rgb;
  if (material.params7.w > 0.5) {
    // A probe adds as much light as the envmap it stands in for, never more
    // than a white envmap texel; screen-space reflections follow suit.
    env = min(env * material.params5.w, vec3<f32>(1.0));
    surfaceReflectivity = surfaceReflectivity * min(material.params5.w, 1.0);
  }
  var envLight = textureSampleLevel(envTexture, envSampler, reflected, ENV_LIGHT_LEVEL).rgb;
  if (material.params7.w > 0.5) { envLight = min(envLight * material.params5.w, vec3<f32>(1.0)); }
  surfaceEnvLight = clamp(dot(envLight, vec3<f32>(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
#ifdef USE_PLANAR_REFLECTION
#ifdef USE_WATER
  let planar = planar_reflection(input.position.xy, n);
  env = mix(env, planar, planar_weight(input.worldPosition, normalize(input.normal), material.params5));
#else
  env = glass_reflection(planar_reflection(input.position.xy, vec3<f32>(0.0)), env, material.params3.y);
#endif
#endif
#endif
#ifdef USE_LIGHTMAP
  let layer = i32(material.params0.y + 0.5);
  let irradiance = textureSample(lightmapTexture, lightmapSampler, input.uv1, layer).rgb;
#endif
#ifdef USE_DIRT
  let dirt = textureSample(dirtTexture, dirtSampler, input.dirtCoord);
#endif
  if (material.params0.x > 0.0 && color.a < material.params0.x) { discard; }

  var rgb = color.rgb;
#ifdef USE_DIRT
  rgb = max(rgb + dirt.rgb * material.params3.w, vec3<f32>(0.0));
#endif
#ifdef USE_TINT
  let tintBase = rgb;
#endif
  // Lighting never goes below black: a negative self-illumination colour (an
  // animated force cage field fading in) dims the surface but must not make
  // an additive mesh subtract from what is behind it.
#ifdef USE_LIGHTMAP
#ifdef USE_LIGHTMAP_LIGHTING
  // Runtime-baked placeable: baked ambient, sun and static lights, plus the
  // object's nearest dynamic lights and self-illumination. The lit colour is
  // a vertex colour in the original renderer, so it saturates at white: a
  // self-illuminated mesh shows its texture at full brightness, never more.
  let bakedObject = objects[input.instance];
  rgb = rgb * clamp(irradiance + object_light_irradiance(bakedObject, input.worldPosition, litNormal) + material.params1.rgb, vec3<f32>(0.0), vec3<f32>(1.0));
#else
#ifdef USE_OBJECT_LIGHTMAP
  // An object standing in a room: its bake plus the light any object takes.
  let bakedRoomObject = objects[input.instance];
  var objectLight = object_light_irradiance(bakedRoomObject, input.worldPosition, flatNormal);
  if (frame.sunDirection.w > 0.5) {
    objectLight += frame.sunColor.rgb * max(dot(flatNormal, normalize(frame.sunDirection.xyz)), 0.0);
  }
  let glow = clamp(objectLight * material.params8.rgb + frame.ambientColor.rgb * material.params9.rgb + surface_emission(material), vec3<f32>(0.0), vec3<f32>(1.0));
#else
  // Baked light plus the surface's own glow and the scene's dynamic-only lights
  // around the focus, which saturate at white before the bake is added.
  let glow = clamp(surface_emission(material) + light_set_irradiance(frame.sceneLights.z, frame.sceneLights.w, input.worldPosition, flatNormal) * material.params8.rgb, vec3<f32>(0.0), vec3<f32>(1.0));
#endif
#ifdef USE_LIGHTMAP_CLAMP
  rgb = rgb * clamp(irradiance + glow, vec3<f32>(0.0), vec3<f32>(1.0));
#else
  rgb = rgb * max(irradiance + glow, vec3<f32>(0.0));
#endif
#ifdef BUMPED
  // Over a bake the bump map only shines, broadly.
  rgb = min(rgb + bump_light(input, material, bump, 1.0).shine, vec3<f32>(1.0));
#endif
#endif
#else
#ifdef USE_STATIC_LIGHT
  rgb = rgb * input.staticLight;
#else
#ifdef USE_DYNAMIC_ONLY_LIGHTS
  rgb = rgb * clamp(surface_emission(material) + light_set_irradiance(frame.sceneLights.z, frame.sceneLights.w, input.worldPosition, flatNormal) * material.params8.rgb, vec3<f32>(0.0), vec3<f32>(1.0));
#else
#ifdef USE_LIGHTING
  let object = objects[input.instance];
  // What the lights add, then the ambient light and the surface's own glow.
  // The sum is a vertex colour in the originals: it saturates at white.
  var light = vec3<f32>(0.0);
  var sunLit = frame.sunDirection.w > 0.5;
#ifdef BUMPED
  // The sun shades through the bump map when it is the bump light.
  sunLit = sunLit && frame.sunColor.w < 1.5;
#endif
  if (sunLit) {
    light += frame.sunColor.rgb * max(dot(flatNormal, normalize(frame.sunDirection.xyz)), 0.0);
  }
#ifdef BUMPED
  // Bumped surfaces take the scene's bump light through the bump map, and
  // every other light on the plain normal.
  light += object_light_irradiance_besides(object, frame.bumpLights.x, frame.bumpLights.y, input.worldPosition, flatNormal);
#else
#ifdef USE_ROOM_LIGHTS
  // Lit static geometry shades with the scene's prioritized lights.
  light += light_set_irradiance(frame.sceneLights.x, frame.sceneLights.y, input.worldPosition, litNormal);
#else
  light += object_light_irradiance(object, input.worldPosition, litNormal);
#endif
#endif
#ifdef BUMPED
  // The texture's alpha dulls the shine: none where it is solid.
  light = clamp(light * material.params8.rgb + frame.ambientColor.rgb * material.params9.rgb + surface_emission(material), vec3<f32>(0.0), vec3<f32>(1.0));
  let bumpLit = bump_light(input, material, bump, 16.0);
  rgb = min(rgb * min(light + bumpLit.diffuse, vec3<f32>(1.0)) + bumpLit.shine * (1.0 - textureAlpha), vec3<f32>(1.0));
#else
  rgb = rgb * clamp(light * material.params8.rgb + frame.ambientColor.rgb * material.params9.rgb + surface_emission(material), vec3<f32>(0.0), vec3<f32>(1.0));
#endif
#endif
#endif
#endif
#endif
#ifdef USE_TINT
  // As if the light itself were that much brighter or darker.
  rgb = clamp(rgb + tintBase * material.params11.rgb, vec3<f32>(0.0), vec3<f32>(1.0));
#endif
#ifdef USE_ENVMAP
#ifdef USE_WATER
#ifndef USE_WATER_ENHANCED
  rgb = select(rgb + env * (1.0 - textureAlpha), env, material.params3.y < 1.0);
#endif
#else
  // Force Sight adds the envmap everywhere.
  var kept = 1.0;
#ifdef USE_ENVMAP_MIX
#ifndef USE_NORMALMAP
#ifndef USE_BUMPMAP
  if (frame.fogParams.z <= 0.0) { kept = textureAlpha; }
#endif
#endif
#endif
  rgb = rgb * kept + env * (1.0 - textureAlpha);
  color.a = color.a * material.params1.w;
#endif
#endif
#ifdef USE_WATER
#ifdef USE_WATER_ENHANCED
  var waterReflection = select(rgb * 1.3, frame.fogColor.rgb, frame.fogColor.w > 0.5);
  var waterMask = 0.0;
#ifdef USE_ENVMAP
  waterReflection = env;
  waterMask = 1.0 - textureAlpha;
#endif
  let water = water_shade(rgb, waterReflection, waterMask, input.worldPosition, n, normalize(input.normal), input.position, material.params3.y * material.color.a, waterSurface.height);
  rgb = water.color.rgb;
  color.a = water.color.a;
#else
  color.a = material.params3.y * material.color.a;
#endif
#endif
  // Models whose MDL header clears the fogged flag (skyboxes) ignore fog.
#ifndef IGNORE_FOG
  let distance = length(input.worldPosition - frame.cameraPosition.xyz);
#ifdef USE_PLAIN_WATER
  // Distance fog lies over the finished water, however faint the water is.
  if (frame.volumetric.x > 0.5) {
    rgb = apply_fog(rgb, input.position.xy, distance) * color.a;
  } else {
    let waterFog = fog_factor(frame, distance);
    rgb = mix(rgb * color.a, frame.fogColor.rgb, waterFog);
    color.a = mix(color.a, 1.0, waterFog);
  }
#else
  rgb = apply_fog(rgb, input.position.xy, distance);
#endif
#else
#ifdef USE_PLAIN_WATER
  rgb = rgb * color.a;
#endif
#endif
#ifdef USE_SHADOWS
  // Shadows are laid over the finished surface, its glow and fog included.
  rgb = rgb * shadow_factor(input.worldPosition, frame.cameraPosition.xyz, dpdx(input.worldPosition), dpdy(input.worldPosition), frame.viewport.xy);
#endif
#ifdef USE_WATER_ENHANCED
  // Premultiplied after fog, so faint water fades into the fog as faintly.
  rgb = rgb * color.a;
#ifdef USE_WATER_REFRACTION
  // The scene behind, drawn here bent and absorbed, fills the rest; only
  // the shoreline still blends over the scene.
  rgb = (rgb + water.behind) * water.edge;
  color.a = water.edge;
#endif
#endif
#ifdef USE_HOLOGRAM
  return hologram(color.rgb, holo, frame.fogParams.z > 0.0);
#else
  // Force Sight: the scene draws as its luminance times the factor; glowing
  // models draw their unlit diffuse luminance tinted by the glow colour plus
  // the pulsing glow, at 0.8 of the diffuse alpha, premultiplied.
  let desaturate = frame.fogParams.z;
  if (desaturate > 0.0) {
    let forceFlags = u32(material.params0.w + 0.5);
    if ((forceFlags & 1u) != 0u) {
      let glow = material.params4;
      let glowAlpha = glow.a * frame.fogParams.w;
      let grey = dot(color.rgb, LUMINANCE);
      return vec4<f32>(grey * glow.rgb + glow.rgb * glowAlpha, color.a * 0.8);
    }
    var desaturatedAlpha = color.a;
    if ((forceFlags & 2u) != 0u) { desaturatedAlpha = desaturatedAlpha * 0.75; }
    return vec4<f32>(vec3<f32>(dot(rgb, LUMINANCE) * desaturate), desaturatedAlpha);
  }
  return vec4<f32>(rgb, color.a);
#endif
}

#ifdef GLOW_LAYER
// The glow layer (additive light sources for screen-space reflections): rgb
// the light this fragment adds, a its depth, blended to the sum of the light
// and the nearest depth.
@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  let color = shade_fragment(input);
  return vec4<f32>(color.rgb * color.a, input.position.z);
}
#else
#ifdef SOLID_DEPTH
// Depth alone, where the surface hides more than it lets through.
@fragment
fn fs_main(input: VertexOutput) {
  if (shade_fragment(input).a < 0.5) { discard; }
}
#else
#ifdef WRITE_NORMALS
struct FragmentOutput {
  @location(0) color: vec4<f32>,
  // World normal, its length 1 + the envmap's brightness (readers normalise
  // it); a the reflectivity. The opaque effects read these.
  @location(1) normals: vec4<f32>,
};

@fragment
fn fs_main(input: VertexOutput) -> FragmentOutput {
  var out: FragmentOutput;
  out.color = shade_fragment(input);
  out.normals = vec4<f32>(normalize(surfaceNormal) * (1.0 + surfaceEnvLight), surfaceReflectivity);
  return out;
}
#else
@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
#ifdef DISTORTION_MASK
  // Covered pixels only (shading still runs its alpha cutout): the
  // distortion pass warps the scene behind them.
  let color = shade_fragment(input);
  if (color.a <= 0.0) { discard; }
  return vec4<f32>(1.0);
#else
  return shade_fragment(input);
#endif
}
#endif
#endif
#endif
