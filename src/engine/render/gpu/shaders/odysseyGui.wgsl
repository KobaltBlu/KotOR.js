// GUI chrome and text: clip-space triangles from the GUI draw list. Each
// vertex carries the border and highlight tints (alpha 0 = no map) and the
// hover mode: 0 border only, 1 highlight where it has alpha else border,
// 2 highlight laid over the border. Mode 3 is map fog: the border map tiled
// (uv carries the tiling) and averaged with a half-tile offset, its alpha
// from the mask in the highlight slot at the uv in highlightTint.xy. Mode 4
// is a menu background over the void: its edges fade out with drifting
// noise and its art warps slightly there; highlightTint.xy is the 0..1
// position across the quad and highlightTint.z the time in seconds. The
// noise comes from a small baked tile (edgeNoise), two copies scrolled past
// each other so it slowly changes.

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
@group(0) @binding(3) var edgeNoise: texture_2d<f32>;
@group(0) @binding(4) var repeatSampler: sampler;

// Edge fade: the band (fraction of the quad) the art fades over, how far it
// warps, the size of its blotches (noise tiles per quad width) and how dark
// the rim gets where the art thins out, like pigment pooling as watercolour dries.
const EDGE_BAND = 0.24;
const EDGE_WARP = 0.045;
const EDGE_BLOTCH = 0.55;
const EDGE_RIM = 0.4;

// The two noise copies' drift, in noise tiles per second.
const EDGE_DRIFT_A = vec2<f32>(0.011, 0.006);
const EDGE_DRIFT_B = vec2<f32>(-0.008, 0.010);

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
  // A quad may set its own band (w); the background art uses the default.
  let band = select(EDGE_BAND, in.highlightTint.w, in.highlightTint.w > 0.0);
  let e = smoothstep(vec2<f32>(0.0), vec2<f32>(band), q) * smoothstep(vec2<f32>(0.0), vec2<f32>(band), vec2<f32>(1.0) - q);
  let grad = e.x * e.y;
  if (grad >= 1.0) {
    // Clear of the fading band: the art as drawn.
    let tex = textureSampleGrad(borderMap, guiSampler, in.uv, uvDx, uvDy) * in.tint;
    return vec4<f32>(tex.rgb, tex.a * in.modeOpacity.y);
  }
  let gradInv = 1.0 - grad;
  let t = in.highlightTint.z;
  // Noise in the quad's own units (a 4:3 background), so it looks the same at any resolution.
  let p = q * vec2<f32>(1.0, 0.75);
  let n = p * EDGE_BLOTCH;
  let a = textureSampleLevel(edgeNoise, repeatSampler, n + fract(EDGE_DRIFT_A * t), 0.0) - 0.5;
  let b = textureSampleLevel(edgeNoise, repeatSampler, n + fract(EDGE_DRIFT_B * t), 0.0) - 0.5;
  // Summed copies scaled by 1/sqrt(2) keep the noise's contrast as they slide.
  let warpNoise = (a.xy + b.xy) * 0.7071;
  let edgeValue = (a.z + b.w) * 0.7071 + 0.5;
  // Smoke warp, strongest toward the edges.
  let warp = warpNoise * 2.0 * gradInv * gradInv * EDGE_WARP;
  let uv = clamp(in.uv + warp, vec2<f32>(0.0), vec2<f32>(1.0));
  let tex = textureSampleGrad(borderMap, guiSampler, uv, uvDx, uvDy) * in.tint;
  // The centre stays opaque; the transition takes the noise's profile.
  let noisyEdge = mix(edgeValue, 1.0, grad);
  let alpha = clamp(grad + noisyEdge * gradInv * grad, 0.0, 1.0);
  // A darker rim where the art thins out.
  let rim = 4.0 * alpha * (1.0 - alpha);
  return vec4<f32>(tex.rgb * (1.0 - EDGE_RIM * rim), tex.a * alpha * in.modeOpacity.y);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let mode = in.modeOpacity.x;
  // Derivatives here, in uniform control flow; each mode samples only what it uses.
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
  let border = textureSampleGrad(borderMap, guiSampler, in.uv, uvDx, uvDy) * in.tint;
  let highlight = textureSampleGrad(highlightMap, guiSampler, in.uv, uvDx, uvDy) * in.highlightTint;
  var color = border;
  if (mode > 1.5) {
    color = alphaOver(border, highlight);
  } else if (mode > 0.5 && highlight.a > 0.0) {
    color = highlight;
  }
  if (color.a <= 0.001) { discard; }
  return vec4<f32>(color.rgb, color.a * in.modeOpacity.y);
}
