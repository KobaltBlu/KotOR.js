// Copies the HDR scene target to the swapchain with a fullscreen triangle.
// KotOR.js renders in linear-sRGB output space (no conversion), so the copy
// only applies exposure and clamps.
@group(0) @binding(0) var sceneColor: texture_2d<f32>;

override EXPOSURE: f32 = 1.0;

struct VertexOutput { @builtin(position) position: vec4<f32> };

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOutput {
  let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
  return out;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  let color = textureLoad(sceneColor, vec2<i32>(input.position.xy), 0);
  return vec4<f32>(clamp(color.rgb * EXPOSURE, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
