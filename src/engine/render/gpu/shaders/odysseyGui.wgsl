// GUI chrome and text: clip-space triangles from the GUI draw list. Each
// vertex carries the border and highlight tints (alpha 0 = no map) and the
// hover mode: 0 border only, 1 highlight where it has alpha else border,
// 2 highlight laid over the border. Mode 3 is map fog: the border map tiled
// (uv carries the tiling) and averaged with a half-tile offset, its alpha
// from the mask in the highlight slot at the uv in highlightTint.xy. Mode 4
// fades the edges: highlightTint.xy is the 0..1 position across the quad.

struct VsIn {
  @location(0) position: vec2<f32>,
  @location(1) uv: vec2<f32>,
  @location(2) tint: vec4<f32>,
  @location(3) highlightTint: vec4<f32>,
  @location(4) modeOpacity: vec2<f32>,
};

struct VsOut {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) tint: vec4<f32>,
  @location(2) highlightTint: vec4<f32>,
  @location(3) @interpolate(flat) modeOpacity: vec2<f32>,
};

@group(0) @binding(0) var borderMap: texture_2d<f32>;
@group(0) @binding(1) var highlightMap: texture_2d<f32>;
@group(0) @binding(2) var guiSampler: sampler;

@vertex
fn vs_main(in: VsIn) -> VsOut {
  var out: VsOut;
  out.position = vec4<f32>(in.position, 0.0, 1.0);
  out.uv = in.uv;
  out.tint = in.tint;
  out.highlightTint = in.highlightTint;
  out.modeOpacity = in.modeOpacity;
  return out;
}

fn alphaOver(under: vec4<f32>, over: vec4<f32>) -> vec4<f32> {
  let a = over.a + under.a * (1.0 - over.a);
  let rgb = (over.rgb * over.a + under.rgb * under.a * (1.0 - over.a)) / max(a, 1e-5);
  return vec4<f32>(rgb, a);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let border = textureSample(borderMap, guiSampler, in.uv) * in.tint;
  let highlight = textureSample(highlightMap, guiSampler, in.uv) * in.highlightTint;
  let mode = in.modeOpacity.x;
  if (mode > 3.5) {
    let q = in.highlightTint.xy;
    let e = smoothstep(vec2<f32>(0.0), vec2<f32>(0.175), q) * smoothstep(vec2<f32>(0.0), vec2<f32>(0.175), vec2<f32>(1.0) - q);
    return vec4<f32>(border.rgb, border.a * e.x * e.y * in.modeOpacity.y);
  }
  if (mode > 2.5) {
    let a = textureSampleLevel(borderMap, guiSampler, fract(in.uv), 0.0);
    let b = textureSampleLevel(borderMap, guiSampler, fract(in.uv + vec2<f32>(0.5)), 0.0);
    let mask = textureSampleLevel(highlightMap, guiSampler, in.highlightTint.xy, 0.0).r;
    return vec4<f32>(mix(a, b, 0.5).rgb * in.tint.rgb, mask * in.modeOpacity.y);
  }
  var color = border;
  if (mode > 1.5) {
    color = alphaOver(border, highlight);
  } else if (mode > 0.5 && highlight.a > 0.0) {
    color = highlight;
  }
  if (color.a <= 0.001) { discard; }
  return vec4<f32>(color.rgb, color.a * in.modeOpacity.y);
}
