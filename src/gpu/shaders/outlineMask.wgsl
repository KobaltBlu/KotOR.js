// Outline mask: each highlighted draw writes its outline group (1-based)
// and its depth into an rg32uint target, nearest surface winning. The
// outline pass finds the silhouettes in it.
#include <common>
#include <objects>

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

struct OutlineGroup { id: u32, pad0: u32, pad1: u32, pad2: u32 };
@group(1) @binding(0) var<uniform> outlineGroup: OutlineGroup;

struct VertexInput {
  @location(0) position: vec3<f32>,
  @builtin(instance_index) instance: u32,
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
};

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  var out: VertexOutput;
  out.position = frame.viewProjection * objects[input.instance].model * vec4<f32>(input.position, 1.0);
  return out;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec2<u32> {
  return vec2<u32>(outlineGroup.id, bitcast<u32>(input.position.z));
}
