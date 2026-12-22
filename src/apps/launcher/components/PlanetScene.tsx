import React, { useEffect, useRef, useState } from "react";
import { PlanetRenderer, ShipBox } from "@apps/launcher/scene/PlanetRenderer";

export type PlanetSceneName = 'taris' | 'malachor';

const SCENE_INDEX: Record<PlanetSceneName, number> = { taris: 0, malachor: 1 };
const ARRIVAL_MS = 1300;
/** What moves after the arrival is slow, so it needs few frames. */
const LIVING_FRAME_MS = 1000 / 30;
/** The ship is in place this long after the planet, and then opens fire. */
const FIRST_SHOT_SECONDS = 0.8;
/** A moment of the attack to show people who want no movement. */
const STILL_ATTACK_SECONDS = 21.2;

/** Building the shaders takes a moment, so a canvas keeps its renderer between scenes. */
const renderers = new WeakMap<WebGL2RenderingContext, PlanetRenderer>();

function getRenderer(gl: WebGL2RenderingContext): PlanetRenderer {
  let renderer = renderers.get(gl);
  if(!renderer){
    renderer = new PlanetRenderer(gl);
    renderers.set(gl, renderer);
  }
  return renderer;
}

/**
 * A game's backdrop: the stars streak past, the planet arrives, and from then on
 * only its glow and what floats around it move, slowly. Over Taris a ship then
 * opens fire. Without WebGL the canvas
 * stays empty and the gradient behind it shows.
 *
 * Keep it mounted for apps without a scene: it hides, and is ready when needed.
 */
export const PlanetScene = function({ scene }: { scene?: PlanetSceneName }){
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shipRef = useRef<HTMLImageElement>(null);
  const [arriving, setArriving] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas?.getContext('webgl2', { alpha: true, antialias: false, depth: false });
    if(!scene || !canvas || !gl) return;

    const index = SCENE_INDEX[scene];
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let renderer = getRenderer(gl);
    let frame = 0;
    let arrived = false;
    let seconds = 0;
    let ship: ShipBox | undefined;

    const resize = (density: number) => {
      const width = Math.max(1, Math.round(canvas.clientWidth * density));
      const height = Math.max(1, Math.round(canvas.clientHeight * density));
      if(canvas.width !== width || canvas.height !== height){
        canvas.width = width;
        canvas.height = height;
      }
    };

    const drawLiving = () => {
      renderer.live(index, seconds);
      if(ship) renderer.bombard(ship, still ? STILL_ATTACK_SECONDS : seconds - FIRST_SHOT_SECONDS);
    };

    // The guns are found from where the layout puts the ship, not where it has floated to.
    const findShip = () => {
      const image = shipRef.current;
      const density = canvas.width / canvas.clientWidth;
      ship = image ? {
        left: image.offsetLeft * density,
        top: image.offsetTop * density,
        width: image.offsetWidth * density,
        height: image.offsetHeight * density,
      } : undefined;
    };

    // The moving frames of the arrival are drawn at normal density, the rest at full.
    const settle = () => {
      if(gl.isContextLost()) return;
      resize(Math.min(window.devicePixelRatio || 1, 2));
      findShip();
      renderer.keep(index);
      drawLiving();
    };

    let start: number | undefined;
    const arrive = (now: number) => {
      if(!renderer.isReady()){
        frame = requestAnimationFrame(arrive);
        return;
      }
      if(start === undefined){
        start = now;
        setArriving(true);
      }
      const t = still ? 1 : Math.min(1, (now - start) / ARRIVAL_MS);
      if(t < 1){
        resize(1);
        renderer.arrive(index, 1 - Math.pow(1 - t, 3));
        frame = requestAnimationFrame(arrive);
        return;
      }
      arrived = true;
      settle();
      if(!still) frame = requestAnimationFrame(live);
    };

    let last: number | undefined;
    const live = (now: number) => {
      frame = requestAnimationFrame(live);
      last ??= now;
      if(now - last < LIVING_FRAME_MS - 2) return;
      // A hidden tab stops drawing; carry on from where it was.
      seconds += Math.min(now - last, 100) / 1000;
      last = now;
      if(!gl.isContextLost()) drawLiving();
    };
    frame = requestAnimationFrame(arrive);

    const redraw = () => { if(arrived) settle(); };
    const onLost = (e: Event) => e.preventDefault();
    const onRestored = () => {
      renderers.delete(gl);
      renderer = getRenderer(gl);
      cancelAnimationFrame(frame);
      arrived = false;
      start = undefined;
      frame = requestAnimationFrame(arrive);
    };
    const resizeObserver = new ResizeObserver(redraw);
    resizeObserver.observe(canvas);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    return () => {
      cancelAnimationFrame(frame);
      setArriving(false);
      renderer.forget();
      resizeObserver.disconnect();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [scene]);

  return <>
    <canvas ref={canvasRef} className={`planet-scene ${scene ?? ''}`} hidden={!scene} aria-hidden="true"></canvas>
    {scene === 'taris' && <img ref={shipRef} className={`orbiting-ship ${arriving ? 'arriving' : ''}`} src="./images/sith-capital-ship.webp" width={1400} height={497} alt="" />}
  </>;
};
