// Minigame 4:3 mask: black bars over the frame outside the centred safe
// rectangle (the swoop / turret HUDs are framed for 4:3). Drawn as two
// opaque bars rather than a full-screen copy.

struct Params {
  // xy safe half extent in NDC (1 = full)
  safe: vec4<f32>,
};

@group(0) @binding(0) var<uniform> params: Params;

@vertex
fn vs_main(@builtin(vertex_index) vertex: u32, @builtin(instance_index) bar: u32) -> @builtin(position) vec4<f32> {
  // Strip corners (0,0) (1,0) (0,1) (1,1) of the bar's rectangle.
  let corner = vec2<f32>(f32(vertex & 1u), f32(vertex >> 1u));
  let safe = params.safe.xy;
  // Bar 0 left / bottom, bar 1 right / top: pillarbox when safe.x < 1, else letterbox.
  var lo = vec2<f32>(-1.0, -1.0);
  var hi = vec2<f32>(1.0, 1.0);
  if (safe.x < 1.0) {
    if (bar == 0u) { hi.x = -safe.x; } else { lo.x = safe.x; }
  } else {
    if (bar == 0u) { hi.y = -safe.y; } else { lo.y = safe.y; }
  }
  return vec4<f32>(mix(lo, hi, corner), 0.0, 1.0);
}

@fragment
fn fs_main() -> @location(0) vec4<f32> {
  return vec4<f32>(0.0, 0.0, 0.0, 1.0);
}
