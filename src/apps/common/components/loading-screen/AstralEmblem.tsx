import React, { useEffect, useState } from "react";
import "@/apps/common/components/loading-screen/AstralEmblem.scss";

interface Ring {
  azimuth: number;
  tilt: number;
  opacity: number;
  period: number;
  phase: number;
  reverse: boolean;
  /** Where the ring's marker sits, in degrees; null for no marker. */
  marker: number | null;
}

const RINGS: Ring[] = [
  { azimuth: 12, tilt: 67, opacity: 0.9, period: 10, phase: -1, reverse: false, marker: 0 },
  { azimuth: 109, tilt: 61, opacity: 0.76, period: 13, phase: -6, reverse: true, marker: 116 },
  { azimuth: 218, tilt: 76, opacity: 0.64, period: 16, phase: -11, reverse: false, marker: 224 },
  { azimuth: 0, tilt: 9, opacity: 0.48, period: 19, phase: -15, reverse: true, marker: null },
];

// [x %, y %, size, delay s]
const STARS: [number, number, number, number][] = [
  [18, 25, 2, -1.6], [32, 15, 1, 0], [53, 9, 2, -2], [73, 19, 2, -0.7], [88, 40, 1, -1],
  [10, 54, 1, -0.4], [22, 71, 2, -2.1], [41, 83, 1, -1.2], [61, 91, 2, -0.8], [78, 76, 2, -1.8],
  [86, 59, 2, -2.5], [37, 33, 1, -1.3], [63, 28, 1, -0.2], [30, 58, 2, -2], [67, 66, 1, -1.5],
];

// The TSL world's rock plates: [dx, dy, drift delay s]
const PLATES: [number, number, number][] = [
  [-0.35, -0.42, -1.1], [0.36, -0.45, -2.3], [-0.55, 0.1, -3.4], [0.06, -0.12, -0.7],
  [0.48, 0.23, -2.8], [-0.25, 0.48, -1.7], [0.27, 0.55, -4],
];

// Loose fragments around the TSL world: [x %, y %, w, h, rotation deg, move x, move y, period s, delay s]
const DEBRIS: [number, number, number, number, number, number, number, number, number][] = [
  [-15, 18, 8, 6, 28, -4, -3, 7, -2],
  [18, -14, 5, 4, -16, -2, -4, 5.8, -3],
  [94, 5, 9, 5, 48, 4, -3, 6.6, -1],
  [111, 54, 7, 9, 18, 5, 1, 7, -4],
  [84, 108, 6, 8, -42, 3, 5, 7.6, -0.8],
  [9, 106, 9, 6, 11, -3, 4, 8, -3.4],
  [-17, 78, 4, 5, 73, -5, 3, 6.1, -2.7],
];

type Vars = React.CSSProperties & Record<`--${string}`, string | number>;

const ringStyle = (ring: Ring, index: number): Vars => ({
  '--az': `${ring.azimuth}deg`,
  '--tilt': `${ring.tilt}deg`,
  '--ring-opacity': ring.opacity,
  '--period': `${ring.period}s`,
  '--phase': `${ring.phase}s`,
  '--fault-phase': `${index * 0.025}s`,
  '--marker': `${ring.marker ?? 0}deg`,
});

/** One half of the ring set; the back half sits behind the core and the front half in front of it. */
const Gimbal = ({ side }: { side: 'back' | 'front' }) => (
  <div className={`astral-gimbal astral-gimbal--${side}`}>
    {RINGS.map((ring, i) => (
      <div key={i} className="astral-meridian" style={ringStyle(ring, i)}>
        <div className={`astral-rotor${ring.reverse ? ' astral-rotor--reverse' : ''}`}>
          <div className="astral-orbit-line" />
          <div className="astral-orbit-ticks" />
          <div className="astral-orbit-packets" />
          {ring.marker !== null && <div className="astral-orbit-marker" />}
        </div>
      </div>
    ))}
  </div>
);

// The TSL world's images. The crack masks are fetched in CORS mode, so they're loaded that way too.
const PLANET_IMAGES: [string, boolean][] = [
  ['loader/tsl/energy.webp', false],
  ['loader/tsl/energy.webp', true],
  ...[1, 2, 3, 4, 5, 6, 7].flatMap((i): [string, boolean][] => [
    [`loader/tsl/plate-${i}.webp`, false],
    [`loader/tsl/plate-${i}-fissure.png`, true],
  ]),
];

let planetImages: Promise<void> | undefined;
let planetImagesReady = false;

/** Loads the world's images once; the page's pre-loader usually has them cached already. */
const loadPlanetImages = (): Promise<void> => {
  planetImages ??= Promise.all(PLANET_IMAGES.map(([src, cors]) => {
    const img = new Image();
    if (cors) img.crossOrigin = 'anonymous';
    img.src = src;
    // A missing image shouldn't keep the world hidden.
    return img.decode().catch((): void => undefined);
  })).then(() => { planetImagesReady = true; });
  return planetImages;
};

/** Hides the world until all of its pieces can be drawn, so they appear together. */
const usePlanetImages = (): boolean => {
  const [ready, setReady] = useState(planetImagesReady);
  useEffect(() => {
    if (ready) return;
    let live = true;
    loadPlanetImages().then(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, []);
  return ready;
};

const Planet = () => (
  <div className="astral-planet">
    <div className="astral-planet-aura" />
    <div className="astral-planet-energy" />
    {PLATES.map(([dx, dy, drift], i) => (
      <div
        key={i}
        className={`astral-planet-plate astral-planet-plate--${i + 1}`}
        style={{ '--dx': dx, '--dy': dy, '--drift': `${drift}s` } as Vars}
      />
    ))}
    {DEBRIS.map(([x, y, w, h, r, mx, my, period, delay], i) => (
      <i
        key={i}
        className="astral-planet-debris"
        style={{
          '--x': `${x}%`, '--y': `${y}%`, '--w': w, '--h': h, '--r': `${r}deg`,
          '--mx': mx, '--my': my, '--speed': `${period}s`, '--delay': `${delay}s`,
        } as Vars}
      />
    ))}
  </div>
);

export interface IAstralEmblemProps {
  tsl?: boolean;
  /** 0 to 1, or null while the amount of work left isn't known. */
  progress: number | null;
}

/**
 * The loader's emblem: a glass globe of orbits around a galaxy (K1) or a broken world (TSL).
 * The globe's rim doubles as the progress ring.
 */
const PlanetReveal = () => {
  const ready = usePlanetImages();
  return (
    <div className={`astral-planet-reveal${ready ? ' astral-planet-reveal--ready' : ''}`}>
      <Planet />
    </div>
  );
};

export const AstralEmblem = ({ tsl = false, progress }: IAstralEmblemProps) => {
  const known = progress !== null;
  const percent = known ? Math.round(Math.min(Math.max(progress, 0), 1) * 100) : 0;
  return (
    <div
      className={`astral${known ? '' : ' astral--indeterminate'}`}
      data-game={tsl ? 'tsl' : 'kotor'}
      role="progressbar"
      aria-label="Loading"
      aria-valuemin={known ? 0 : undefined}
      aria-valuemax={known ? 100 : undefined}
      aria-valuenow={known ? percent : undefined}
      style={{ '--p': known ? percent : 16 } as Vars}
    >
      <div className="astral-sphere" />
      <div className="astral-starfield">
        {STARS.map(([x, y, s, d], i) => (
          <i key={i} className="astral-star" style={{ '--x': `${x}%`, '--y': `${y}%`, '--s': s, '--d': `${d}s` } as Vars} />
        ))}
      </div>
      <Gimbal side="back" />
      <div className="astral-galaxy">
        <div className="astral-galaxy-halo" />
        <div className="astral-galaxy-disk" />
        <div className="astral-galaxy-band" />
        {tsl ? <PlanetReveal /> : <div className="astral-galaxy-core" />}
      </div>
      <Gimbal side="front" />
      <div className="astral-progress">
        <svg className="astral-progress-track" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="49.4" pathLength={100} />
        </svg>
        <div className="astral-progress-sweep">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle className="astral-progress-glow" cx="50" cy="50" r="49.4" pathLength={100} />
            <circle className="astral-progress-arc" cx="50" cy="50" r="49.4" pathLength={100} />
          </svg>
          {/* Keyed by the value so each step replays the flare. */}
          <div className="astral-progress-head" key={known ? percent : 'spin'} />
        </div>
      </div>
      {tsl && (
        <>
          <div className="astral-noise" />
          <i className="astral-tear astral-tear--one" />
          <i className="astral-tear astral-tear--two" />
        </>
      )}
    </div>
  );
};
