/**
 * The launcher's planet scenes, drawn entirely by fragment shaders.
 *
 * planetFragmentShader() is the whole picture. uArrival runs from 0 (in
 * hyperspace) to 1 (arrived). The scene is 0 for Taris and 1 for Malachor V, and
 * is fixed when the shader is built: one shader for both takes far longer to build.
 * It is too heavy to run all the time, so once arrived it is drawn once more
 * into two pictures, with and without the parts that glow, and
 * livingFragmentShader() moves gently between those.
 */
export const NOISE = `
float hash1(vec3 p){
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
vec3 hash3(vec3 p){
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
/** hash1 for four corners that share their z. x, y and z are already scaled and wrapped. */
vec4 hashes(vec4 x, vec4 y, float z){
  vec4 d = x * (y + 33.33) + y * (x + 33.33) + z * (z + 33.33);
  return fract((x + y + 2.0 * d) * (z + d));
}
/** Works on four corners at a time: the scenes repeat this so often that it decides how long they take to build. */
float noise(vec3 p){
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 x = fract((i.x + vec4(0, 1, 0, 1)) * 0.1031), y = fract((i.y + vec4(0, 0, 1, 1)) * 0.1030);
  vec2 z = fract((i.z + vec2(0, 1)) * 0.0973);
  vec4 h = mix(hashes(x, y, z.x), hashes(x, y, z.y), f.z);
  vec2 e = mix(h.xy, h.zw, f.y);
  return mix(e.x, e.y, f.x);
}
`;

/** The same as place() and the arrival's growth below, for what is laid out around the planet. */
export function placePlanet(width: number, height: number): { x: number; y: number; radius: number } {
  const aspect = width / height;
  const radius = Math.min(0.50, aspect * 0.60);
  return {
    x: width - 0.80 * radius * height,
    y: height * (0.5 + (aspect < 1 ? -0.16 : 0.10)),
    radius: radius * height,
  };
}
/** The planet's size on the way in, against its size once arrived. */
export function planetGrowth(arrival: number): number {
  return 0.015 + 0.985 * Math.pow(arrival, 3);
}
/**
 * The same for something in front of the planet, `depth` times as far from the
 * viewer once arrived. The way still to go is the same for both, so what is
 * nearer starts out smaller against the planet and then grows past it.
 */
export function nearerGrowth(arrival: number, depth: number): number {
  return depth / (depth + 1 / planetGrowth(arrival) - 1);
}

export const PLACEMENT = `
/** Where the arrived planet sits: centre and radius in picture heights. */
void place(float aspect, out vec2 c, out float r){
  r = min(0.50, aspect * 0.60);
  c = vec2(0.5 * aspect - 0.80 * r, aspect < 1.0 ? 0.16 : -0.10);
}
vec3 sunlight(bool isTaris){
  return normalize(isTaris ? vec3(-0.68, 0.56, 0.24) : vec3(-0.62, 0.74, -0.10));
}
/** Malachor darkens towards the page's foot here, not in CSS, so its ship can stay bright. */
float foot(bool isTaris, float y){
  return isTaris ? 1.0 : clamp((y - 0.1) / 0.4, 0.0, 1.0);
}
vec3 tone(vec3 col){
  return pow(1.0 - exp(-col * 1.25), vec3(0.92));
}
`;

const RUBBLE = `
/** Rubble in a slanted band around Malachor, drifting and tumbling. a is coverage. */
vec4 rubble(vec2 p, vec2 c, float r, vec3 L, float seconds){
  vec4 result = vec4(0.0);
  for(int k = 0; k < 3; k++){
    float scale = (15.0 - 4.0 * float(k)) / r * 0.52;
    // Each layer slides along the band at its own pace.
    vec2 slide = vec2(0.93, -0.37) * r * 0.05 * (1.0 + 0.5 * float(k)) * sin(seconds * 0.06);
    vec2 q = (p - slide) * scale + 13.0 * float(k);
    vec2 i = floor(q);
    vec3 h = hash3(vec3(i, 40.0 + float(k)));
    vec2 centre = 0.3 + 0.4 * h.xy;
    vec2 world = (i + centre - 13.0 * float(k)) / scale - c;
    vec2 band = mat2(0.93, 0.37, -0.37, 0.93) * world / r;
    float near = exp(-band.y * band.y * 9.0) * exp(-0.22 * dot(band, band));
    if(h.z > near * 0.55) continue;
    vec2 d = fract(q) - centre;
    float size = 0.05 + 0.20 * pow(h.x, 2.5);
    float turn = seconds * (h.y - 0.5) * 0.22;
    vec2 own = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * d;
    float ang = atan(own.y, own.x);
    float edge = size * (0.72 + 0.5 * noise(vec3(cos(ang), sin(ang), h.y * 40.0) * 1.7));
    float len = length(d);
    float cover = 1.0 - smoothstep(edge * 0.9, edge, len);
    if(cover <= 0.0) continue;
    vec3 n = normalize(vec3(d / edge, sqrt(max(0.0, 1.0 - dot(d, d) / (edge * edge))) + 0.25));
    n = normalize(n + 1.5 * (vec3(noise(vec3(own / edge * 2.2, h.y * 90.0)), noise(vec3(own / edge * 2.2, h.y * 90.0 + 9.0)), 0.5) - 0.5));
    vec3 col = vec3(0.34, 0.36, 0.30) * (max(dot(n, L), 0.0) * 1.5 + 0.02) + vec3(0.006, 0.018, 0.009);
    result = mix(result, vec4(col, 1.0), cover);
  }
  return result;
}

`;

const STORM = `
float billow(vec3 p){
  return 0.55 * noise(p) + 0.29 * noise(p * 2.1 + 7.0) + 0.16 * noise(p * 4.3 + 19.0);
}
/** Lightning in Malachor's tainted clouds. d is the place on the disc, ground the surface there. */
vec3 storm(vec2 d, vec3 ground, float seconds){
  vec3 n = vec3(d, sqrt(max(0.0, 1.0 - dot(d, d))));
  vec3 sum = vec3(0.0);
  // Each cell strikes once in its period, somewhere else every time, or skips a turn.
  for(int k = 0; k < 4; k++){
    float period = 2.3 + 0.9 * float(k);
    float turn = seconds / period + 0.37 * float(k);
    vec3 h = hash3(vec3(floor(turn), float(k) + 60.0, 5.0));
    vec3 g = hash3(vec3(floor(turn), float(k) + 80.0, 9.0));
    float t = fract(turn) * period - g.x;
    if(h.z > 0.88 || t < 0.0 || t > 1.4) continue;
    // Kept to the part of the planet that the page shows.
    vec2 at = vec2(mix(-0.70, 0.72, h.x), mix(-0.35, 0.80, h.y));
    at *= min(1.0, 0.90 / length(at));
    float reach = 0.17 + 0.21 * g.y;
    float far = distance(n, vec3(at, sqrt(1.0 - dot(at, at)))) / reach;
    if(far > 2.6) continue;

    // A strike, a weaker second one, and an afterglow.
    float second = t - 0.20 - 0.12 * g.z;
    float strike = smoothstep(0.0, 0.05, t) * exp(-9.0 * t) + 0.65 * smoothstep(0.0, 0.05, second) * exp(-6.0 * max(second, 0.0));
    float ember = smoothstep(0.0, 0.10, t) * exp(-3.5 * t);

    float cloud = smoothstep(0.34, 0.66, billow(n * 8.0 + 30.0 * g));
    float sheet = exp(-far * far) * (0.22 + 0.95 * cloud);
    float bolt = (1.0 - smoothstep(0.0, 0.022, abs(billow(n * 6.5 + 50.0 * h) - 0.5))) * exp(-1.6 * far * far);
    sum += vec3(0.50, 0.82, 0.08) * sheet * (2.3 * strike + 0.55 * ember);
    sum += vec3(0.88, 1.00, 0.42) * bolt * (3.6 * strike + 0.40 * ember);
  }
  return sum * (0.45 + 1.5 * dot(ground, vec3(0.3333)));
}
`;

export const PLANET_VERTEX_SHADER = `#version 300 es
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const planetFragmentShader = (scene: number) => `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform float uArrival;
const int SCENE = ${scene};
// Drawing the pictures to keep, not the screen: with what glows, or without. They are
// drawn one after the other, as a shader is built again for a second output.
uniform bool uKeep;
uniform bool uUnlit;
out vec4 outColor;
${NOISE}${PLACEMENT}${RUBBLE}
float fbm(vec3 p){
  float sum = 0.0, amp = 0.5;
  for(int i = 0; i < 5; i++){ sum += amp * noise(p); p = p * 2.03 + 17.1; amp *= 0.5; }
  return sum;
}
vec3 fbm3(vec3 p, vec3 offsets){
  vec3 sums = vec3(0.0);
  for(int k = 0; k < 3; k++) sums[k] = fbm(p + offsets[k]);
  return sums;
}
/** x: distance to the nearest cell border, y: random value of the cell, z: distance to its centre. */
vec3 cells(vec3 p){
  vec3 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0, id = 0.0;
  for(int z = -1; z <= 1; z++) for(int y = -1; y <= 1; y++) for(int x = -1; x <= 1; x++){
    vec3 g = vec3(x, y, z);
    vec3 h = hash3(i + g);
    float d = length(g + h - f);
    if(d < d1){ d2 = d1; d1 = d; id = h.x; } else if(d < d2){ d2 = d; }
  }
  return vec3(d2 - d1, id, d1);
}
float line(float d, float w){ return 1.0 - smoothstep(0.0, w, d); }

/** Stars around the point of travel, stretched into streaks while arriving. */
vec3 stars(vec2 p, float speed){
  vec3 col = vec3(0.0);
  float r = length(p), a = atan(p.y, p.x);
  // Streaks: thin wedges, each with its own reach.
  if(speed > 0.001){
    for(int k = 0; k < 2; k++){
      float wedges = 220.0 + 170.0 * float(k);
      float w = a / 6.28318 * wedges;
      float id = floor(w);
      float h = hash1(vec3(mod(id, wedges), float(k) * 7.0, 3.0));
      float across = 1.0 - smoothstep(0.1, 0.5, abs(fract(w) - 0.5));
      float start = h * 0.9 * (1.0 - 0.7 * speed);
      float body = smoothstep(start, start + 0.12, r) * step(0.45, h);
      col += vec3(0.62, 0.76, 1.0) * across * body * speed * (0.35 + 0.65 * h);
    }
  }
  float still = 1.0 - speed;
  for(int k = 0; k < 3; k++){
    float scale = 26.0 + 22.0 * float(k);
    vec2 q = p * (1.0 - 0.35 * speed) * scale + 31.0 * float(k);
    vec2 i = floor(q);
    vec3 h = hash3(vec3(i, float(k) + 1.0));
    float d = length(fract(q) - 0.2 - 0.6 * h.xy);
    float bright = pow(h.z, 9.0);
    float size = 0.035 + 0.07 * bright;
    col += mix(vec3(0.75, 0.84, 1.0), vec3(1.0, 0.88, 0.72), h.x) * (1.0 - smoothstep(size * 0.3, size, d)) * (0.12 + bright) * step(0.55, h.z) * still;
  }
  return col;
}

/** Thin bright lines where the noise crosses its middle value. */
float veins(vec3 p, float width){
  return 1.0 - smoothstep(0.0, width, abs(fbm(p) - 0.47));
}

/** Turns the point around an axis, more the closer it is: a storm's spiral. */
vec3 twist(vec3 n, vec3 axis, float reach, float turns){
  float a = turns * exp(-pow(length(n - axis) / reach, 2.0) * 2.2);
  return n * cos(a) + cross(axis, n) * sin(a) + axis * dot(axis, n) * (1.0 - cos(a));
}

/** glow gets the light that lives: city lights, or the wounds of Malachor. */
vec3 taris(vec3 n, float lit, out vec3 glow){
  vec3 warp = fbm3(n * 2.4, vec3(0.0, 5.0, 11.0)) - 0.5;
  float broad = fbm(n * 1.9 + 1.2 * warp + 3.0);
  float mottled = fbm(n * 8.0 + 2.0 * warp);
  float grain = fbm(n * 46.0);

  // Deep teal, greener towards the light, icy in the north.
  vec3 land = mix(vec3(0.022, 0.105, 0.125), vec3(0.070, 0.215, 0.165), smoothstep(0.36, 0.70, broad + 0.22 * n.y - 0.10 * n.x));
  land = mix(land, vec3(0.215, 0.345, 0.205), 0.80 * smoothstep(0.54, 0.82, broad + 0.18 * n.y - 0.18 * n.x));
  land = mix(land, vec3(0.230, 0.420, 0.450), smoothstep(0.55, 0.98, n.y + 0.5 * warp.x));
  land *= 0.50 + 0.62 * mottled + 0.50 * grain;

  // The city: a pale web over the land by day, its lights by night.
  float sprawl = smoothstep(0.36, 0.64, fbm(n * 3.4 + 1.4 * warp + 4.0));
  float web = veins(n * 5.0 + 1.6 * warp + 21.0, 0.030) + 0.7 * veins(n * 11.0 + 1.5 * warp + 9.0, 0.040);
  land += vec3(0.30, 0.46, 0.42) * web * (0.12 + 0.45 * grain) * (0.25 + 0.75 * sprawl);

  // Wisps of cloud, wound into one great storm.
  vec3 eye = normalize(vec3(-0.16, -0.10, 0.98));
  vec3 m = twist(n + 0.035 * warp, eye, 0.17, 4.2);
  vec3 drift = fbm3(m * 3.0, vec3(7.0, 13.0, 19.0)) - 0.5;
  float sheet = fbm(m * vec3(2.6, 4.4, 2.6) + 2.4 * drift);
  float shred = fbm(m * vec3(13.0, 21.0, 13.0) + 7.0 * drift);
  float near = length(n - eye);
  float storm = exp(-pow(near / 0.17, 2.0)) * smoothstep(0.010, 0.035, near);
  float cloud = smoothstep(0.50, 0.78, sheet + 0.22 * storm + 0.10 * smoothstep(0.35, 0.9, n.y)) * smoothstep(0.50, 0.86, shred + 0.30 * sheet + 0.12 * storm);
  land = mix(land, vec3(0.62, 0.76, 0.78) * (0.65 + 0.55 * shred), clamp(cloud * 1.05, 0.0, 0.92));

  float points = smoothstep(0.64, 0.92, noise(n * 270.0)) + smoothstep(0.66, 0.94, noise(n * 430.0 + 5.0));
  float density = web * (0.35 + 0.65 * sprawl) + 0.42 * sprawl * mottled;
  float dark = 1.0 - smoothstep(-0.10, 0.20, lit);
  glow = (vec3(1.0, 0.80, 0.52) * points * density * 2.3 + vec3(0.62, 0.40, 0.20) * density * grain * 0.42) * dark * (1.0 - 0.75 * cloud);

  return land * vec3(1.75, 1.80, 1.75) * smoothstep(-0.12, 0.80, lit) + vec3(0.003, 0.007, 0.009);
}

vec3 malachor(vec3 n, float lit, out vec3 glow){
  vec3 warp = fbm3(n * 3.0, vec3(0.0, 5.0, 11.0)) - 0.5;
  vec3 plate = cells(n * 1.9 + 1.5 * warp + 2.0);
  vec3 shard = cells(n * 6.5 + 2.2 * warp);
  float rough = fbm(n * 9.0 + 2.0 * warp);
  float fine = fbm(n * 34.0);

  vec3 rock = mix(vec3(0.06, 0.07, 0.065), vec3(0.42, 0.43, 0.36), rough * 0.6 + fine * 0.5);
  rock *= 0.75 + 0.35 * plate.y - 0.35 * line(shard.x, 0.07);

  // The world is torn open on one side; the wounds thin out away from it.
  float torn = smoothstep(-0.15, 0.95, dot(n, normalize(vec3(-0.25, -0.10, 0.96))) + 0.7 * (fbm(n * 2.2 + 3.0) - 0.5));
  float wound = line(plate.x, 0.012 + 0.11 * torn * rough);
  float hair = line(shard.x, 0.018 + 0.02 * torn) * torn * (1.0 - smoothstep(0.05, 0.42, plate.x));
  float heat = pow(wound, 1.6) * (0.25 + 0.95 * torn);
  glow = vec3(0.16, 0.62, 0.24) * heat + vec3(0.70, 0.98, 0.58) * pow(wound, 6.0) * torn;
  glow += vec3(0.12, 0.42, 0.17) * hair * 0.7;
  glow += vec3(0.018, 0.075, 0.03) * line(plate.x, 0.5) * torn;

  float swirl = fbm(n * vec3(2.0, 5.0, 2.0) + 2.2 * warp);
  float storm = smoothstep(0.42, 0.72, swirl) * (1.0 - 0.55 * torn);
  float light = smoothstep(-0.06, 0.8, lit);
  vec3 body = mix(rock, vec3(0.40, 0.47, 0.36) * (0.5 + 0.9 * swirl), storm * 0.8) * light * vec3(1.9, 2.1, 1.7);
  glow *= (1.0 - 0.8 * storm) * (0.45 + 0.8 * fine);
  return body + vec3(0.003, 0.008, 0.005);
}

void main(){
  float aspect = uResolution.x / uResolution.y;
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;

  vec2 c; float full;
  place(aspect, c, full);
  float speed = pow(1.0 - uArrival, 1.6);
  float r = full * mix(0.015, 1.0, pow(uArrival, 3.0));
  bool isTaris = SCENE == 0;
  vec3 L = sunlight(isTaris);
  vec3 air = isTaris ? vec3(0.46, 0.44, 0.88) : vec3(0.50, 0.80, 0.50);

  vec3 col = vec3(0.0), light = stars(p - c, speed);
  float haze = fbm(vec3(p * 1.7, isTaris ? 2.0 : 8.0));
  col += (isTaris ? vec3(0.040, 0.038, 0.085) : vec3(0.025, 0.075, 0.045)) * smoothstep(0.35, 0.8, haze) * (1.0 - speed);

  vec2 d = (p - c) / r;
  float dist = length(d);
  float sun = max(dot(normalize(vec3(d, 0.0001)), L), 0.0);
  float px = 1.5 / (uResolution.y * r);
  float disc = 1.0 - smoothstep(1.0 - px, 1.0, dist);

  // Air outside the disc.
  col += air * exp(-max(dist - 1.0, 0.0) * (isTaris ? 26.0 : 15.0)) * ((isTaris ? 0.22 : 0.03) + 0.70 * sun * sun) * (1.0 - disc);

  if(disc > 0.0){
    vec3 view = vec3(d, sqrt(max(0.0, 1.0 - dist * dist)));
    float tilt = isTaris ? 0.25 : 0.45;
    vec3 n = vec3(view.x * cos(tilt) - view.y * sin(tilt), view.x * sin(tilt) + view.y * cos(tilt), view.z);
    float lit = dot(view, L);
    vec3 glow;
    vec3 body = isTaris ? taris(n, lit, glow) : malachor(n, lit, glow);
    float rim = pow(1.0 - view.z, 3.2);
    vec3 rimColor = isTaris ? vec3(0.34, 0.58, 0.72) : air;
    body += rimColor * rim * ((isTaris ? 0.14 : 0.03) + 0.86 * smoothstep(-0.25, 0.7, lit));
    col = mix(col, body, disc);
    light = mix(light, glow, disc);
  }
  vec3 all = col + light;
  if(!isTaris && !uKeep){
    vec4 rocks = rubble(p, c, r, L, 0.0);
    all = mix(all, rocks.rgb, rocks.a * (1.0 - speed));
  }

  float grain = (hash1(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0;
  float shade = uKeep ? 1.0 : foot(isTaris, gl_FragCoord.y / uResolution.y);
  outColor = vec4((tone(uUnlit ? col : all) + grain) * shade, 1.0);
}`;

export const livingFragmentShader = (scene: number) => `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform float uSeconds;
const int SCENE = ${scene};
uniform sampler2D uLit;
uniform sampler2D uUnlit;
out vec4 outColor;
${NOISE}${PLACEMENT}${RUBBLE}${STORM}
void main(){
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec3 lit = texelFetch(uLit, at, 0).rgb, unlit = texelFetch(uUnlit, at, 0).rgb;
  float aspect = uResolution.x / uResolution.y;
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  vec2 c; float r;
  place(aspect, c, r);
  vec2 d = (p - c) / r;
  bool isTaris = SCENE == 0;

  // Swings around the still picture, and starts from it.
  float swing;
  if(dot(d, d) > 1.0) swing = 0.9 * (noise(vec3(p * 45.0, uSeconds * 0.7)) - 0.5);
  else if(isTaris) swing = 0.8 * (noise(vec3(d * 55.0, uSeconds * 0.6)) - 0.5);
  else swing = 0.22 * sin(uSeconds * 0.7) + 1.2 * (noise(vec3(d * 2.6, uSeconds * 0.22)) - 0.5);
  vec3 col = lit + (lit - unlit) * swing * smoothstep(0.0, 3.0, uSeconds);

  if(!isTaris){
    if(dot(d, d) < 1.0){
      vec3 flash = storm(d, col, uSeconds) * (1.0 - smoothstep(0.97, 1.0, length(d))) * smoothstep(1.0, 2.0, uSeconds);
      col += (1.0 - col) * (1.0 - exp(-1.5 * flash));
    }
    vec4 rocks = rubble(p, c, r, sunlight(false), uSeconds);
    col = mix(col, tone(rocks.rgb), rocks.a);
  }
  outColor = vec4(col * foot(isTaris, gl_FragCoord.y / uResolution.y), 1.0);
}`;
