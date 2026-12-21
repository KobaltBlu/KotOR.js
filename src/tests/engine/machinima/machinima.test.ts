/**
 * Machinima tracks: validation, camera evaluation and take timing.
 */
import { Quaternion, Vector3 } from '@math';
import { validateTrack, trackDuration, DEFAULT_OPTIONS, type MachinimaTrack, type MachinimaCue } from '@engine/machinima/MachinimaTrack';
import { ease, evaluateCamera, cuesDue, segmentIndex, lookRotation } from '@engine/machinima/trackEval';
import { MachinimaSession } from '@engine/machinima/MachinimaSession';

const forward = (q: Quaternion): Vector3 => new Vector3(0, 0, -1).applyQuaternion(q);

function track(partial: Partial<MachinimaTrack> = {}): MachinimaTrack {
  return {
    version: 1,
    name: 'test',
    cameraKeys: [
      { t: 0, pos: [0, 0, 2], look: { point: [10, 0, 2] }, fov: 40 },
      { t: 2, pos: [5, 5, 2], look: { point: [10, 0, 2] }, fov: 60 },
      { t: 4, pos: [10, 10, 4], look: { point: [10, 0, 2] }, fov: 60 },
    ],
    ...partial,
  };
}

describe('validateTrack', () => {
  it('accepts a good track and sorts keys and cues by time, keeping ties in order', () => {
    const { track: t, errors } = validateTrack({
      name: ' shot ',
      cameraKeys: [
        { t: 2, pos: [1, 1, 1], look: { point: [0, 0, 0] } },
        { t: 1, pos: [0, 0, 1], look: { tag: 'pc', offset: [0, 0, 1.6] } },
        { t: 1, pos: [9, 9, 1], look: { quat: [0, 0, 0, 1] } },
      ],
      cues: [{ t: 3, type: 'fade', dir: 'out' }, { t: 0, type: 'letterbox', aspect: 2.39 }],
    });
    expect(errors).toEqual([]);
    expect(t!.name).toBe('shot');
    expect(t!.version).toBe(1);
    expect(t!.cameraKeys.map((k) => k.pos[0])).toEqual([0, 9, 1]);
    expect(t!.cues!.map((c) => c.type)).toEqual(['letterbox', 'fade']);
  });

  it('lists every problem with where it is', () => {
    const { track: t, errors } = validateTrack({
      name: '',
      cameraKeys: [{ t: -1, pos: [0, 0], look: { nope: 1 }, fov: 500, ease: 'bounce' }],
      cues: [{ t: 0, type: 'walkTo' }, { t: 1, type: 'explode' }],
      options: { fps: 0 },
    });
    expect(t).toBeUndefined();
    expect(errors).toEqual(expect.arrayContaining([
      'name must be a non-empty string',
      'cameraKeys[0].t must be a time ≥ 0',
      'cameraKeys[0].pos must be [x, y, z]',
      'cameraKeys[0].look must be {point}, {quat} or {tag}',
      'cameraKeys[0].fov must be between 1 and 179 degrees',
      'cues[0].tag must be a string',
      'cues[0].pos must be [x, y, z]',
      'options.fps must be from 1 to 240',
    ]));
    expect(errors.some((e) => e.startsWith('cameraKeys[0].ease'))).toBe(true);
    expect(errors.some((e) => e.startsWith('cues[1].type'))).toBe(true);
  });

  it('takes props in hand on the mark and a flourish cue', () => {
    const good = validateTrack(track({
      mark: { pos: [0, 0, 0], facing: 0, equip: { rightHand: 'g_w_lghtsbr01', leftHand: null } },
      cues: [{ t: 1, type: 'flourish', tag: 'pc', hold: 4 }],
    }));
    expect(good.errors).toEqual([]);
    expect(good.track!.mark!.equip).toEqual({ rightHand: 'g_w_lghtsbr01', leftHand: null });

    const bad = validateTrack(track({
      mark: { pos: [0, 0, 0], facing: 0, equip: { tail: 'x', rightHand: '' } as never },
      cues: [{ t: 1, type: 'flourish', hold: -1 } as never],
    }));
    expect(bad.errors).toEqual(expect.arrayContaining([
      'mark.equip.tail is not a hand (rightHand or leftHand)',
      'mark.equip.rightHand must be an item template or null',
      'cues[0].tag must be a string',
      'cues[0].hold must be a number ≥ 0',
    ]));
  });

  it('needs at least one key', () => {
    expect(validateTrack({ name: 'x', cameraKeys: [] }).errors).toContain('cameraKeys must have at least one key');
  });

  it('round-trips through JSON unchanged', () => {
    const { track: t } = validateTrack(track({ cues: [{ t: 1, type: 'timeScale', value: 0.5, ramp: 0.2 }] }));
    const again = validateTrack(JSON.parse(JSON.stringify(t)));
    expect(again.track).toEqual(t);
  });

  it('takes its duration from the keys and cues unless given', () => {
    expect(trackDuration(track())).toBe(4);
    expect(trackDuration(track({ cues: [{ t: 6, type: 'fade', dir: 'out' }] }))).toBe(6);
    expect(trackDuration(track({ duration: 9 }))).toBe(9);
  });

  it('accepts script and cast cues and checks their fields', () => {
    const good = validateTrack(track({
      cues: [
        { t: 1, type: 'script', tag: 'end_comp02', script: 'k_pend_comp09' },
        { t: 2, type: 'cast', tag: 'pc', spell: 25, target: 'end_sith04' },
        { t: 3, type: 'cast', tag: 'pc', spell: 26, target: [1, 2, 0], instant: true },
      ],
    }));
    expect(good.errors).toEqual([]);
    const bad = validateTrack(track({
      cues: [
        { t: 1, type: 'script', tag: 'x', script: ' ' },
        { t: 2, type: 'cast', tag: 'pc', spell: 2.5, target: 7 },
      ] as unknown as MachinimaCue[],
    }));
    expect(bad.errors).toEqual([
      'cues[0].script must be a script name',
      'cues[1].spell must be a spells.2da row',
      'cues[1].target must be a tag or [x, y, z]',
    ]);
  });

  it('checks skipConversations is a boolean', () => {
    expect(validateTrack(track({ options: { skipConversations: true } })).errors).toEqual([]);
    expect(validateTrack(track({ options: { skipConversations: 'yes' } as never })).errors)
      .toContain('options.skipConversations must be true or false');
  });

  it('checks the output resolution is null or a whole-pixel [width, height]', () => {
    expect(validateTrack(track({ options: { resolution: [3840, 2160] } })).errors).toEqual([]);
    expect(validateTrack(track({ options: { resolution: null } })).errors).toEqual([]);
    const message = 'options.resolution must be [width, height] in whole pixels from 16 to 8192, or null';
    for (const resolution of [[1920], [1920.5, 1080], [8, 8], [9000, 1080], '1080p', [1920, '1080']]) {
      expect(validateTrack(track({ options: { resolution } as never })).errors).toContain(message);
    }
  });

  it('checks health is "full" or "asIs"', () => {
    expect(validateTrack(track({ health: 'asIs' })).errors).toEqual([]);
    expect(validateTrack(track({ health: 'hurt' } as never)).errors).toContain('health must be "full" or "asIs"');
  });

  it('checks frameStep is true or false', () => {
    expect(validateTrack(track({ options: { frameStep: true } })).errors).toEqual([]);
    expect(validateTrack(track({ options: { frameStep: 'yes' } as never })).errors).toContain('options.frameStep must be true or false');
  });

  it('checks cursor is true or false, and hides it by default', () => {
    expect(DEFAULT_OPTIONS.cursor).toBe(false);
    expect(validateTrack(track({ options: { cursor: true } })).errors).toEqual([]);
    expect(validateTrack(track({ options: { cursor: 'yes' } as never })).errors).toContain('options.cursor must be true or false');
  });

  it('checks speedBlur is true or false, and leaves it off by default', () => {
    expect(DEFAULT_OPTIONS.speedBlur).toBe(false);
    expect(validateTrack(track({ options: { speedBlur: true } })).errors).toEqual([]);
    expect(validateTrack(track({ options: { speedBlur: 1 } as never })).errors).toContain('options.speedBlur must be true or false');
  });

  it('films a game-camera track without keys, for as long as its duration', () => {
    const { track: t, errors } = validateTrack({ name: 'played', camera: 'game', duration: 12, options: { hideHud: false } });
    expect(errors).toEqual([]);
    expect(t!.cameraKeys).toEqual([]);
    expect(trackDuration(t!)).toBe(12);
    expect(validateTrack({ name: 'played', camera: 'game' }).errors).toContain('a camera: "game" track needs a duration');
    expect(validateTrack({ name: 'x', camera: 'chase', cameraKeys: [] }).errors).toEqual(expect.arrayContaining([
      'camera must be "track" or "game"',
      'cameraKeys must have at least one key',
    ]));
  });

  it('accepts attack, use and conversation cues and checks their fields', () => {
    const good = validateTrack(track({
      cues: [
        { t: 0.3, type: 'use', tag: 'pc', target: 'end_door05' },
        { t: 1, type: 'attack', tag: 'pc', target: 'end_sith2' },
        { t: 2, type: 'conversation', tag: 'DarthMalak', dialog: 'm40ab_c01' },
        { t: 3, type: 'conversation', tag: 'carth', listener: 'pc' },
      ],
    }));
    expect(good.errors).toEqual([]);
    const bad = validateTrack(track({
      cues: [
        { t: 1, type: 'use', tag: 'pc' },
        { t: 2, type: 'attack', tag: 'pc', target: ' ' },
        { t: 3, type: 'conversation', tag: 'x', dialog: '' },
      ] as unknown as MachinimaCue[],
    }));
    expect(bad.errors).toEqual([
      'cues[0].target must be a tag',
      'cues[1].target must be a tag',
      'cues[2].dialog must be a .dlg resref',
    ]);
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
  it('passes through every key at its time', () => {
    const t = track();
    for (const key of t.cameraKeys) {
      const pose = evaluateCamera(t, key.t);
      expect(pose.position.toArray()).toEqual(key.pos.map((n) => expect.closeTo(n, 6)));
    }
  });

  it('clamps before the first key and after the last', () => {
    const t = track();
    expect(evaluateCamera(t, -3).position.toArray()).toEqual([0, 0, 2]);
    expect(evaluateCamera(t, 99).position.toArray()).toEqual([10, 10, 4]);
  });

  it('moves smoothly between keys (no jumps)', () => {
    const t = track();
    let prev = evaluateCamera(t, 0).position.clone();
    for (let s = 0.01; s <= 4; s += 0.01) {
      const p = evaluateCamera(t, s).position;
      expect(p.distanceTo(prev)).toBeLessThan(0.2);
      prev = p.clone();
    }
  });

  it('follows straight lines when linear', () => {
    const p = evaluateCamera(track({ interp: 'linear' }), 1).position;
    expect(p.x).toBeCloseTo(2.5);
    expect(p.y).toBeCloseTo(2.5);
  });

  it('lerps the field of view', () => {
    expect(evaluateCamera(track(), 1).fov).toBeCloseTo(50);
    expect(evaluateCamera(track(), 3).fov).toBeCloseTo(60);
  });

  it('looks at the key aim point', () => {
    const pose = evaluateCamera(track(), 0);
    const dir = forward(pose.quaternion);
    expect(dir.x).toBeCloseTo(1);
    expect(dir.y).toBeCloseTo(0);
    expect(dir.z).toBeCloseTo(0);
  });

  it('looks at a tag through the resolver, with its offset', () => {
    const t = track({ cameraKeys: [{ t: 0, pos: [0, 0, 0], look: { tag: 'pc', offset: [0, 0, 5] } }] });
    const pose = evaluateCamera(t, 0, (tag) => (tag === 'pc' ? new Vector3(5, 0, 0) : undefined));
    const dir = forward(pose.quaternion);
    expect(dir.x).toBeCloseTo(Math.SQRT1_2);
    expect(dir.z).toBeCloseTo(Math.SQRT1_2);
  });

  it('slerps between two rotation-only keys', () => {
    const qa = new Quaternion();
    const qb = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const t = track({
      cameraKeys: [
        { t: 0, pos: [0, 0, 0], look: { quat: qa.toArray() as [number, number, number, number] } },
        { t: 2, pos: [0, 0, 0], look: { quat: qb.toArray() as [number, number, number, number] } },
      ],
    });
    const mid = evaluateCamera(t, 1).quaternion;
    const expected = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 4);
    expect(Math.abs(mid.dot(expected))).toBeCloseTo(1);
  });

  it('cuts on keys that share a time', () => {
    const t = track({
      cameraKeys: [
        { t: 0, pos: [0, 0, 0], look: { point: [1, 0, 0] }, ease: 'hold' },
        { t: 2, pos: [0, 0, 0], look: { point: [1, 0, 0] } },
        { t: 2, pos: [50, 0, 0], look: { point: [51, 0, 0] } },
        { t: 4, pos: [60, 0, 0], look: { point: [61, 0, 0] } },
      ],
      interp: 'linear',
    });
    expect(segmentIndex(t.cameraKeys, 2)).toBe(2);
    expect(evaluateCamera(t, 1.999).position.x).toBeCloseTo(0);
    expect(evaluateCamera(t, 2).position.x).toBeCloseTo(50);
  });

  it('blends toward a look override by its weight', () => {
    const t = track({ cameraKeys: [{ t: 0, pos: [0, 0, 0], look: { point: [10, 0, 0] } }] });
    const full = forward(evaluateCamera(t, 0, undefined, { point: new Vector3(0, 10, 0), weight: 1 }).quaternion);
    expect(full.y).toBeCloseTo(1);
    const half = forward(evaluateCamera(t, 0, undefined, { point: new Vector3(0, 10, 0), weight: 0.5 }).quaternion);
    expect(half.x).toBeCloseTo(Math.SQRT1_2);
    expect(half.y).toBeCloseTo(Math.SQRT1_2);
  });

  it('applies roll around the view axis', () => {
    const t = track({ cameraKeys: [{ t: 0, pos: [0, 0, 0], look: { point: [10, 0, 0] }, roll: 90 }] });
    const q = evaluateCamera(t, 0).quaternion;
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

describe('cuesDue', () => {
  const cues: MachinimaCue[] = [
    { t: 0, type: 'letterbox', aspect: 2.39 },
    { t: 1, type: 'fade', dir: 'out' },
    { t: 1, type: 'timeScale', value: 0.5 },
  ];
  it('fires cues once each as time passes them', () => {
    expect(cuesDue(cues, -Infinity, 0)).toEqual([0]);
    expect(cuesDue(cues, 0, 0.5)).toEqual([]);
    expect(cuesDue(cues, 0.5, 1)).toEqual([1, 2]);
    expect(cuesDue(cues, 1, 2)).toEqual([]);
  });
  it('fires nothing when time goes backwards', () => {
    expect(cuesDue(cues, 2, 0)).toEqual([]);
  });
});

describe('MachinimaSession', () => {
  const run = (session: MachinimaSession, seconds: number, step = 1 / 60) => {
    for (let s = 0; s < seconds; s += step) session.tick(step);
  };

  it('counts down, plays, holds the tail, then ends', () => {
    const log: string[] = [];
    const frames: number[] = [];
    const s = new MachinimaSession(track({ cues: [{ t: 1, type: 'fade', dir: 'out' }] }), {
      onCountdown: (n) => log.push(`count ${n}`),
      onGo: () => log.push('go'),
      onCue: (c) => log.push(`cue ${c.type}`),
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
    expect(log).toEqual(['count 3', 'count 2', 'count 1', 'go', 'cue fade', 'done']);
    expect(Math.max(...frames)).toBe(4);
    for (let i = 1; i < frames.length; i++) expect(frames[i]).toBeGreaterThanOrEqual(frames[i - 1]);
  });

  it('starts at once with no countdown and fires a cue at 0 on the first frame', () => {
    const cues: string[] = [];
    const s = new MachinimaSession(track({ cues: [{ t: 0, type: 'letterbox', aspect: 2 }] }), { onCue: (c) => cues.push(c.type) });
    s.start();
    expect(s.phase).toBe('playing');
    expect(cues).toEqual(['letterbox']);
  });

  it('caps a long hitch so the take does not jump ahead', () => {
    const s = new MachinimaSession(track(), {});
    s.start();
    s.tick(3);
    expect(s.t).toBeCloseTo(0.25);
  });

  it('aborts cleanly mid-countdown and mid-take', () => {
    const ends: boolean[] = [];
    const a = new MachinimaSession(track(), { onEnd: (x) => ends.push(x) }, { countdown: 5 });
    a.start();
    a.tick(1);
    a.abort();
    expect(a.phase).toBe('aborted');
    a.tick(10);
    expect(a.phase).toBe('aborted');
    const b = new MachinimaSession(track(), { onEnd: (x) => ends.push(x) });
    b.start();
    b.tick(0.1);
    b.abort();
    expect(ends).toEqual([true, true]);
  });

  it('previews from a scrubbed time without replaying earlier cues', () => {
    const cues: number[] = [];
    const s = new MachinimaSession(track({ cues: [{ t: 0.5, type: 'fade', dir: 'out' }, { t: 3, type: 'fade', dir: 'in' }] }), { onCue: (c) => cues.push(c.t) }, { startAt: 2 });
    s.start();
    expect(s.t).toBe(2);
    run(s, 1.5);
    expect(cues).toEqual([3]);
  });

  it('a preview from a cue\'s own time fires that cue', () => {
    const cues: number[] = [];
    const s = new MachinimaSession(track({ cues: [{ t: 1, type: 'fade', dir: 'out' }, { t: 2, type: 'fade', dir: 'in' }, { t: 3, type: 'fade', dir: 'out' }] }), { onCue: (c) => cues.push(c.t) }, { startAt: 2 });
    s.start();
    expect(cues).toEqual([2]);
    run(s, 1.5);
    expect(cues).toEqual([2, 3]);
  });
});
