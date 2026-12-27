// Enhanced water (USE_WATER_ENHANCED, the Enhanced Water graphics option):
// a drop-in replacement for the original water shading on the same mesh and
// textures. Requires <common>, <odyssey_soft_particles> and a `frame`
// uniform; samples the material's height map when it has one
// (WATER_HEIGHT): the map itself (USE_BUMPMAP), or the heights a normal map
// made from one keeps in its alpha (BUMP_HEIGHT).
//
// - Waves: a few travelling sine waves in world space plus two layers of the
//   water's height map scrolling against each other, flattening with
//   distance so far water does not shimmer.
// - Shading: the original lit water colour is the body, darkened as the
//   water deepens; the reflection (the water's cube map, or the fog colour)
//   blends in by a Fresnel term, kept at least as strong as the texture's
//   reflection mask asked for; the sun adds a sharp glint.
// - Depth: the opaque scene depth behind the water gives its thickness,
//   so shallows are clearer, deep water more opaque, and the shoreline
//   softens and foams. The light through it is absorbed by colour, red
//   first, so deep water takes on the hue of the water's own texture.
// - Refraction (USE_WATER_REFRACTION, the Water Refraction option): the
//   opaque scene behind the water is drawn in the shader, bent by the waves
//   and absorbed by its depth, instead of blending the water over it.
// - Shoreline foam (USE_WATER_FOAM, the Shoreline Foam option): foam by
//   the water's vertical depth, a broken line where it meets the shore or
//   anything standing in it, lines of foam lapping in towards the shore,
//   and wakes behind characters walking through it. With the shore map
//   (frame group binding 12) the foam follows the water's edge across the
//   surface, and lapping lines need open water, so a shallow stream does not
//   foam from bank to bank.
// - Ripples: rings spreading from where characters stand or walk in the
//   water, and faint ambient rings, from the ripple buffer (frame group
//   binding 11, written by the Water Ripples option; empty when it is off).

struct WaterSurface {
  normal: vec3<f32>,
  /** 0..1 height of the scrolling detail, for breaking up the foam. */
  height: f32,
};

const WATER_WAVES = 4;
const WATER_TAU = 6.283185307;
const WATER_WAVE_DIRECTIONS = array<vec2<f32>, 4>(
  vec2<f32>(0.958, 0.287),
  vec2<f32>(-0.371, 0.928),
  vec2<f32>(0.659, -0.753),
  vec2<f32>(-0.976, -0.217),
);
const WATER_WAVE_LENGTHS = array<f32, 4>(9.0, 5.7, 3.1, 1.7);
// Peak slope of each wave (wave number * amplitude).
const WATER_WAVE_SLOPES = array<f32, 4>(0.09, 0.06, 0.035, 0.02);
// World units over which the waves, and the finer height-map ripples, halve.
const WATER_WAVE_DISTANCE = 60.0;
const WATER_RIPPLE_DISTANCE = 15.0;
// How opaque a metre of water is.
const WATER_ABSORPTION = 0.35;
// Shoreline foam band, in world units of water depth.
const WATER_FOAM_DEPTH = 0.6;
// The water edge fades in over this depth.
const WATER_EDGE_DEPTH = 0.12;
// How far (world units) the waves' slope shifts what is seen through a
// metre or more of water.
const WATER_REFRACTION = 0.35;
// With refraction, water reaches its authored opacity over a few world
// units of depth at this rate, so the shallows show what lies under them.
const WATER_CLARITY = 1.2;

#ifdef USE_WATER_REFRACTION
@group(0) @binding(10) var opaqueColor: texture_2d<f32>;

// The opaque scene colour at `uv`, filtered by hand (the fog chunk, and with
// it the frame's filtering sampler, is left out of unfogged models).
fn water_opaque_color(uv: vec2<f32>) -> vec3<f32> {
  let size = vec2<f32>(textureDimensions(opaqueColor));
  let p = clamp(uv * size - 0.5, vec2<f32>(0.0), size - 1.0);
  let i = vec2<i32>(floor(p));
  let j = min(i + 1, vec2<i32>(size) - 1);
  let f = fract(p);
  let top = mix(textureLoad(opaqueColor, i, 0).rgb, textureLoad(opaqueColor, vec2<i32>(j.x, i.y), 0).rgb, f.x);
  let bottom = mix(textureLoad(opaqueColor, vec2<i32>(i.x, j.y), 0).rgb, textureLoad(opaqueColor, j, 0).rgb, f.x);
  return mix(top, bottom, f.y);
}
#endif

struct WaterShade {
  /**
   * The water's own light (body, reflection, glint, foam), not
   * premultiplied, and in alpha how much of the pixel it covers.
   */
  color: vec4<f32>,
  /** The scene seen through the water, already weighted (refraction only). */
  behind: vec3<f32>,
  /** Fade-in at the shoreline (refraction only; otherwise in color.a). */
  edge: f32,
};

// How much of each colour a world unit of water absorbs: red most, and
// least of the colour the water's own texture leans to.
fn water_absorption(body: vec3<f32>) -> vec3<f32> {
  let tint = body / max(max(body.r, max(body.g, body.b)), 1e-3);
  return WATER_ABSORPTION * (vec3<f32>(1.4) - tint) * vec3<f32>(1.9, 1.5, 1.3);
}

// Water ripple rings: header x = count, yzw = the shore map's corner and
// cells per world unit (0: no map); per ring a = centre xyz on the water and
// start time, b.x = strength.
struct WaterRipples {
  header: vec4<f32>,
  rings: array<vec4<f32>, 64>,
};
@group(0) @binding(11) var<uniform> waterRipples: WaterRipples;

// Ring speed (world units a second), lifetime (seconds, matching the CPU
// side) and wavelength (world units).
const WATER_RIPPLE_SPEED = 0.8;
const WATER_RIPPLE_LIFE = 3.0;
const WATER_RIPPLE_WAVELENGTH = 0.3;
// Water further than this above or below a ring's centre is other water.
const WATER_RIPPLE_HEIGHT = 0.6;

// The slope (world xy) the ripple rings give the water at `position`.
fn water_ripple_slope(position: vec3<f32>, time: f32) -> vec2<f32> {
  var slope = vec2<f32>(0.0);
  let count = u32(waterRipples.header.x);
  let k = WATER_TAU / WATER_RIPPLE_WAVELENGTH;
  for (var i = 0u; i < count; i++) {
    let a = waterRipples.rings[i * 2u];
    let age = time - a.w;
    if (age < 0.0 || age > WATER_RIPPLE_LIFE || abs(position.z - a.z) > WATER_RIPPLE_HEIGHT) { continue; }
    let offset = position.xy - a.xy;
    let r = length(offset);
    let front = 0.05 + age * WATER_RIPPLE_SPEED;
    let x = r - front;
    let width = 0.1 + age * 0.12;
    if (r < 1e-3 || abs(x) > width * 3.0) { continue; }
    let fade = 1.0 - age / WATER_RIPPLE_LIFE;
    // A short wave packet riding the ring, weakening as it spreads.
    let amplitude = waterRipples.rings[i * 2u + 1u].x * fade * fade / (1.0 + front * 1.5);
    slope += (offset / r) * (amplitude * exp(-(x * x) / (width * width)) * cos(k * x));
  }
  return slope;
}

#ifdef USE_WATER_FOAM
// Foam line where the water meets the shore, in world units of vertical depth.
const WATER_FOAM_CONTACT = 0.22;
// Lines of foam lap in towards the shore from this depth...
const WATER_FOAM_REACH = 1.1;
// ...this far apart in depth, moving in at this many lines a second.
const WATER_FOAM_SPACING = 0.32;
const WATER_FOAM_SPEED = 0.22;
// World units over which the lapping lines blur into a band.
const WATER_FOAM_DISTANCE = 35.0;
// Ripple rings younger than this (seconds) leave foam at their front.
const WATER_FOAM_WAKE = 1.2;
// With the shore map: lines lap in from this far out (world units)...
const WATER_FOAM_SHORE_REACH = 2.4;
// ...this far apart, where at least this much open water lies around (about
// half the water's width), fully from the second.
const WATER_FOAM_SHORE_SPACING = 0.7;
const WATER_FOAM_OPEN_MIN = 1.5;
const WATER_FOAM_OPEN_FULL = 3.5;
// The foam line along the water's edge, from its narrowest to its widest
// (world units), never more than half the open water so a stream's middle
// stays clear. It is the same from every angle and distance.
const WATER_FOAM_EDGE_MIN = 0.55;
const WATER_FOAM_EDGE = 0.8;
// Depth (vertical) where things stand in the water foam around them.
const WATER_FOAM_OBJECT_DEPTH = 0.08;
// Flow (world units a second) where froth starts to thin, and where only the
// thin contact line, this wide, is left.
const WATER_FOAM_FLOW_STILL = 0.3;
const WATER_FOAM_FLOW_FAST = 1.2;
const WATER_FOAM_FLOW_CONTACT = 0.08;
// How much the foam covers the water at most, and how much of its own colour
// it keeps over the water's (the rest blends into the water).
const WATER_FOAM_OPACITY = 0.8;
const WATER_FOAM_BLEND = 0.75;
// Bubbles in the froth, per world unit.
const WATER_FOAM_BUBBLES = 7.0;

@group(0) @binding(12) var waterShore: texture_2d<f32>;

// The shore map at `p` (world xy): x = distance to the shore, y = open water
// around, z = depth of the bed (world units), w = how fast the water flows
// (world units a second); x < 0 where there is no map.
fn water_shore(p: vec2<f32>) -> vec4<f32> {
  let map = waterRipples.header.yzw;
  if (map.z <= 0.0) { return vec4<f32>(-1.0, 0.0, 0.0, 0.0); }
  let size = vec2<f32>(textureDimensions(waterShore));
  // Beyond the map lies open water, far from any shore.
  let at = (p - map.xy) * map.z;
  if (any(at < vec2<f32>(0.0)) || any(at > size)) { return vec4<f32>(1000.0, 1000.0, 10.0, 0.0); }
  let q = clamp(at - 0.5, vec2<f32>(0.0), size - 1.0);
  let i = vec2<i32>(floor(q));
  let j = min(i + 1, vec2<i32>(size) - 1);
  let f = fract(q);
  let top = mix(textureLoad(waterShore, i, 0), textureLoad(waterShore, vec2<i32>(j.x, i.y), 0), f.x);
  let bottom = mix(textureLoad(waterShore, vec2<i32>(i.x, j.y), 0), textureLoad(waterShore, j, 0), f.x);
  return mix(top, bottom, f.y);
}

fn water_hash(p: vec2<f32>) -> f32 {
  let q = p - floor(p / 289.0) * 289.0;
  return fract(sin(dot(q, vec2<f32>(127.1, 311.7))) * 43758.5453);
}

fn water_noise(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(water_hash(i), water_hash(i + vec2<f32>(1.0, 0.0)), u.x),
    mix(water_hash(i + vec2<f32>(0.0, 1.0)), water_hash(i + vec2<f32>(1.0, 1.0)), u.x),
    u.y,
  );
}

// Foam at the front of young ripple rings from characters walking in the
// water (faint rings, standing or ambient, leave none).
fn water_ripple_foam(position: vec3<f32>, time: f32) -> f32 {
  var foam = 0.0;
  let count = u32(waterRipples.header.x);
  for (var i = 0u; i < count; i++) {
    let a = waterRipples.rings[i * 2u];
    let age = time - a.w;
    if (age < 0.0 || age > WATER_FOAM_WAKE || abs(position.z - a.z) > WATER_RIPPLE_HEIGHT) { continue; }
    let strength = smoothstep(0.2, 0.5, waterRipples.rings[i * 2u + 1u].x);
    let x = length(position.xy - a.xy) - (0.05 + age * WATER_RIPPLE_SPEED);
    let width = 0.06 + age * 0.08;
    let fade = 1.0 - age / WATER_FOAM_WAKE;
    foam += strength * fade * fade * exp(-(x * x) / (width * width));
  }
  return foam;
}

// Shoreline foam at `depth` (vertical, world units) of water, broken up by
// noise and the wave detail `height`.
// Distance to the nearest wall between cells scattered over the plane (0 on
// a wall): the walls of a bed of bubbles. The cells wobble a little in time.
fn water_cells(p: vec2<f32>, time: f32) -> f32 {
  let i = floor(p);
  let f = fract(p);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let o = vec2<f32>(f32(x), f32(y));
      let h = vec2<f32>(water_hash(i + o), water_hash(i + o + vec2<f32>(17.3, 5.1)));
      let c = o + 0.5 + 0.35 * sin(time * 0.6 + h * 6.2831);
      let d = length(c - f);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}

// Froth: solid foam (1) pitted with holes (0) of differing sizes where bubbles
// have burst, larger holes among finer ones. Holes too small to see at this
// distance blend to their average so they do not shimmer.
fn water_froth(p: vec2<f32>, distance: f32, time: f32) -> f32 {
  let q = p * WATER_FOAM_BUBBLES;
  let size = water_noise(q * 0.37 + 3.3);
  let large = smoothstep(0.5 - size * 0.2, 0.58 - size * 0.2, water_cells(q, time));
  let fine = smoothstep(0.46, 0.56, water_cells(q * 2.1 + 7.1, time * 1.3));
  let froth = 1.0 - max(large, fine * 0.6);
  let perPixel = distance * WATER_FOAM_BUBBLES / 600.0;
  return mix(froth, 0.8, smoothstep(0.25, 0.7, perPixel));
}

// The froth under the foam water_foam last gave, which shades it: bubble
// walls bright, the hollows between them grey.
var<private> water_foam_froth: f32 = 0.75;

fn water_foam(position: vec3<f32>, depth: f32, distance: f32, height: f32, time: f32) -> f32 {
  let p = position.xy;
  let n = water_noise(p * 1.7 + time * vec2<f32>(0.05, 0.03)) * 0.6
    + water_noise(p * 4.3 - time * vec2<f32>(0.04, 0.07)) * 0.4;
  let wake = water_ripple_foam(position, time) * smoothstep(0.2, 0.6, n + 0.2);
  let near = 1.0 / (1.0 + distance / WATER_FOAM_DISTANCE);
  let shore = water_shore(p);
  if (shore.x >= 0.0) {
    let across = shore.x;
    let open = shore.y;
    // Running water carries froth away before it can gather: in a fast
    // stream only a thin line clings to the bank.
    let still = 1.0 - smoothstep(WATER_FOAM_FLOW_STILL, WATER_FOAM_FLOW_FAST, shore.w);
    // Foam gathers against the bank: a thin unbroken line where the water
    // meets it, then clumps that break apart into patches further out,
    // drifting slowly, all made of bubbles.
    let edgeWidth = min(clamp(open * 0.4, WATER_FOAM_EDGE_MIN, WATER_FOAM_EDGE), open * 0.5);
    let gather = 1.0 - smoothstep(0.0, edgeWidth, across);
    var edge = 0.0;
    if (gather > 0.0) {
      let clumpNoise = water_noise(p * 1.3 + time * vec2<f32>(0.03, 0.02)) * 0.6
        + water_noise(p * 3.7 - time * vec2<f32>(0.02, 0.05)) * 0.4;
      // Soft-edged, thinning as they spread from the bank.
      let clumps = smoothstep(0.7 - gather * 0.6, 0.98 - gather * 0.6, clumpNoise) * smoothstep(0.0, 0.4, gather) * mix(0.5, 1.0, gather) * still;
      let contact = (1.0 - smoothstep(0.0, mix(WATER_FOAM_FLOW_CONTACT, 0.2, still), across + (n - 0.5) * 0.08)) * mix(0.6, 0.9, still);
      let froth = water_froth(p, distance, time);
      // Thick foam hides its hollows; thin foam at the clumps' edges is
      // mostly bubble walls.
      water_foam_froth = mix(froth, 1.0, contact * 0.5);
      edge = max(contact, clumps) * mix(0.3, 1.0, water_foam_froth);
    }
    // Around anything standing in the water: only where something rises
    // above the bed the map knows, so a shallow bed alone never foams, and
    // left to the edge line near the shore.
    let raised = smoothstep(0.1, 0.2, shore.z - depth);
    let around = (1.0 - smoothstep(0.0, WATER_FOAM_OBJECT_DEPTH, depth + (n - 0.5) * 0.04)) * smoothstep(0.3, 0.6, n + 0.1)
      * raised * smoothstep(0.8, 1.6, across);
    // Lines lapping in, only where there is room for them.
    let roomy = smoothstep(WATER_FOAM_OPEN_MIN, WATER_FOAM_OPEN_FULL, open);
    // They stay in the outer half of the water, so a channel's middle is clear.
    let reachOut = min(WATER_FOAM_SHORE_REACH, open * 0.5);
    let reach = (1.0 - smoothstep(0.0, max(reachOut, 1e-3), across)) * roomy;
    let phase = fract(across / WATER_FOAM_SHORE_SPACING + time * WATER_FOAM_SPEED + n * 0.6);
    let line = smoothstep(0.0, 0.08, phase) * (1.0 - smoothstep(0.08, 0.5, phase));
    let lines = reach * reach * mix(0.35, line, near) * smoothstep(0.3, 0.6, n + (height - 0.5) * 0.4 + reach * 0.2);
    return clamp(max(max(edge, around), lines) + wake, 0.0, 1.0);
  }
  // A ragged line where the water meets the shore.
  let contact = (1.0 - smoothstep(0.0, WATER_FOAM_CONTACT, depth + (n - 0.5) * 0.12)) * smoothstep(0.25, 0.55, n + 0.15);
  // Lines lapping in: each keeps its depth phase as the time grows, so it
  // moves to shallower water, with a sharp front and a fading trail.
  let reach = 1.0 - smoothstep(0.0, WATER_FOAM_REACH, depth);
  let phase = fract(depth / WATER_FOAM_SPACING + time * WATER_FOAM_SPEED + n * 0.6);
  let line = smoothstep(0.0, 0.08, phase) * (1.0 - smoothstep(0.08, 0.5, phase));
  let lines = reach * reach * mix(0.35, line, near) * smoothstep(0.3, 0.6, n + (height - 0.5) * 0.4 + reach * 0.2);
  return clamp(max(contact, lines) + wake, 0.0, 1.0);
}
#endif

// A height-map texel step and the slope it gives in each axis.
#ifdef USE_BUMPMAP
fn water_height(uv: vec2<f32>) -> f32 { return textureSampleLevel(bumpTexture, bumpSampler, uv, 0.0).x; }
#else
#ifdef BUMP_HEIGHT
fn water_height(uv: vec2<f32>) -> f32 { return textureSampleLevel(bumpTexture, bumpSampler, uv, 0.0).a; }
#endif
#endif

#ifdef WATER_HEIGHT
fn water_height_slope(uv: vec2<f32>, texel: vec2<f32>) -> vec3<f32> {
  let h = water_height(uv);
  return vec3<f32>(water_height(uv + vec2<f32>(texel.x, 0.0)) - h, water_height(uv + vec2<f32>(0.0, texel.y)) - h, h);
}
#endif

fn water_surface(position: vec3<f32>, geometric: vec3<f32>, uv: vec2<f32>, time: f32) -> WaterSurface {
  let up = normalize(geometric);
  // Tangent frame from the world axes, so waves run the same way on every mesh.
  var tangent = vec3<f32>(1.0, 0.0, 0.0) - up * up.x;
  if (dot(tangent, tangent) < 1e-4) { tangent = vec3<f32>(0.0, 1.0, 0.0) - up * up.y; }
  tangent = normalize(tangent);
  let bitangent = cross(up, tangent);
  let p = vec2<f32>(dot(position, tangent), dot(position, bitangent));

  let distance = length(position - frame.cameraPosition.xyz);
  var slope = vec2<f32>(0.0);
  for (var i = 0; i < WATER_WAVES; i++) {
    let k = WATER_TAU / WATER_WAVE_LENGTHS[i];
    // Deep-water dispersion, slowed for calm water.
    let omega = sqrt(9.8 * k) * 0.6;
    let dir = WATER_WAVE_DIRECTIONS[i];
    slope += dir * (WATER_WAVE_SLOPES[i] * cos(k * dot(dir, p) - omega * time));
  }
  slope *= 1.0 / (1.0 + distance / WATER_WAVE_DISTANCE);

  var height = 0.5;
#ifdef WATER_HEIGHT
  let texel = 1.0 / vec2<f32>(textureDimensions(bumpTexture));
  // The uv carries the MDL scroll, which wraps at UV_OFFSET_PERIOD (50)
  // tiles: each layer's scale must take that to whole tiles, or it jumps.
  let a = water_height_slope(uv * 0.5 + time * vec2<f32>(0.021, 0.013), texel);
  let rotated = vec2<f32>(uv.x * 0.6 - uv.y * 0.8, uv.x * 0.8 + uv.y * 0.6);
  let b = water_height_slope(rotated * 0.8 + time * vec2<f32>(-0.017, 0.026), texel);
  slope += (a.xy + b.xy) * (1.2 / (1.0 + distance / WATER_RIPPLE_DISTANCE));
  height = (a.z + b.z) * 0.5;
#endif

  let ripples = water_ripple_slope(position, time);
  slope += vec2<f32>(dot(vec3<f32>(ripples, 0.0), tangent), dot(vec3<f32>(ripples, 0.0), bitangent));

  var surface: WaterSurface;
  surface.normal = normalize(up - tangent * slope.x - bitangent * slope.y);
  surface.height = height;
  return surface;
}

// Water thickness along the view ray: from this fragment to the opaque scene behind it.
fn water_thickness(fragCoord: vec4<f32>) -> f32 {
  let scene = textureLoad(sceneDepth, vec2<i32>(fragCoord.xy), 0);
  return max(soft_view_distance(scene) - soft_view_distance(fragCoord.z), 0.0);
}

#ifdef USE_WATER_REFRACTION
struct WaterRefraction {
  color: vec3<f32>,
  thickness: f32,
};

// The opaque scene behind the water, shifted by the waves' slope (`up` is
// the flat water's normal) the more water it is seen through. Where the
// shift would land on something in front of the water, it is not shifted.
fn water_refraction(fragCoord: vec4<f32>, n: vec3<f32>, up: vec3<f32>, distance: f32, thickness: f32) -> WaterRefraction {
  let slope = (frame.view * vec4<f32>(n - up * dot(n, up), 0.0)).xy;
  let scale = vec2<f32>(frame.projection[0][0], -frame.projection[1][1]) * 0.5;
  let shift = slope * scale * (WATER_REFRACTION * min(thickness, 1.0) / max(distance, 0.5));
  let here = fragCoord.xy * frame.viewport.zw;
  var uv = clamp(here + shift, vec2<f32>(0.0), vec2<f32>(1.0));
  let size = vec2<f32>(textureDimensions(sceneDepth));
  let pixel = vec2<i32>(min(uv * size, size - 1.0));
  var depth = soft_view_distance(textureLoad(sceneDepth, pixel, 0)) - soft_view_distance(fragCoord.z);
  if (depth <= 0.0) {
    uv = here;
    depth = thickness;
  }
  var out: WaterRefraction;
  out.color = water_opaque_color(uv);
  out.thickness = depth;
  return out;
}
#endif

// Shades lit water `body` with its `reflection`; `mask` is the texture's
// reflection mask (1 - alpha), `baseAlpha` the authored water alpha, `up`
// the flat water's normal under the waves' `n`.
fn water_shade(body: vec3<f32>, reflection: vec3<f32>, mask: f32, position: vec3<f32>, n: vec3<f32>, up: vec3<f32>, fragCoord: vec4<f32>, baseAlpha: f32, height: f32) -> WaterShade {
  let toEye = frame.cameraPosition.xyz - position;
  let distance = length(toEye);
  let v = toEye / max(distance, 1e-4);
  let nv = clamp(dot(n, v), 0.0, 1.0);
  let fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
  // The texture's reflection mask head-on, rising to a mirror at grazing angles.
  let reflectivity = clamp(mask + (1.0 - mask) * fresnel, 0.0, 1.0);

  let thickness = water_thickness(fragCoord);
#ifdef USE_WATER_REFRACTION
  let refracted = water_refraction(fragCoord, n, up, distance, thickness);
  let transmitted = exp(-refracted.thickness * water_absorption(body));
#else
  let transmitted = exp(-thickness * water_absorption(body));
#endif
  let absorbed = 1.0 - dot(transmitted, vec3<f32>(1.0 / 3.0));
  // The colours deep water still lets through, at full brightness.
  let deep = transmitted / max(max(transmitted.r, max(transmitted.g, transmitted.b)), 1e-3);
  // Deep water is up to twice as opaque as authored, so faint pools stay clear.
  var opacity = min(baseAlpha * (1.0 + absorbed), 1.0);
#ifdef USE_WATER_REFRACTION
  opacity *= 1.0 - exp(-refracted.thickness * WATER_CLARITY);
  // The water's own colour where it is opaque; the scene shows through the rest.
  var rgb = mix(body * 1.1, body * 0.85, absorbed) * opacity;
#else
  // Deep water darkens towards the colours it lets through.
  var rgb = mix(body * 1.1, body * 0.85 * mix(vec3<f32>(1.0), deep, 0.5), absorbed);
#endif
  rgb = mix(rgb, reflection, reflectivity);

  if (frame.sunDirection.w > 0.5) {
    let l = normalize(frame.sunDirection.xyz);
    let h = normalize(l + v);
    let nh = max(dot(n, h), 0.0);
    let glint = pow(nh, 400.0) * 4.0 + pow(nh, 40.0) * 0.12;
    rgb += frame.sunColor.rgb * glint * max(dot(n, l), 0.0);
  }

#ifdef USE_WATER_FOAM
  // Vertical depth: the thickness along the view ray, seen from above.
  let depth = thickness * max(abs(dot(v, up)), 0.1);
  let foam = water_foam(position, depth, distance, height, frame.time.x) * WATER_FOAM_OPACITY;
#else
  // Foam along the shore, broken up by the wave detail.
  let shore = 1.0 - smoothstep(0.0, WATER_FOAM_DEPTH, thickness);
  let foam = shore * smoothstep(0.45, 0.8, height + shore * 0.35);
#endif
  var light = frame.ambientColor.rgb;
  if (frame.sunDirection.w > 0.5) { light += frame.sunColor.rgb; }
  var foamColor = clamp(light, vec3<f32>(0.35), vec3<f32>(1.0)) * 0.9;
#ifdef USE_WATER_FOAM
  // Matte froth in the light's own colour (not washed to white), a little
  // uneven, so it reads even against a bright sky reflection.
  let tint = mix(vec3<f32>(1.0), light / max(max(max(light.r, light.g), light.b), 1e-3), 0.5);
  let speck = water_noise(position.xy * 5.0 + frame.time.x * vec2<f32>(0.05, -0.04));
  foamColor = mix(foamColor, tint * 0.88, 0.6) * mix(0.85, 1.03, speck) * mix(0.9, 1.03, water_foam_froth);
  // Thin, wet foam takes on the water it floats on.
  foamColor = mix(rgb, foamColor, WATER_FOAM_BLEND);
#endif
  rgb = mix(rgb, foamColor, foam);

  var shade: WaterShade;
#ifdef USE_WATER_FOAM
  // The foam line hides where the water meets the shore, so it fades in sooner.
  let edge = smoothstep(0.0, WATER_EDGE_DEPTH * 0.35, thickness);
#else
  let edge = smoothstep(0.0, WATER_EDGE_DEPTH, thickness);
#endif
#ifdef USE_WATER_REFRACTION
  // What shows through: neither reflected, covered by foam nor the water's
  // own colour, and tinted by the colours the water lets through.
  let through = (1.0 - reflectivity) * (1.0 - foam) * (1.0 - opacity);
  shade.behind = refracted.color * deep * through;
  // The water's own light covers the rest; it is fogged as a surface that
  // covers that share, while the scene behind was fogged where it lies.
  let cover = max(1.0 - through * dot(deep, vec3<f32>(1.0 / 3.0)), 1e-3);
  shade.color = vec4<f32>(rgb / cover, cover);
  shade.edge = edge;
#else
  // The reflection covers what shows through.
  var alpha = opacity;
  alpha = alpha + (1.0 - alpha) * reflectivity * 0.6;
  alpha = max(alpha, foam * 0.9);
  alpha = alpha * edge;
  shade.color = vec4<f32>(rgb, clamp(alpha, 0.0, 1.0));
  shade.behind = vec3<f32>(0.0);
  shade.edge = 1.0;
#endif
  return shade;
}
