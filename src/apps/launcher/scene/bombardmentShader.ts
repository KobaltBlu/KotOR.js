import { NOISE, PLACEMENT } from "@apps/launcher/scene/planetShader";

/**
 * The ship's fire on Taris. Salvos walk across the surface: each shot is a red
 * bolt from one of the ship's guns, then a flash, a fireball with a shock ring,
 * and embers that burn on for a while.
 *
 * Every shot is a small quad placed from uSeconds alone, so only the pixels
 * around it cost anything.
 */
const SALVOS = 4;
const SHOTS = 6;
/** Two quads a shot: the blast and the bolt. */
export const BOMBARDMENT_QUADS = SALVOS * SHOTS * 2;

export const BOMBARDMENT_VERTEX_SHADER = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform vec4 uShip; // left, top, width and height in pixels
uniform float uSeconds;
flat out vec3 vTarget;
flat out vec4 vShot; // seconds since impact, size, random, 1 for a bolt
out vec2 vPlanet;    // position in planet radii
out vec2 vBolt;      // along and across the bolt

const float PERIOD = 10.0;
const float FLIGHT = 0.55;
${NOISE}${PLACEMENT}
// Guns along the hull, as fractions of the ship's picture.
const vec2 GUNS[4] = vec2[4](vec2(0.88, 0.15), vec2(0.74, 0.24), vec2(0.60, 0.32), vec2(0.62, 0.68));

void main(){
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  bool bolt = gl_InstanceID >= ${SALVOS * SHOTS};
  int index = gl_InstanceID % ${SALVOS * SHOTS};
  float salvo = float(index / ${SHOTS}), shot = float(index % ${SHOTS});

  float clock = uSeconds - salvo * PERIOD / ${SALVOS}.0 - shot * 0.24;
  float cycle = floor(clock / PERIOD);
  if(cycle < 0.0) return;
  vec3 aim = hash3(vec3(salvo * 7.0 + 3.0, cycle + 11.0, 5.0));
  vec3 own = hash3(vec3(shot + 1.0, salvo * 13.0 + 2.0, cycle + 23.0));
  float age = clock - cycle * PERIOD - FLIGHT - 0.1 * own.z;

  // The salvo walks along a line, each shot straying a little.
  float a = 6.28318 * aim.x, b = 6.28318 * aim.z;
  vec2 at = vec2(0.10, 0.14) + 0.52 * sqrt(aim.y) * vec2(cos(a), sin(a));
  at += (shot - 2.5) * 0.065 * vec2(cos(b), sin(b)) + (own.xy - 0.5) * 0.06;
  if(length(at) > 0.93) return;
  vTarget = vec3(at, sqrt(1.0 - dot(at, at)));

  vec2 c; float r;
  place(uResolution.x / uResolution.y, c, r);
  float size = mix(0.028, 0.062, own.x * own.x);
  vShot = vec4(age, size, own.y, bolt ? 1.0 : 0.0);
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;

  if(bolt){
    float flight = 1.0 + age / FLIGHT;
    if(flight < 0.0 || flight > 1.0) return;
    vec2 gun = uShip.xy + uShip.zw * GUNS[(int(shot) + int(salvo)) % 4];
    vec2 from = (vec2(gun.x - 0.5 * uResolution.x, 0.5 * uResolution.y - gun.y) / uResolution.y - c) / r;
    vec2 dir = normalize(at - from);
    // Flying away from the picture: it slows and shrinks towards the surface.
    float gone = 1.0 - pow(1.0 - flight, 1.7);
    float len = min(mix(0.20, 0.050, gone), length(at - from) * 0.6), wide = mix(0.013, 0.006, gone);
    vBolt = corner;
    vPlanet = mix(from, at, gone) + dir * len * (0.5 * corner.x - 0.5) + vec2(-dir.y, dir.x) * wide * corner.y;
  } else {
    if(age < 0.0) return;
    vPlanet = at + corner * size * 3.4;
  }
  gl_Position = vec4((c + vPlanet * r) * 2.0 * vec2(uResolution.y / uResolution.x, 1.0), 0.0, 1.0);
}`;

export const BOMBARDMENT_FRAGMENT_SHADER = `#version 300 es
precision highp float;
flat in vec3 vTarget;
flat in vec4 vShot;
in vec2 vPlanet;
in vec2 vBolt;
out vec4 outColor;
${NOISE}
float fbm(vec3 p){
  float sum = 0.0, amp = 0.5;
  for(int i = 0; i < 4; i++){ sum += amp * noise(p); p = p * 2.03 + 17.1; amp *= 0.5; }
  return sum;
}

void main(){
  float age = vShot.x, size = vShot.y, seed = vShot.z * 60.0;

  if(vShot.w > 0.5){
    float across = 1.0 - abs(vBolt.y);
    float along = smoothstep(-1.0, 0.6, vBolt.x) * (1.0 - smoothstep(0.85, 1.0, vBolt.x));
    // Covers the planet behind it, or the green there would turn the red orange.
    float solid = smoothstep(0.0, 0.55, across) * along;
    outColor = vec4(mix(vec3(1.0, 0.03, 0.02), vec3(1.0, 0.42, 0.36), pow(across, 5.0)) * solid, solid);
    return;
  }

  // Lie flat on the globe, so blasts near the edge are seen from the side.
  float inside = 1.0 - dot(vPlanet, vPlanet);
  vec3 view = vec3(vPlanet, sqrt(max(inside, 0.0)));
  vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), vTarget)), north = cross(vTarget, east);
  vec2 q = vec2(dot(view, east), dot(view, north)) / size;
  float ground = smoothstep(0.0, 0.01, inside);
  float d = length(q);
  float glowAt = length(vPlanet - vTarget.xy) / size;

  float churn = fbm(vec3(q * 1.9, seed + age * 0.7));
  float fine = fbm(vec3(q * 5.5, seed + 9.0 + age * 0.25));

  float flash = exp(-age * 9.0);
  float reach = 0.35 + 0.95 * (1.0 - exp(-age * 3.2));
  float ball = 1.0 - smoothstep(reach * 0.35, reach, d + 1.1 * (churn - 0.45));
  float heat = ball * exp(-age * 1.7) * (0.45 + 1.1 * fine);
  vec3 col = mix(vec3(0.75, 0.13, 0.02), vec3(1.0, 0.62, 0.22), smoothstep(0.15, 0.75, heat)) * heat * 1.9;
  col += vec3(1.0, 0.86, 0.66) * pow(heat, 3.0) * 1.6;

  float front = 0.3 + 2.6 * (1.0 - exp(-age * 1.5));
  float ring = exp(-pow((d - front) / 0.13, 2.0)) * exp(-age * 2.6);
  col += vec3(1.0, 0.62, 0.36) * ring * (0.25 + 0.7 * churn);

  // Embers in broken patches, dying down slowly.
  float left = smoothstep(0.1, 0.7, age) * (1.0 - smoothstep(3.0, 8.0, age));
  float patches = smoothstep(0.44, 0.66, fbm(vec3(q * 8.5, seed + 31.0))) * (1.0 - smoothstep(0.15, 1.15, d + 0.9 * (churn - 0.45)));
  col += mix(vec3(0.85, 0.20, 0.04), vec3(1.0, 0.60, 0.22), patches) * patches * 1.25 * left * (0.75 + 0.25 * sin(age * 3.0 + 9.0 * fine));

  // Smoke darkens what is under it, and has cleared before the gun fires again.
  float smoke = (1.0 - smoothstep(0.3, 1.5, d + 1.3 * (churn - 0.45))) * smoothstep(0.2, 1.2, age) * (1.0 - smoothstep(4.5, 9.0, age)) * 0.55;

  vec3 light = vec3(1.0, 0.50, 0.20) * exp(-glowAt * glowAt * 1.1) * (0.9 * flash + 0.22 * exp(-age * 1.5));
  light += vec3(1.0, 0.93, 0.82) * exp(-glowAt * glowAt * 9.0) * flash * 1.3;
  light *= 1.0 - smoothstep(2.6, 3.4, glowAt);

  col = col * ground + light;
  outColor = vec4(1.0 - exp(-col * 1.3), smoke * ground);
}`;
