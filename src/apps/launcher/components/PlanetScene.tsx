import React, { useEffect, useRef } from "react";
import { PLANET_FRAGMENT_SHADER, PLANET_VERTEX_SHADER } from "@apps/launcher/scene/planetShader";

export type PlanetSceneName = 'taris' | 'malachor';

const SCENE_INDEX: Record<PlanetSceneName, number> = { taris: 0, malachor: 1 };
const ARRIVAL_MS = 1300;

function createProgram(gl: WebGL2RenderingContext): WebGLProgram | undefined {
  const program = gl.createProgram();
  if(!program) return undefined;
  for(const [type, source] of [[gl.VERTEX_SHADER, PLANET_VERTEX_SHADER], [gl.FRAGMENT_SHADER, PLANET_FRAGMENT_SHADER]] as const){
    const shader = gl.createShader(type);
    if(!shader) return undefined;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program, gl.LINK_STATUS)){
    if(!gl.isContextLost()) console.error('PlanetScene', gl.getProgramInfoLog(program));
    return undefined;
  }
  return program;
}

/** Compiling takes a moment, so a canvas keeps its program between scenes. */
const programs = new WeakMap<WebGL2RenderingContext, WebGLProgram>();

function getProgram(gl: WebGL2RenderingContext): WebGLProgram | undefined {
  const existing = programs.get(gl);
  if(existing) return existing;
  const program = createProgram(gl);
  if(program) programs.set(gl, program);
  return program;
}

/**
 * A game's backdrop: the stars streak past, the planet arrives, and the picture
 * then holds still, so nothing is drawn while the launcher sits open. Without
 * WebGL the canvas stays empty and the gradient behind it shows.
 */
export const PlanetScene = function({ scene }: { scene: PlanetSceneName }){
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas?.getContext('webgl2', { alpha: true, antialias: false, depth: false });
    if(!canvas || !gl) return;

    let program = getProgram(gl);
    let frame = 0;
    let arrived = false;

    const draw = (arrival: number) => {
      if(!program || gl.isContextLost()) return;
      // The moving frames are drawn at normal density, the still at full.
      const density = arrival < 1 ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(canvas.clientWidth * density));
      const height = Math.max(1, Math.round(canvas.clientHeight * density));
      if(canvas.width !== width || canvas.height !== height){
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.useProgram(program);
      gl.uniform2f(gl.getUniformLocation(program, 'uResolution'), width, height);
      gl.uniform1f(gl.getUniformLocation(program, 'uArrival'), arrival);
      gl.uniform1i(gl.getUniformLocation(program, 'uScene'), SCENE_INDEX[scene]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    let start: number | undefined;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tick = (now: number) => {
      start ??= now;
      const t = still ? 1 : Math.min(1, (now - start) / ARRIVAL_MS);
      arrived = t >= 1;
      draw(1 - Math.pow(1 - t, 3));
      if(!arrived) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    const redraw = () => { if(arrived) draw(1); };
    const onLost = (e: Event) => e.preventDefault();
    const onRestored = () => { programs.delete(gl); program = getProgram(gl); redraw(); };
    const resizeObserver = new ResizeObserver(redraw);
    resizeObserver.observe(canvas);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [scene]);

  return <canvas ref={canvasRef} className={`planet-scene ${scene}`} aria-hidden="true"></canvas>;
};
