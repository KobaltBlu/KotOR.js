#include <common>

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(1) @binding(0) var<uniform> object: ObjectUniforms;

override USE_VERTEX_COLOR: bool = false;

struct VertexInput {
  @location(0) position: vec3<f32>,
#ifdef USE_UV
  @location(1) uv: vec2<f32>,
#endif
#ifdef USE_COLOR
  @location(2) color: vec4<f32>,
#endif
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) color: vec4<f32>,
};

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  var out: VertexOutput;
  out.position = frame.viewProjection * object.model * vec4<f32>(input.position, 1.0);
  out.uv = vec2<f32>(0.0);
  out.color = vec4<f32>(1.0);
#ifdef USE_UV
  out.uv = input.uv;
#endif
#ifdef USE_COLOR
  if (USE_VERTEX_COLOR) { out.color = input.color; }
#endif
  return out;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  return input.color;
}
