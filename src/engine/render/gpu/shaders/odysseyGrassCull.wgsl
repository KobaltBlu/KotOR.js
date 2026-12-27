// ARE grass culling: one thread per candidate clump (the LOD prefix of each
// on-screen bin). Clumps that the vertex shader would sink fully into the
// ground, or that sit wholly outside the view, are dropped; the rest are
// copied into a packed list and counted into the room's indirect draw.
//
// The list runs from the nearest clumps to the furthest, so that blades hide
// the ones behind them before those are shaded: cs_count sorts clumps into
// distance buckets, cs_starts turns the counts into where each bucket begins
// and cs_place copies the clumps there.
//
// Workgroup y picks the bin range, x the clump within it.

// Same layout as GrassInstance in odysseyGrass.wgsl.
struct GrassInstance {
  right: vec4<f32>,
  up: vec4<f32>,
  forward: vec4<f32>,
  quads: vec4<f32>,
  look: vec4<f32>,
  lightmapUv: vec4<f32>,
};

struct CullParams {
  // The room's world transform (the grass group's matrixWorld).
  model: mat4x4<f32>,
  // xyz camera position, w quad size.
  camera: vec4<f32>,
  // Left, right, bottom, top planes (normal, constant; inside >= 0).
  planes: array<vec4<f32>, 4>,
  // x reach per unit of unbent extent, y extra reach per unit distance
  // (sub-pixel jitter), z keep-fraction slack.
  slack: vec4<f32>,
  // x density (keep fraction scale), y 1 / draw distance scale, z 1 for plain
  // grass (every blade up to its end).
  lod: vec4<f32>,
};

@group(0) @binding(0) var<uniform> params: CullParams;
// x first clump, y clump count.
@group(0) @binding(1) var<storage, read> ranges: array<vec4<u32>>;
@group(0) @binding(2) var<storage, read> source: array<GrassInstance>;
@group(0) @binding(3) var<storage, read_write> packed: array<GrassInstance>;
// drawIndexedIndirect arguments: [1] is the instance count.
@group(0) @binding(4) var<storage, read_write> drawArgs: array<u32>;
// Clumps per distance bucket, then each bucket's next free slot (all 0 at the start).
@group(0) @binding(5) var<storage, read_write> buckets: array<atomic<u32>, BUCKETS>;
// Per clump of the room, the bucket cs_count put it in (DROPPED for none).
@group(0) @binding(6) var<storage, read_write> bucketOf: array<u32>;

// GRASS_CULL_BUCKETS in grassCulling.ts.
const BUCKETS = 256;
const DROPPED = 0xffffffffu;

const LOD_FULL = 22.0;
const LOD_MID = 55.0;
const LOD_FAR = 110.0;
const LOD_MID_FRACTION = 0.3;
const PLAIN_FAR = 30.0;

fn grass_lod_fraction(d: f32) -> f32 {
  if (d <= LOD_FULL) { return 1.0; }
  if (d <= LOD_MID) { return mix(1.0, LOD_MID_FRACTION, (d - LOD_FULL) / (LOD_MID - LOD_FULL)); }
  if (d < LOD_FAR) { return LOD_MID_FRACTION * (1.0 - (d - LOD_MID) / (LOD_FAR - LOD_MID)); }
  return 0.0;
}

@compute @workgroup_size(64)
fn cs_count(@builtin(global_invocation_id) id: vec3<u32>, @builtin(workgroup_id) group: vec3<u32>) {
  let range = ranges[group.y];
  if (id.x >= range.y) { return; }
  bucketOf[range.x + id.x] = DROPPED;
  let clump = source[range.x + id.x];
  let model = params.model;
  let root = (model * vec4<f32>(clump.right.w, clump.up.w, clump.forward.w, 1.0)).xyz;

  // Sunk by the distance LOD (rank past the keep fraction), with slack so a
  // clump the vertex shader would still grow is never dropped.
  let dist = distance(params.camera.xyz, root);
  if (params.lod.z > 0.5) {
    if (dist >= PLAIN_FAR) { return; }
  } else if (grass_lod_fraction(dist * params.lod.y) * params.lod.x - clump.quads.w < -params.slack.z) { return; }

  // Wholly outside a side plane.
  let rightAxis = (model * vec4<f32>(clump.right.xyz, 0.0)).xyz;
  let upAxis = (model * vec4<f32>(clump.up.xyz, 0.0)).xyz;
  let forwardAxis = (model * vec4<f32>(clump.forward.xyz, 0.0)).xyz;
  let extent = params.camera.w * (0.58 * (length(rightAxis) + length(forwardAxis)) + length(upAxis));
  let reach = extent * params.slack.x + dist * params.slack.y;
  for (var i = 0u; i < 4u; i++) {
    let plane = params.planes[i];
    if (dot(plane.xyz, root) + plane.w < -reach) { return; }
  }

  // Buckets are narrower up close, where a blade covers the most pixels.
  let far = clamp(dist * params.lod.y / LOD_FAR, 0.0, 1.0);
  let bucket = min(u32(sqrt(far) * f32(BUCKETS)), u32(BUCKETS - 1));
  bucketOf[range.x + id.x] = bucket;
  atomicAdd(&buckets[bucket], 1u);
}

@compute @workgroup_size(1)
fn cs_starts() {
  var start = 0u;
  for (var i = 0u; i < BUCKETS; i++) {
    let count = atomicLoad(&buckets[i]);
    atomicStore(&buckets[i], start);
    start += count;
  }
  drawArgs[1] = start;
}

@compute @workgroup_size(64)
fn cs_place(@builtin(global_invocation_id) id: vec3<u32>, @builtin(workgroup_id) group: vec3<u32>) {
  let range = ranges[group.y];
  if (id.x >= range.y) { return; }
  let bucket = bucketOf[range.x + id.x];
  if (bucket == DROPPED) { return; }
  packed[atomicAdd(&buckets[bucket], 1u)] = source[range.x + id.x];
}
