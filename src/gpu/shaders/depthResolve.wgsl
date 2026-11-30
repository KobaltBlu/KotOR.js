// Copies sample 0 of the multisampled scene depth into the single-sample
// depth that transparents read (soft particles). Depth cannot be resolved or
// copied between sample counts, so a fullscreen pass writes it.
@group(0) @binding(0) var depthMS: texture_depth_multisampled_2d;

struct VertexOutput { @builtin(position) position: vec4<f32> };

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOutput {
  let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
  return out;
}

@fragment
fn fs_main(input: VertexOutput) -> @builtin(frag_depth) f32 {
  return textureLoad(depthMS, vec2<i32>(input.position.xy), 0);
}
