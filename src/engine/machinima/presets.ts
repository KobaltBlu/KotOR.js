import type { MachinimaTrack } from "@engine/machinima/MachinimaTrack";
import type { Vec3Tuple } from "@engine/machinima/MachinimaTrack";
import { ALL_ENHANCED } from "@engine/machinima/graphicsOverrides";
import { buildTrack, crane, dolly, dollyZoom, flyThrough, orbit, sequence } from "@engine/machinima/shots";

/**
 * Built-in machinima tracks that show off the renderer. Each is filmed in a
 * fixed module; `Machinima.loadPreset(name, {travel: true})` takes the party
 * there and puts the character on the track's mark.
 *
 * Every preset turns on the full enhanced graphics set for the take and puts
 * the player's settings back afterwards.
 *
 * @file presets.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface MachinimaPreset {
  game: 'kotor' | 'tsl';
  track: MachinimaTrack;
}

const HALF_PI = Math.PI / 2;

/** Aim at the player's head, a touch below the tag's default height. */
const pcHead = (drop = 0.2) => ({ tag: 'pc', offset: [0, 0, -drop] as Vec3Tuple });

function manaanOcean(): MachinimaTrack {
  const P: Vec3Tuple = [2, -11, 59];
  const city: Vec3Tuple = [6, -2, 63];
  return buildTrack({
    name: 'Manaan ocean',
    description: 'A low run across the Manaan sea into Ahto City, a crane up the plaza and a hero orbit. Shows planar water reflections, enhanced water and foam, and screen-space reflections on the walkways.',
    module: 'manm26aa',
    mark: { pos: P, facing: 3.67, cameraFacing: 0 },
    graphics: ALL_ENHANCED,
    shot: sequence(
      flyThrough({ path: [[-150, -170, 52.2], [-95, -112, 52.4], [-52, -66, 53.2], [-30, -42, 57]], look: city, duration: 9, fov: 50 }),
      crane({ from: [-18, -40, 61], rise: 22, travel: [10, 8, 0], look: city, lookEnd: { tag: 'pc' }, duration: 7, fov: 50, fovEnd: 42 }),
      orbit({ center: P, radius: 5.5, radiusEnd: 4, height: 1.2, heightEnd: 2.8, fromDeg: 250, sweepDeg: 160, duration: 9, look: pcHead(), fov: 48, ease: 'inOut' }),
    ),
  });
}

function dantooineGrass(): MachinimaTrack {
  const P: Vec3Tuple = [163.2, 139.3, 2.0];
  return buildTrack({
    name: 'Dantooine grass',
    description: 'A dolly off the Enclave plaza skimming the grass tops, a crane up to the plains and a low orbit against the sky. Shows dense grass, ambient occlusion, contact shadows and tone mapping.',
    module: 'danm14aa',
    mark: { pos: P, facing: HALF_PI },
    graphics: ALL_ENHANCED,
    shot: sequence(
      dolly({ from: [P[0] - 38, P[1] + 1, 2.35], to: [P[0] - 5, P[1] + 0.4, 2.75], look: pcHead(), duration: 7, fov: 40, fovEnd: 50, ease: 'out' }),
      crane({ from: [P[0] - 3.5, P[1] - 1.5, 2.6], rise: 14, travel: [-6, -4, 0], look: pcHead(), lookEnd: [P[0] + 60, P[1] + 10, 6], duration: 7, fov: 50, fovEnd: 60 }),
      orbit({ center: P, radius: 3.2, radiusEnd: 4.5, height: 0.6, heightEnd: 2.2, fromDeg: 160, sweepDeg: -220, duration: 9, look: pcHead(0.15), fov: 45 }),
    ),
  });
}

function endarSpireReflections(): MachinimaTrack {
  const P: Vec3Tuple = [15.4, 20.1, -1.3];
  return buildTrack({
    name: 'Endar Spire reflections',
    description: 'A floor-level dolly past the character, then a flight down the corridor. Shows screen-space reflections and room reflection probes on the polished floors.',
    module: 'end_m01aa',
    mark: { pos: P, facing: Math.PI },
    graphics: ALL_ENHANCED,
    shot: sequence(
      dolly({ from: [11, 17, -0.85], to: [19, 17.3, -0.7], look: pcHead(0.3), duration: 6, fov: 62, fovEnd: 52 }),
      flyThrough({ path: [[22.5, 20.5, -0.7], [27, 20.4, -0.3], [31.5, 20.6, 0.1], [35.5, 20.5, 0.3]], duration: 7, fov: 72 }),
    ),
  });
}

function unknownWorldBeach(): MachinimaTrack {
  const P: Vec3Tuple = [24, 124, 20.12];
  return buildTrack({
    name: 'Unknown World beach',
    description: 'A dolly in off the surf, a crane over the shoulder into the sun and a closing orbit. Shows enhanced water in the shallows, foam, wet-sand reflections, bloom and lens flares.',
    module: 'unk_m41aa',
    mark: { pos: P, facing: HALF_PI },
    graphics: ALL_ENHANCED,
    shot: sequence(
      dolly({ from: [6, 152, 19.95], to: [19, 131, 20.9], look: pcHead(), duration: 7, fov: 50, ease: 'out' }),
      crane({ from: [28.5, 123, 20.7], rise: 2.6, travel: [1.5, 0, 0], look: pcHead(), lookEnd: [-60, 132, 32], duration: 6, fov: 55, fovEnd: 62 }),
      orbit({ center: P, radius: 6.5, radiusEnd: 4.5, height: 1.3, heightEnd: 3.2, fromDeg: 300, sweepDeg: 110, duration: 9, look: pcHead(), fov: 46, ease: 'inOut' }),
    ),
  });
}

function tarisVertigo(): MachinimaTrack {
  const P: Vec3Tuple = [76, 96, 0];
  const head: Vec3Tuple = [76, 96, 1.45];
  return buildTrack({
    name: 'Taris vertigo',
    description: 'A dolly zoom that holds the character still while the Upper City skyline stretches behind them, then a descending orbit over the plaza. Shows screen-space reflections, ambient occlusion and contact shadows.',
    module: 'tar_m02ac',
    mark: { pos: P, facing: Math.PI },
    graphics: ALL_ENHANCED,
    shot: sequence(
      dollyZoom({ subject: head, deg: 180, fromDistance: 2.6, toDistance: 14, frameHeight: 1.6, height: 0.1, duration: 6 }),
      orbit({ center: P, radius: 14, radiusEnd: 9, height: 9, heightEnd: 3, fromDeg: 180, sweepDeg: 200, duration: 12, look: pcHead(0.4), fov: 50, ease: 'inOut' }),
    ),
  });
}

export const MACHINIMA_PRESETS: MachinimaPreset[] = [
  { game: 'kotor', track: manaanOcean() },
  { game: 'kotor', track: unknownWorldBeach() },
  { game: 'kotor', track: dantooineGrass() },
  { game: 'kotor', track: endarSpireReflections() },
  { game: 'kotor', track: tarisVertigo() },
];
