// Screen-space lighting on the opaque scene, between the opaque and the
// transparent draws (Enhanced Graphics):
//
// - fs_occlusion: ambient occlusion (a normal-oriented hemisphere of depth
//   taps) times contact shadows (a short march toward the light), into r8.
// - fs_occlusion_resolve: blends that into its own history, reprojected
//   with the camera and kept only where the surface is the same distance
//   away (rg16: occlusion, view distance). Each frame's answer moves with
//   the temporal AA offset and the noise; the history settles on their
//   average, so the shading holds still on a still scene.
// - fs_reflection: screen-space reflections of the opaque scene for
//   reflective surfaces (the envmap mask in the scene normals' alpha), a ray
//   marched through the depth buffer, picking up the glow layer (lightsaber
//   blades and other additive light, which write no depth) on the way; rgb
//   the light to add, already scaled, a the share of the surface the
//   reflection replaces.
// - fs_downsample: halves the opaque colour into a short mip pyramid, which
//   reflection hits are read from at a level that matches the width of the
//   reflected cone there (a far hit is softer, as the envmaps are).
// - fs_reflection_resolve (under temporal AA): blends the half-size
//   reflection into its own history, reprojected through the reflected point
//   (where the ray hit) so the reflection stays put as the camera moves, kept
//   only where the surface is the same distance away and clipped to this
//   frame's neighbourhood; also writes the guide (view distance and a normal
//   from the depth) the composite upsamples by.
// - fs_composite: drawn into the forward pass with blending
//   src * 1 + dst * src.a: rgb adds the reflection, alpha scales what is
//   there by the occlusion and by the share the reflection replaces (glow
//   only adds).
//
// Everything works in view space (camera looks down -z), from the opaque
// depth through the inverse projection.

struct ScreenUniforms {
  projection: mat4x4<f32>,
  inverseProjection: mat4x4<f32>,
  view: mat4x4<f32>,
  // width, height, 1 / width, 1 / height of the full-size targets.
  viewport: vec4<f32>,
  // radius, strength, enabled, frame.
  occlusion: vec4<f32>,
  // length, thickness, enabled, 0.
  contact: vec4<f32>,
  // View-space direction toward the light.
  light: vec4<f32>,
  // enabled, strength, max distance, thickness.
  reflection: vec4<f32>,
  // depth clear value, 1 when the glow layer holds anything, screen pixels
  // per reflection pixel, 1 to smooth the reflection across neighbours.
  depth: vec4<f32>,
  // This frame's view-projection, inverted (as drawn, offset included).
  inverseViewProjection: mat4x4<f32>,
  // Last frame's view-projection.
  previousViewProjection: mat4x4<f32>,
  // x share of this frame in the occlusion history, y 1 = no usable
  // occlusion history, z share of this frame in the reflection history,
  // w 1 = no usable reflection history.
  temporal: vec4<f32>,
  // uv min (xy) and max (zw) of where the glow layer can hold light; empty
  // (min > max) when nothing glows. March steps outside it skip the glow.
  glowBounds: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: ScreenUniforms;
@group(0) @binding(1) var depthTexture: texture_depth_2d;
@group(0) @binding(2) var normalsTexture: texture_2d<f32>;
@group(0) @binding(3) var colorTexture: texture_2d<f32>;
@group(0) @binding(4) var occlusionTexture: texture_2d<f32>;
@group(0) @binding(5) var reflectionTexture: texture_2d<f32>;
@group(0) @binding(6) var linearSampler: sampler;
@group(0) @binding(7) var historyTexture: texture_2d<f32>;
// rgb additive light, a the nearest one's depth (the clear value where none).
@group(0) @binding(8) var glowTexture: texture_2d<f32>;
// Each reflection pixel's hit distance along its ray (< 0: no hit).
@group(0) @binding(9) var reflectionHitTexture: texture_2d<f32>;
// Last frame's resolved reflection and guide.
@group(0) @binding(10) var reflectionHistoryTexture: texture_2d<f32>;
@group(0) @binding(11) var guideHistoryTexture: texture_2d<f32>;
// This frame's guide: r view distance (0 for the sky), gba view normal.
@group(0) @binding(12) var guideTexture: texture_2d<f32>;
// The opaque colour at half size and below (REFLECTION_PYRAMID_LEVELS mips).
@group(0) @binding(13) var colorPyramid: texture_2d<f32>;
// What fs_downsample halves.
@group(0) @binding(14) var downsampleSource: texture_2d<f32>;

const OCCLUSION_SAMPLES = 12u;
const CONTACT_STEPS = 12u;
// The least of a pixel's light each effect leaves. Both scale the finished
// colour, the area's baked lightmaps and ambient included, and the
// lightmaps already hold the area's own occlusion: taken to zero they
// stack on it and turn the dark areas black. Occlusion takes at most half
// the light, a contact shadow (which only blocks the direct light) at most
// 40%.
const OCCLUSION_FLOOR = 0.5;
const CONTACT_FLOOR = 0.6;
const REFLECTION_STEPS = 40u;
const REFINE_STEPS = 5u;
// Half-width of the reflected cone per metre travelled (GpuScreenSpace.ts:
// REFLECTION_CONE), and how many half-size levels the colour pyramid has
// (REFLECTION_PYRAMID_LEVELS).
const REFLECTION_CONE = 0.05;
const REFLECTION_PYRAMID_LEVELS = 4.0;
// Screen pixels the ray starts off the surface by, and how many pixels deep
// a surface it hits is taken to be (at least u.reflection.w metres), so both
// hold the same on screen near and far, and at any resolution
// (GpuScreenSpace.ts: REFLECTION_OFFSET_PIXELS, REFLECTION_THICKNESS_PIXELS).
const REFLECTION_OFFSET_PIXELS = 2.0;
const REFLECTION_THICKNESS_PIXELS = 8.0;
// Glow is thin (a blade is a few pixels across on screen): it is looked for
// at points along each march step no more than GLOW_PIXEL_STEP pixels apart,
// at least GLOW_SUBSTEPS and at most GLOW_MAX_SUBSTEPS of them. A fixed count
// strides over a blade once the march steps grow long on screen.
const GLOW_SUBSTEPS = 4u;
const GLOW_MAX_SUBSTEPS = 48u;
const GLOW_PIXEL_STEP = 1.5;
// How near (metres) a ray must pass a glowing sheet it does not cross to see it.
const GLOW_THICKNESS = 0.02;

@vertex
fn vs_main(@builtin(vertex_index) vertex: u32) -> @builtin(position) vec4<f32> {
  let uv = vec2<f32>(f32((vertex << 1u) & 2u), f32(vertex & 2u));
  return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

fn depth_size() -> vec2<i32> {
  return vec2<i32>(textureDimensions(depthTexture));
}

fn load_depth(pixel: vec2<i32>) -> f32 {
  let size = depth_size();
  return textureLoad(depthTexture, clamp(pixel, vec2<i32>(0), size - 1), 0);
}

fn is_background(depth: f32) -> bool {
  return abs(depth - u.depth.x) < 1e-7;
}

// View-space position of a point at uv (0..1, top-left origin) and depth.
fn view_position_at(uv: vec2<f32>, depth: f32) -> vec3<f32> {
  let ndc = vec4<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, depth, 1.0);
  let p = u.inverseProjection * ndc;
  return p.xyz / p.w;
}

fn pixel_uv(pixel: vec2<i32>) -> vec2<f32> {
  return (vec2<f32>(pixel) + 0.5) / vec2<f32>(depth_size());
}

fn view_position(pixel: vec2<i32>) -> vec3<f32> {
  return view_position_at(pixel_uv(pixel), load_depth(pixel));
}

// uv of a view-space point; z of the result is its clip w (behind the camera when <= 0).
fn project(p: vec3<f32>) -> vec3<f32> {
  let clip = u.projection * vec4<f32>(p, 1.0);
  let ndc = clip.xy / clip.w;
  return vec3<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5, clip.w);
}

fn uv_pixel(uv: vec2<f32>) -> vec2<i32> {
  return vec2<i32>(floor(uv * vec2<f32>(depth_size())));
}

// The stored world normal in view space, or one from the depth around the
// pixel where nothing wrote a normal (grass, debug shapes).
fn view_normal(pixel: vec2<i32>, p: vec3<f32>) -> vec3<f32> {
  let stored = textureLoad(normalsTexture, pixel, 0);
  if (dot(stored.xyz, stored.xyz) > 0.01) {
    return normalize((u.view * vec4<f32>(stored.xyz, 0.0)).xyz);
  }
  return depth_normal(pixel, p);
}

// A view-space normal from the depth around the pixel (the smaller step on
// each axis, so an edge next door does not bend it).
fn depth_normal(pixel: vec2<i32>, p: vec3<f32>) -> vec3<f32> {
  let px = view_position(pixel + vec2<i32>(1, 0)) - p;
  let nx = p - view_position(pixel - vec2<i32>(1, 0));
  let py = view_position(pixel + vec2<i32>(0, 1)) - p;
  let ny = p - view_position(pixel - vec2<i32>(0, 1));
  let dx = select(nx, px, abs(px.z) < abs(nx.z));
  let dy = select(ny, py, abs(py.z) < abs(ny.z));
  var n = normalize(cross(dy, dx));
  if (dot(n, -p) < 0.0) { n = -n; }
  return n;
}

// Interleaved gradient noise: a per-pixel rotation that changes each frame.
fn pixel_noise(pixel: vec2<i32>, frame: f32) -> f32 {
  let p = vec2<f32>(pixel) + frame * vec2<f32>(5.588238, 5.588238);
  return fract(52.9829189 * fract(dot(p, vec2<f32>(0.06711056, 0.00583715))));
}

fn hash(n: f32) -> f32 {
  return fract(sin(n * 12.9898) * 43758.5453);
}

// How much occlusion a surface takes from how many pixels the radius covers
// there (OCCLUSION_FADE_PIXELS): under a pixel the taps only find the depth
// next door, and the per-frame noise makes far scenery shimmer.
fn occlusion_distance_fade(radius: f32, p: vec3<f32>) -> f32 {
  let distance = max(-p.z, 1e-4);
  let pixels = radius * u.projection[1][1] * 0.5 * u.viewport.y / distance;
  return smoothstep(1.0, 4.0, pixels);
}

// View-space size of one pixel at the depth of p.
fn pixel_footprint(p: vec3<f32>) -> f32 {
  return 2.0 * max(-p.z, 1e-4) / (u.projection[1][1] * u.viewport.y);
}

// How far in front of a sample the depth buffer must be to count as
// blocking it. Taps land on whole pixels, so on a surface turned away from
// the camera the depth they read is off by up to a pixel's width times the
// slope: far away that is centimetres to metres, and without this margin a
// distant wall occludes itself in a pattern the noise reshuffles each frame.
fn occlusion_bias(radius: f32, p: vec3<f32>, n: vec3<f32>) -> f32 {
  let facing = max(abs(dot(n, normalize(-p))), 0.2);
  let slope = sqrt(max(0.0, 1.0 - facing * facing)) / facing;
  return 0.02 * radius + pixel_footprint(p) * (1.0 + slope);
}

fn occlusion(pixel: vec2<i32>, p: vec3<f32>, n: vec3<f32>) -> f32 {
  let radius = u.occlusion.x;
  let fade = occlusion_distance_fade(radius, p);
  if (fade <= 0.0) { return 1.0; }
  let bias = occlusion_bias(radius, p, n);
  let noise = pixel_noise(pixel, u.occlusion.w);
  // A tangent frame around the normal, turned by the noise.
  let helper = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(n.x) > 0.9);
  let t0 = normalize(cross(helper, n));
  let b0 = cross(n, t0);
  let angle = noise * 6.2831853;
  let t = t0 * cos(angle) + b0 * sin(angle);
  let b = cross(n, t);
  var occluded = 0.0;
  for (var i = 0u; i < OCCLUSION_SAMPLES; i++) {
    let fi = f32(i);
    // A cosine-weighted hemisphere direction, nearer samples weighted in.
    let r1 = fract(hash(fi + 1.0) + noise);
    let r2 = hash(fi * 7.0 + 3.0);
    let phi = r2 * 6.2831853;
    let s = sqrt(r1);
    let dir = t * (cos(phi) * s) + b * (sin(phi) * s) + n * sqrt(max(0.0, 1.0 - r1));
    var scale = (fi + 1.0) / f32(OCCLUSION_SAMPLES);
    scale = mix(0.1, 1.0, scale * scale);
    let q = p + dir * radius * scale;
    let projected = project(q);
    let onScreen = projected.z > 0.0 && all(projected.xy >= vec2<f32>(0.0)) && all(projected.xy <= vec2<f32>(1.0));
    if (onScreen) {
      let sceneDepth = load_depth(uv_pixel(projected.xy));
      if (!is_background(sceneDepth)) {
        let scene = view_position_at(projected.xy, sceneDepth);
        // In front of the sample (nearer the camera) and within the radius.
        let blocking = select(0.0, 1.0, scene.z >= q.z + bias);
        let range = smoothstep(0.0, 1.0, radius / max(abs(p.z - scene.z), 1e-4));
        occluded += blocking * range;
      }
    }
  }
  let ao = 1.0 - occluded / f32(OCCLUSION_SAMPLES) * fade;
  return pow(clamp(ao, 0.0, 1.0), u.occlusion.y);
}

// 0 where something lies between the surface and the light within a short
// distance (the gap a shadow map is too coarse for), 1 otherwise.
fn contact_shadow(pixel: vec2<i32>, p: vec3<f32>, n: vec3<f32>) -> f32 {
  let toLight = normalize(u.light.xyz);
  // Surfaces that face the light take the full shadow; those turned edge-on
  // to it (walls under a light from above) take none: their march runs
  // along the surface and into ledges just above it.
  let facing = smoothstep(0.35, 0.75, dot(n, toLight));
  if (facing <= 0.0) { return 1.0; }
  let reach = u.contact.x;
  let thickness = u.contact.y;
  // A fixed pattern, never turned per frame: the march's answer is all or
  // nothing, so a moving offset flips edge pixels between lit and shadowed
  // and temporal AA cannot settle them. The blur smooths the pattern.
  let noise = pixel_noise(pixel, 17.0);
  let start = p + n * 0.01;
  var lit = 1.0;
  for (var i = 0u; i < CONTACT_STEPS; i++) {
    let f = (f32(i) + noise) / f32(CONTACT_STEPS);
    let q = start + toLight * reach * f;
    let projected = project(q);
    if (projected.z <= 0.0 || any(projected.xy < vec2<f32>(0.0)) || any(projected.xy > vec2<f32>(1.0))) { break; }
    let sceneDepth = load_depth(uv_pixel(projected.xy));
    let scene = view_position_at(projected.xy, sceneDepth);
    let gap = scene.z - q.z;
    if (!is_background(sceneDepth) && gap > 0.005 && gap < thickness) {
      // Fade toward the end of the march and the screen edges.
      let edge = min(min(projected.x, 1.0 - projected.x), min(projected.y, 1.0 - projected.y));
      lit = 1.0 - (1.0 - f) * smoothstep(0.0, 0.05, edge) * facing;
      break;
    }
  }
  return lit;
}

@fragment
fn fs_occlusion(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let pixel = vec2<i32>(position.xy);
  let depth = load_depth(pixel);
  if (is_background(depth)) { return vec4<f32>(1.0); }
  // Only surfaces that wrote a normal (the game's models): grass blades and
  // the like are too thin and noisy to shade from their depth.
  let stored = textureLoad(normalsTexture, pixel, 0);
  if (dot(stored.xyz, stored.xyz) < 0.01) { return vec4<f32>(1.0); }
  let p = view_position_at(pixel_uv(pixel), depth);
  let n = normalize((u.view * vec4<f32>(stored.xyz, 0.0)).xyz);
  var factor = 1.0;
  if (u.occlusion.z > 0.5) { factor = mix(OCCLUSION_FLOOR, 1.0, occlusion(pixel, p, n)); }
  if (u.contact.z > 0.5) { factor = factor * mix(CONTACT_FLOOR, 1.0, contact_shadow(pixel, p, n)); }
  return vec4<f32>(factor, factor, factor, 1.0);
}

@fragment
fn fs_occlusion_resolve(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let pixel = vec2<i32>(position.xy);
  let depth = load_depth(pixel);
  let current = textureLoad(occlusionTexture, pixel, 0).r;
  let uv = pixel_uv(pixel);
  // Where this surface was last frame, and how far from the camera.
  let world = u.inverseViewProjection * vec4<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, depth, 1.0);
  let previous = u.previousViewProjection * vec4<f32>(world.xyz / world.w, 1.0);
  let previousUv = vec2<f32>(previous.x / previous.w * 0.5 + 0.5, 0.5 - previous.y / previous.w * 0.5);
  // Sampled before any branch (uniform control flow).
  let history = textureSampleLevel(historyTexture, linearSampler, previousUv, 0.0);
  if (is_background(depth)) { return vec4<f32>(1.0, 0.0, 0.0, 1.0); }
  let p = view_position_at(uv, depth);
  let distance = -p.z;
  // The same surface: as far away as it was, give or take the slope across
  // a pixel or two. Anything else (uncovered, moved) starts over.
  let tolerance = 0.02 * previous.w + pixel_footprint(p) * 4.0;
  let onScreen = all(previousUv >= vec2<f32>(0.0)) && all(previousUv <= vec2<f32>(1.0));
  let same = history.g > 0.0 && abs(history.g - previous.w) < tolerance;
  if (u.temporal.y > 0.5 || !onScreen || !same) {
    return vec4<f32>(current, distance, 0.0, 1.0);
  }
  // Moving surfaces lean on the current frame (less lag).
  let motion = length((previousUv - uv) * u.viewport.xy);
  let share = clamp(u.temporal.x + motion * 0.02, u.temporal.x, 0.5);
  return vec4<f32>(mix(history.r, current, share), distance, 0.0, 1.0);
}

// Each texel the average of the four below it.
@fragment
fn fs_downsample(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  // A texel's centre lands between the four source texels it covers.
  let uv = position.xy * 2.0 / vec2<f32>(textureDimensions(downsampleSource));
  return textureSampleLevel(downsampleSource, linearSampler, uv, 0.0);
}

// How deep a surface a ray reaching q is taken to be: a few screen pixels'
// worth there, never under the uniform's minimum.
fn reflection_thickness(q: vec3<f32>) -> f32 {
  return max(pixel_footprint(q) * REFLECTION_THICKNESS_PIXELS, u.reflection.w);
}

// Pyramid level (full size 0) whose texels are as wide as the reflected
// cone where a ray travelled `travelled` to the point p.
fn reflection_blur_level(travelled: f32, p: vec3<f32>) -> f32 {
  let width = 2.0 * REFLECTION_CONE * travelled;
  return clamp(log2(max(width / pixel_footprint(p), 1.0)), 0.0, REFLECTION_PYRAMID_LEVELS);
}

// The hit's colour held to the surface's envmap brightness: a reflection
// may be as bright as the envmap it stands in for, never brighter.
fn held_to_envmap(color: vec3<f32>, envLight: f32) -> vec3<f32> {
  let light = dot(color, vec3<f32>(0.2126, 0.7152, 0.0722));
  return color * min(1.0, envLight / max(light, 1e-4));
}

struct ReflectionOutput {
  // rgb the light to add, a the share of the surface it replaces.
  @location(0) reflection: vec4<f32>,
  // How far along the ray it hit (< 0: no hit), for reprojecting it.
  @location(1) hit: vec4<f32>,
};

fn no_reflection() -> ReflectionOutput {
  return ReflectionOutput(vec4<f32>(0.0), vec4<f32>(-1.0));
}

@fragment
fn fs_reflection(@builtin(position) position: vec4<f32>) -> ReflectionOutput {
  // The reflection target may be smaller: work at the matching full-size pixel.
  let pixel = vec2<i32>(position.xy * u.depth.z);
  let stored = textureLoad(normalsTexture, clamp(pixel, vec2<i32>(0), depth_size() - 1), 0);
  if (stored.a < 0.01) { return no_reflection(); }
  let depth = load_depth(pixel);
  if (is_background(depth)) { return no_reflection(); }
  let p = view_position_at(pixel_uv(pixel), depth);
  let n = view_normal(pixel, p);
  let v = normalize(p);
  let r = reflect(v, n);
  // Rays back toward the camera find nothing on screen.
  let facing = 1.0 - smoothstep(0.2, 0.7, r.z);
  if (facing <= 0.0) { return no_reflection(); }
  let maxDistance = u.reflection.z;
  let noise = pixel_noise(pixel, u.occlusion.w);
  // Clear of the surface by a couple of its own pixels (reflection pixels
  // are u.depth.z screen pixels wide), so it cannot hit itself.
  let start = p + n * (pixel_footprint(p) * REFLECTION_OFFSET_PIXELS * u.depth.z);
  var step = maxDistance / f32(REFLECTION_STEPS);
  var previous = 0.0;
  var hitAt = -1.0;
  var hitFade = 0.0;
  var glow = vec3<f32>(0.0);
  let glowSize = vec2<i32>(textureDimensions(glowTexture));
  for (var i = 1u; i <= REFLECTION_STEPS; i++) {
    // Steps grow with distance: fine near the surface, coarse far away.
    let f = (f32(i) - 1.0 + noise) / f32(REFLECTION_STEPS);
    let travelled = maxDistance * f * f;
    let q = start + r * travelled;
    let projected = project(q);
    if (projected.z <= 0.0 || any(projected.xy < vec2<f32>(0.0)) || any(projected.xy > vec2<f32>(1.0))) { break; }
    // Depth the ray covers in this step: a surface counts as hit only when
    // the ray got behind it within the step, not when it was behind it all
    // along (passing behind a leg would smear it down the reflection).
    let span = abs(r.z) * (travelled - previous);
    var glowSteps = 0u;
    if (u.depth.y > 0.5) {
      let stepFrom = project(start + r * previous).xy;
      // Only a step whose stretch of screen meets the glow bounds can find any.
      let lo = min(stepFrom, projected.xy);
      let hi = max(stepFrom, projected.xy);
      if (all(hi >= u.glowBounds.xy) && all(lo <= u.glowBounds.zw)) {
        let across = length((projected.xy - stepFrom) * vec2<f32>(glowSize));
        glowSteps = clamp(u32(ceil(across / GLOW_PIXEL_STEP)), GLOW_SUBSTEPS, GLOW_MAX_SUBSTEPS);
      }
    }
    for (var k = 1u; k <= glowSteps; k++) {
      let t0 = mix(previous, travelled, f32(k - 1u) / f32(glowSteps));
      let t = mix(previous, travelled, f32(k) / f32(glowSteps));
      let g = start + r * t;
      let gp = project(g);
      let light = textureLoad(glowTexture, clamp(vec2<i32>(floor(gp.xy * vec2<f32>(glowSize))), vec2<i32>(0), glowSize - 1), 0);
      if (!is_background(light.a)) {
        // Glow is a sheet with no depth of its own: it is seen only where
        // the ray passes through it, between this sample and the last.
        let z = view_position_at(gp.xy, light.a).z;
        let before = z - (start.z + r.z * t0);
        let after = z - g.z;
        if (before * after <= 0.0 || abs(after) < GLOW_THICKNESS) {
          glow = max(glow, light.rgb);
        }
      }
    }
    let sceneDepth = load_depth(uv_pixel(projected.xy));
    if (!is_background(sceneDepth)) {
      let scene = view_position_at(projected.xy, sceneDepth);
      let gap = scene.z - q.z;
      // Within the surface's depth a hit is sure; up to twice it, fading,
      // so a pixel does not flip between a hit and a miss as the noise moves.
      let thickness = reflection_thickness(q) + span;
      if (gap > 0.0 && gap < 2.0 * thickness) {
        hitAt = travelled;
        hitFade = 1.0 - smoothstep(thickness, 2.0 * thickness, gap);
        break;
      }
    }
    previous = travelled;
  }
  // Glow is seen directly (it has no back faces or sky to doubt).
  let glowAdd = glow * facing * stored.a * u.reflection.y;
  if (hitAt < 0.0) { return ReflectionOutput(vec4<f32>(glowAdd, 0.0), vec4<f32>(-1.0)); }
  // Narrow the hit down between the last miss and the hit.
  var lo = previous;
  var hi = hitAt;
  for (var i = 0u; i < REFINE_STEPS; i++) {
    let mid = 0.5 * (lo + hi);
    let q = start + r * mid;
    let projected = project(q);
    let scene = view_position_at(projected.xy, load_depth(uv_pixel(projected.xy)));
    if (scene.z - q.z > 0.0) { hi = mid; } else { lo = mid; }
  }
  let hit = project(start + r * hi);
  let hitPixel = uv_pixel(hit.xy);
  // A hit on a back face or the sky shows nothing true.
  let hitNormal = view_normal(hitPixel, view_position(hitPixel));
  let backFace = select(1.0, 0.0, dot(hitNormal, r) > 0.3);
  let sharp = textureLoad(colorTexture, clamp(hitPixel, vec2<i32>(0), vec2<i32>(textureDimensions(colorTexture)) - 1), 0).rgb;
  let level = reflection_blur_level(hi, start + r * hi);
  let soft = textureSampleLevel(colorPyramid, linearSampler, hit.xy, max(level - 1.0, 0.0)).rgb;
  // The surface's envmap brightness rides in the stored normal's length.
  let envLight = max(length(stored.xyz) - 1.0, 0.0);
  let color = held_to_envmap(mix(sharp, soft, min(level, 1.0)), envLight);
  let edge = min(min(hit.x, 1.0 - hit.x), min(hit.y, 1.0 - hit.y));
  let confidence = hitFade * facing * backFace * smoothstep(0.0, 0.08, edge) * (1.0 - smoothstep(0.6, 1.0, hi / maxDistance));
  let share = clamp(confidence * stored.a * u.reflection.y, 0.0, 1.0);
  return ReflectionOutput(vec4<f32>(color * share + glowAdd, share), vec4<f32>(select(-1.0, hi, share > 0.0)));
}

// uv (xy) and view distance (z) a view-space point had last frame.
fn previous_uv(p: vec3<f32>) -> vec3<f32> {
  let world = u.inverseViewProjection * (u.projection * vec4<f32>(p, 1.0));
  let previous = u.previousViewProjection * vec4<f32>(world.xyz / world.w, 1.0);
  return vec3<f32>(previous.x / previous.w * 0.5 + 0.5, 0.5 - previous.y / previous.w * 0.5, previous.w);
}

struct ResolveOutput {
  @location(0) reflection: vec4<f32>,
  // r view distance (0 for the sky), gba view normal from the depth.
  @location(1) guide: vec4<f32>,
};

@fragment
fn fs_reflection_resolve(@builtin(position) position: vec4<f32>) -> ResolveOutput {
  let q = vec2<i32>(position.xy);
  let size = vec2<i32>(textureDimensions(reflectionTexture));
  let pixel = clamp(vec2<i32>(position.xy * u.depth.z), vec2<i32>(0), depth_size() - 1);
  let current = textureLoad(reflectionTexture, q, 0);
  let hit = textureLoad(reflectionHitTexture, q, 0).r;
  let depth = load_depth(pixel);
  let uv = pixel_uv(pixel);
  let p = view_position_at(uv, depth);
  // Where the surface was last frame, and where what it reflects appeared:
  // the reflection sits as far behind the surface, along the view ray, as
  // the ray travelled to its hit.
  let surface = previous_uv(p);
  var reflected = surface;
  if (hit > 0.0) { reflected = previous_uv(p + normalize(p) * hit); }
  let history = textureSampleLevel(reflectionHistoryTexture, linearSampler, reflected.xy, 0.0);
  // The nearest guide texel: distances must not blend across an edge.
  let guideHistory = textureLoad(guideHistoryTexture, clamp(vec2<i32>(floor(surface.xy * vec2<f32>(size))), vec2<i32>(0), size - 1), 0);
  var out: ResolveOutput;
  out.reflection = current;
  if (is_background(depth)) {
    out.guide = vec4<f32>(0.0);
    return out;
  }
  out.guide = vec4<f32>(-p.z, depth_normal(pixel, p));
  // This frame's spread around the pixel bounds what the history may hold.
  var lo = current;
  var hi = current;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let c = textureLoad(reflectionTexture, clamp(q + vec2<i32>(x, y), vec2<i32>(0), size - 1), 0);
      lo = min(lo, c);
      hi = max(hi, c);
    }
  }
  // The same surface: as far away as it was, give or take the slope across
  // a pixel or two. Anything else (uncovered, moved) starts over.
  let tolerance = 0.02 * surface.z + pixel_footprint(p) * 4.0 * u.depth.z;
  let onScreen = all(reflected.xy >= vec2<f32>(0.0)) && all(reflected.xy <= vec2<f32>(1.0))
    && all(surface.xy >= vec2<f32>(0.0)) && all(surface.xy <= vec2<f32>(1.0));
  let same = guideHistory.r > 0.0 && abs(guideHistory.r - surface.z) < tolerance;
  if (u.temporal.w > 0.5 || !onScreen || !same) { return out; }
  // Moving reflections lean on the current frame (less lag).
  let motion = length((reflected.xy - uv) * u.viewport.xy);
  let share = clamp(u.temporal.z + motion * 0.02, u.temporal.z, 0.5);
  out.reflection = mix(clamp(history, lo, hi), current, share);
  return out;
}

// Occlusion averaged over a 3x3 block of the pixels at a similar depth.
fn blurred_occlusion(pixel: vec2<i32>, depth: f32) -> f32 {
  let p = view_position_at(pixel_uv(pixel), depth);
  var sum = 0.0;
  var weight = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let q = clamp(pixel + vec2<i32>(x, y) * 2, vec2<i32>(0), depth_size() - 1);
      let qz = view_position(q).z;
      // Depth gaps against how far apart neighbours on one surface can be
      // there: a fixed gap in metres stops a distant wall blurring at all.
      let tolerance = 0.125 + pixel_footprint(p) * 4.0;
      let w = 1.0 / (1.0 + abs(qz - p.z) / tolerance);
      sum += textureLoad(occlusionTexture, q, 0).r * w;
      weight += w;
    }
  }
  return sum / max(weight, 1e-4);
}

// Without temporal AA the march noise is never averaged over frames: average
// it over the neighbours at a similar depth instead (a 5x5 block),
// so it neither shows as grain nor bleeds across edges.
fn smoothed_reflection(pixel: vec2<i32>, depth: f32) -> vec4<f32> {
  let size = vec2<i32>(textureDimensions(reflectionTexture));
  let p = view_position_at(pixel_uv(pixel), depth);
  let tolerance = 0.05 + pixel_footprint(p) * 4.0;
  var sum = vec4<f32>(0.0);
  var weight = 0.0;
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) {
      let q = clamp(pixel + vec2<i32>(x, y), vec2<i32>(0), min(size, depth_size()) - 1);
      let qz = view_position(q).z;
      let w = 1.0 / (1.0 + abs(qz - p.z) / tolerance);
      sum += textureLoad(reflectionTexture, q, 0) * w;
      weight += w;
    }
  }
  return sum / max(weight, 1e-4);
}

// The half-size reflection brought up to this pixel: the four nearest
// reflection pixels, weighted by distance as a bilinear filter would and by
// how alike their surface is (view distance and normal), so a reflection
// does not bleed onto the surface in front of it or the one behind.
fn upsampled_reflection(pixel: vec2<i32>, depth: f32) -> vec4<f32> {
  let size = vec2<i32>(textureDimensions(reflectionTexture));
  let uv = (vec2<f32>(pixel) + 0.5) * u.viewport.zw;
  let p = view_position_at(pixel_uv(pixel), depth);
  let n = depth_normal(pixel, p);
  let texel = uv * vec2<f32>(size) - 0.5;
  let base = vec2<i32>(floor(texel));
  let f = texel - floor(texel);
  let tolerance = 0.05 + pixel_footprint(p) * 4.0 * u.depth.z;
  var sum = vec4<f32>(0.0);
  var weight = 0.0;
  for (var y = 0; y <= 1; y++) {
    for (var x = 0; x <= 1; x++) {
      let q = clamp(base + vec2<i32>(x, y), vec2<i32>(0), size - 1);
      let bilinear = select(1.0 - f.x, f.x, x == 1) * select(1.0 - f.y, f.y, y == 1);
      let guide = textureLoad(guideTexture, q, 0);
      let near = 1.0 / (1.0 + abs(guide.r + p.z) / tolerance);
      let facing = pow(max(dot(guide.yzw, n), 0.0), 8.0);
      let w = bilinear * near * facing;
      sum += textureLoad(reflectionTexture, q, 0) * w;
      weight += w;
    }
  }
  if (weight < 1e-4) { return textureSampleLevel(reflectionTexture, linearSampler, uv, 0.0); }
  return sum / weight;
}

@fragment
fn fs_composite(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let pixel = vec2<i32>(position.xy);
  let depth = load_depth(pixel);
  if (is_background(depth)) { return vec4<f32>(0.0, 0.0, 0.0, 1.0); }
  var keep = 1.0;
  if (u.occlusion.z > 0.5 || u.contact.z > 0.5) { keep = blurred_occlusion(pixel, depth); }
  var add = vec3<f32>(0.0);
  // The normals target is being drawn into here, so the reflection carries
  // the surface's reflectivity in its alpha.
  if (u.reflection.x > 0.5) {
    var reflection: vec4<f32>;
    if (u.depth.w > 0.5) {
      reflection = smoothed_reflection(pixel, depth);
    } else {
      reflection = upsampled_reflection(pixel, depth);
    }
    add = reflection.rgb;
    keep = keep * (1.0 - clamp(reflection.a, 0.0, 1.0));
  }
  return vec4<f32>(add, keep);
}
