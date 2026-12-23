import { NOISE } from "@apps/launcher/scene/planetShader";

/**
 * The Ebon Hawk on its way to Malachor V: a picture of the ship, and over it a
 * picture of the exhaust that FLIGHT_EXHAUST_FRAGMENT_SHADER sets in motion.
 *
 * The heat shimmer is the game's screen distortion: rings that move the lookup
 * into a copy of what is already drawn. Here they spread from the two engines,
 * and bend the exhaust along with the stars and hull behind it.
 */

/** Height of the ship's picture for a width of 1. */
export const FLIGHT_SHIP_HEIGHT = 814 / 1400;
/** The exhaust's picture on the ship's: left, top, width and height as fractions of the ship's. */
export const FLIGHT_EXHAUST_FRAME = [-0.1319, 0.4278, 0.4924, 0.5962] as const;

export const FLIGHT_VERTEX_SHADER = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform vec4 uShip;  // left, top, width and height in pixels
uniform float uTurn; // radians, clockwise
uniform vec4 uFrame; // the picture on the ship's, as fractions of it
uniform float uRoom; // extra space around the picture, as a fraction of it
out vec2 vUv;
void main(){
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vUv = mix(vec2(-uRoom), vec2(1.0 + uRoom), corner);
  vec2 d = (uFrame.xy + vUv * uFrame.zw - 0.5) * uShip.zw;
  d = mat2(cos(uTurn), sin(uTurn), -sin(uTurn), cos(uTurn)) * d;
  vec2 at = (uShip.xy + 0.5 * uShip.zw + d) / uResolution;
  gl_Position = vec4(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0);
}`;

/** The way the ship's picture points, turned around: x to the right, y down. */
const ASTERN = `const vec2 ASTERN = vec2(-0.906, 0.423);`;

/**
 * The ship holds its place, so its speed shows in what the light and the hull
 * do: glints run from bow to stern, the stern smears, and lines of light tear
 * off the hull into a wake.
 */
export const FLIGHT_SHIP_FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform float uSeconds;
uniform sampler2D uPicture;
in vec2 vUv;
out vec4 outColor;
${NOISE}
${ASTERN}
// In pixels of the ship's picture.
const vec2 SIZE = vec2(1400.0, 814.0);
const float WAKE = 420.0;
const int STEPS = 14;

vec4 hull(vec2 at){
  vec2 uv = at / SIZE;
  vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
  return textureLod(uPicture, uv, 1.0) * inside.x * inside.y;
}

void main(){
  vec2 q = vUv * SIZE;
  vec2 inside = step(vec2(0.0), vUv) * step(vUv, vec2(1.0));
  vec4 ship = texture(uPicture, vUv) * inside.x * inside.y;
  float along = dot(q - 0.5 * SIZE, ASTERN), lane = dot(q, vec2(-ASTERN.y, ASTERN.x));

  // What the hull leaves behind it, and a short smear of the hull itself.
  float jitter = hash1(vec3(gl_FragCoord.xy, 5.0));
  vec4 wake = vec4(0.0), smear = vec4(0.0);
  float wakeSum = 0.0;
  for(int i = 0; i < STEPS; i++){
    float t = (float(i) + jitter) / float(STEPS);
    float weight = (1.0 - t) * (1.0 - t);
    wake += hull(q - ASTERN * t * WAKE) * weight;
    wakeSum += weight;
    smear += hull(q - ASTERN * (t - 0.3) * 46.0) / float(STEPS);
  }
  wake /= wakeSum;
  ship = mix(ship, smear, 0.75 * smoothstep(-60.0, 480.0, along));

  // Malachor's green light, and shade towards the stern.
  vec3 light = vec3(0.80, 0.90, 0.78) * mix(0.72, 1.06, smoothstep(0.0, 1.1, vUv.x + 0.5 * (1.0 - vUv.y)));
  float run = along - uSeconds * 950.0;
  float glint = smoothstep(0.60, 0.92, noise(vec3(run / 210.0, lane / 260.0, 2.0)));
  float lines = smoothstep(0.52, 0.86, noise(vec3(lane / 6.5, run / 420.0, 9.0)));
  ship.rgb *= light * (1.0 + 0.85 * glint + 0.20 * lines);

  // The edges that lead catch the light.
  float lead = ship.a * (1.0 - hull(q - ASTERN * 11.0).a);
  ship.rgb += vec3(0.42, 0.74, 0.48) * lead * (0.18 + 0.75 * glint + 0.3 * lines);

  vec3 torn = (wake.rgb * 1.1 + vec3(0.16, 0.30, 0.20) * wake.a) * lines;
  torn += vec3(0.05, 0.10, 0.07) * wake.a * wake.a;
  outColor = vec4(ship.rgb + torn * (1.0 - ship.a), ship.a);
}`;

/** Dust the ship flies through: streaks that spread from the point it heads for, some of them nearer than the ship. */
export const FLIGHT_DUST_FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform vec4 uShip; // left, top, width and height in pixels
uniform float uSeconds;
uniform bool uNear;
out vec4 outColor;
${NOISE}
${ASTERN}
void main(){
  vec2 at = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
  vec2 ship = uShip.xy + 0.5 * uShip.zw;
  vec2 p = (at - ship) / uShip.z + ASTERN * 1.15; // in ship lengths, from the point ahead
  float r = length(p), angle = atan(p.y, p.x) / 6.28318 + 0.5;
  float pixel = 1.0 / uShip.z;

  float sum = 0.0;
  int layers = uNear ? 1 : 3;
  for(int k = 0; k < layers; k++){
    float wedges = uNear ? 26.0 : 70.0 + 46.0 * float(k);
    float w = angle * wedges, id = floor(w);
    vec3 h = hash3(vec3(id, float(k) + (uNear ? 20.0 : 0.0), 3.0));
    // Every speck runs out from the point ahead, faster as it comes closer, and starts over elsewhere.
    float time = uSeconds * (uNear ? 0.75 : 0.30 + 0.22 * h.y) + h.x * 9.0;
    float t = fract(time);
    vec3 o = hash3(vec3(id, floor(time), float(k) + 11.0));
    if(o.z > (uNear ? 0.42 : 0.78)) continue;
    float head = 0.12 + 2.6 * t * t * (0.35 + 0.65 * t);
    float tail = head * (uNear ? 0.62 : 0.80);
    float body = smoothstep(tail, head, r) * (1.0 - smoothstep(head, head + 3.0 * pixel + 0.01 * head, r));
    float off = abs(fract(w) - 0.25 - 0.5 * o.x) / wedges * 6.28318 * r;
    float wide = (uNear ? 1.6 : 0.7) * max(pixel, 0.0014) * (0.8 + 0.7 * r);
    sum += body * (1.0 - smoothstep(wide * 0.3, wide * 1.4, off)) * smoothstep(0.0, 0.25, t) * (1.0 - smoothstep(0.75, 1.0, t)) * (0.35 + 0.65 * o.y);
  }
  // Thins out away from the ship, where the page has its text.
  float reach = exp(-pow(distance(at, ship) / uShip.z / 0.95, 2.0));
  float strength = (uNear ? 0.40 : 0.85) * reach * smoothstep(0.5, 1.3, uSeconds);
  outColor = vec4(vec3(0.66, 0.90, 0.74) * sum * strength, 0.0);
}`;

export const FLIGHT_EXHAUST_FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform float uSeconds;
uniform sampler2D uPicture;
uniform sampler2D uBehind; // a copy of the canvas so far
in vec2 vUv;
out vec4 outColor;
${NOISE}
// In pixels of the exhaust's picture.
const vec2 SIZE = vec2(810.0, 570.0);
const vec2 ENGINES[2] = vec2[2](vec2(375.0, 238.0), vec2(625.0, 402.0));
${ASTERN}
const float STREAM = 130.0;

vec4 exhaust(vec2 at){
  vec2 uv = at / SIZE;
  vec2 edge = smoothstep(vec2(0.0), vec2(0.03), uv) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - uv);
  return texture(uPicture, uv) * edge.x * edge.y;
}
float haze(vec2 at){ return textureLod(uPicture, at / SIZE, 5.0).a; }

void main(){
  vec2 q = vUv * SIZE;
  // How far astern of the line through both engines, and how far from the nearer one.
  vec2 beam = normalize(ENGINES[1] - ENGINES[0]);
  float along = dot(q - ENGINES[0], vec2(-beam.y, beam.x)) / 0.85;
  float r = min(distance(q, ENGINES[0]), distance(q, ENGINES[1]));
  float loose = smoothstep(0.0, 170.0, along); // held at the engines, free further out

  vec2 carried = q - ASTERN * uSeconds * 260.0;
  vec2 swirl = vec2(noise(vec3(carried / 75.0, uSeconds * 0.9)), noise(vec3(carried / 75.0 + 40.0, uSeconds * 0.9))) - 0.5;
  float ring = cos(60.0 * r / SIZE.x - 13.0 * uSeconds + 5.0 * swirl.x);

  vec2 room = smoothstep(vec2(-0.25), vec2(-0.05), vUv) * smoothstep(vec2(-0.25), vec2(-0.05), 1.0 - vUv);
  float heat = smoothstep(0.02, 0.45, max(haze(q), haze(q - ASTERN * 90.0))) * smoothstep(-30.0, 60.0, along) * room.x * room.y;
  vec2 bend = (0.006 * ring + 0.008 * swirl) * heat * uResolution.y;
  vec3 behind = texture(uBehind, (gl_FragCoord.xy + bend) / uResolution).rgb;

  // The picture streams astern in two takes that fade into each other, so neither is seen to start over.
  vec2 warped = q + 5.0 * ring * loose + swirl * mix(6.0, 46.0, loose);
  float take = fract(uSeconds * 1.1), other = fract(take + 0.5);
  vec4 fire = mix(
    exhaust(warped - ASTERN * STREAM * (take - 0.5) * loose),
    exhaust(warped - ASTERN * STREAM * (other - 0.5) * loose),
    abs(2.0 * take - 1.0));

  float flicker = noise(vec3(uSeconds * 9.0, 3.0, 7.0)) - 0.5;
  float flame = smoothstep(0.05, 0.5, fire.r - fire.b);
  fire.rgb *= 1.0 + flame * (0.22 + 0.45 * flicker);
  outColor = vec4(fire.rgb + behind * (1.0 - fire.a), 1.0);
}`;
