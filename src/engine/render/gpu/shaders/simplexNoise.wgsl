// 3D simplex noise and its rotated four-octave fractal, after Nikita
// Miropolskiy's (MIT, https://www.shadertoy.com/view/XsX3zB).

// Discontinuous pseudorandom, uniform in [-0.5, 0.5]^3.
fn random3(c: vec3<f32>) -> vec3<f32> {
  var j = 4096.0 * sin(dot(c, vec3<f32>(17.0, 59.4, 15.0)));
  var r: vec3<f32>;
  r.z = fract(512.0 * j);
  j *= 0.125;
  r.x = fract(512.0 * j);
  j *= 0.125;
  r.y = fract(512.0 * j);
  return r - 0.5;
}

const F3: f32 = 0.3333333;
const G3: f32 = 0.1666667;

fn simplex3d(p: vec3<f32>) -> f32 {
  let s = floor(p + dot(p, vec3<f32>(F3)));
  let x = p - s + dot(s, vec3<f32>(G3));
  let e = step(vec3<f32>(0.0), x - x.yzx);
  let i1 = e * (1.0 - e.zxy);
  let i2 = 1.0 - e.zxy * (1.0 - e);
  let x1 = x - i1 + G3;
  let x2 = x - i2 + 2.0 * G3;
  let x3 = x - 1.0 + 3.0 * G3;
  var w = max(vec4<f32>(0.6) - vec4<f32>(dot(x, x), dot(x1, x1), dot(x2, x2), dot(x3, x3)), vec4<f32>(0.0));
  var d = vec4<f32>(
    dot(random3(s), x),
    dot(random3(s + i1), x1),
    dot(random3(s + i2), x2),
    dot(random3(s + 1.0), x3),
  );
  w *= w;
  w *= w;
  d *= w;
  return dot(d, vec4<f32>(52.0));
}

// Column-major, as in the GLSL original; used as row vector × matrix.
const ROT1 = mat3x3<f32>(-0.37, 0.36, 0.85, -0.14, -0.93, 0.34, 0.92, 0.01, 0.4);
const ROT2 = mat3x3<f32>(-0.55, -0.39, 0.74, 0.33, -0.91, -0.24, 0.77, 0.12, 0.63);
const ROT3 = mat3x3<f32>(-0.71, 0.52, -0.47, -0.08, -0.72, -0.68, -0.7, -0.45, 0.56);

fn simplex3dFractal(m: vec3<f32>) -> f32 {
  return 0.5333333 * simplex3d(m * ROT1)
    + 0.2666667 * simplex3d(2.0 * m * ROT2)
    + 0.1333333 * simplex3d(4.0 * m * ROT3)
    + 0.0666667 * simplex3d(8.0 * m);
}
