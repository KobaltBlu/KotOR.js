// Per-object and per-material storage, bind group 0 (bindings 1 and 2).
// Draws pass their object index as firstInstance, read via instance_index.
// Mirrors createObjectDataLayout() / createMaterialDataLayout().

struct ObjectData {
  model: mat4x4<f32>,
  // Inverse-transpose of the model matrix (upper 3x3 used).
  normal: mat4x4<f32>,
  // World-space bounding sphere: xyz centre, w radius (< 0 = never culled).
  bounds: vec4<f32>,
  materialIndex: u32,
  flags: u32,
  // The object's light list in the LightBuffer: lights0 = word offset, lights1 = count.
  lights0: u32,
  lights1: u32,
};

struct MaterialData {
  // rgb colour, a opacity.
  color: vec4<f32>,
  // x alphaTest; yzw shader-specific.
  params0: vec4<f32>,
  params1: vec4<f32>,
  params2: vec4<f32>,
  params3: vec4<f32>,
  params4: vec4<f32>,
  params5: vec4<f32>,
  params6: vec4<f32>,
  params7: vec4<f32>,
  // rgb how much of the lights' colour the surface takes, w shader-specific.
  params8: vec4<f32>,
  // rgb how much of the ambient colour the surface takes, w shader-specific.
  params9: vec4<f32>,
  params10: vec4<f32>,
  params11: vec4<f32>,
};

@group(0) @binding(1) var<storage, read> objects: array<ObjectData>;
@group(0) @binding(2) var<storage, read> materials: array<MaterialData>;
