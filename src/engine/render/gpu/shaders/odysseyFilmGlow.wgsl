// Film glow, over the lit scene and before tone mapping: what a film camera of
// the late 1970s adds around bright things.
//
// Halation:  light that passes through the film, bounces off its back and
//            exposes it again from behind: a tight red-orange rim. The layers
//            on top hold back blue, so a blue light gets it only from its
//            white core.
// Diffusion: a mist filter on the lens: a wide, faint veil in the light's own
//            colour.
//
// extract:   the bright parts of the scene, at a size that does not depend on
//            the picture's. rgb: their colour; a: how much of it reaches the
//            back of the film.
// down, up:  a pyramid of ever smaller copies, put back together from the
//            smallest: a wide, smooth blur for the price of a few small draws.
// rim:       the narrow blur the halation is made from.
// composite: full size. Only what a blur adds beyond the light itself shows,
//            so bright things stay as bright as they were and white stays white.
//
// The scene holds display values; light adds up in linear ones.

struct Params {
  // Right of the split: x halation, y diffusion
  shown: vec2<f32>,
  // Left of it
  before: vec2<f32>,
  // Where the split is, 0 to 1 across the picture
  split: f32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var source: texture_2d<f32>;
@group(0) @binding(3) var wide: texture_2d<f32>;
@group(0) @binding(4) var rimMap: texture_2d<f32>;

const GAMMA = 2.2;
// Display values where a colour starts to glow, and where it does in full.
const KNEE = vec2<f32>(0.6, 0.95);
// How strongly red, green and blue light come back through the film.
const THROUGH = vec3<f32>(0.68, 0.32, 0.0);
// Above 1 because a thin light, such as a blade, loses most of itself in the blur.
const HALATION_COLOR = vec3<f32>(1.0, 0.26, 0.06) * 1.8;
// Share of each level that comes from the smaller ones.
const SPREAD = 0.6;

struct Corner {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> Corner {
  let at = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  return Corner(vec4<f32>(at * 2.0 - 1.0, 0.0, 1.0), vec2<f32>(at.x, 1.0 - at.y));
}

fn to_linear(c: vec3<f32>) -> vec3<f32> {
  return pow(max(c, vec3<f32>(0.0)), vec3<f32>(GAMMA));
}

fn to_display(c: vec3<f32>) -> vec3<f32> {
  return pow(max(c, vec3<f32>(0.0)), vec3<f32>(1.0 / GAMMA));
}

// The bright part of a scene colour, by its strongest channel: a saturated
// blade counts as much as a white lamp.
fn highlight(display: vec3<f32>) -> vec4<f32> {
  let c = clamp(display, vec3<f32>(0.0), vec3<f32>(1.0));
  let light = to_linear(c) * smoothstep(KNEE.x, KNEE.y, max(c.r, max(c.g, c.b)));
  return vec4<f32>(light, dot(light, THROUGH));
}

// Sixteen samples of up to four pixels each, so small lights do not flicker as
// they cross the coarser grid.
@fragment
fn extract(in: Corner) -> @location(0) vec4<f32> {
  let size = vec2<f32>(dpdx(in.uv.x), dpdy(in.uv.y));
  var sum = vec4<f32>(0.0);
  for (var y = 0; y < 4; y++) {
    for (var x = 0; x < 4; x++) {
      let at = in.uv + (vec2<f32>(f32(x), f32(y)) - 1.5) * 0.25 * size;
      sum += highlight(textureSampleLevel(source, linearSampler, at, 0.0).rgb);
    }
  }
  return sum / 16.0;
}

@fragment
fn down(in: Corner) -> @location(0) vec4<f32> {
  let px = 1.0 / vec2<f32>(textureDimensions(source));
  var sum = textureSampleLevel(source, linearSampler, in.uv, 0.0) * 4.0;
  sum += textureSampleLevel(source, linearSampler, in.uv + px * vec2<f32>(-1.0, -1.0), 0.0);
  sum += textureSampleLevel(source, linearSampler, in.uv + px * vec2<f32>(1.0, -1.0), 0.0);
  sum += textureSampleLevel(source, linearSampler, in.uv + px * vec2<f32>(-1.0, 1.0), 0.0);
  sum += textureSampleLevel(source, linearSampler, in.uv + px * vec2<f32>(1.0, 1.0), 0.0);
  return sum / 8.0;
}

// A small texture drawn larger through a 3 x 3 tent, which hides its texels.
fn tent(map: texture_2d<f32>, uv: vec2<f32>) -> vec4<f32> {
  let px = 1.0 / vec2<f32>(textureDimensions(map));
  var sum = vec4<f32>(0.0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let weight = f32((2 - abs(x)) * (2 - abs(y)));
      sum += textureSampleLevel(map, linearSampler, uv + vec2<f32>(f32(x), f32(y)) * px, 0.0) * weight;
    }
  }
  return sum / 16.0;
}

@fragment
fn up(in: Corner) -> @location(0) vec4<f32> {
  return mix(textureSampleLevel(source, linearSampler, in.uv, 0.0), tent(wide, in.uv), SPREAD);
}

@fragment
fn rim(in: Corner) -> @location(0) vec4<f32> {
  return tent(source, in.uv);
}

@fragment
fn composite(in: Corner) -> @location(0) vec4<f32> {
  let scene = textureLoad(source, vec2<i32>(in.position.xy), 0);
  let amount = select(params.shown, params.before, in.uv.x < params.split);
  let own = highlight(scene.rgb);
  let halation = max(textureSampleLevel(rimMap, linearSampler, in.uv, 0.0).a - own.a, 0.0) * amount.x;
  let veil = max(textureSampleLevel(wide, linearSampler, in.uv, 0.0).rgb - own.rgb, vec3<f32>(0.0)) * amount.y;
  return vec4<f32>(to_display(to_linear(scene.rgb) + HALATION_COLOR * halation + veil), scene.a);
}
