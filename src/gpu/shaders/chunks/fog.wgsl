// Scene fog, bind group 0 bindings 8-9: the volumetric fog volume (a
// camera-aligned froxel grid of in-scattered light in rgb and transmittance
// in a, integrated from the eye) and its sampler. Requires <common> and a
// `frame` uniform.

@group(0) @binding(8) var fogVolume: texture_3d<f32>;
@group(0) @binding(9) var fogVolumeSampler: sampler;

// Fogs a lit colour seen at `fragCoord` (pixels) from `distance` away: the
// volume when volumetric fog is on, the linear fog otherwise.
fn apply_fog(rgb: vec3<f32>, fragCoord: vec2<f32>, distance: f32) -> vec3<f32> {
  if (frame.fogColor.w < 0.5) { return rgb; }
  if (frame.volumetric.x > 0.5) {
    let slices = frame.volumetric.z;
    let k = log(max(distance, frame.volumetric.y) / frame.volumetric.y) / frame.volumetric.w;
    let uvw = vec3<f32>(fragCoord * frame.viewport.zw, clamp(k - 0.5 / slices, 0.5 / slices, 1.0 - 0.5 / slices));
    let fog = textureSampleLevel(fogVolume, fogVolumeSampler, uvw, 0.0);
    return rgb * fog.a + fog.rgb;
  }
  return mix(rgb, frame.fogColor.rgb, fog_factor(frame, distance));
}
