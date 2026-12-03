import type { MachinimaCue, MachinimaTrack, MarkEquipment } from "@engine/machinima/MachinimaTrack";
import type { Vec3Tuple } from "@engine/machinima/MachinimaTrack";
import { ALL_ENHANCED } from "@engine/machinima/graphicsOverrides";
import { buildTrack, dolly } from "@engine/machinima/shots";

/**
 * Built-in machinima tracks that show off the renderer. Each is filmed in a
 * fixed module; `Machinima.loadPreset(name, {travel: true})` takes the party
 * there and puts the character on the track's mark.
 *
 * Every preset turns on the full enhanced graphics set for the take and puts
 * the player's settings back afterwards; play it with
 * `{graphics: ORIGINAL_GRAPHICS}` for the "before" half of a before/after.
 *
 * @file presets.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface MachinimaPreset {
  game: 'kotor' | 'tsl';
  /** Where it is filmed, for the library ("Manaan · Ahto City"). */
  location: string;
  /** The renderer features the shot shows off, for the library. */
  tags: string[];
  track: MachinimaTrack;
}

/**
 * The shots are built for a before/after: slow, composed moves that hold on
 * what the enhanced renderer changes (a floor, a sea, a sky) long enough for a
 * wipe between the original look and the enhanced one. Low cameras put
 * reflective surfaces in the bottom of the frame; characters sit on a third
 * of the frame looking into it.
 */

/** A slow push from `from` toward `to` with the look settling from `look` to `lookEnd`. */
const push = (from: Vec3Tuple, to: Vec3Tuple, look: Vec3Tuple, lookEnd: Vec3Tuple, duration: number, fov: number, fovEnd = fov) =>
  dolly({ from, to, look, lookEnd, duration, fov, fovEnd, ease: 'inOut' });

/** A blue lightsaber in the right hand and nothing in the left. */
const SABER: MarkEquipment = { rightHand: 'g_w_lghtsbr01', leftHand: null };

/**
 * The character ignites the saber early so the blade is lit through the wipe,
 * then flourishes again as the camera closes in. Both passes run the same cues,
 * so the before and after halves stay in step.
 */
const saberCues = (approach: number, end: number): MachinimaCue[] => [
  { t: 1.0, type: 'flourish', tag: 'pc', hold: end - 1.0 },
  { t: approach, type: 'flourish', tag: 'pc', hold: end - approach },
];

function endarSpireQuarters(): MachinimaTrack {
  return buildTrack({
    name: 'Endar Spire quarters',
    description: 'A low slide across the crew quarters toward the character, who ignites a lightsaber and flourishes as the camera closes in. The polished deck carries the blade, the lights and the character.',
    module: 'end_m01aa',
    mark: { pos: [13.8, 22.8, -1.3], facing: 4.55, equip: SABER },
    graphics: ALL_ENHANCED,
    shot: push([20.8, 18.9, -0.8], [18.7, 19.6, -0.9], [12.6, 23.6, -1.3], [12.6, 23.6, -1.3], 8, 46, 44),
    cues: saberCues(5.3, 10),
  });
}

function endarSpireCorridor(): MachinimaTrack {
  return buildTrack({
    name: 'Endar Spire corridor',
    description: 'A push down the corridor a hand above the deck toward the character, who ignites a lightsaber and flourishes as the camera closes in. The floor mirrors the blade, the light strips and the walls.',
    module: 'end_m01aa',
    mark: { pos: [30.5, 20.9, -1.3], facing: 2.05, equip: SABER },
    graphics: ALL_ENHANCED,
    shot: push([21.8, 20.4, -0.9], [25.0, 20.4, -0.9], [40, 20.8, -1.0], [40, 20.7, -1.05], 8, 46, 44),
    cues: saberCues(5.3, 10),
  });
}

function manaanMirror(): MachinimaTrack {
  return buildTrack({
    name: 'Manaan mirror',
    description: 'A slow sideways run a metre above the sea, Ahto City standing over its own reflection. Planar water reflections and the enhanced waves.',
    module: 'manm26aa',
    mark: { pos: [29.74, 12.33, 58.6], facing: 3.67 },
    graphics: ALL_ENHANCED,
    shot: push([-62.5, -68.5, 52.0], [-47.5, -81.5, 52.4], [12, 0, 60], [8, 0, 60], 9, 38),
  });
}

function manaanUnderside(): MachinimaTrack {
  return buildTrack({
    name: 'Manaan underside',
    description: 'A push in under the edge of Ahto City at the waterline, the sky and the city reflected across the sea.',
    module: 'manm26aa',
    mark: { pos: [29.74, 12.33, 58.6], facing: 3.67 },
    graphics: ALL_ENHANCED,
    shot: push([70, -68, 52.1], [60, -54, 52.5], [40, 0, 62], [38, 0, 64], 8, 50),
  });
}

function unknownWorldCove(): MachinimaTrack {
  return buildTrack({
    name: 'Unknown World cove',
    description: 'From out on the water, a push into the cove toward the character, who ignites a lightsaber and flourishes as the camera closes in: palms, cliffs, the character and the blade mirrored in the shallows.',
    module: 'unk_m41aa',
    mark: { pos: [20, 128, 20.1], facing: 0.9, equip: SABER },
    graphics: ALL_ENHANCED,
    shot: push([9, 152, 20.55], [14, 141, 20.75], [24, 118, 22.0], [23, 120, 21.6], 8, 45, 42),
    cues: saberCues(5.2, 10),
  });
}

function unknownWorldSun(): MachinimaTrack {
  return buildTrack({
    name: 'Unknown World sun',
    description: 'Low on the wet sand, a push toward the character standing in the shallows under the cliffs, into the sun. Reflections in the wet sand, bloom and the tone curve on the bright sky.',
    module: 'unk_m41aa',
    mark: { pos: [22, 126, 20.1], facing: 3.0 },
    graphics: ALL_ENHANCED,
    shot: push([33, 118.5, 20.6], [29.5, 119.4, 20.7], [-40, 136, 24], [-40, 136, 23.5], 8, 45, 42),
  });
}

/**
 * Extras for a crowd: each walker is put on a start mark when the take begins
 * and walks to an end mark, so both passes of a before/after show the same
 * crowd. `tag#n` picks one of several walkers sharing a tag.
 */
type Extra = [tag: string, from: Vec3Tuple, to: Vec3Tuple];
const extras = (list: Extra[]): MachinimaCue[] => list.flatMap(([tag, from, to]) => [
  { t: 0, type: 'move', tag, pos: from, facing: Math.atan2(to[1] - from[1], to[0] - from[0]) } as MachinimaCue,
  { t: 0, type: 'walkTo', tag, pos: to } as MachinimaCue,
]);

function tarisUpperCity(): MachinimaTrack {
  return buildTrack({
    name: 'Taris upper city',
    description: 'A dolly at shoulder height up the Upper City promenade, through the citizens, droids and Sith patrols walking toward it, to the character waiting in the street under the Taris skyline.',
    module: 'tar_m02ab',
    mark: { pos: [158.5, 97.4, 0], facing: Math.PI },
    graphics: ALL_ENHANCED,
    shot: push([140, 98.6, 1.5], [152.5, 98.6, 1.35], [165, 97.4, 1.1], [165, 97.4, 1.05], 8, 48, 42),
    cues: [
      ...extras([
        // Walking toward the camera and past it on either side, about one a second.
        ['GortListenerFemale', [142.2, 100.3, 0], [112, 100.3, 0]],
        ['tar02_man#1', [146.1, 96.7, 0], [112, 96.7, 0]],
        ['tar02_child', [150, 100.6, 0], [112, 100.6, 0]],
        ['SithPatrol023#0', [153, 96.5, 0], [112, 96.5, 0]],
        ['SithPatrol023#1', [154.3, 95.3, 0], [112, 95.3, 0]],
        ['TarisMerch021#1', [157.8, 100.6, 0], [112, 100.6, 0]],
        ['GortListenerMale#1', [161.4, 101.2, 0], [112, 101.2, 0]],
        ['tar02_droidprot#0', [160.4, 95.6, 0], [112, 95.6, 0]],
        // Further up the street, still coming.
        ['tar02_man#0', [175, 101.5, 0], [112, 101.5, 0]],
        ['SithPatrol022#0', [180, 94.2, 0], [112, 94.2, 0]],
        ['SithPatrol022#1', [181.3, 93.1, 0], [112, 93.1, 0]],
        // A couple heading the other way.
        ['TarisMerch021#0', [143.5, 94.3, 0], [215, 94.3, 0]],
        ['tar02_droidprot#1', [150.5, 103, 0], [215, 103, 0]],
        // Out of the way behind the camera.
        ['tar02_droidprot#2', [120, 95, 0], [100, 95, 0]],
        ['TarisCitizen021', [121, 99, 0], [100, 99, 0]],
        ['GortListenerMale#0', [122, 97, 0], [100, 97, 0]],
      ]),
    ],
  });
}

function dantooineSunset(): MachinimaTrack {
  return buildTrack({
    name: 'Dantooine sunset',
    description: 'A push through the flowering grass toward the character, who looks out over the plains into the setting sun. Tone mapping, ambient occlusion in the grass and the full grass field.',
    module: 'danm14aa',
    mark: { pos: [163.2, 139.3, 2.0], facing: 4.3 },
    graphics: ALL_ENHANCED,
    shot: push([168.9, 147.1, 2.6], [166.35, 143.65, 2.9], [146.8, 102.9, 5.4], [148, 104, 5.0], 9, 44, 40),
  });
}

/**
 * The Endar Spire's security computer overloads the power conduit in the next
 * room: the conduit blows, arcs run across the floor and the Sith guards fall.
 * The scripts that follow (Carth speaking up) are closed so the shot runs on.
 * The guards stay dead for the rest of the session, so each take needs the
 * module fresh from a save.
 */
function endarSpireOverload(): MachinimaTrack {
  return buildTrack({
    name: 'Endar Spire conduit overload',
    description: 'A slow push into the Sith guard post as the security computer overloads the power conduit: an explosion, arcs of lightning across the polished deck, and the guards cut down.',
    module: 'end_m01ab',
    mark: { pos: [50.02, 119.95, 0], facing: 0 },
    graphics: ALL_ENHANCED,
    options: { skipConversations: true },
    shot: push([86.4, 49.4, 1.85], [84.8, 50.7, 1.6], [79.3, 54.6, 1.0], [79.3, 54.6, 0.9], 9, 60, 54),
    cues: [{ t: 1.5, type: 'script', tag: 'end_comp02', script: 'k_pend_comp09' }],
  });
}

/** Force Storm (spells.2da 25) and Force Lightning (35). */
const FORCE_STORM = 25;
const FORCE_LIGHTNING = 35;

function endarSpireForceStorm(): MachinimaTrack {
  const hero: Vec3Tuple = [85.4, 61.6, 0];
  return buildTrack({
    name: 'Endar Spire Force Storm',
    description: 'Across the Sith guard post, the character calls down Force Storm on the guards, then Force Lightning as they return fire, with the starfield in the windows and the arcs mirrored in the deck.',
    module: 'end_m01ab',
    mark: { pos: hero, facing: Math.atan2(53 - hero[1], 80.6 - hero[0]) - Math.PI / 2 },
    graphics: ALL_ENHANCED,
    options: { skipConversations: true },
    shot: push([78.0, 64.4, 1.6], [78.8, 62.8, 1.5], [83.0, 57.6, 1.05], [82.8, 57.2, 1.0], 9, 56, 50),
    cues: [
      { t: 0.8, type: 'cast', tag: 'pc', spell: FORCE_STORM, target: 'end_sith04' },
      { t: 4.6, type: 'cast', tag: 'pc', spell: FORCE_LIGHTNING, target: 'end_sith01#2' },
    ],
  });
}

/**
 * Puts the companions behind the camera when the take begins: `party1` and
 * `party2` are whoever travels with the character in the loaded save.
 */
const parkParty = (spot: Vec3Tuple): MachinimaCue[] => [1, 2].map((n) => (
  { t: 0, type: 'move', tag: `party${n}`, pos: [spot[0] + n, spot[1] + n, spot[2]], facing: 0 } as MachinimaCue
));

/** Sets creatures down where they stay out of the shot when the take begins. */
const park = (list: [tag: string, pos: Vec3Tuple][]): MachinimaCue[] => list.map(([tag, pos]) => (
  { t: 0, type: 'move', tag, pos, facing: 0 } as MachinimaCue
));

function onderonMerchantQuarter(): MachinimaTrack {
  return buildTrack({
    name: 'Onderon merchant quarter',
    description: 'A push across the polished tiles of the merchant quarter toward the character, who ignites a lightsaber and flourishes as the camera closes in. The tiles carry the sky, the walls and the blade.',
    module: '502ond',
    mark: { pos: [36, -37, 10], facing: -0.76, equip: SABER },
    graphics: ALL_ENHANCED,
    shot: push([49, -24, 10.45], [40.2, -32.6, 10.55], [35.2, -38, 11.1], [35.4, -37.8, 11.05], 8, 48, 42),
    cues: [
      ...parkParty([54, -19, 10]),
      // The citizens who wander the square, set down out of the camera's way.
      ...park([
        ['ictiz_m1#0', [44, -8, 10]], ['ictiz_m1#1', [46, -10, 10]], ['ictiz_f1#0', [58, -37, 10]], ['ictiz_f1#1', [57, -40, 10]],
        ['ictiz_m1#2', [48, -8, 10]], ['ictiz_f1#2', [59, -34, 10]]]),
      ...saberCues(5.3, 10),
    ],
  });
}

function dantooineEnclaveCourtyard(): MachinimaTrack {
  return buildTrack({
    name: 'Dantooine Enclave courtyard',
    description: 'Low through the golden grass of the Enclave courtyard toward the character standing between the bluffs. Tone mapping, ambient occlusion in the grass and the full grass field.',
    module: '605dan',
    mark: { pos: [180, 84, 1.6], facing: Math.atan2(6, 2.4) - Math.PI / 2 + 0.35 },
    graphics: ALL_ENHANCED,
    shot: push([190, 101, 2.95], [182.4, 90, 2.55], [178.5, 80, 3.0], [179.4, 82, 2.8], 8, 48, 40),
    cues: parkParty([195, 111, 1.6]),
  });
}

function peragusMedicalBay(): MachinimaTrack {
  return buildTrack({
    name: 'Peragus medical bay',
    description: 'A slow push into the Peragus medical bay, the kolto tanks glowing around the round floor and the character standing by the empty tank. Tone mapping, bloom on the tank lights and ambient occlusion.',
    module: '101per',
    mark: { pos: [0.6, 21.6, 9], facing: Math.atan2(28 - 21.6, 3.2 - 0.6) - Math.PI / 2 },
    graphics: ALL_ENHANCED,
    shot: push([-3.8, 15.0, 10.2], [-2.5, 17.3, 10.3], [2.0, 27.6, 10.5], [2.2, 27.0, 10.3], 8, 64, 56),
  });
}

function telosCitadelPromenade(): MachinimaTrack {
  return buildTrack({
    name: 'Telos Citadel promenade',
    description: 'Low past the grass planter down the Citadel Station promenade, under the skylights, to the character by the water channel. Tone mapping, ambient occlusion, the grass and the channel\'s reflections.',
    module: '204tel',
    mark: { pos: [-66.5, -14.8, 0], facing: Math.atan2(-13 + 14.8, -75 + 66.5) - Math.PI / 2 },
    graphics: ALL_ENHANCED,
    shot: push([-81, -14.5, 1.0], [-73, -13.2, 1.25], [-50, -9, 4.2], [-58, -10.5, 2.4], 8, 62, 50),
    // The citizens who wander the promenade, set down at the far end.
    cues: park([['commoner#0', [-38, -5, 0]], ['commoner#1', [-36, -16, 0]], ['commoner#2', [-42, -3, 0]], ['commoner#3', [-34, -11, 0]],
      ['telf01s#0', [-40, -15, 0]], ['telf01s#1', [-39, -7, 0]]]),
  });
}

/**
 * Shots filmed by the game's own camera with the HUD up, so they look like
 * playing: the chase camera behind the character, or a cutscene's cameras.
 * Combat and a cutscene run differently each take, so these are filmed once,
 * with the enhanced graphics, rather than as a before/after pair.
 */
const gameShot = (track: Omit<MachinimaTrack, 'version' | 'cameraKeys' | 'camera' | 'interp'>): MachinimaTrack => ({
  version: 1,
  camera: 'game',
  cameraKeys: [],
  graphics: { ...ALL_ENHANCED },
  ...track,
  options: { hideHud: false, ...(track.options ?? {}) },
});

/**
 * The Endar Spire's second Sith patrol, played as the game stages it: from a
 * save in the corridor before the door (the character and Trask, two Sith
 * behind it), the character opens the door and the party fights on its own.
 * Load that save before each take; there is no mark, so the fight starts
 * where the save left it.
 */
function endarSpireFirefight(): MachinimaTrack {
  return gameShot({
    name: 'Endar Spire firefight',
    description: 'Played from the chase camera with the HUD up: the character opens a door on two Sith troopers and fights them with Trask, as the game plays it.',
    module: 'end_m01aa',
    duration: 16,
    options: { skipConversations: true },
    cues: [{ t: 0.3, type: 'use', tag: 'pc', target: 'end_door05' }],
  });
}

function tarisUpperCityRun(): MachinimaTrack {
  return gameShot({
    name: 'Taris upper city run',
    description: 'Played from the chase camera with the HUD up: the party runs up the Upper City promenade past the citizens and Sith patrols, under the Taris skyline.',
    module: 'tar_m02ab',
    // Down the south side of the street, well clear of the drunks' trigger (y 98-105)
    // even when the character sidesteps a passer-by,
    // and stopping short of the next trigger across the street at x 175.
    mark: { pos: [128, 91, 0], facing: -Math.PI / 2 },
    duration: 9,
    cues: [{ t: 0.3, type: 'walkTo', tag: 'pc', pos: [170, 91, 0], run: true }],
  });
}

/**
 * The cutscene after the Taris Upper City: Malak orders Admiral Karath to
 * destroy the planet. The module opens on it; the take aborts that opening
 * when the module loads and starts the conversation again on "go".
 */
function leviathanBridge(): MachinimaTrack {
  return gameShot({
    name: 'Leviathan bridge cutscene',
    description: "The cutscene on the Leviathan's bridge, with its own cameras and subtitles: Malak orders the destruction of Taris.",
    module: 'stunt_03a',
    duration: 32,
    cues: [{ t: 0, type: 'conversation', tag: 'DarthMalak', dialog: 'm40ab_c01' }],
  });
}

export const MACHINIMA_PRESETS: MachinimaPreset[] = [
  { game: 'kotor', location: 'Endar Spire · Command Module', tags: ['SSR', 'Lightsaber', 'Reflection probes', 'AO'], track: endarSpireQuarters() },
  { game: 'kotor', location: 'Endar Spire · Command Module', tags: ['SSR', 'Lightsaber', 'Reflection probes'], track: endarSpireCorridor() },
  { game: 'kotor', location: 'Endar Spire · Starboard Section', tags: ['Particles', 'Explosions', 'SSR'], track: endarSpireOverload() },
  { game: 'kotor', location: 'Endar Spire · Starboard Section', tags: ['Particles', 'Force powers', 'SSR'], track: endarSpireForceStorm() },
  { game: 'kotor', location: 'Manaan · Ahto West', tags: ['Water reflections', 'Enhanced water'], track: manaanMirror() },
  { game: 'kotor', location: 'Manaan · Ahto West', tags: ['Water reflections', 'Enhanced water'], track: manaanUnderside() },
  { game: 'kotor', location: 'Unknown World · Cove', tags: ['Water reflections', 'Lightsaber', 'Enhanced water'], track: unknownWorldCove() },
  { game: 'kotor', location: 'Unknown World · Beach', tags: ['Shallows', 'Tone mapping', 'Bloom'], track: unknownWorldSun() },
  { game: 'kotor', location: 'Taris · Upper City North', tags: ['Tone mapping', 'Bloom', 'AO', 'Crowd'], track: tarisUpperCity() },
  { game: 'kotor', location: 'Dantooine · Courtyard', tags: ['Tone mapping', 'AO', 'Grass'], track: dantooineSunset() },
  { game: 'kotor', location: 'Endar Spire · Command Module', tags: ['Gameplay', 'Combat', 'HUD'], track: endarSpireFirefight() },
  { game: 'kotor', location: 'Taris · Upper City North', tags: ['Gameplay', 'HUD', 'Crowd'], track: tarisUpperCityRun() },
  { game: 'kotor', location: 'Leviathan · Bridge', tags: ['Cutscene'], track: leviathanBridge() },
  { game: 'tsl', location: 'Onderon · Merchant Quarter', tags: ['SSR', 'Lightsaber', 'Tone mapping'], track: onderonMerchantQuarter() },
  { game: 'tsl', location: 'Dantooine · Enclave Courtyard', tags: ['Tone mapping', 'AO', 'Grass'], track: dantooineEnclaveCourtyard() },
  { game: 'tsl', location: 'Peragus · Administration Level', tags: ['Tone mapping', 'Bloom', 'AO'], track: peragusMedicalBay() },
  { game: 'tsl', location: 'Citadel Station · Residential 082 West', tags: ['Tone mapping', 'AO', 'Grass', 'Water reflections'], track: telosCitadelPromenade() },
];
