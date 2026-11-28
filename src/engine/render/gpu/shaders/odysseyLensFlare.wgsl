// Odyssey lens flare elements: screen-space quads added over the frame
// (one, one), each its flare texture's rgb times the element colour.

struct Element {
  // xy centre (NDC), zw half size (NDC)
  rect: vec4<f32>,
  // rgb colour
  color: vec4<f32>,
};

@group(0) @binding(0) var<storage, read> elements: array<Element>;
@group(1) @binding(0) var flareMap: texture_2d<f32>;
@group(1) @binding(1) var flareSampler: sampler;

struct VertexOut {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) @interpolate(flat) color: vec3<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> VertexOut {
  let element = elements[instance];
  // Triangle strip corners: (-1,-1) (1,-1) (-1,1) (1,1).
  let corner = vec2<f32>(f32(vertex & 1u) * 2.0 - 1.0, f32(vertex >> 1u) * 2.0 - 1.0);
  var out: VertexOut;
  out.position = vec4<f32>(element.rect.xy + corner * element.rect.zw, 0.0, 1.0);
  // Plane uvs: v runs up the quad, as the flare textures are laid out.
  out.uv = corner * 0.5 + 0.5;
  out.color = element.color.rgb;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  let texel = textureSample(flareMap, flareSampler, in.uv);
  return vec4<f32>(texel.rgb * in.color, 1.0);
}
