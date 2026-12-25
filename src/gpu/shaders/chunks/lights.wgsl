// Frame point lights, bind group 0 binding 3 (LightBuffer). Light lists
// follow the lights in the same buffer, eight indices (as float values) per
// record: an object references its list through ObjectData lights0 (word
// offset) / lights1 (count), and the frame's scene sets the same way.
// Requires <objects>.

struct LightData {
  // xyz world position, w quadratic attenuation (1 / (1 + w * d²)).
  position: vec4<f32>,
  // rgb colour, w = 1 for ambient-only lights (no N·L).
  color: vec4<f32>,
};

@group(0) @binding(3) var<storage, read> lights: array<LightData>;

// The i-th light index of the list starting at word `offset`.
fn light_list_index(offset: u32, i: u32) -> u32 {
  let word = offset + i;
  let record = lights[word >> 3u];
  let lane = word & 7u;
  let half = select(record.color, record.position, lane < 4u);
  return u32(half[lane & 3u]);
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
fn light_set_irradiance(offset: u32, count: u32, position: vec3<f32>, normal: vec3<f32>) -> vec3<f32> {
  var sum = vec3<f32>(0.0);
  for (var i = 0u; i < count; i++) {
    sum += light_contribution(lights[light_list_index(offset, i)], position, normal);
  }
  return sum;
}

// The same from an object's lights, leaving out those that stand where a light
// of the set at `offset` does (the bump light, which shades on its own).
fn object_light_irradiance_besides(object: ObjectData, offset: u32, count: u32, position: vec3<f32>, normal: vec3<f32>) -> vec3<f32> {
  var sum = vec3<f32>(0.0);
  for (var i = 0u; i < object.lights1; i++) {
    let light = lights[light_list_index(object.lights0, i)];
    var taken = false;
    for (var j = 0u; j < count; j++) {
      taken = taken || all(lights[light_list_index(offset, j)].position.xyz == light.position.xyz);
    }
    if (!taken) { sum += light_contribution(light, position, normal); }
  }
  return sum;
}

// Diffuse irradiance from an object's lights at a world point / normal.
fn object_light_irradiance(object: ObjectData, position: vec3<f32>, normal: vec3<f32>) -> vec3<f32> {
  return light_set_irradiance(object.lights0, object.lights1, position, normal);
}
