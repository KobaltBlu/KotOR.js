import { BOMBARDMENT_FRAGMENT_SHADER, BOMBARDMENT_QUADS, BOMBARDMENT_VERTEX_SHADER } from "@apps/launcher/scene/bombardmentShader";
import { LIVING_FRAGMENT_SHADER, PLANET_FRAGMENT_SHADER, PLANET_VERTEX_SHADER } from "@apps/launcher/scene/planetShader";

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

/** Where the ship is on the canvas, in canvas pixels. */
export interface ShipBox { left: number; top: number; width: number; height: number }

/**
 * Draws a planet scene: arrive() for the frames on the way in, then keep() once
 * and live() for every frame after it, with bombard() on top where a ship fires.
 */
export class PlanetRenderer {
  private planet?: WebGLProgram;
  private living?: WebGLProgram;
  private bombardment?: WebGLProgram;
  private framebuffer: WebGLFramebuffer | null = null;
  private pictures: WebGLTexture[] = [];

  private checked = false;

  constructor(private gl: WebGL2RenderingContext){
    this.planet = startProgram(gl, PLANET_VERTEX_SHADER, PLANET_FRAGMENT_SHADER);
    this.living = startProgram(gl, PLANET_VERTEX_SHADER, LIVING_FRAGMENT_SHADER);
    this.bombardment = startProgram(gl, BOMBARDMENT_VERTEX_SHADER, BOMBARDMENT_FRAGMENT_SHADER);
  }

  /** False while the programs are still being built; nothing can be drawn until then. */
  isReady(): boolean {
    if(this.checked) return true;
    const gl = this.gl;
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    const programs = [this.planet, this.living, this.bombardment];
    if(parallel && programs.some((program) => program && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR))) return false;
    [this.planet, this.living, this.bombardment] = programs.map((program) => {
      if(!program || gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
      if(!gl.isContextLost()) console.error('PlanetScene', gl.getProgramInfoLog(program));
      return undefined;
    });
    this.checked = true;
    return true;
  }

  arrive(scene: number, arrival: number){
    if(!this.planet) return;
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    this.drawPlanet(this.planet, scene, arrival, false);
  }

  /** Draws the arrived planet at the canvas's size, to be brought to life by live(). */
  keep(scene: number){
    const gl = this.gl;
    if(!this.planet) return;
    this.forget();
    this.framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    for(const attachment of [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]){
      const picture = gl.createTexture()!;
      this.pictures.push(picture);
      gl.bindTexture(gl.TEXTURE_2D, picture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, gl.canvas.width, gl.canvas.height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, attachment, gl.TEXTURE_2D, picture, 0);
    }
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    this.drawPlanet(this.planet, scene, 1, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  live(scene: number, seconds: number){
    const gl = this.gl;
    if(!this.living || !this.pictures.length) return;
    gl.useProgram(this.living);
    this.pictures.forEach((picture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, picture);
    });
    gl.uniform1i(gl.getUniformLocation(this.living, 'uLit'), 0);
    gl.uniform1i(gl.getUniformLocation(this.living, 'uUnlit'), 1);
    gl.uniform1f(gl.getUniformLocation(this.living, 'uSeconds'), seconds);
    this.drawScreen(this.living, scene);
  }

  /** The ship's fire, `seconds` after its first shot. */
  bombard(ship: ShipBox, seconds: number){
    const gl = this.gl;
    const program = this.bombardment;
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

  /** Frees the kept pictures. */
  forget(){
    this.pictures.forEach((picture) => this.gl.deleteTexture(picture));
    this.pictures = [];
    this.gl.deleteFramebuffer(this.framebuffer);
    this.framebuffer = null;
  }

  private drawPlanet(program: WebGLProgram, scene: number, arrival: number, keep: boolean){
    const gl = this.gl;
    gl.useProgram(program);
    gl.uniform1f(gl.getUniformLocation(program, 'uArrival'), arrival);
    gl.uniform1i(gl.getUniformLocation(program, 'uKeep'), keep ? 1 : 0);
    this.drawScreen(program, scene);
  }

  private drawScreen(program: WebGLProgram, scene: number){
    const gl = this.gl;
    const { width, height } = gl.canvas;
    gl.viewport(0, 0, width, height);
    gl.uniform2f(gl.getUniformLocation(program, 'uResolution'), width, height);
    gl.uniform1i(gl.getUniformLocation(program, 'uScene'), scene);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
