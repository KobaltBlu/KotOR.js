// Object picking: each draw writes its object index + 1 (0 = nothing) into
// an r32uint target, depth tested like the scene.
#include <common>
#include <objects>

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

struct VertexInput {
  @location(0) position: vec3<f32>,
  @builtin(instance_index) instance: u32,
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) @interpolate(flat) id: u32,
};

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  var out: VertexOutput;
  out.position = frame.viewProjection * objects[input.instance].model * vec4<f32>(input.position, 1.0);
  out.id = input.instance + 1u;
  return out;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) u32 {
  return input.id;
}
