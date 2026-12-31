// What every emitter shader shares: the parameters at the front of an
// emitter's buffer, its particle records, and the curves over a particle's
// life.

struct EmitterParams {
  // rgb colour start, w emitter alpha x model alpha
  colorStart: vec4<f32>,
  // rgb colour mid, w dead space
  colorMid: vec4<f32>,
  // rgb colour end, w punch-through alpha reference
  colorEnd: vec4<f32>,
  // alpha start / mid / end, w particleRot (rad/s)
  opacity: vec4<f32>,
  // size start / mid / end
  sizes: vec4<f32>,
  // Y size start / mid / end, w fps
  sizesY: vec4<f32>,
  // percent start / mid / end, w loop
  percents: vec4<f32>,
  // grid columns, rows, frame start, frame end
  grid: vec4<f32>,
  // emitter world X axis, w 1 = splat
  axisX: vec4<f32>,
  // emitter world Y axis, w render mode
  axisY: vec4<f32>,
  // emitter world Z axis, w particle life (below 0 = forever)
  axisZ: vec4<f32>,
  // x slot drawn first, y 1 or -1: the way through the slots from it,
  // z slots there are, w soft-particle fade distance
  draw: vec4<f32>,
};

struct Particle {
  // xyz position, w age
  position: vec4<f32>,
  // xyz velocity
  velocity: vec4<f32>,
  // xyz motion-blur tail, w sheet frame
  tail: vec4<f32>,
  // xyz inherited velocity, w state (0 free, 1 alive, 2 newborn, 3 resting)
  inherit: vec4<f32>,
  // orientation at birth; resting, +Z onto the surface
  rotation: vec4<f32>,
  // x spin angle, y age the sheet frame is counted from; linked: z 1 on the
  // first of a strip, w the strip's share of the sizes (0 = all)
  spin: vec4<f32>,
};

struct ParticleBuffer {
  emitter: EmitterParams,
  particles: array<Particle>,
};

// How far a particle is through its life; past the end it goes beyond 1.
fn life_fraction(age: f32, life: f32) -> f32 {
  return select(age * 0.01, age / life, life > 0.0);
}

// A start / mid / end curve at `t`. Particles that live forever keep the
// start value. percents.x 255 runs straight from start to end and carries on
// past the end.
fn over_life(t: f32, life: f32, keys: vec3<f32>, percents: vec3<f32>) -> f32 {
  if (life < 0.0) { return keys.x; }
  if (percents.x >= 254.5) { return keys.x * (1.0 - t) + keys.z * t; }
  if (t >= percents.z) { return keys.z; }
  if (t >= percents.y) { return mix(keys.y, keys.z, (t - percents.y) / (percents.z - percents.y)); }
  if (t >= percents.x) { return mix(keys.x, keys.y, (t - percents.x) / (percents.y - percents.x)); }
  return keys.x;
}

fn quat_rotate(q: vec4<f32>, v: vec3<f32>) -> vec3<f32> {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}
