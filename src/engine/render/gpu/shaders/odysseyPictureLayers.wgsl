// Flat rectangles laid over the finished frame: machinima bars and colours.

struct VertexOut {
  @builtin(position) position: vec4<f32>,
  @location(0) color: vec4<f32>,
};

// rect: left, bottom, right, top in NDC
@vertex
fn vs_main(@builtin(vertex_index) vertex: u32, @location(0) rect: vec4<f32>, @location(1) color: vec4<f32>) -> VertexOut {
  let corner = vec2<f32>(f32(vertex & 1u), f32(vertex >> 1u));
  var out: VertexOut;
  out.position = vec4<f32>(mix(rect.xy, rect.zw, corner), 0.0, 1.0);
  out.color = color;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  return in.color;
}
