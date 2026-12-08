// Screen-space selection outlines, drawn over the scene colour.
//
// The mask holds, per pixel, the nearest highlighted object's group (0 =
// none) and depth. A pixel is on an outline when a different group lies in
// front of it within that group's width (a disc, anti-aliased at its rim),
// so every object gets an even line in pixels around its silhouette and
// none between its own parts. Higher groups win (the CPU orders them
// idle < hover < selected). Where the outlined surface is behind the
// opaque scene or another outlined object, the line uses the group's hidden
// opacity, and the object's pixels get its hidden fill, so a selection
// behind a wall still shows. Groups with a hidden style are drawn into the
// mask last, over the others, so they keep their pixels there.

struct Style {
  // rgb linear, a = line opacity
  color: vec4<f32>,
  // x = width (px), y = hidden line opacity, z = fill, w = hidden fill
  params: vec4<f32>,
};

struct Params {
  // x = 1 for reversed depth, y = 1 when the scene depth is bound, z = search radius (px)
  values: vec4<f32>,
};

@group(0) @binding(0) var mask: texture_2d<u32>;
@group(0) @binding(1) var sceneDepth: texture_depth_2d;
@group(0) @binding(2) var<storage, read> styles: array<Style>;
@group(0) @binding(3) var<uniform> params: Params;

struct VertexOutput { @builtin(position) position: vec4<f32> };

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOutput {
  let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
  return out;
}

// Depth as nearness: larger is closer to the camera either way.
fn nearness(depth: f32) -> f32 {
  return select(1.0 - depth, depth, params.values.x > 0.5);
}

// Whether a highlighted surface at `depth` is behind the opaque scene at `p`.
fn hidden(p: vec2<i32>, depth: f32) -> bool {
  if (params.values.y < 0.5) { return false; }
  let scene = nearness(textureLoad(sceneDepth, p, 0));
  let own = nearness(depth);
  // The mask and forward pass transform vertices separately; allow for rounding.
  return own < scene - (scene * 2e-3 + 1e-7);
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  let p = vec2<i32>(input.position.xy);
  let size = vec2<i32>(textureDimensions(mask));
  let own = textureLoad(mask, p, 0).rg;
  let ownNear = nearness(bitcast<f32>(own.y));
  let radius = i32(params.values.z);

  var bestId = 0u;
  var bestAlpha = 0.0;
  for (var dy = -radius; dy <= radius; dy++) {
    for (var dx = -radius; dx <= radius; dx++) {
      let q = p + vec2<i32>(dx, dy);
      if (any(q < vec2<i32>(0)) || any(q >= size)) { continue; }
      let n = textureLoad(mask, q, 0).rg;
      if (n.x == 0u || n.x == own.x || n.x < bestId) { continue; }
      let depth = bitcast<f32>(n.y);
      let style = styles[n.x - 1u];
      let cover = clamp(style.params.x + 0.5 - length(vec2<f32>(f32(dx), f32(dy))), 0.0, 1.0);
      if (cover <= 0.0) { continue; }
      // A line behind the scene, or behind the outlined object it crosses, is hidden.
      let behind = hidden(q, depth) || (own.x != 0u && nearness(depth) <= ownNear);
      let alpha = style.color.a * cover * select(1.0, style.params.y, behind);
      if (alpha <= 0.0) { continue; }
      if (n.x > bestId || alpha > bestAlpha) {
        bestId = n.x;
        bestAlpha = alpha;
      }
    }
  }

  if (bestId != 0u) {
    return vec4<f32>(styles[bestId - 1u].color.rgb, bestAlpha);
  }
  if (own.x == 0u) { discard; }
  let style = styles[own.x - 1u];
  let fill = select(style.params.z, style.params.w, hidden(p, bitcast<f32>(own.y)));
  if (fill <= 0.0) { discard; }
  return vec4<f32>(style.color.rgb, fill);
}
