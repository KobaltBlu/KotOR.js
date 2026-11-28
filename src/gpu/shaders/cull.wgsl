// GPU frustum culling: one invocation per indirect draw. Writes the draw's
// instanceCount (1 visible, 0 culled) from its object's world bounding sphere.
// Indirect args are 5 u32 per draw; offset 1 is instanceCount for both
// drawIndexedIndirect and drawIndirect.
#include <common>
#include <objects>

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

struct CullParams { drawCount: u32, _pad0: u32, _pad1: u32, _pad2: u32 };

@group(1) @binding(0) var<uniform> params: CullParams;
// Object index of each draw.
@group(1) @binding(1) var<storage, read> drawObjects: array<u32>;
@group(1) @binding(2) var<storage, read_write> drawArgs: array<u32>;

fn sphere_visible(bounds: vec4<f32>) -> bool {
  if (bounds.w < 0.0) { return true; }
  for (var i = 0u; i < 6u; i++) {
    let plane = frame.frustumPlanes[i];
    if (dot(plane.xyz, bounds.xyz) + plane.w < -bounds.w) { return false; }
  }
  return true;
}

@compute @workgroup_size(64)
fn cs_main(@builtin(global_invocation_id) id: vec3<u32>) {
  let draw = id.x;
  if (draw >= params.drawCount) { return; }
  let object = objects[drawObjects[draw]];
  drawArgs[draw * 5u + 1u] = select(0u, 1u, sphere_visible(object.bounds));
}
