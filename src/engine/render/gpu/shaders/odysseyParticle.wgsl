// MDL emitter particles: one instance per live particle, a unit quad
// (corners in [-0.5, 0.5]) placed from the simulated record. Quads are drawn
// newest first, streaks and links oldest first.
//
// Size, colour and alpha follow the emitter's start / mid / end keys over
// each particle's life; the texture is a gridX x gridY sheet showing the
// record's frame, its top at the quad's upper edge.
//
// Render modes (axisY.w): 0 and 1 face the camera; 2 lies flat on world XY;
// 3 stands on world Z, as wide as the camera's right; 4 lies in the emitter's
// XY plane; 5 spans the particle's own X and Z axes; 6 is a streak from the
// motion-blur tail to the head; 7 links each particle to the next one of its
// strip.
// Modes 0-4 turn anticlockwise by the particle's spin about the way they
// face. A resting particle turns its width onto the surface it hit; splat
// emitters lie down on it completely, and draw at their start size in the air
// and their end size at rest, twice as large as other quads.
//
// Streaks and links are twice as wide as a quad of the same size, and twice
// that again before the first and after the last of three curve keys.
//
// Colour and alpha are clamped to 0..1 and kept to 8 bits, like vertex
// colours. PARTICLE_ALPHA_TEST (punch-through) drops texels whose alpha is
// not above colorEnd.w; PARTICLE_FOG fogs the colour by view distance.
// FRAME_BLEND emitters draw their frame at half alpha; FRAME_PASS 1-4 draw
// the frame after, before, two after and two before it (inside the sheet's
// frame range), weighted by how far the particle is through its frame.
//
// Group 1: binding 0 instance params (unused), binding 1 the emitter's
// particle buffer (params header + records). Group 2: 'map'.
#include <common>

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
#include <odyssey_soft_particles>
#include <fog>
#include <odyssey_particle_records>

struct InstanceParams {
  objectIndex: u32,
  count: u32,
  pad0: u32,
  pad1: u32,
};

@group(1) @binding(0) var<uniform> instanceParams: InstanceParams;
@group(1) @binding(1) var<storage, read> buffer: ParticleBuffer;

@group(2) @binding(MAP_BINDING) var mapTexture: texture_2d<f32>;
@group(2) @binding(MAP_BINDING + 1) var mapSampler: sampler;

struct VertexInput {
  @builtin(instance_index) instance: u32,
  @location(0) position: vec3<f32>,
  @location(2) uv: vec2<f32>,
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) color: vec4<f32>,
  // Punch-through alpha reference.
  @location(2) @interpolate(flat) alphaTest: f32,
  // Soft-particle fade distance (0 = hard).
  @location(3) @interpolate(flat) softness: f32,
  // Distance from the camera (fog).
  @location(4) distance: f32,
};

const MODE_ALIGNED: i32 = 3;
const MODE_PARTICLE_DIR: i32 = 5;
const MODE_STREAK: i32 = 6;
const MODE_LINKED: i32 = 7;

struct Extent {
  size: f32,
  sizeY: f32,
};

// Whether a particle has a height of its own: when either key of the part of
// the curve it is on does. Otherwise it is as tall as it is wide.
fn has_height(e: EmitterParams, t: f32) -> bool {
  let set_ = e.sizesY.xyz != vec3<f32>(0.0);
  let percents = e.percents.xyz;
  if (e.axisZ.w < 0.0) { return set_.x || set_.z || (set_.y && i32(e.axisY.w + 0.5) != MODE_STREAK); }
  if (percents.x >= 254.5) { return set_.x || set_.z; }
  if (t >= percents.z) { return set_.z; }
  if (t >= percents.y) { return set_.y || set_.z; }
  if (t >= percents.x) { return set_.x || set_.y; }
  return set_.x;
}

fn extent_at(e: EmitterParams, t: f32) -> Extent {
  let life = e.axisZ.w;
  let size = over_life(t, life, e.sizes.xyz, e.percents.xyz);
  return Extent(size, select(size, over_life(t, life, e.sizesY.xyz, e.percents.xyz), has_height(e, t)));
}

// Half width of a streak or link, and how far it runs past either end.
fn strip_extent(e: EmitterParams, t: f32) -> vec2<f32> {
  let x = extent_at(e, t);
  let keyed = e.axisZ.w >= 0.0 && e.percents.x < 254.5;
  let wide = select(1.0, 2.0, keyed && (t < e.percents.x || t >= e.percents.z));
  return vec2<f32>(x.size, x.sizeY * 0.25) * wide;
}

// A strip's direction on the camera plane: x its part along the camera's
// right, y along its up, z how long it is there.
fn strip_direction(motion: vec3<f32>, right: vec3<f32>, up: vec3<f32>) -> vec3<f32> {
  let flat2 = vec2<f32>(dot(motion, right), dot(motion, up));
  let len = length(flat2);
  if (len <= 1e-5) { return vec3<f32>(0.0, 1.0, len); }
  return vec3<f32>(flat2 / len, len);
}

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  let e = buffer.emitter;
  let slots = i32(e.draw.z);
  let slot = u32((i32(e.draw.x) + i32(e.draw.y) * i32(input.instance) + slots) % slots);
  let p = buffer.particles[slot];
  var out: VertexOutput;
  out.uv = vec2<f32>(0.0);
  out.color = vec4<f32>(0.0);
  out.alphaTest = 0.0;
  out.softness = 0.0;
  out.distance = 0.0;
  if (p.inherit.w < 0.5) {
    out.position = vec4<f32>(2.0, 2.0, 2.0, 1.0);
    return out;
  }
  let mode = i32(e.axisY.w + 0.5);
  if (mode == MODE_LINKED && buffer.particles[slot + 1u].spin.z > 0.5) {
    out.position = vec4<f32>(2.0, 2.0, 2.0, 1.0);
    return out;
  }
  let age = p.position.w;
  let life = e.axisZ.w;
  let percents = e.percents.xyz;
  let t = life_fraction(age, life);
  var alpha = clamp(over_life(t, life, e.opacity.xyz, percents), 0.0, 1.0) * e.colorStart.w;
  let rgb = clamp(vec3<f32>(
    over_life(t, life, vec3<f32>(e.colorStart.x, e.colorMid.x, e.colorEnd.x), percents),
    over_life(t, life, vec3<f32>(e.colorStart.y, e.colorMid.y, e.colorEnd.y), percents),
    over_life(t, life, vec3<f32>(e.colorStart.z, e.colorMid.z, e.colorEnd.z), percents)), vec3<f32>(0.0), vec3<f32>(1.0));

  // Texture sheet frame.
  let framesX = max(e.grid.x, 1.0);
  let framesY = max(e.grid.y, 1.0);
  var frameNumber = p.tail.w;
#ifdef FRAME_BLEND
  // How far the particle is through its current frame.
  let through = select(0.0, (age - p.spin.y) * e.sizesY.w, e.sizesY.w > 0.0);
#ifdef FRAME_PASS
  let startF = e.grid.z;
  let endF = e.grid.w;
  var offset = 1.0;
  var weight = through * 0.5;
  if (FRAME_PASS == 2) { offset = -1.0; weight = 1.0 - through * 0.5; }
  if (FRAME_PASS == 3) { offset = 2.0; weight = through * 0.25; }
  if (FRAME_PASS == 4) { offset = -2.0; weight = (1.0 - through) * 0.25; }
  frameNumber = frameNumber + select(-offset, offset, endF >= startF);
  if (frameNumber < min(startF, endF) || frameNumber > max(startF, endF)) {
    out.position = vec4<f32>(2.0, 2.0, 2.0, 1.0);
    return out;
  }
  alpha = alpha * weight;
#else
  alpha = alpha * 0.5;
#endif
#endif
  let column = floor(frameNumber % framesX);
  let row = floor((frameNumber - column) / framesX);

  let corner = input.position.xy * 2.0;
  let upper = corner.y > 0.0;
  let right = vec3<f32>(frame.view[0][0], frame.view[1][0], frame.view[2][0]);
  let up = vec3<f32>(frame.view[0][1], frame.view[1][1], frame.view[2][1]);
  let center = p.position.xyz;
  var world: vec3<f32>;
  if (mode == MODE_LINKED) {
    // From this particle to the next; the near edge is the far edge of the
    // link before it, so the strip has no gaps.
    let joined = !upper && slot > 0u && p.spin.z < 0.5;
    let from_ = slot - select(0u, 1u, joined);
    let a = buffer.particles[from_];
    let b = buffer.particles[from_ + 1u];
    let d = strip_direction(b.position.xyz - a.position.xyz, right, up);
    let x = strip_extent(e, life_fraction(a.position.w, life)) * select(1.0, p.spin.w, p.spin.w > 0.0);
    let along = right * d.x + up * d.y;
    let side = right * d.y - up * d.x;
    let far = upper || joined;
    world = select(a.position.xyz - along * x.y, b.position.xyz + along * x.y, far) + side * (corner.x * x.x);
  } else if (mode == MODE_STREAK) {
    let d = strip_direction(center - p.tail.xyz, right, up);
    let x = strip_extent(e, t);
    let along = right * d.x + up * d.y;
    let side = right * d.y - up * d.x;
    world = select(p.tail.xyz, center, upper) + along * (corner.y * x.y) + side * (corner.x * x.x);
    // Long streaks fade towards the tail.
    if (!upper) { alpha = alpha * min(1.0, x.x / max(d.z, 1e-5)); }
  } else {
    let resting = p.inherit.w > 2.5;
    let splat = e.axisX.w > 0.5;
    var x = extent_at(e, t);
    x.size = x.size * 0.5;
    x.sizeY = x.sizeY * 0.5;
    if (splat) {
      x.size = select(e.sizes.x, e.sizes.z, resting);
      let y = select(e.sizesY.x, e.sizesY.z, resting);
      x.sizeY = select(y, x.size, y == 0.0);
    }
    var baseX = right;
    var baseY = up;
    if (mode == 2) { baseX = vec3<f32>(1.0, 0.0, 0.0); baseY = vec3<f32>(0.0, 1.0, 0.0); }
    if (mode == 4) { baseX = e.axisX.xyz; baseY = e.axisY.xyz; }
    let facing = cross(baseX, baseY);
    let ownZ = quat_rotate(p.rotation, vec3<f32>(0.0, 0.0, 1.0));
    if (resting) {
      baseX = quat_rotate(p.rotation, vec3<f32>(1.0, 0.0, 0.0));
      baseY = cross(ownZ, baseX);
    }
    var width = baseX * cos(p.spin.x) + baseY * sin(p.spin.x);
    var height = cross(select(facing, ownZ, splat), width);
    if (mode == MODE_ALIGNED) { height = vec3<f32>(0.0, 0.0, select(1.0, -1.0, up.z < 0.0)); }
    if (mode == MODE_PARTICLE_DIR) {
      width = quat_rotate(p.rotation, vec3<f32>(1.0, 0.0, 0.0));
      height = ownZ;
    }
    world = center + width * (corner.x * x.size) + height * (corner.y * x.sizeY);
  }
  out.position = frame.viewProjection * vec4<f32>(world, 1.0);
  out.distance = distance(world, frame.cameraPosition.xyz);
  out.uv = vec2<f32>((column + input.uv.x) / framesX, 1.0 - (row + 1.0 - input.uv.y) / framesY);
  out.color = vec4<f32>(to_byte(rgb.r), to_byte(rgb.g), to_byte(rgb.b), to_byte(alpha));
  out.alphaTest = e.colorEnd.w;
  out.softness = e.draw.w;
  return out;
}

// A colour channel as an 8-bit vertex colour holds it.
fn to_byte(v: f32) -> f32 {
  return round(clamp(v, 0.0, 1.0) * 255.0) / 255.0;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  let texel = textureSample(mapTexture, mapSampler, input.uv);
  let alpha = texel.a * input.color.a * soft_particle_fade(input.position, input.softness);
#ifdef PARTICLE_ALPHA_TEST
  if (alpha <= input.alphaTest) { discard; }
#endif
#ifdef DISTORTION_MASK
  return vec4<f32>(1.0);
#else
  var rgb = input.color.rgb * texel.rgb;
  // Force Sight: luminance times the desaturation factor.
  if (frame.fogParams.z > 0.0) {
    rgb = vec3<f32>(dot(rgb, vec3<f32>(0.3, 0.59, 0.11)) * frame.fogParams.z);
  }
#ifdef PARTICLE_FOG
  rgb = apply_fog(rgb, input.position.xy, input.distance);
#endif
  return vec4<f32>(rgb, alpha);
#endif
}
