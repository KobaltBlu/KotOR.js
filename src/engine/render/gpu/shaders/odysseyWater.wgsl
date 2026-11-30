// Enhanced water (USE_WATER_ENHANCED, the Enhanced Water graphics option):
// a drop-in replacement for the original water shading on the same mesh and
// textures. Requires <common>, <odyssey_soft_particles> and a `frame`
// uniform; samples the material's bump (height) map when USE_BUMPMAP.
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
//   softens and foams.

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

// A height-map texel step and the slope it gives in each axis.
#ifdef USE_BUMPMAP
fn water_height_slope(uv: vec2<f32>, texel: vec2<f32>) -> vec3<f32> {
  let h = textureSample(bumpTexture, bumpSampler, uv).x;
  let hx = textureSample(bumpTexture, bumpSampler, uv + vec2<f32>(texel.x, 0.0)).x;
  let hy = textureSample(bumpTexture, bumpSampler, uv + vec2<f32>(0.0, texel.y)).x;
  return vec3<f32>(hx - h, hy - h, h);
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
#ifdef USE_BUMPMAP
  let texel = 1.0 / vec2<f32>(textureDimensions(bumpTexture));
  let a = water_height_slope(uv * 0.5 + time * vec2<f32>(0.021, 0.013), texel);
  let rotated = vec2<f32>(uv.x * 0.6 - uv.y * 0.8, uv.x * 0.8 + uv.y * 0.6);
  let b = water_height_slope(rotated * 0.8 + time * vec2<f32>(-0.017, 0.026), texel);
  slope += (a.xy + b.xy) * (1.2 / (1.0 + distance / WATER_RIPPLE_DISTANCE));
  height = (a.z + b.z) * 0.5;
#endif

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

// Shades lit water `body` with its `reflection`; `mask` is the texture's
// reflection mask (1 - alpha), `baseAlpha` the authored water alpha.
// Returns colour and alpha, not premultiplied.
fn water_shade(body: vec3<f32>, reflection: vec3<f32>, mask: f32, position: vec3<f32>, n: vec3<f32>, fragCoord: vec4<f32>, baseAlpha: f32, height: f32) -> vec4<f32> {
  let toEye = frame.cameraPosition.xyz - position;
  let v = toEye / max(length(toEye), 1e-4);
  let nv = clamp(dot(n, v), 0.0, 1.0);
  let fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
  // The texture's reflection mask head-on, rising to a mirror at grazing angles.
  let reflectivity = clamp(mask + (1.0 - mask) * fresnel, 0.0, 1.0);

  let thickness = water_thickness(fragCoord);
  let absorbed = 1.0 - exp(-thickness * WATER_ABSORPTION);
  var rgb = mix(body * 1.1, body * 0.85, absorbed);
  rgb = mix(rgb, reflection, reflectivity);

  if (frame.sunDirection.w > 0.5) {
    let l = normalize(frame.sunDirection.xyz);
    let h = normalize(l + v);
    let nh = max(dot(n, h), 0.0);
    let glint = pow(nh, 400.0) * 4.0 + pow(nh, 40.0) * 0.12;
    rgb += frame.sunColor.rgb * glint * max(dot(n, l), 0.0);
  }

  // Foam along the shore, broken up by the wave detail.
  let shore = 1.0 - smoothstep(0.0, WATER_FOAM_DEPTH, thickness);
  let foam = shore * smoothstep(0.45, 0.8, height + shore * 0.35);
  var light = frame.ambientColor.rgb;
  if (frame.sunDirection.w > 0.5) { light += frame.sunColor.rgb; }
  rgb = mix(rgb, clamp(light, vec3<f32>(0.35), vec3<f32>(1.0)) * 0.9, foam);

  // Deep water is up to twice as opaque as authored, so faint pools stay
  // clear; the reflection covers what shows through.
  var alpha = min(baseAlpha * (1.0 + absorbed), 1.0);
  alpha = alpha + (1.0 - alpha) * reflectivity * 0.6;
  alpha = max(alpha, foam * 0.9);
  alpha = alpha * smoothstep(0.0, WATER_EDGE_DEPTH, thickness);
  return vec4<f32>(rgb, clamp(alpha, 0.0, 1.0));
}
