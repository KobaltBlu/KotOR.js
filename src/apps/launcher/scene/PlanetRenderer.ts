import { BOMBARDMENT_FRAGMENT_SHADER, BOMBARDMENT_QUADS, BOMBARDMENT_VERTEX_SHADER } from "@apps/launcher/scene/bombardmentShader";
import { FLIGHT_DUST_FRAGMENT_SHADER, FLIGHT_EXHAUST_FRAGMENT_SHADER, FLIGHT_EXHAUST_FRAME, FLIGHT_SHIP_FRAGMENT_SHADER, FLIGHT_VERTEX_SHADER } from "@apps/launcher/scene/flightShader";
import { livingFragmentShader, PLANET_VERTEX_SHADER, planetFragmentShader } from "@apps/launcher/scene/planetShader";

/** Starts building a program. Asking for its result before it is done holds up the page. */
function startProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram | undefined {
  const program = gl.createProgram();
  if(!program) return undefined;
  for(const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const){
    const shader = gl.createShader(type);
    if(!shader) return undefined;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  return program;
}

interface ScenePrograms {
  planet?: WebGLProgram;
  living?: WebGLProgram;
  bombardment?: WebGLProgram;
  flight?: WebGLProgram;
  exhaust?: WebGLProgram;
  dust?: WebGLProgram;
}

/** Where the ship is on the canvas, in canvas pixels. */
export interface ShipBox { left: number; top: number; width: number; height: number }

/**
 * Draws a planet scene, once prepare() has built it: arrive() for the frames on the way in, then keep() once
 * and live() for every frame after it. On top of those go bombard() where a ship
 * fires, and fly() where one is on its way.
 */
export class PlanetRenderer {
  /** By scene. Each has only the programs it draws with, as building them is what takes time. */
  private programs: ScenePrograms[] = [];
  private checked: boolean[] = [];
  private flightPictures?: { ship: WebGLTexture; exhaust: WebGLTexture };
  private behind?: { texture: WebGLTexture; width: number; height: number };
  private framebuffer: WebGLFramebuffer | null = null;
  private pictures: WebGLTexture[] = [];

  constructor(private gl: WebGL2RenderingContext){}

  /** Starts building a scene's programs, unless that was done before. */
  prepare(scene: number){
    if(this.programs[scene]) return;
    const gl = this.gl;
    const programs: ScenePrograms = {
      planet: startProgram(gl, PLANET_VERTEX_SHADER, planetFragmentShader(scene)),
      living: startProgram(gl, PLANET_VERTEX_SHADER, livingFragmentShader(scene)),
    };
    if(scene === 0){
      programs.bombardment = startProgram(gl, BOMBARDMENT_VERTEX_SHADER, BOMBARDMENT_FRAGMENT_SHADER);
    }else{
      programs.flight = startProgram(gl, FLIGHT_VERTEX_SHADER, FLIGHT_SHIP_FRAGMENT_SHADER);
      programs.exhaust = startProgram(gl, FLIGHT_VERTEX_SHADER, FLIGHT_EXHAUST_FRAGMENT_SHADER);
      programs.dust = startProgram(gl, PLANET_VERTEX_SHADER, FLIGHT_DUST_FRAGMENT_SHADER);
    }
    this.programs[scene] = programs;
  }

  /** False while the scene's programs are still being built; it can't be drawn until then. */
  isReady(scene: number): boolean {
    if(this.checked[scene]) return true;
    const programs = this.programs[scene];
    if(!programs) return false;
    const gl = this.gl;
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    if(parallel && Object.values(programs).some((program) => program && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR))) return false;
    for(const name of Object.keys(programs) as (keyof ScenePrograms)[]){
      const program = programs[name];
      if(!program || gl.getProgramParameter(program, gl.LINK_STATUS)) continue;
      if(!gl.isContextLost()) console.error('PlanetScene', name, gl.getProgramInfoLog(program));
      programs[name] = undefined;
    }
    this.checked[scene] = true;
    return true;
  }

  /** Whether a scene that is ready came out well enough to show. */
  canDraw(scene: number): boolean {
    return !!this.programs[scene]?.planet && !!this.programs[scene].living;
  }

  arrive(scene: number, arrival: number){
    const planet = this.programs[scene]?.planet;
    if(!planet) return;
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    this.drawPlanet(planet, arrival, false);
  }

  /** Draws the arrived planet at the canvas's size, to be brought to life by live(). */
  keep(scene: number){
    const gl = this.gl;
    const planet = this.programs[scene]?.planet;
    if(!planet) return;
    this.forget();
    this.framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    for(const unlit of [false, true]){
      const picture = gl.createTexture()!;
      this.pictures.push(picture);
      gl.bindTexture(gl.TEXTURE_2D, picture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, gl.canvas.width, gl.canvas.height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
      this.drawPlanet(planet, 1, true, unlit);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  live(scene: number, seconds: number){
    const gl = this.gl;
    const living = this.programs[scene]?.living;
    if(!living || !this.pictures.length) return;
    gl.useProgram(living);
    this.pictures.forEach((picture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, picture);
    });
    gl.uniform1i(gl.getUniformLocation(living, 'uLit'), 0);
    gl.uniform1i(gl.getUniformLocation(living, 'uUnlit'), 1);
    gl.uniform1f(gl.getUniformLocation(living, 'uSeconds'), seconds);
    this.drawScreen(living);
  }

  /** The ship's fire, `seconds` after its first shot. */
  bombard(scene: number, ship: ShipBox, seconds: number){
    const gl = this.gl;
    const program = this.programs[scene]?.bombardment;
    if(!program || seconds < 0) return;
    gl.useProgram(program);
    gl.uniform2f(gl.getUniformLocation(program, 'uResolution'), gl.canvas.width, gl.canvas.height);
    gl.uniform4f(gl.getUniformLocation(program, 'uShip'), ship.left, ship.top, ship.width, ship.height);
    gl.uniform1f(gl.getUniformLocation(program, 'uSeconds'), seconds);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, BOMBARDMENT_QUADS);
    gl.disable(gl.BLEND);
  }

  /** Hands over the pictures fly() draws. */
  setFlightPictures(ship: HTMLImageElement, exhaust: HTMLImageElement){
    this.flightPictures ??= { ship: this.uploadPicture(ship), exhaust: this.uploadPicture(exhaust) };
  }

  /** The ship on its way, turned by `turn` radians, with its engines burning. */
  fly(scene: number, ship: ShipBox, turn: number, seconds: number){
    const gl = this.gl;
    const { flight, exhaust, dust } = this.programs[scene] ?? {};
    if(!flight || !exhaust || !this.flightPictures) return;
    const { width, height } = gl.canvas;
    gl.viewport(0, 0, width, height);

    const use = (program: WebGLProgram, picture: WebGLTexture, frame: readonly number[], room: number) => {
      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, picture);
      gl.uniform1i(gl.getUniformLocation(program, 'uPicture'), 0);
      gl.uniform2f(gl.getUniformLocation(program, 'uResolution'), width, height);
      gl.uniform4f(gl.getUniformLocation(program, 'uShip'), ship.left, ship.top, ship.width, ship.height);
      gl.uniform1f(gl.getUniformLocation(program, 'uTurn'), turn);
      gl.uniform4fv(gl.getUniformLocation(program, 'uFrame'), frame);
      gl.uniform1f(gl.getUniformLocation(program, 'uRoom'), room);
    };

    this.drawDust(dust, ship, seconds, false);
    use(flight, this.flightPictures.ship, [0, 0, 1, 1], 0.35);
    gl.uniform1f(gl.getUniformLocation(flight, 'uSeconds'), seconds);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);

    gl.activeTexture(gl.TEXTURE1);
    this.copyCanvas(width, height);
    use(exhaust, this.flightPictures.exhaust, FLIGHT_EXHAUST_FRAME, 0.25);
    gl.uniform1i(gl.getUniformLocation(exhaust, 'uBehind'), 1);
    gl.uniform1f(gl.getUniformLocation(exhaust, 'uSeconds'), seconds);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.drawDust(dust, ship, seconds, true);
  }

  /** The dust rushing past the ship: what is behind it, or what is nearer than it. */
  private drawDust(dust: WebGLProgram | undefined, ship: ShipBox, seconds: number, near: boolean){
    const gl = this.gl;
    if(!dust) return;
    gl.useProgram(dust);
    gl.uniform2f(gl.getUniformLocation(dust, 'uResolution'), gl.canvas.width, gl.canvas.height);
    gl.uniform4f(gl.getUniformLocation(dust, 'uShip'), ship.left, ship.top, ship.width, ship.height);
    gl.uniform1f(gl.getUniformLocation(dust, 'uSeconds'), seconds);
    gl.uniform1i(gl.getUniformLocation(dust, 'uNear'), near ? 1 : 0);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }

  /** Copies what is on the canvas into a texture, and leaves that bound. */
  private copyCanvas(width: number, height: number){
    const gl = this.gl;
    if(this.behind?.width !== width || this.behind.height !== height){
      if(this.behind) gl.deleteTexture(this.behind.texture);
      this.behind = { texture: gl.createTexture()!, width, height };
      gl.bindTexture(gl.TEXTURE_2D, this.behind.texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.behind.texture);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
  }

  private uploadPicture(image: HTMLImageElement): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  /** Frees the kept pictures. */
  forget(){
    this.pictures.forEach((picture) => this.gl.deleteTexture(picture));
    this.pictures = [];
    this.gl.deleteFramebuffer(this.framebuffer);
    this.framebuffer = null;
  }

  private drawPlanet(program: WebGLProgram, arrival: number, keep: boolean, unlit = false){
    const gl = this.gl;
    gl.useProgram(program);
    gl.uniform1f(gl.getUniformLocation(program, 'uArrival'), arrival);
    gl.uniform1i(gl.getUniformLocation(program, 'uKeep'), keep ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(program, 'uUnlit'), unlit ? 1 : 0);
    this.drawScreen(program);
  }

  private drawScreen(program: WebGLProgram){
    const gl = this.gl;
    const { width, height } = gl.canvas;
    gl.viewport(0, 0, width, height);
    gl.uniform2f(gl.getUniformLocation(program, 'uResolution'), width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
