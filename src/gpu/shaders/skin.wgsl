// Compute skinning: one invocation per vertex. Reads the mesh's position,
// normal, skinIndex and skinWeight streams straight from the geometry pool
// (as float arrays with a base and stride in floats) and writes skinned
// position + normal (6 floats per vertex) into the shared output buffer. A job
// for directions reads two of them in place of the position and normal, and
// writes both turned with the bones.
struct Params {
  // x vertex count, y first palette matrix, z first output vertex, w 1 = has normals, 2 = two directions.
  counts: vec4<u32>,
  // x first float, y stride in floats.
  position: vec4<u32>,
  normal: vec4<u32>,
  skinIndex: vec4<u32>,
  skinWeight: vec4<u32>,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> positions: array<f32>;
@group(0) @binding(2) var<storage, read> normals: array<f32>;
@group(0) @binding(3) var<storage, read> skinIndices: array<f32>;
@group(0) @binding(4) var<storage, read> skinWeights: array<f32>;
@group(0) @binding(5) var<storage, read> palette: array<mat4x4<f32>>;
@group(0) @binding(6) var<storage, read_write> skinned: array<f32>;

fn read3(stream: vec4<u32>, v: u32, which: u32) -> vec3<f32> {
  let i = stream.x + v * stream.y;
  if (which == 0u) { return vec3<f32>(positions[i], positions[i + 1u], positions[i + 2u]); }
  return vec3<f32>(normals[i], normals[i + 1u], normals[i + 2u]);
}

@compute @workgroup_size(64)
fn cs_main(@builtin(global_invocation_id) id: vec3<u32>) {
  let v = id.x;
  if (v >= params.counts.x) { return; }
  let ii = params.skinIndex.x + v * params.skinIndex.y;
  let wi = params.skinWeight.x + v * params.skinWeight.y;
  let base = params.counts.y;
  let w = vec4<f32>(skinWeights[wi], skinWeights[wi + 1u], skinWeights[wi + 2u], skinWeights[wi + 3u]);
  let m = palette[base + u32(skinIndices[ii])] * w.x
        + palette[base + u32(skinIndices[ii + 1u])] * w.y
        + palette[base + u32(skinIndices[ii + 2u])] * w.z
        + palette[base + u32(skinIndices[ii + 3u])] * w.w;
  let p = (m * vec4<f32>(read3(params.position, v, 0u), select(1.0, 0.0, params.counts.w == 2u))).xyz;
  var n = vec3<f32>(0.0, 0.0, 1.0);
  if (params.counts.w != 0u) {
    n = normalize((m * vec4<f32>(read3(params.normal, v, 1u), 0.0)).xyz);
  }
  let o = (params.counts.z + v) * 6u;
  skinned[o] = p.x; skinned[o + 1u] = p.y; skinned[o + 2u] = p.z;
  skinned[o + 3u] = n.x; skinned[o + 4u] = n.y; skinned[o + 5u] = n.z;
}
