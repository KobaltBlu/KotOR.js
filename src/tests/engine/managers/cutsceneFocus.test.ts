/**
 * @jest-environment node
 *
 * The Depth of Field option's focus in cutscenes: who each shot is of, how
 * soft the rest goes, and how the lens moves between people.
 */
import { describe, expect, it } from "@jest/globals";
import {
  CUTSCENE_FOCUS_AMOUNT, CutsceneFocusPull, FOCUS_PULL_SECONDS, SUBJECT_RANGE,
  cutsceneFocusAmount, cutsceneSubject, type FocusCandidate,
} from "@engine/managers/cutscene/cutsceneFocus";

const person = (id: number, role: FocusCandidate['role'], distance: number, x = 0, y = 0, seeThrough = false): FocusCandidate => ({ id, role, distance, x, y, seeThrough });

describe("who a cutscene shot is of", () => {
  it("is the speaker, with a listener's shoulder close in front left soft", () => {
    expect(cutsceneSubject([person(2, 'listener', 0.8, 0.7), person(1, 'speaker', 2.4)])).toEqual({ key: '1', distance: 2.4, range: SUBJECT_RANGE });
  });

  it("is both people when they stand about as far away", () => {
    const pair = cutsceneSubject([person(1, 'speaker', 3, -0.4), person(2, 'listener', 4, 0.4)])!;
    expect(pair.distance).toBe(3.5);
    expect(pair.range).toBe(1 + SUBJECT_RANGE);
    // The same two people whoever talks: the lens holds still.
    expect(cutsceneSubject([person(2, 'speaker', 4, 0.4), person(1, 'listener', 3, -0.4)])!.key).toBe(pair.key);
  });

  it("is the listener when the speaker is out of the picture", () => {
    expect(cutsceneSubject([person(1, 'speaker', 3, 1.6), person(2, 'listener', 4)])!.key).toBe('2');
  });

  it("is somebody else only up close and near the middle", () => {
    expect(cutsceneSubject([person(3, 'other', 3, 0.2), person(4, 'other', 2, 0.9)])!.key).toBe('3');
    expect(cutsceneSubject([person(3, 'other', 20)])).toBeNull();
    // Someone walking by under the camera.
    expect(cutsceneSubject([person(3, 'other', 3.6, 0.1, -0.9)])).toBeNull();
    expect(cutsceneSubject([])).toBeNull();
  });

  it("is nobody with a hologram in the picture, which has no depth to focus on", () => {
    expect(cutsceneSubject([person(1, 'speaker', 2, 0, 0, true), person(2, 'listener', 2)])).toBeNull();
    expect(cutsceneSubject([person(1, 'speaker', 2, 3, 0, true), person(2, 'listener', 2)])!.key).toBe('2');
  });
});

describe("how soft the background goes", () => {
  it("is softest in close-ups and fades out in wide shots", () => {
    expect(cutsceneFocusAmount(0.6, 55)).toBe(CUTSCENE_FOCUS_AMOUNT);
    expect(cutsceneFocusAmount(3, 55)).toBeLessThan(cutsceneFocusAmount(2, 55));
    expect(cutsceneFocusAmount(60, 55)).toBe(0);
  });

  it("is softer through a longer lens", () => {
    expect(cutsceneFocusAmount(5, 25)).toBeGreaterThan(cutsceneFocusAmount(5, 55));
  });
});

describe("the lens from frame to frame", () => {
  const near = { key: 'a', distance: 1, range: 1 }, far = { key: 'b', distance: 4, range: 1 };

  it("cuts with the camera", () => {
    const pull = new CutsceneFocusPull();
    expect(pull.update(near, 55, 0, true).distance).toBe(1);
    expect(pull.update(far, 55, 0.02, true).distance).toBe(4);
  });

  it("pulls to the next speaker within a shot, then follows them", () => {
    const pull = new CutsceneFocusPull();
    pull.update(near, 55, 0, true);
    expect(pull.update(far, 55, 1, false).distance).toBe(1);
    const half = pull.update(far, 55, 1 + FOCUS_PULL_SECONDS / 2, false).distance;
    expect(half).toBeGreaterThan(1);
    expect(half).toBeLessThan(4);
    expect(pull.update(far, 55, 1 + FOCUS_PULL_SECONDS, false).distance).toBe(4);
    expect(pull.update({ ...far, distance: 5 }, 55, 3, false).distance).toBe(5);
  });

  it("fades to all sharp when the subject leaves, and starts afresh after a reset", () => {
    const pull = new CutsceneFocusPull();
    pull.update(near, 55, 0, true);
    pull.update(null, 55, 1, false);
    const leaving = pull.update(null, 55, 1.3, false);
    expect(leaving.distance).toBe(1);
    expect(leaving.amount).toBeGreaterThan(0);
    expect(leaving.amount).toBeLessThan(CUTSCENE_FOCUS_AMOUNT);
    expect(pull.update(null, 55, 2, false).amount).toBe(0);
    pull.reset();
    expect(pull.update(far, 55, 2.1, false).distance).toBe(4);
  });
});
