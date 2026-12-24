import React, { useEffect, useRef, useState } from "react";
import { StillBackdrop } from "@apps/launcher/components/StillBackdrop";
import { FLIGHT_SHIP_HEIGHT } from "@apps/launcher/scene/flightShader";
import { PlanetRenderer, ShipBox } from "@apps/launcher/scene/PlanetRenderer";
import { nearerGrowth, placePlanet } from "@apps/launcher/scene/planetShader";

export type PlanetSceneName = 'taris' | 'malachor';

const SCENE_INDEX: Record<PlanetSceneName, number> = { taris: 0, malachor: 1 };
const ARRIVAL_MS = 1300;
/** What moves after the arrival is slow, so it needs few frames. */
const LIVING_FRAME_MS = 1000 / 30;
/** The ship opens fire this long after the arrival. */
const FIRST_SHOT_SECONDS = 0.8;
/** The orbiting ship's distance from the viewer, against the planet's. */
const ORBIT_DEPTH = 0.55;
/** A moment of the attack to show people who want no movement. */
const STILL_ATTACK_SECONDS = 21.2;
/** The arrival waits for its ship, so that it is there from the start, but not longer than this. */
const PICTURE_WAIT_MS = 2000;
/** A scene that takes longer than this to build has its still shown meanwhile. */
const STILL_AFTER_MS = 1800;
/** How long the still takes to fade: cover-out in launcher.scss. */
const STILL_FADE_MS = 700;

const PICTURES: Record<PlanetSceneName, string[]> = {
  taris: ['./images/sith-capital-ship.webp'],
  malachor: ['./images/ebon-hawk.webp', './images/ebon-hawk-exhaust.webp'],
};
const pictures = new Map<string, Promise<HTMLImageElement | undefined>>();

/** A scene's pictures, ready to draw. One that fails to load is undefined, and is tried again next time. */
function loadPictures(scene: PlanetSceneName){
  return Promise.all(PICTURES[scene].map((url) => {
    let picture = pictures.get(url);
    if(!picture){
      const image = new Image();
      image.src = url;
      picture = image.decode().then(() => image, (): undefined => { pictures.delete(url); });
      pictures.set(url, picture);
    }
    return picture;
  }));
}

/** One pixel of the 1280x720 design the page is laid out from: --u in launcher.scss. */
function layoutUnit(width: number, height: number): number {
  return 0.35 + 0.65 * Math.min(width / 1280, height / 720);
}

/** Where the Ebon Hawk flies, in the units of width and height, `seconds` after the arrival. */
function placeFlight(width: number, height: number, density: number, seconds: number): { box: ShipBox; turn: number } {
  const planet = placePlanet(width, height);
  const upright = width < height;
  const unit = layoutUnit(width / density, height / density) * density;
  const size = upright ? width * 0.62 : planet.radius;
  const tall = size * FLIGHT_SHIP_HEIGHT;
  // Clear of the menu on the left and the trailer above. Upright screens have room only below the planet.
  const left = upright ? width * 0.24 : Math.max(330 * unit, planet.x - planet.radius * 0.85 - size / 2);
  const top = upright ? height * 0.60 : Math.min(Math.max(height * 0.46, 478 * unit), height * 0.96 - tall);

  // It holds its place and drifts no more than the rubble does; the shaders show its speed. The engines make it tremble.
  const tremble = size * 0.0007 * (Math.sin(seconds * 23) + Math.sin(seconds * 37));
  return {
    box: {
      left: left + size * 0.008 * Math.sin(seconds * 0.31),
      top: top + size * 0.012 * Math.sin(seconds * 0.47) + tremble,
      width: size,
      height: tall,
    },
    turn: 0.012 * Math.sin(seconds * 0.38),
  };
}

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
 * only its glow and what floats around it move, slowly. Taris arrives with a
 * ship in orbit, which then opens fire. The Ebon Hawk flies to
 * Malachor, held in place while the dust rushes past it.
 *
 * The first visit has to build the shaders, which can take seconds. A still then
 * stands in, and the scene fades in already arrived: the planet is there by then.
 * Without WebGL the still stays.
 *
 * Keep it mounted for apps without a scene: it hides, and is ready when needed.
 */
export const PlanetScene = function({ scene }: { scene?: PlanetSceneName }){
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shipRef = useRef<HTMLImageElement>(null);
  const [stage, setStage] = useState<'' | 'arriving' | 'arrived'>('');
  const [cover, setCover] = useState<'' | 'shown' | 'leaving'>('');

  useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas?.getContext('webgl2', { alpha: true, antialias: false, depth: false });
    if(!scene || !canvas) return;
    if(!gl){
      setCover('shown');
      return () => setCover('');
    }

    const index = SCENE_INDEX[scene];
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let renderer = getRenderer(gl);
    renderer.prepare(index);
    let frame = 0;
    let arrived = false;
    let seconds = 0;
    let ship: ShipBox | undefined;
    let picturesReady = false;
    let left = false;
    let covered = false;
    let uncovering: ReturnType<typeof setTimeout> | undefined;

    // The other scene's pictures follow, so switching to it does not wait for them.
    const wait = setTimeout(() => { picturesReady = true; }, PICTURE_WAIT_MS);
    loadPictures(scene).then(() => {
      picturesReady = true;
      if(left) return;
      for(const other of Object.keys(PICTURES) as PlanetSceneName[]) loadPictures(other);
    });
    const takePictures = async () => {
      if(scene !== 'malachor') return;
      const [hawk, exhaust] = await loadPictures(scene);
      if(left || !hawk || !exhaust || gl.isContextLost()) return;
      renderer.setFlightPictures(hawk, exhaust);
      if(arrived) drawLiving();
    };
    takePictures();

    const resize = (density: number) => {
      const width = Math.max(1, Math.round(canvas.clientWidth * density));
      const height = Math.max(1, Math.round(canvas.clientHeight * density));
      if(canvas.width !== width || canvas.height !== height){
        canvas.width = width;
        canvas.height = height;
      }
    };

    const drawFlight = (sinceArrival: number, burning: number) => {
      if(scene !== 'malachor') return;
      const { box, turn } = placeFlight(canvas.width, canvas.height, canvas.width / canvas.clientWidth, sinceArrival);
      renderer.fly(index, box, turn, burning);
    };

    // In orbit already: on the way in the ship spreads from the planet's centre, but faster than the planet, being nearer.
    const holdOrbit = (arrival: number) => {
      const image = shipRef.current;
      if(!image) return;
      const planet = placePlanet(canvas.clientWidth, canvas.clientHeight);
      image.style.transformOrigin = arrival < 1 ? `${planet.x - image.offsetLeft}px ${planet.y - image.offsetTop}px` : '';
      image.style.transform = arrival < 1 ? `scale(${nearerGrowth(arrival, ORBIT_DEPTH)})` : '';
    };

    const drawLiving = () => {
      renderer.live(index, seconds);
      drawFlight(seconds, seconds + ARRIVAL_MS / 1000);
      if(ship) renderer.bombard(index, ship, still ? STILL_ATTACK_SECONDS : seconds - FIRST_SHOT_SECONDS);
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

    let asked: number | undefined;
    let start: number | undefined;
    const arrive = (now: number) => {
      asked ??= now;
      const ready = renderer.isReady(index);
      const broken = ready && !renderer.canDraw(index);
      if(!covered && (broken || ((!ready || !picturesReady) && now - asked > STILL_AFTER_MS))){
        covered = true;
        setCover('shown');
      }
      if(broken) return;
      if(!ready || !picturesReady){
        frame = requestAnimationFrame(arrive);
        return;
      }
      if(start === undefined){
        start = now;
        setStage('arriving');
      }
      const t = still || covered ? 1 : Math.min(1, (now - start) / ARRIVAL_MS);
      if(t < 1){
        resize(1);
        const arrival = 1 - Math.pow(1 - t, 3);
        renderer.arrive(index, arrival);
        holdOrbit(arrival);
        drawFlight(0, (now - start) / 1000);
        frame = requestAnimationFrame(arrive);
        return;
      }
      arrived = true;
      holdOrbit(1);
      setStage('arrived');
      settle();
      if(covered){
        covered = false;
        setCover('leaving');
        uncovering = setTimeout(() => setCover(''), STILL_FADE_MS);
      }
      // Built now, so switching to the other scene does not wait for it.
      Object.values(SCENE_INDEX).forEach((other) => renderer.prepare(other));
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
      renderer.prepare(index);
      takePictures();
      cancelAnimationFrame(frame);
      arrived = false;
      asked = undefined;
      start = undefined;
      frame = requestAnimationFrame(arrive);
    };
    const resizeObserver = new ResizeObserver(redraw);
    resizeObserver.observe(canvas);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(wait);
      clearTimeout(uncovering);
      left = true;
      setStage('');
      setCover('');
      renderer.forget();
      resizeObserver.disconnect();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [scene]);

  return <>
    <canvas ref={canvasRef} className={`planet-scene ${scene ?? ''}`} hidden={!scene} aria-hidden="true"></canvas>
    {scene === 'taris' && <img ref={shipRef} className={`orbiting-ship ${stage}`} src={PICTURES.taris[0]} width={1400} height={497} alt="" />}
    {cover && <StillBackdrop page={scene} cover={cover} />}
  </>;
};
