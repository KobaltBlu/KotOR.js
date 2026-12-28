// ARE grass: instanced clumps of crossed cards, one instance per clump.
//
// Vertex: each blade bends about its root in world space (length-preserving
// arc) from the area wind (rolling gust fronts plus per-blade flutter) and
// the trample field; distance LOD sinks blades whose rank is above the keep
// fraction into the ground and widens the survivors so far fields stay full.
//
// Fragment: the ARE 2x2 grass atlas cell picked per card, mip-aware alpha
// test and root occlusion. Cards overlap many deep and most of their pixels
// are dropped, so whatever is even across a clump (the ARE grass colour plus
// the ground's lightmap, brightness / dryness) or smooth along a blade (the
// scene's fog) is worked out per vertex.
//
// PLAIN_GRASS is the originals' grass: single upright cards, unshaded, whose
// tops lean with the wind (USE_LEAN) and which end 30 m away. Without it the
// Enhanced Grass option's clumps draw.
//
// Group 1: binding 0 x = this mesh's ObjectData index, binding 1 the
// clumps (GrassInstance). Material: color rgb own light; params0 x alphaTest,
// y quad size, z stiffness, w 1 for the closer card trim; params1 xyz area wind;
// params2 trample window (xy min corner, z size, w 1 when on); params4 x
// density (keep fraction scale), y 1 / draw distance scale, w 1 when the area's ambient light scales the grass colour.
// Group 2 (renderer slot bindings): 'lightmap', 'map', 'trampleMap',
// 'gustMap', 'trimMap', 'leanMap'.
#include <common>
#include <fog>
#include <objects>
#ifdef USE_SHADOWS
#include <shadows>
#endif
#ifdef MOTION_VECTORS
// Motion vector variant: the same blades, swayed as they were last frame too.
#include <motion>
#endif

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

struct InstanceParams {
  objectIndex: u32,
  count: u32,
  pad0: u32,
  pad1: u32,
};

// Clump basis columns (right * width, up * height, forward * width) with the
// root in w; atlas cells per card and LOD rank; seed, brightness, dryness;
// lightmap UV.
struct GrassInstance {
  right: vec4<f32>,
  up: vec4<f32>,
  forward: vec4<f32>,
  quads: vec4<f32>,
  look: vec4<f32>,
  lightmapUv: vec4<f32>,
};

@group(1) @binding(0) var<uniform> instanceParams: InstanceParams;
@group(1) @binding(1) var<storage, read> clumps: array<GrassInstance>;
// The cull pass's draw arguments (u32 1 = clumps it kept) where the renderer
// draws without indirect draws; otherwise every word is ~0 (no limit).
@group(1) @binding(2) var<storage, read> instanceDraw: array<u32>;

@group(2) @binding(MAP_BINDING) var mapTexture: texture_2d<f32>;
@group(2) @binding(MAP_BINDING + 1) var mapSampler: sampler;
#ifdef USE_TRAMPLE
@group(2) @binding(TRAMPLEMAP_BINDING) var trampleTexture: texture_2d<f32>;
@group(2) @binding(TRAMPLEMAP_BINDING + 1) var trampleSampler: sampler;
#endif
#ifdef USE_GUSTS
@group(2) @binding(GUSTMAP_BINDING) var gustTexture: texture_2d<f32>;
#endif
#ifdef USE_LEAN
// How far blade tops lean (metres), one texel a metre, wrapping.
@group(2) @binding(LEANMAP_BINDING) var leanTexture: texture_2d<f32>;
#endif
#ifdef USE_TRIM
// Per atlas cell (row) and card row (column): r..g the cell's u span cards
// keep. Three tables, one below the other (see grassDetail.ts): every texel
// drawn down to mip GRASS_NEAR_MIP, every texel at any mip, and the closer trim.
@group(2) @binding(TRIMMAP_BINDING) var trimTexture: texture_2d<f32>;
#endif
#ifdef USE_LIGHTMAP
@group(2) @binding(LIGHTMAP_BINDING) var lightmapTexture: texture_2d<f32>;
@group(2) @binding(LIGHTMAP_BINDING + 1) var lightmapSampler: sampler;
#endif

const LOD_FULL = 22.0;
const LOD_MID = 55.0;
const LOD_FAR = 110.0;
const LOD_MID_FRACTION = 0.3;
const LOD_TRANSITION = 0.12;
// Plain grass is whole up to the first distance and gone at the second,
// fading evenly over the square of the distance.
const PLAIN_NEAR = 15.0;
const PLAIN_FAR = 30.0;
// Cards per clump and rows per card (GRASS_CLUMP_CARDS, GRASS_BLADE_SEGMENTS + 1).
const GRASS_CARDS = 3;
const GRASS_ROWS = 5;
// Atlas cells, and the last mip the first trim table covers (GRASS_TRIM_CELLS, GRASS_NEAR_MIP).
const GRASS_CELLS = 4;
const GRASS_NEAR_MIP = 3;

fn grass_lod_fraction(d: f32) -> f32 {
  if (d <= LOD_FULL) { return 1.0; }
  if (d <= LOD_MID) { return mix(1.0, LOD_MID_FRACTION, (d - LOD_FULL) / (LOD_MID - LOD_FULL)); }
  if (d < LOD_FAR) { return LOD_MID_FRACTION * (1.0 - (d - LOD_MID) / (LOD_FAR - LOD_MID)); }
  return 0.0;
}

#ifdef USE_GUSTS
// Point-source gusts (params3: x count, yzw origin the centres are stored
// relative to): away from each centre inside its radius (largest axis
// distance), falling off linearly to the edge.
fn grass_gust(root: vec3<f32>, params: vec4<f32>) -> vec2<f32> {
  var result = vec2<f32>(0.0);
  let count = min(u32(params.x), 16u);
  for (var i = 0u; i < count; i++) {
    let src = textureLoad(gustTexture, vec2<i32>(i32(i), 0), 0);
    let strength = textureLoad(gustTexture, vec2<i32>(i32(i), 1), 0).x;
    let delta = root - (params.yzw + src.xyz);
    let d = max(max(abs(delta.x), abs(delta.y)), abs(delta.z));
    let len = length(delta);
    if (d < src.w && len > 1e-8) {
      result += delta.xy * (((src.w - d) / src.w) * strength / len);
    }
  }
  return result;
}
#endif

#ifdef USE_TRAMPLE
fn grass_trample(rootXY: vec2<f32>, window: vec4<f32>) -> vec2<f32> {
  if (window.w < 0.5) { return vec2<f32>(0.0); }
  let local = rootXY - window.xy;
  let size = window.z;
  let edge = size * 0.04;
  let inside = smoothstep(0.0, edge, local.x) * smoothstep(0.0, edge, local.y)
    * smoothstep(0.0, edge, size - local.x) * smoothstep(0.0, edge, size - local.y);
  if (inside <= 0.0) { return vec2<f32>(0.0); }
  let enc = textureSampleLevel(trampleTexture, trampleSampler, rootXY / size, 0.0).rg;
  return ((enc * 255.0 - 128.0) / 127.0) * inside;
}
#endif

struct VertexInput {
  @builtin(instance_index) instance: u32,
  @location(0) position: vec3<f32>,
  @location(1) uv: vec2<f32>,
  @location(2) quadIdx: f32,
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
#ifndef PLAIN_GRASS
  // rgb the fog's own light, a the share of the blade's that gets through it.
  @location(0) fog: vec4<f32>,
#endif
  // x across the card from its middle (1 = its half width at the root; plain
  // grass: the cell's own u), y the height along the blade.
  @location(1) card: vec2<f32>,
  // xy the atlas cell's corner, z the alpha test, w 1 where the card is
  // mirrored (plain grass: how much of it still shows).
  @location(2) @interpolate(flat) sprite: vec4<f32>,
  // The clump's light and tint.
  @location(3) @interpolate(flat) light: vec3<f32>,
  @location(4) worldPosition: vec3<f32>,
#ifdef MOTION_VECTORS
  // Clip positions now and last frame, without the TAA offset.
  @location(5) motionCurrent: vec4<f32>,
  @location(6) motionPrevious: vec4<f32>,
#endif
};

// Where a blade vertex sits at `time`: bent about its root by the wind's
// gust fronts and per-blade flutter, gusts and the trample field.
fn grass_bent(time: f32, root: vec3<f32>, across: vec3<f32>, up: vec3<f32>, h: f32, t: f32, seed: f32,
              wind: vec3<f32>, stiffness: f32, tr: vec2<f32>, gust: vec2<f32>) -> vec3<f32> {
  let windLevel = length(wind);
  let windDir = select(vec2<f32>(0.0), wind.xy / max(length(wind.xy), 1e-4), windLevel > 1e-4);
  // Gust fronts rolling across the field in the wind direction.
  var wave = 0.5 + 0.5 * sin(dot(root.xy, windDir) * 0.32 - time * 1.7 + seed * 0.9);
  wave = wave * wave;
  let windBend = windDir * windLevel * (0.06 + 0.16 * wave);
  // Per-blade flutter; a faint idle breeze keeps calm fields alive.
  let flutterAmp = 0.025 + 0.045 * windLevel;
  let flutter = vec2<f32>(
    sin(time * (2.1 + seed * 1.3) + seed * 6.2831),
    cos(time * (1.7 + seed * 1.1) + seed * 3.917),
  ) * flutterAmp;
  let flatAmt = clamp(length(tr), 0.0, 1.0);

  var bend = (windBend + flutter) * stiffness * (1.0 - 0.85 * flatAmt) + gust + tr * 1.35;
  var angle = length(bend);
  if (angle > 1.45) {
    bend = bend * (1.45 / angle);
    angle = 1.45;
  }

  var world = root + across + up * h;
  if (angle > 1e-4 && h > 0.0) {
    var dir = vec3<f32>(bend / angle, 0.0);
    // Keep the arc in the blade/bend plane.
    dir = normalize(dir - up * dot(dir, up) + vec3<f32>(1e-5));
    // Wind curves blades from the tip; a foot folds them from the base.
    let curve = mix(t, sqrt(t), flatAmt);
    let a = angle * curve;
    world = root + across + dir * (h * sin(a)) + up * (h * cos(a));
  }
  return world;
}

#ifdef USE_TRIM
// The trim table row for a card: the closer trim where asked for, else the
// tightest table that holds every texel the card can draw. `across` and
// `upright` are its width and height in the world, `offset` its root from the
// camera; the mip follows whichever of the two is seen more edge on.
fn grass_trim_table(closer: bool, across: vec3<f32>, upright: vec3<f32>, offset: vec3<f32>, bent: bool) -> i32 {
  if (closer) { return GRASS_CELLS * 2; }
  let far = length(offset);
  // Its nearest and furthest points are no further from the root than this.
  let reach = length(across) + length(upright);
  if (bent || far <= reach) { return GRASS_CELLS; }
  let view = offset / far;
  let pixels = min(length(cross(across, view)), length(cross(upright, view)))
    * frame.projection[1][1] * 0.5 * frame.viewport.y / (far + reach);
  let texels = 0.5 * f32(max(textureDimensions(mapTexture, 0).x, textureDimensions(mapTexture, 0).y));
  return select(GRASS_CELLS, 0, texels < pixels * f32(1 << (GRASS_NEAR_MIP - 1)));
}
#endif

// A card's half width at a height along the blade, of that at its root (createGrassClumpGeometry).
fn grass_taper(t: f32) -> f32 {
  return 1.0 - 0.12 * t;
}

// The card's own u at a point on it. A segment narrows towards the tip, so u
// runs a little differently over each of its two triangles; working it out
// from the place on the card keeps blades where the whole card has them
// however far its edges were trimmed.
fn grass_card_u(card: vec2<f32>) -> f32 {
  let segments = f32(GRASS_ROWS - 1);
  let along = clamp(card.y * segments, 0.0, segments);
  let segment = min(floor(along), segments - 1.0);
  let f = along - segment;
  let low = grass_taper(segment / segments);
  let high = grass_taper((segment + 1.0) / segments);
  let lower = (card.x + low + (low - high) * f) / (2.0 * low);
  let upper = (card.x + low + (high - low) * f) / (2.0 * high);
  return select(upper, lower, lower > f);
}

// The scene's fog at a clip position, as the light it adds and the share it lets through.
fn grass_fog(clip: vec4<f32>, world: vec3<f32>) -> vec4<f32> {
  // Corners off screen or behind the camera take the edge's fog.
  let ndc = clamp(clip.xy / max(clip.w, 1e-3), vec2<f32>(-1.0), vec2<f32>(1.0));
  let pixel = vec2<f32>(0.5 + 0.5 * ndc.x, 0.5 - 0.5 * ndc.y) * frame.viewport.xy;
  let far = distance(world, frame.cameraPosition.xyz);
  let added = apply_fog(vec3<f32>(0.0), pixel, far);
  return vec4<f32>(added, apply_fog(vec3<f32>(1.0), pixel, far).g - added.g);
}

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  // Drawn directly with the candidate count: clumps past the kept count
  // collapse to one point, which rasterises nothing.
  if (input.instance >= instanceDraw[1]) {
    var skipped: VertexOutput;
    skipped.position = vec4<f32>(0.0, 0.0, 0.0, 1.0);
    return skipped;
  }
  let object = objects[instanceParams.objectIndex];
  let material = materials[object.materialIndex];
  let clump = clumps[input.instance];
  let t = input.uv.y;

  // Atlas cell for this card (2x2 ARE grass atlas, LL/LR/UL/UR).
  var cell = clump.quads.z;
  if (input.quadIdx < 0.5) { cell = clump.quads.x; } else if (input.quadIdx < 1.5) { cell = clump.quads.y; }
  let column = cell - 2.0 * floor(cell / 2.0);
  let row = floor(cell / 2.0);
  let seed = clump.look.x;
  let mirror = select(0.0, 1.0, fract(seed * 7.31 + input.quadIdx * 0.37) > 0.5);

  // World-space clump basis.
  let model = object.model;
  let root = (model * vec4<f32>(clump.right.w, clump.up.w, clump.forward.w, 1.0)).xyz;
  let rightAxis = (model * vec4<f32>(clump.right.xyz, 0.0)).xyz;
  let upAxis = (model * vec4<f32>(clump.up.xyz, 0.0)).xyz;
  let forwardAxis = (model * vec4<f32>(clump.forward.xyz, 0.0)).xyz;
  let up = normalize(upAxis);
  let offset = rightAxis * input.position.x + upAxis * input.position.y + forwardAxis * input.position.z;
  var h = dot(offset, up);
  var across = offset - up * h;
  var cardU = input.uv.x;

  // Distance LOD (draw distance scales its thresholds), thinned by density.
  let dist = distance(frame.cameraPosition.xyz, root);
#ifdef PLAIN_GRASS
  let shown = 1.0 - clamp((dist * dist - PLAIN_NEAR * PLAIN_NEAR) / (PLAIN_FAR * PLAIN_FAR - PLAIN_NEAR * PLAIN_NEAR), 0.0, 1.0);
#else
  let lod = grass_lod_fraction(dist * material.params4.y);
  let keep = lod * material.params4.x;
  let vis = clamp((keep - clump.quads.w) / LOD_TRANSITION, 0.0, 1.0);
  let widen = clamp(inverseSqrt(max(lod, 0.08)), 1.0, 1.7);
#endif

  // Bend (radians, world XY).
  let wind = material.params1.xyz;
  var tr = vec2<f32>(0.0);
#ifdef USE_TRAMPLE
  tr = grass_trample(root.xy, material.params2);
#endif
  let flatAmt = clamp(length(tr), 0.0, 1.0);
  var gust = vec2<f32>(0.0);
#ifdef USE_GUSTS
  gust = grass_gust(root, material.params3) * 0.45;
#endif

#ifdef USE_TRIM
  // Trimmed cards: slide each edge vertex along its row to the span of the
  // atlas cell that can draw (a row with nothing collapses to the middle).
  {
    // Along the card's own line (see createGrassClumpGeometry).
    let cardAngle = input.quadIdx * (3.14159265 / f32(GRASS_CARDS));
    let line = rightAxis * cos(cardAngle) + forwardAxis * sin(cardAngle);
    let size = material.params0.y;
    let table = grass_trim_table(material.params0.w > 0.5, line * (size * widen * vis), upAxis * (size * vis),
      root - frame.cameraPosition.xyz, length(tr) + length(gust) + length(wind) * 0.22 > 0.7);
    let span = textureLoad(trimTexture, vec2<i32>(i32(round(t * f32(GRASS_ROWS - 1))), i32(cell) + table), 0).xy;
    // The cell u this vertex samples (0 or 1) and the u it should.
    let cellU = 1.0 - mix(input.uv.x, 1.0 - input.uv.x, mirror);
    var edgeU = select(span.x, span.y, cellU > 0.5);
    if (span.x > span.y) { edgeU = 0.5; }
    let side = mix(1.0 - edgeU, edgeU, mirror);
    let halfWidth = size * 0.5 * grass_taper(t);
    let shift = halfWidth * 2.0 * (side - input.uv.x);
    let moved = line * shift;
    let lift = dot(moved, up);
    h = h + lift;
    across = across + moved - up * lift;
    cardU = side;
  }
#endif

#ifdef PLAIN_GRASS
  // The top edge is as much wider as the blade is taller.
  across = across * mix(1.0, length(upAxis), t);
  // Only the tops move, pushed over by the wind.
  var lean = vec2<f32>(0.0);
#ifdef USE_LEAN
  let cell2 = vec2<i32>(floor(root.xy));
  let away = abs(cell2 - vec2<i32>(floor(frame.cameraPosition.xy)));
  if (max(away.x, away.y) < 15) {
    lean = textureLoad(leanTexture, ((cell2 % 32) + 32) % 32, 0).xy;
  }
#endif
  let world = root + across + up * h + vec3<f32>(lean * t, 0.0);
#else
  across = across * widen * vis;
  h = h * vis;
  let world = grass_bent(frame.time.x, root, across, up, h, t, seed, wind, material.params0.z, tr, gust);
#endif

  var out: VertexOutput;
  out.position = frame.viewProjection * vec4<f32>(world, 1.0);
#ifdef MOTION_VECTORS
  // Last frame's sway; gusts and trampling change slowly, so this frame's stand in.
#ifdef PLAIN_GRASS
  let previousWorld = world;
#else
  let previousWorld = grass_bent(motion.time.y, root, across, up, h, t, seed, wind, material.params0.z, tr, gust);
#endif
  out.motionCurrent = motion.currentViewProjection * vec4<f32>(world, 1.0);
  out.motionPrevious = motion.previousViewProjection * vec4<f32>(previousWorld, 1.0);
#endif
  out.worldPosition = world;
  var lightmap = vec3<f32>(1.0);
#ifdef USE_LIGHTMAP
  lightmap = textureSampleLevel(lightmapTexture, lightmapSampler, clump.lightmapUv.xy, 0.0).rgb;
#endif
  let own = material.color.rgb * mix(vec3<f32>(1.0), frame.ambientColor.rgb, material.params4.w);
  var light = min(own + lightmap, vec3<f32>(1.0));
#ifdef PLAIN_GRASS
  out.card = vec2<f32>(1.0 - mix(cardU, 1.0 - cardU, mirror), t);
  out.sprite = vec4<f32>(column * 0.5, row * 0.5, material.params0.x, shown);
  out.light = light;
#else
  out.fog = grass_fog(out.position, world);
  out.card = vec2<f32>((2.0 * cardU - 1.0) * grass_taper(t), t);
  out.sprite = vec4<f32>(column * 0.5, row * 0.5, material.params0.x, mirror);
  // Per-clump brightness and a little sun-bleached dryness for variety.
  light = light * clump.look.y * mix(vec3<f32>(1.0), vec3<f32>(1.1, 1.04, 0.78), clump.look.z);
  // Flattened grass catches more light along the blade.
  out.light = light * (1.0 + 0.12 * flatAmt);
#endif
  return out;
}

struct FragmentOutput {
  @location(0) color: vec4<f32>,
#ifdef MOTION_VECTORS
  // The renderer's motion target (forward pass attachment 2).
  @location(2) motion: vec4<f32>,
#endif
};

@fragment
fn fs_main(input: VertexOutput, @builtin(front_facing) front: bool) -> FragmentOutput {
#ifdef PLAIN_GRASS
  let cellU = input.card.x;
#else
  let u = grass_card_u(input.card);
  let cellU = mix(1.0 - u, u, input.sprite.w);
#endif
  // A small inset keeps mip sampling from bleeding across atlas cells.
  let cellUv = clamp(vec2<f32>(cellU, input.card.y), vec2<f32>(0.004), vec2<f32>(0.996));
  let uv = input.sprite.xy + 0.5 * cellUv;
  var texel = textureSample(mapTexture, mapSampler, uv);
  // Mips average alpha toward zero; push it back up with distance so far
  // blades keep their body instead of dissolving under the cutoff.
  let texSize = vec2<f32>(textureDimensions(mapTexture, 0));
  let dx = dpdx(uv * texSize);
  let dy = dpdy(uv * texSize);
  let mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  texel.a = texel.a * (1.0 + mip * 0.25);
#ifdef PLAIN_GRASS
  texel.a = texel.a * input.sprite.w;
#endif
  if (texel.a < input.sprite.z) { discard; }

  var color = texel.rgb * input.light;
#ifdef PLAIN_GRASS
  color = apply_fog(color, input.position.xy, length(input.worldPosition - frame.cameraPosition.xyz));
#else
  // Self-shadowing deep in the clump, lighter tips.
  let height = input.card.y;
  let occlusion = mix(0.55, 1.0, smoothstep(0.0, 0.7, height));
  color = color * occlusion * (1.0 + 0.1 * height * height);
  color = color * input.fog.a + input.fog.rgb;
#endif
#ifdef USE_SHADOWS
  color = color * shadow_factor_single(input.worldPosition, frame.cameraPosition.xyz);
#endif
  // Force Sight: luminance times the desaturation factor.
  if (frame.fogParams.z > 0.0) {
    color = vec3<f32>(dot(color, vec3<f32>(0.3, 0.59, 0.11)) * frame.fogParams.z);
  }
  var out: FragmentOutput;
  out.color = vec4<f32>(color, 1.0);
#ifdef MOTION_VECTORS
  out.motion = motion_output(input.motionCurrent, input.motionPrevious);
#endif
  return out;
}
