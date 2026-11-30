// GUI chrome and text: clip-space triangles from the GUI draw list. Each
// vertex carries the border and highlight tints (alpha 0 = no map) and the
// hover mode: 0 border only, 1 highlight where it has alpha else border,
// 2 highlight laid over the border. Mode 3 is map fog: the border map tiled
// (uv carries the tiling) and averaged with a half-tile offset, its alpha
// from the mask in the highlight slot at the uv in highlightTint.xy. Mode 4
// is a menu background over the void: its edges fade out with drifting
// noise and its art warps slightly there; highlightTint.xy is the 0..1
// position across the quad and highlightTint.z the time in seconds.
// Needs simplexNoise.wgsl.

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

fn backgroundOverVoid(in: VsOut, uvDx: vec2<f32>, uvDy: vec2<f32>) -> vec4<f32> {
  let q = in.highlightTint.xy;
  let t = in.highlightTint.z;
  // Noise coordinates 1:1, both axes over the menu's 1600 width.
  let p = in.position.xy / 1600.0;
  let e = smoothstep(vec2<f32>(0.0), vec2<f32>(0.175), q) * smoothstep(vec2<f32>(0.0), vec2<f32>(0.175), vec2<f32>(1.0) - q);
  let grad = e.x * e.y;
  let gradInv = 1.0 - grad;
  let edgeNoise = simplex3dFractal(vec3<f32>(p, t * 0.025) * 8.0 + 8.0) * 0.5 + 0.5;
  // Fine and large-scale smoke warps, strongest toward the edges.
  let nX = simplex3d(vec3<f32>(p * 3.2, t * 0.03));
  let nY = simplex3d(vec3<f32>(p * 3.2 + 19.0, t * 0.028));
  let pSmoke = vec3<f32>(p + vec2<f32>(t * 0.008, -t * 0.005), t * 0.02);
  let sX = simplex3dFractal(pSmoke * 3.5 + 4.0);
  let sY = simplex3dFractal(pSmoke * 3.5 + 9.0);
  let warp = vec2<f32>(nX, nY) * gradInv * gradInv * 0.022 + vec2<f32>(sX, sY) * gradInv * gradInv * 0.014;
  let uv = clamp(in.uv + warp, vec2<f32>(0.0), vec2<f32>(1.0));
  let tex = textureSampleGrad(borderMap, guiSampler, uv, uvDx, uvDy) * in.tint;
  // The centre stays opaque; the transition takes the noise's profile.
  let noisyEdge = mix(edgeNoise, 1.0, grad);
  let alpha = clamp(grad + noisyEdge * gradInv * grad, 0.0, 1.0);
  return vec4<f32>(tex.rgb, tex.a * alpha * in.modeOpacity.y);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let border = textureSample(borderMap, guiSampler, in.uv) * in.tint;
  let highlight = textureSample(highlightMap, guiSampler, in.uv) * in.highlightTint;
  let mode = in.modeOpacity.x;
  let uvDx = dpdx(in.uv);
  let uvDy = dpdy(in.uv);
  if (mode > 3.5) {
    return backgroundOverVoid(in, uvDx, uvDy);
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
