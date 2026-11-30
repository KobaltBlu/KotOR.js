// Depth-only shadow caster pass: one draw per caster per shadow layer.
// Group 1 holds the layer index; the matrix comes from ShadowData.

#include <common>
#include <objects>
#include <shadows>

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

struct ShadowPass {
  layer: u32,
};

@group(1) @binding(0) var<uniform> shadowPass: ShadowPass;

struct VertexInput {
  @location(0) position: vec3<f32>,
  @builtin(instance_index) instance: u32,
};

@vertex
fn vs_main(input: VertexInput) -> @builtin(position) vec4<f32> {
  let object = objects[input.instance];
  let world = object.model * vec4<f32>(input.position, 1.0);
  return shadowData.lights[shadowPass.layer].viewProjection * world;
}
