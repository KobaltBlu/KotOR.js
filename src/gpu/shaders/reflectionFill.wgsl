// Reflection underside fill: the back faces of solid level geometry, drawn
// after the reflection's normal draws (so only where nothing nearer was
// drawn) in one flat shadow colour, the area's ambient light dimmed and
// fogged. Meshes made to be seen from one side (a walkway with no underside)
// then show a shadowed underside in water reflections instead of the sky
// through them.
#include <common>
#include <objects>
#include <fog>

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

// How much of the ambient light reaches an underside.
const FILL_AMBIENT = 0.45;

struct VertexInput {
  @location(0) position: vec3<f32>,
  @builtin(instance_index) instance: u32,
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) worldPosition: vec3<f32>,
};

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  var out: VertexOutput;
  let world = objects[input.instance].model * vec4<f32>(input.position, 1.0);
  out.position = frame.viewProjection * world;
  out.worldPosition = world.xyz;
  return out;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  let rgb = frame.ambientColor.rgb * FILL_AMBIENT;
  let distance = length(input.worldPosition - frame.cameraPosition.xyz);
  return vec4<f32>(apply_fog(rgb, input.position.xy, distance), 1.0);
}
