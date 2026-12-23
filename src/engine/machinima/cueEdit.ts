import type { MachinimaCue, MachinimaCueType, Vec3Tuple } from "@engine/machinima/MachinimaTrack";
import { filterName } from "@engine/machinima/filters";
import { focusName } from "@engine/machinima/focus";
import { effectName } from "@engine/machinima/gameEffects";

/**
 * What the studio needs to add and edit cues: a name and a line of help for
 * each type, a new cue of each type that is valid as it stands, and the
 * animations a cue can play.
 *
 * @file cueEdit.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface CueInfo {
  label: string;
  hint: string;
  /** The cue acts on an object found by tag. */
  tagged: boolean;
}

export const CUE_INFO: Record<MachinimaCueType, CueInfo> = {
  walkTo: { label: 'Walk to', hint: 'A creature walks or runs to a point, finding its own way', tagged: true },
  move: { label: 'Move', hint: 'Put an object on a point at once, optionally turned', tagged: true },
  anim: { label: 'Animation', hint: 'Play an animation (a gesture, a pose, a loop)', tagged: true },
  flourish: { label: 'Flourish', hint: 'Draw weapons with their flourish (a lightsaber ignites)', tagged: true },
  face: { label: 'Face', hint: 'Turn an object to an angle, a point or another object', tagged: true },
  timeScale: { label: 'Speed', hint: 'Slow the world down or speed it up', tagged: false },
  fade: { label: 'Fade', hint: 'Fade the picture out to a colour, or back in', tagged: false },
  letterbox: { label: 'Bars', hint: 'Black bars to a wider shape, or remove them', tagged: false },
  filter: { label: 'Filter', hint: 'Ease the picture to another filter, or back to the track\u2019s own', tagged: false },
  focus: { label: 'Focus', hint: 'Pull the camera\u2019s focus to another object or distance, or back to the track\u2019s own', tagged: false },
  lookAtTag: { label: 'Look at', hint: 'Aim the camera at an object whatever the keys say, or hand aim back to the keys', tagged: true },
  script: { label: 'Script', hint: 'Run one of the game\u2019s scripts with an object as its caller', tagged: true },
  cast: { label: 'Cast', hint: 'A creature uses a Force power on an object or a point', tagged: true },
  attack: { label: 'Attack', hint: 'A creature attacks another', tagged: true },
  use: { label: 'Use', hint: 'A creature opens a door or uses a placeable', tagged: true },
  conversation: { label: 'Conversation', hint: 'Start a conversation or cutscene', tagged: true },
};

/** Where the controlled character stands and which way it faces (its rotation.z), for a new cue. */
export interface CueContext { pos?: Vec3Tuple; facing?: number }

const round = (n: number, places = 3) => Math.round(n * 10 ** places) / 10 ** places;

/** A new cue of a type at `t`, complete enough to run and to pass validation. */
export function defaultCue(type: MachinimaCueType, t: number, context: CueContext = {}): MachinimaCue {
  const time = round(Math.max(0, t), 3);
  const pos: Vec3Tuple = context.pos ? [round(context.pos[0]), round(context.pos[1]), round(context.pos[2])] : [0, 0, 0];
  const facing = context.facing !== undefined ? round(context.facing, 5) : undefined;
  switch (type) {
    case 'walkTo': return { t: time, type, tag: 'pc', pos };
    case 'move': return facing === undefined ? { t: time, type, tag: 'pc', pos } : { t: time, type, tag: 'pc', pos, facing };
    case 'anim': return { t: time, type, tag: 'pc', anim: 106 };
    case 'flourish': return { t: time, type, tag: 'pc' };
    case 'face': return { t: time, type, tag: 'pc', facing: facing ?? 0 };
    case 'timeScale': return { t: time, type, value: 0.5, ramp: 0.5 };
    case 'fade': return { t: time, type, dir: 'out', duration: 1 };
    case 'letterbox': return { t: time, type, aspect: 2.39, duration: 0.75 };
    case 'filter': return { t: time, type, filter: { preset: 'blackAndWhite' }, duration: 1 };
    case 'focus': return { t: time, type, focus: { tag: 'pc' }, duration: 1 };
    case 'lookAtTag': return { t: time, type, tag: 'pc', blend: 0.75 };
    case 'script': return { t: time, type, tag: 'pc', script: '' };
    case 'cast': return { t: time, type, tag: 'pc', spell: 0, target: 'pc' };
    case 'attack': return { t: time, type, tag: 'pc', target: '' };
    case 'use': return { t: time, type, tag: 'pc', target: '' };
    case 'conversation': return { t: time, type, tag: 'pc' };
  }
}

export interface CueAnimation {
  /** The ANIMATION_* constant. */
  id: number;
  name: string;
  /** Loops until its duration ends (the others play once). */
  loop: boolean;
}

/** The ANIMATION_* constants a script can play, looping (below 100) then once-off. */
export const CUE_ANIMATIONS: readonly CueAnimation[] = [
  [0, 'Pause'], [1, 'Pause 2'], [24, 'Pause 3'], [12, 'Pause, tired'], [13, 'Pause, drunk'], [2, 'Listen'], [3, 'Meditate'],
  [4, 'Worship'], [5, 'Talk'], [6, 'Talk, pleading'], [7, 'Talk, forceful'], [8, 'Talk, laughing'], [9, 'Talk, sad'],
  [27, 'Talk, injured'], [28, 'Listen, injured'], [31, 'Kneel, talk angry'], [32, 'Kneel, talk sad'], [10, 'Get low'],
  [11, 'Get mid'], [14, 'Flirt'], [15, 'Use computer'], [16, 'Dance'], [17, 'Dance 2'], [18, 'Horror'], [19, 'Ready'],
  [20, 'Deactivate'], [21, 'Spasm'], [22, 'Sleep'], [23, 'Prone'], [25, 'Weld'], [26, 'Dead'], [30, 'Dead, prone'],
  [29, 'Treat injured'],
  [100, 'Head turn left'], [101, 'Head turn right'], [102, 'Scratch head'], [103, 'Bored'], [104, 'Salute'], [105, 'Bow'],
  [106, 'Greeting'], [107, 'Taunt'], [108, 'Victory 1'], [109, 'Victory 2'], [110, 'Victory 3'], [112, 'Inject'],
  [113, 'Use computer (once)'], [114, 'Persuade'], [115, 'Activate'], [116, 'Choke'], [117, 'Throw high'],
  [118, 'Throw low'], [119, 'Custom'], [120, 'Treat injured (once)'], [123, 'Dive roll'],
].map(([id, name]) => ({ id: id as number, name: name as string, loop: (id as number) < 100 }));

/** What a cue does besides who does it, for a lane that already names the actor. */
function cueDetail(cue: MachinimaCue): string {
  switch (cue.type) {
    case 'anim': return CUE_ANIMATIONS.find((a) => a.id === cue.anim)?.name ?? String(cue.anim);
    case 'attack': case 'use': return cue.target ? `\u2192 ${cue.target}` : '';
    case 'cast': return typeof cue.target === 'string' ? `${cue.spell} \u2192 ${cue.target}` : String(cue.spell);
    case 'face': return typeof cue.toward === 'string' ? `\u2192 ${cue.toward}` : '';
    case 'walkTo': return cue.run ? 'run' : '';
    default: return '';
  }
}

/** A short line for a cue in lists and on the timeline. `inLane` leaves out the actor, for a cue on its actor's own lane. */
export function cueSummary(cue: MachinimaCue, inLane = false): string {
  if (inLane) return cueDetail(cue);
  switch (cue.type) {
    case 'timeScale': return `\u00d7${cue.value}`;
    case 'fade': return cue.dir;
    case 'letterbox': return cue.aspect ? `${cue.aspect}:1` : 'off';
    case 'filter': return filterName(cue.filter, effectName);
    case 'focus': return focusName(cue.focus);
    case 'lookAtTag': return cue.tag ?? 'keys';
    case 'anim': {
      const anim = CUE_ANIMATIONS.find((a) => a.id === cue.anim);
      return `${cue.tag} \u00b7 ${anim ? anim.name : cue.anim}`;
    }
    case 'attack': case 'use': return cue.target ? `${cue.tag} \u2192 ${cue.target}` : cue.tag;
    case 'script': return cue.script ? `${cue.tag} \u00b7 ${cue.script}` : cue.tag;
    default: return 'tag' in cue ? String(cue.tag) : '';
  }
}
