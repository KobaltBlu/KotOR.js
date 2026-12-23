/**
 * Machinima sequences: validation, camera evaluation and take timing.
 */
import { Quaternion, Vector3 } from '@math';
import { validateSequence, sequenceDuration, DEFAULT_OPTIONS, type MachinimaSequence } from '@engine/machinima/MachinimaSequence';
import { ease, evaluateCamera, clipsDue, segmentIndex, lookRotation } from '@engine/machinima/cameraEval';
import { setTrack } from '@engine/machinima/tracks';
import { make, shot, shotsOf, times, trackOf } from './fixtures';
import { MachinimaSession } from '@engine/machinima/MachinimaSession';

const forward = (q: Quaternion): Vector3 => new Vector3(0, 0, -1).applyQuaternion(q);

const KEYS = [
  { t: 0, pos: [0, 0, 2], look: { point: [10, 0, 2] }, fov: 40 },
  { t: 2, pos: [5, 5, 2], look: { point: [10, 0, 2] }, fov: 60 },
  { t: 4, pos: [10, 10, 4], look: { point: [10, 0, 2] }, fov: 60 },
];
/** One four-second shot with these keys, and what else is given. */
const film = (patch: any = {}, keys: any[] = KEYS) => make({ shots: [shot(4, keys)], ...patch });
const errorsOf = (patch: any) => validateSequence({ name: 'x', tracks: [], ...patch }).errors;
const clipErrors = (kind: string, ...clips: any[]) => errorsOf({ tracks: [{ kind, tag: 'pc', clips }] });
const anim = (t: number, id = 1) => ({ t, type: 'anim', anim: id });

describe('validateSequence', () => {
  it('sorts keys and clips by time, keeping ties in order, gives everything an id, and adds a camera track', () => {
    const { sequence: s, errors } = validateSequence({
      name: ' shot ',
      tracks: [
        { kind: 'overlay', clips: [{ t: 3, length: 1, type: 'solid' }, { t: 0, length: 2, type: 'bars', aspect: 2.39 }] },
        { kind: 'camera', shots: [shot(3, [{ t: 2, pos: [1, 1, 1], look: { point: [0, 0, 0] } }, { t: 1, pos: [0, 0, 1], look: { tag: 'pc' } }, { t: 1, pos: [9, 9, 1], look: { quat: [0, 0, 0, 1] } }] as any)] },
      ],
    });
    expect(errors).toEqual([]);
    expect(s!.name).toBe('shot');
    expect(shotsOf(s!)[0].keys.map((k) => k.pos[0])).toEqual([0, 9, 1]);
    expect(times(s!)).toEqual([['bars', 0, 2], ['solid', 3, 4]]);
    const ids = s!.tracks.flatMap((t) => [t.id, ...(t.kind === 'camera' ? t.shots.flatMap((x) => [x.id, ...x.keys.map((k) => k.id)]) : t.clips.map((c) => c.id))]);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(validateSequence({ name: 'x', tracks: [{ kind: 'actor', tag: 'pc', clips: [] }] }).sequence!.tracks.map((t) => t.kind)).toEqual(['camera', 'actor']);
  });

  it('lists every problem with where it is', () => {
    const errors = errorsOf({
      name: '', version: 1, options: { fps: 0 },
      tracks: [
        { kind: 'camera', shots: [{ length: 0, keys: [{ t: 'x', pos: [0, 0], look: { nope: 1 }, fov: 500, ease: 'bounce' }] }, { length: 1, name: 4, camera: 'chase', keys: [] }] },
        { kind: 'actor', tag: 'pc', clips: [{ t: -1, type: 'walkTo' }, { t: 1, type: 'bars' }] }, { kind: 'cue' },
      ],
    });
    expect(errors).toEqual(expect.arrayContaining([
      'version must be 2', 'name must be a non-empty string', 'tracks[0].shots[0].length must be > 0',
      'tracks[0].shots[0].keys[0].t must be seconds from the start of the shot', 'tracks[0].shots[0].keys[0].pos must be [x, y, z]',
      'tracks[0].shots[0].keys[0].look must be {point}, {quat} or {tag}', 'tracks[0].shots[0].keys[0].fov must be between 1 and 179 degrees',
      'tracks[0].shots[1].name must be a string', 'tracks[0].shots[1].camera must be "game" or left out', 'tracks[0].shots[1].keys must have at least one key',
      'tracks[1].clips[0].t must be a time \u2265 0', 'tracks[1].clips[0].pos must be [x, y, z]', 'options.fps must be from 1 to 240',
    ]));
    for (const at of ['tracks[0].shots[0].keys[0].ease', 'tracks[1].clips[1].type', 'tracks[2].kind']) expect(errors.some((e) => e.startsWith(at))).toBe(true);
    expect(errorsOf({ tracks: [{ kind: 'camera', shots: [] }, { kind: 'camera', shots: [] }] })).toEqual(['there can only be one camera track']);
    expect(errorsOf({ tracks: undefined })).toEqual(['tracks must be an array']);
  });

  it('takes props in hand on the mark', () => {
    expect(errorsOf({ mark: { pos: [0, 0, 0], facing: 0, equip: { rightHand: 'g_w_lghtsbr01', leftHand: null } } })).toEqual([]);
    expect(errorsOf({ mark: { pos: [0, 0, 0], facing: 0, equip: { tail: 'x', rightHand: '' } } })).toEqual([
      'mark.equip.tail is not a hand (rightHand or leftHand)', 'mark.equip.rightHand must be an item template or null',
    ]);
  });

  it('round-trips through JSON unchanged', () => {
    const s = film({ effects: [{ t: 1, length: 2, type: 'speed', value: 0.5, fadeIn: 0.2 }] });
    expect(validateSequence(JSON.parse(JSON.stringify(s))).sequence).toEqual(s);
  });

  it('lasts as long as its shots, or to the end of its last clip without any', () => {
    expect(sequenceDuration(film())).toBe(4);
    expect(sequenceDuration(film({ overlay: [{ t: 3, length: 9, type: 'solid' }] }))).toBe(4);
    expect(sequenceDuration(make({ overlay: [{ t: 3, length: 9, type: 'solid' }], actors: { pc: [anim(5)] } }))).toBe(12);
    expect(sequenceDuration(make())).toBe(0);
  });

  it('checks each kind of clip', () => {
    expect(clipErrors('actor',
      { t: 1, type: 'script', script: 'k_pend_comp09' }, { t: 2, type: 'cast', spell: 25, target: 'end_sith04' }, { t: 3, type: 'cast', spell: 26, target: [1, 2, 0], instant: true },
      { t: 0.3, type: 'use', target: 'end_door05' }, { t: 1, type: 'attack', target: 'end_sith2' }, { t: 2, type: 'conversation', dialog: 'm40ab_c01' }, { t: 3, type: 'conversation', listener: 'pc' },
      { t: 1, type: 'flourish', length: 4 }, { t: 1, type: 'face', toward: [1, 2, 3] })).toEqual([]);
    expect(clipErrors('actor',
      { t: 1, type: 'script', script: ' ' }, { t: 2, type: 'cast', spell: 2.5, target: 7 }, { t: 1, type: 'use' }, { t: 3, type: 'conversation', dialog: '' }, { t: 1, type: 'flourish', length: -1 }, { t: 0, type: 'face' })).toEqual([
      'tracks[0].clips[0].script must be a script name', 'tracks[0].clips[1].spell must be a spells.2da row', 'tracks[0].clips[1].target must be a tag or [x, y, z]',
      'tracks[0].clips[2].target must be a tag', 'tracks[0].clips[3].dialog must be a .dlg resref', 'tracks[0].clips[4].length must be a number \u2265 0', 'tracks[0].clips[5] needs facing or toward',
    ]);
    expect(clipErrors('overlay', { t: 0, type: 'solid' }, { t: 0, length: 1, type: 'solid', color: 3, opacity: 2 }, { t: 0, length: 1, type: 'bars', aspect: 0, fadeIn: -1 })).toEqual([
      'tracks[0].clips[0].length must be > 0', 'tracks[0].clips[1].color must be [r, g, b] from 0 to 1', 'tracks[0].clips[1].opacity must be from 0 to 1',
      'tracks[0].clips[2].fadeIn must be a number \u2265 0', 'tracks[0].clips[2].aspect must be > 0',
    ]);
    expect(clipErrors('effects', { t: 0, length: 1, type: 'speed', value: 0 })).toEqual(['tracks[0].clips[0].value must be > 0']);
  });

  it('checks the options', () => {
    for (const k of ['skipConversations', 'frameStep', 'cursor', 'speedBlur']) {
      expect(errorsOf({ options: { [k]: true } })).toEqual([]);
      expect(errorsOf({ options: { [k]: 'yes' } })).toEqual([`options.${k} must be true or false`]);
    }
    expect([DEFAULT_OPTIONS.cursor, DEFAULT_OPTIONS.speedBlur]).toEqual([false, false]);
    expect(errorsOf({ health: 'asIs' })).toEqual([]);
    expect(errorsOf({ health: 'hurt' })).toEqual(['health must be "full" or "asIs"']);
    for (const resolution of [[3840, 2160], null]) expect(errorsOf({ options: { resolution } })).toEqual([]);
    for (const resolution of [[1920], [1920.5, 1080], [8, 8], [9000, 1080], '1080p', [1920, '1080']]) {
      expect(errorsOf({ options: { resolution } })).toEqual(['options.resolution must be [width, height] in whole pixels from 16 to 8192, or null']);
    }
  });

  it('films a shot with the game\u2019s camera without keys', () => {
    const { sequence, errors } = validateSequence({ name: 'played', tracks: [{ kind: 'camera', shots: [{ length: 12, camera: 'game' }] }] });
    expect(errors).toEqual([]);
    expect(shotsOf(sequence!)[0].keys).toEqual([]);
    expect(sequenceDuration(sequence!)).toBe(12);
  });
});

describe('ease', () => {
  it.each(['linear', 'in', 'out', 'inOut', 'smooth'] as const)('%s runs from 0 to 1 without leaving that range', (name) => {
    expect(ease(name, 0)).toBe(0);
    expect(ease(name, 1)).toBe(1);
    for (let u = 0; u <= 1; u += 0.05) {
      const v = ease(name, u);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('hold stays put until the next key', () => {
    expect(ease('hold', 0.99)).toBe(0);
    expect(ease('hold', 1)).toBe(1);
  });
});

describe('evaluateCamera', () => {
  const at = (s: MachinimaSequence, t: number) => evaluateCamera(s, t)!;

  it('passes through every key at its time', () => {
    for (const key of KEYS) expect(at(film(), key.t).position.toArray()).toEqual(key.pos.map((n) => expect.closeTo(n, 6)));
  });

  it('clamps before the first key and after the last', () => {
    expect(at(film(), -3).position.toArray()).toEqual([0, 0, 2]);
    expect(at(film(), 99).position.toArray()).toEqual([10, 10, 4]);
  });

  it('moves smoothly between keys (no jumps)', () => {
    const s = film();
    let prev = at(s, 0).position.clone();
    for (let t = 0.01; t <= 4; t += 0.01) {
      const p = at(s, t).position;
      expect(p.distanceTo(prev)).toBeLessThan(0.2);
      prev = p.clone();
    }
  });

  it('follows straight lines when linear', () => {
    const p = at(film({ interp: 'linear' }), 1).position;
    expect(p.x).toBeCloseTo(2.5);
    expect(p.y).toBeCloseTo(2.5);
  });

  it('lerps the field of view', () => {
    expect(at(film(), 1).fov).toBeCloseTo(50);
    expect(at(film(), 3).fov).toBeCloseTo(60);
  });

  it('has nothing to show without shots', () => {
    expect(evaluateCamera(make(), 0)).toBeNull();
  });

  it('looks at the key aim point', () => {
    const pose = at(film(), 0);
    const dir = forward(pose.quaternion);
    expect(dir.x).toBeCloseTo(1);
    expect(dir.y).toBeCloseTo(0);
    expect(dir.z).toBeCloseTo(0);
  });

  it('looks at a tag through the resolver, with its offset', () => {
    const s = film({}, [{ t: 0, pos: [0, 0, 0], look: { tag: 'pc', offset: [0, 0, 5] } }]);
    const pose = evaluateCamera(s, 0, (tag) => (tag === 'pc' ? new Vector3(5, 0, 0) : undefined))!;
    const dir = forward(pose.quaternion);
    expect(dir.x).toBeCloseTo(Math.SQRT1_2);
    expect(dir.z).toBeCloseTo(Math.SQRT1_2);
  });

  it('slerps between two rotation-only keys', () => {
    const qa = new Quaternion();
    const qb = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const s = film({}, [{ t: 0, pos: [0, 0, 0], look: { quat: qa.toArray() } }, { t: 2, pos: [0, 0, 0], look: { quat: qb.toArray() } }]);
    const mid = at(s, 1).quaternion;
    const expected = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 4);
    expect(Math.abs(mid.dot(expected))).toBeCloseTo(1);
  });

  it('jumps on keys that share a time', () => {
    const keys = [0, 2, 2, 4].map((t, i) => ({ t, pos: [[0, 0, 50, 60][i], 0, 0], look: { point: [99, 0, 0] }, ...(i ? {} : { ease: 'hold' }) }));
    const s = film({ interp: 'linear' }, keys);
    expect(segmentIndex(shotsOf(s)[0].keys, 2)).toBe(2);
    expect(at(s, 1.999).position.x).toBeCloseTo(0);
    expect(at(s, 2).position.x).toBeCloseTo(50);
  });

  it('keeps on what the shot is aimed at, whatever its keys look at', () => {
    const s = make({ shots: [shot(4, KEYS, { aim: { tag: 'pc', offset: [0, 0, 1] } }), shot(4, KEYS)] });
    const look = (t: number) => forward(evaluateCamera(s, t, () => new Vector3(0, 10, 1))!.quaternion);
    expect(look(0).y).toBeCloseTo(1);
    expect(look(4).x).toBeCloseTo(1);
    // When it is not here, the keys' own aim is used.
    expect(forward(at(s, 0).quaternion).x).toBeCloseTo(1);
  });

  it('applies roll around the view axis', () => {
    const s = film({}, [{ t: 0, pos: [0, 0, 0], look: { point: [10, 0, 0] }, roll: 90 }]);
    const q = at(s, 0).quaternion;
    // Still looking down +X, but the camera's up now points sideways.
    expect(forward(q).x).toBeCloseTo(1);
    expect(Math.abs(new Vector3(0, 1, 0).applyQuaternion(q).z)).toBeCloseTo(0);
  });

  it('keeps a usable rotation looking straight down', () => {
    const q = lookRotation(new Vector3(0, 0, 10), new Vector3(0, 0, 0), new Quaternion());
    expect(forward(q).z).toBeCloseTo(-1);
    expect(Number.isFinite(q.w)).toBe(true);
  });
});

describe('clipsDue', () => {
  const s = make({ actors: { pc: [anim(0, 1), anim(1, 2)], guard: [anim(1, 3)] } });
  const due = (from: number, to: number) => clipsDue(s, from, to).map(({ track, clip }) => [track.tag, (clip as any).anim]);
  it('runs what each actor does once, as time passes it', () => {
    expect(due(-Infinity, 0)).toEqual([['pc', 1]]);
    expect(due(0, 0.5)).toEqual([]);
    expect(due(0.5, 1)).toEqual([['pc', 2], ['guard', 3]]);
    expect(due(1, 2)).toEqual([]);
    expect(due(2, 0)).toEqual([]);
  });
  it('skips a muted track', () => {
    setTrack(trackOf(s, 'actor'), { muted: true });
    expect(due(-Infinity, 9)).toEqual([['guard', 3]]);
  });
});

describe('MachinimaSession', () => {
  const run = (session: MachinimaSession, seconds: number, step = 1 / 60) => {
    for (let s = 0; s < seconds; s += step) session.tick(step);
  };

  it('counts down, plays, holds the tail, then ends', () => {
    const log: string[] = [];
    const frames: number[] = [];
    const s = new MachinimaSession(film({ actors: { pc: [anim(1)] } }), {
      onCountdown: (n) => log.push(`count ${n}`),
      onGo: () => log.push('go'),
      onClip: (c) => log.push(c.type),
      onFrame: (t) => frames.push(t),
      onEnd: (aborted) => log.push(aborted ? 'aborted' : 'done'),
    }, { countdown: 3, tail: 0.5 });
    s.start();
    expect(s.phase).toBe('countdown');
    run(s, 2.9);
    expect(log).toEqual(['count 3', 'count 2', 'count 1']);
    run(s, 0.2);
    expect(s.phase).toBe('playing');
    run(s, 4.2);
    expect(s.phase).toBe('tail');
    run(s, 0.6);
    expect(s.phase).toBe('done');
    expect(log).toEqual(['count 3', 'count 2', 'count 1', 'go', 'anim', 'done']);
    expect(Math.max(...frames)).toBe(4);
    for (let i = 1; i < frames.length; i++) expect(frames[i]).toBeGreaterThanOrEqual(frames[i - 1]);
  });

  it('starts at once with no countdown and runs a clip at 0 on the first frame', () => {
    const ran: string[] = [];
    const s = new MachinimaSession(film({ actors: { pc: [anim(0)] } }), { onClip: (c) => ran.push(c.type) });
    s.start();
    expect(s.phase).toBe('playing');
    expect(ran).toEqual(['anim']);
  });

  it('caps a long hitch so the take does not jump ahead', () => {
    const s = new MachinimaSession(film(), {});
    s.start();
    s.tick(3);
    expect(s.t).toBeCloseTo(0.25);
  });

  it('aborts cleanly mid-countdown and mid-take', () => {
    const ends: boolean[] = [];
    const a = new MachinimaSession(film(), { onEnd: (x) => ends.push(x) }, { countdown: 5 });
    a.start();
    a.tick(1);
    a.abort();
    expect(a.phase).toBe('aborted');
    a.tick(10);
    expect(a.phase).toBe('aborted');
    const b = new MachinimaSession(film(), { onEnd: (x) => ends.push(x) });
    b.start();
    b.tick(0.1);
    b.abort();
    expect(ends).toEqual([true, true]);
  });

  it('previews from a scrubbed time without replaying earlier clips', () => {
    const ran: number[] = [];
    const s = new MachinimaSession(film({ actors: { pc: [anim(0.5), anim(3)] } }), { onClip: (c) => ran.push(c.t) }, { startAt: 2 });
    s.start();
    expect(s.t).toBe(2);
    run(s, 1.5);
    expect(ran).toEqual([3]);
  });

  it('a preview from a clip\'s own time runs that clip', () => {
    const ran: number[] = [];
    const s = new MachinimaSession(film({ actors: { pc: [anim(1), anim(2), anim(3)] } }), { onClip: (c) => ran.push(c.t) }, { startAt: 2 });
    s.start();
    expect(ran).toEqual([2]);
    run(s, 1.5);
    expect(ran).toEqual([2, 3]);
  });
});
