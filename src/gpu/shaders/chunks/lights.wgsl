// Frame point lights, bind group 0 binding 3 (LightBuffer). An object
// references up to three of them through ObjectData lights0 / lights1.
// Requires <objects>.

struct LightData {
  // xyz world position, w quadratic attenuation (1 / (1 + w * d²)).
  position: vec4<f32>,
  // rgb colour, w = 1 for ambient-only lights (no N·L).
  color: vec4<f32>,
};

@group(0) @binding(3) var<storage, read> lights: array<LightData>;

fn object_light_count(object: ObjectData) -> u32 {
  return object.lights1 >> 16u;
}

fn object_light_index(object: ObjectData, i: u32) -> u32 {
  if (i == 0u) { return object.lights0 & 0xffffu; }
  if (i == 1u) { return object.lights0 >> 16u; }
  return object.lights1 & 0xffffu;
}

fn light_set_count(l1: u32) -> u32 {
  return l1 >> 16u;
}

fn light_set_index(l0: u32, l1: u32, i: u32) -> u32 {
  if (i == 0u) { return l0 & 0xffffu; }
  if (i == 1u) { return l0 >> 16u; }
  return l1 & 0xffffu;
}

fn light_contribution(light: LightData, position: vec3<f32>, normal: vec3<f32>) -> vec3<f32> {
  let toLight = light.position.xyz - position;
  let d = length(toLight);
  let atten = select(0.0, 1.0 / (1.0 + light.position.w * d * d), light.position.w > 0.0);
  let color = light.color.rgb * atten;
  if (light.color.w > 0.5) { return color; }
  return color * max(dot(normal, toLight / max(d, 1e-5)), 0.0);
}

// Diffuse irradiance from a packed light set (frame.sceneLights / bumpLights).
fn light_set_irradiance(l0: u32, l1: u32, position: vec3<f32>, normal: vec3<f32>) -> vec3<f32> {
  var sum = vec3<f32>(0.0);
  let count = min(light_set_count(l1), 3u);
  for (var i = 0u; i < count; i++) {
    sum += light_contribution(lights[light_set_index(l0, l1, i)], position, normal);
  }
  return sum;
}

// Diffuse irradiance from an object's lights at a world point / normal.
fn object_light_irradiance(object: ObjectData, position: vec3<f32>, normal: vec3<f32>) -> vec3<f32> {
  var sum = vec3<f32>(0.0);
  let count = min(object_light_count(object), 3u);
  for (var i = 0u; i < count; i++) {
    let light = lights[object_light_index(object, i)];
    let toLight = light.position.xyz - position;
    let d = length(toLight);
    let atten = select(0.0, 1.0 / (1.0 + light.position.w * d * d), light.position.w > 0.0);
    let color = light.color.rgb * atten;
    if (light.color.w > 0.5) {
      sum += color;
    } else {
      sum += color * max(dot(normal, toLight / max(d, 1e-5)), 0.0);
    }
  }
  return sum;
}
