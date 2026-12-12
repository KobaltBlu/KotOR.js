// Motion vectors: how far each moving surface travelled on screen since the
// last frame, for temporal effects (TAA) to find it in their history.
//
// Drawn after the opaque pass, only for what moved on its own (animated,
// skinned or dangly meshes), tested against the opaque depth so only the
// visible surface writes. Everything else keeps what the forward pass left
// (motion its own shaders wrote, or clear: reprojected from depth and the
// camera alone).
//
// Writes uv(now) - uv(last frame), both without the TAA sub-pixel offset.
#include <common>
#include <objects>
#include <motion>

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

struct VertexInput {
  @builtin(instance_index) instance: u32,
  @location(0) position: vec3<f32>,
#ifdef PREVIOUS_POSITION
  // Last frame's skinned / dangly shape (the same vertex).
  @location(1) previousPosition: vec3<f32>,
#endif
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) current: vec4<f32>,
  @location(1) previous: vec4<f32>,
};

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  let world = objects[input.instance].model * vec4<f32>(input.position, 1.0);
  var previousPosition = input.position;
#ifdef PREVIOUS_POSITION
  previousPosition = input.previousPosition;
#endif
  let previousWorld = previousModels[input.instance] * vec4<f32>(previousPosition, 1.0);
  var out: VertexOutput;
  out.position = frame.viewProjection * world;
  out.current = motion.currentViewProjection * world;
  out.previous = motion.previousViewProjection * previousWorld;
  return out;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  return motion_output(input.current, input.previous);
}
