// A movie frame: Y, U and V planes converted to RGB (BT.601, video range),
// luma lightly sharpened, drawn centred at its aspect over black.

struct Movie {
  // xy: half-size in NDC.
  rect: vec4<f32>,
  // xy: luma plane size in texels; zw: picture share of luma and chroma widths.
  sizeScale: vec4<f32>,
  // x: sharpness; y, z: picture share of luma and chroma heights (the planes
  // are padded below the picture).
  params: vec4<f32>,
};

struct VsOut {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@group(0) @binding(0) var<uniform> movie: Movie;
@group(0) @binding(1) var yTex: texture_2d<f32>;
@group(0) @binding(2) var uTex: texture_2d<f32>;
@group(0) @binding(3) var vTex: texture_2d<f32>;
@group(0) @binding(4) var movieSampler: sampler;

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VsOut {
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, 1.0), vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, 1.0),
    vec2<f32>(1.0, 1.0), vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0),
  );
  let c = corners[index];
  var out: VsOut;
  out.position = vec4<f32>(c * movie.rect.xy, 0.0, 1.0);
  // Row 0 is the top of the picture.
  out.uv = vec2<f32>(c.x * 0.5 + 0.5, 0.5 - c.y * 0.5);
  return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let yCoord = vec2<f32>(in.uv.x * movie.sizeScale.z, in.uv.y * movie.params.y);
  let uvCoord = vec2<f32>(in.uv.x * movie.sizeScale.w, in.uv.y * movie.params.z);
  let texel = 1.0 / movie.sizeScale.xy;
  let yC = textureSample(yTex, movieSampler, yCoord).r;
  let yL = textureSample(yTex, movieSampler, yCoord - vec2<f32>(texel.x, 0.0)).r;
  let yR = textureSample(yTex, movieSampler, yCoord + vec2<f32>(texel.x, 0.0)).r;
  let yT = textureSample(yTex, movieSampler, yCoord - vec2<f32>(0.0, texel.y)).r;
  let yB = textureSample(yTex, movieSampler, yCoord + vec2<f32>(0.0, texel.y)).r;
  let sharp = movie.params.x;
  let y = clamp(yC + sharp * (4.0 * yC - yL - yR - yT - yB), 0.0, 1.0);
  let u = textureSample(uTex, movieSampler, uvCoord).r;
  let v = textureSample(vTex, movieSampler, uvCoord).r;
  let yuv = vec3<f32>(y, u, v) + vec3<f32>(-0.0625, -0.5, -0.5);
  let rgb = vec3<f32>(
    dot(yuv, vec3<f32>(1.164383, 0.0, 1.596027)),
    dot(yuv, vec3<f32>(1.164383, -0.391762, -0.812968)),
    dot(yuv, vec3<f32>(1.164383, 2.017232, 0.0)),
  );
  return vec4<f32>(clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
