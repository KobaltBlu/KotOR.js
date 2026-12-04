// MDL emitter particles: one instance per particle slot, a unit quad
// (corners in [-0.5, 0.5]) placed from the simulated record. Free slots
// collapse outside the clip volume. Resting particles (state 3, bounced to a
// stop) lie flat on the surface they hit, whatever the render mode, except
// motion blur.
//
// Size, colour and alpha follow the emitter's start / mid / end keys over
// each particle's life (percents x = 255: straight start -> end), the texture
// is a gridX x gridY sheet played at fps from frameStart to frameEnd (looping
// when the emitter loops or picks random start frames).
//
// Render modes (axisY.w): 0 camera facing, rotating by particleRot * age;
// 1 'Normal' (camera facing points); 2 flat on world XY; 3 upright in world
// XZ; 4 in the emitter's local XY plane; 5 along the emitter's X and Z axes;
// 6 motion blur, stretched from the tail to the head.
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

struct InstanceParams {
  objectIndex: u32,
  count: u32,
  pad0: u32,
  pad1: u32,
};

struct EmitterParams {
  // rgb colour start, w emitter alpha x model alpha
  colorStart: vec4<f32>,
  // rgb colour mid, w dead space
  colorMid: vec4<f32>,
  // rgb colour end, w punch-through alpha reference
  colorEnd: vec4<f32>,
  // alpha start / mid / end, w particleRot (rad/s)
  opacity: vec4<f32>,
  // size start / mid / end, w 1 when the Y sizes apply
  sizes: vec4<f32>,
  // Y size start / mid / end, w fps
  sizesY: vec4<f32>,
  // percent start / mid / end, w loop
  percents: vec4<f32>,
  // grid columns, rows, frame start, frame end
  grid: vec4<f32>,
  // emitter world X axis, w 1 = random start frames
  axisX: vec4<f32>,
  // emitter world Y axis, w render mode
  axisY: vec4<f32>,
  // emitter world Z axis, w 1 = tinted
  axisZ: vec4<f32>,
  // rgb tint (area ambient)
  tint: vec4<f32>,
};

struct Particle {
  position: vec4<f32>,
  velocity: vec4<f32>,
  tail: vec4<f32>,
  inherit: vec4<f32>,
};

struct ParticleBuffer {
  emitter: EmitterParams,
  particles: array<Particle>,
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

fn over_life(t: f32, keys: vec3<f32>, percents: vec3<f32>) -> f32 {
  let u = clamp(t, 0.0, 1.0);
  if (percents.x >= 254.5) { return mix(keys.x, keys.z, u); }
  if (u >= percents.z) { return keys.z; }
  if (u < percents.y) {
    if (u < percents.x) { return keys.x; }
    let d = percents.y - percents.x;
    return mix(keys.x, keys.y, select(1.0, clamp((u - percents.x) / d, 0.0, 1.0), d > 1e-6));
  }
  let d = percents.z - percents.y;
  return mix(keys.y, keys.z, select(1.0, clamp((u - percents.y) / d, 0.0, 1.0), d > 1e-6));
}

// A colour channel as an 8-bit vertex colour holds it.
fn to_byte(v: f32) -> f32 {
  return round(clamp(v, 0.0, 1.0) * 255.0) / 255.0;
}

fn rotate2(v: vec2<f32>, angle: f32) -> vec2<f32> {
  let c = cos(angle);
  let s = sin(angle);
  return vec2<f32>(c * v.x - s * v.y, s * v.x + c * v.y);
}

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
  let e = buffer.emitter;
  let p = buffer.particles[input.instance];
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
  let age = p.position.w;
  let maxAge = p.velocity.w;
  let percents = e.percents.xyz;
  let lifeT = select(age / maxAge, age, maxAge == -1.0);
  let sizeT = select(lifeT, 1.0, maxAge == -1.0);
  let size = over_life(sizeT, e.sizes.xyz, percents);
  let sizeY = select(size, over_life(sizeT, e.sizesY.xyz, percents), e.sizes.w > 0.5);
  var alpha = clamp(over_life(lifeT, e.opacity.xyz, percents), 0.0, 1.0) * e.colorStart.w;
  let rgb = clamp(vec3<f32>(
    over_life(lifeT, vec3<f32>(e.colorStart.x, e.colorMid.x, e.colorEnd.x), percents),
    over_life(lifeT, vec3<f32>(e.colorStart.y, e.colorMid.y, e.colorEnd.y), percents),
    over_life(lifeT, vec3<f32>(e.colorStart.z, e.colorMid.z, e.colorEnd.z), percents)), vec3<f32>(0.0), vec3<f32>(1.0));

  // Texture sheet frame.
  let framesX = max(e.grid.x, 1.0);
  let framesY = max(e.grid.y, 1.0);
  let startF = e.grid.z;
  let endF = e.grid.w;
  let span = max(endF - startF, 0.0) + 1.0;
  let fps = e.sizesY.w;
  let elapsed = select(0.0, floor(age * fps), fps > 0.0);
  var frameNumber: f32;
  if (e.axisX.w > 0.5) {
    frameNumber = ((p.tail.w - startF) + elapsed) % span + startF;
  } else if (e.percents.w >= 1.0) {
    frameNumber = elapsed % span + startF;
  } else {
    frameNumber = min(startF + elapsed, endF);
  }
#ifdef FRAME_BLEND
  // How far the particle is through its current frame.
  let through = select(0.0, fract(age * fps), fps > 0.0);
#ifdef FRAME_PASS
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

  let mode = i32(e.axisY.w + 0.5);
  let corner = input.position.xy;
  var cornerUv = input.uv;
  let center = p.position.xyz;
  let spin = -e.opacity.w * age;
  var world = center;
  var clip: vec4<f32>;
  // Camera-facing quads are placed in view space: their distance comes from there.
  var viewDistance = -1.0;
  if (p.inherit.w > 2.5 && mode != 6) {
    // Resting (splat): the quad lies on the surface it stopped on, normal in velocity.xyz.
    let n = normalize(p.velocity.xyz + vec3<f32>(1e-6));
    let helper = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(n.z) < 0.999);
    let t = normalize(cross(helper, n));
    let b = cross(n, t);
    world = center + t * (corner.x * size) + b * (corner.y * sizeY);
    clip = frame.viewProjection * vec4<f32>(world, 1.0);
  } else if (mode == 6) {
    let head = center;
    let tail = p.tail.xyz;
    let motion = head - tail;
    let motionLen = length(motion);
    let viewUp = vec3<f32>(frame.view[0][1], frame.view[1][1], frame.view[2][1]);
    let viewRight = vec3<f32>(frame.view[0][0], frame.view[1][0], frame.view[2][0]);
    let along = select(viewUp, motion / max(motionLen, 1e-5), motionLen > 1e-5);
    let toCam = normalize(frame.cameraPosition.xyz - head);
    var side = cross(along, toCam);
    if (length(side) < 1e-5) { side = cross(along, viewRight); }
    side = side / max(length(side), 1e-5);
    let pad = select(size, sizeY, sizeY > 0.0) * 0.25;
    world = mix(tail, head, corner.y + 0.5) + side * (corner.x * size * 2.0) + along * (corner.y * pad * 2.0);
    clip = frame.viewProjection * vec4<f32>(world, 1.0);
  } else if (mode == 2) {
    let l = rotate2(vec2<f32>(corner.x * size, corner.y * sizeY), spin);
    world = center + vec3<f32>(l, 0.0);
    clip = frame.viewProjection * vec4<f32>(world, 1.0);
  } else if (mode == 3) {
    let l = rotate2(vec2<f32>(corner.x * size, corner.y * sizeY), spin);
    world = center + vec3<f32>(l.x, 0.0, -l.y);
    clip = frame.viewProjection * vec4<f32>(world, 1.0);
  } else if (mode == 4) {
    let l = rotate2(vec2<f32>(corner.x * size, corner.y * sizeY), spin);
    world = center + e.axisX.xyz * l.x + e.axisY.xyz * l.y;
    clip = frame.viewProjection * vec4<f32>(world, 1.0);
  } else if (mode == 5) {
    world = center + e.axisX.xyz * (corner.x * size) + e.axisZ.xyz * (corner.y * sizeY);
    clip = frame.viewProjection * vec4<f32>(world, 1.0);
  } else {
    var view = frame.view * vec4<f32>(center, 1.0);
    if (mode == 1) {
      view = vec4<f32>(view.xy + vec2<f32>(corner.x * size, corner.y * size), view.zw);
      cornerUv = vec2<f32>(cornerUv.x, 1.0 - cornerUv.y);
    } else {
      view = vec4<f32>(view.xy + rotate2(vec2<f32>(corner.x * size, corner.y * sizeY), spin), view.zw);
    }
    clip = frame.projection * view;
    viewDistance = length(view.xyz);
  }
  out.position = clip;
  out.distance = select(distance(world, frame.cameraPosition.xyz), viewDistance, viewDistance >= 0.0);
  out.uv = vec2<f32>(cornerUv.x / framesX + column / framesX, 1.0 - (cornerUv.y / framesY + row / framesY));
  // Tinted emitters take the area ambient colour.
  let tint = select(vec3<f32>(1.0), e.tint.rgb, e.axisZ.w > 0.5);
  out.color = vec4<f32>(vec3<f32>(to_byte(rgb.r), to_byte(rgb.g), to_byte(rgb.b)) * tint, to_byte(alpha));
  out.alphaTest = e.colorEnd.w;
  out.softness = e.tint.w;
  return out;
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
#ifdef PARTICLE_FOG
  rgb = apply_fog(rgb, input.position.xy, input.distance);
#endif
  return vec4<f32>(rgb, alpha);
#endif
}
