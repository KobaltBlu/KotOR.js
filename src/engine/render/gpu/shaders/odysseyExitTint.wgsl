// The blue tint of a way out of an area: a see-through colour over whatever
// solid surface lies inside a three-sided block. The block's far faces are
// drawn without a depth test, so it works with the camera inside it too, and
// each pixel finds the surface behind it from the depth of the solid scene.
#include <common>

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
// Depth of the solid scene, copied out before see-through surfaces draw.
@group(0) @binding(7) var sceneDepth: texture_depth_2d;

const TINT = vec4<f32>(0.0, 0.0, 1.0, 0.25);

struct VertexInput {
  // World space, like the corners.
  @location(0) position: vec3<f32>,
  // The block's outline, counter-clockwise from above; w is how far it reaches up and down.
  @location(1) cornerA: vec4<f32>,
  @location(2) cornerB: vec4<f32>,
  @location(3) cornerC: vec4<f32>,
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) worldPosition: vec3<f32>,
  @location(1) @interpolate(flat) cornerA: vec4<f32>,
  @location(2) @interpolate(flat) cornerB: vec4<f32>,
  @location(3) @interpolate(flat) cornerC: vec4<f32>,
};

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  var out: VertexOutput;
  out.position = frame.viewProjection * vec4<f32>(input.position, 1.0);
  out.worldPosition = input.position;
  out.cornerA = input.cornerA;
  out.cornerB = input.cornerB;
  out.cornerC = input.cornerC;
  return out;
}

// Twice the signed area of a triangle seen from above.
fn turn(a: vec2<f32>, b: vec2<f32>, c: vec2<f32>) -> f32 {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  // Along the ray from the camera, clip z and w change evenly: solve for where
  // z / w is the depth stored. Holds for the tilted near plane of reflections too.
  let depth = textureLoad(sceneDepth, vec2<i32>(input.position.xy), 0);
  let eye = frame.cameraPosition.xyz;
  let ray = input.worldPosition - eye;
  let start = frame.viewProjection * vec4<f32>(eye, 1.0);
  let onward = frame.viewProjection * vec4<f32>(ray, 0.0);
  let slope = onward.z - depth * onward.w;
  if (abs(slope) < 1e-9) { discard; }
  let along = (depth * start.w - start.z) / slope;
  if (along <= 0.0) { discard; }
  let p = eye + ray * along;

  let a = input.cornerA.xyz;
  let b = input.cornerB.xyz;
  let c = input.cornerC.xyz;
  let area = turn(a.xy, b.xy, c.xy);
  let weights = vec3<f32>(turn(b.xy, c.xy, p.xy), turn(c.xy, a.xy, p.xy), turn(a.xy, b.xy, p.xy)) / area;
  if (min(weights.x, min(weights.y, weights.z)) < 0.0) { discard; }
  let middle = dot(weights, vec3<f32>(a.z, b.z, c.z));
  if (abs(p.z - middle) > input.cornerA.w) { discard; }
  return TINT;
}
