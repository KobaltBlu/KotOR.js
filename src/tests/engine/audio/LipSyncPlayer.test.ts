/**
 * @jest-environment node
 *
 * Lip sync: `pose` samples the LIP's current time onto any model without
 * touching the clock; `update` poses and advances it, and ends the clip.
 */
import { describe, expect, it } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import { LIPObject } from "@core/resource/LIPObject";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { LipSyncPlayer, type LipSyncModelHost } from "@engine/audio/LipSyncPlayer";

const open = new Quaternion();
const shut = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.4);

/** Sixteen shapes over half a second: only the last two differ, so shape 0 is open and shape 15 shut. */
function talkClip() {
  return {
    name: "talk",
    length: 0.5,
    _position: new Vector3(),
    _quaternion: new Quaternion(),
    nodes: [{
      name: "f_jaw_g",
      controllers: new Map([[OdysseyModelControllerType.Orientation, {
        type: OdysseyModelControllerType.Orientation,
        data: Array.from({ length: 16 }, (_, i) => {
          const { x, y, z, w } = i < 15 ? open : shut;
          return { time: i * 0.5 / 15, x, y, z, w };
        }),
      }]]),
    }],
  };
}

function lip(): LIPObject {
  const l = new LIPObject(null as unknown as Uint8Array);
  l.duration = 1;
  l.keyframes = [{ uuid: "a", time: 0, shape: 0 }, { uuid: "b", time: 1, shape: 15 }];
  return l;
}

function host(): LipSyncModelHost & { jaw: { position: Vector3; quaternion: Quaternion; updateMatrix(): void; updates: number } } {
  const jaw = { position: new Vector3(), quaternion: new Quaternion(), updates: 0, updateMatrix() { this.updates++; } };
  return { jaw, nodes: new Map([["f_jaw_g", jaw]]), animationMap: new Map([["talk", talkClip()]]) };
}

describe("LipSyncPlayer", () => {
  it("pose blends mouth shapes at the current time without advancing it", () => {
    const l = lip();
    l.elapsed = 0.5;
    const model = host();
    expect(LipSyncPlayer.pose(l, model)).toBe(true);
    expect(l.elapsed).toBe(0.5);
    const halfway = open.clone().slerp(shut, 0.5);
    expect(model.jaw.quaternion.angleTo(halfway)).toBeLessThan(1e-5);
    expect(model.jaw.updates).toBe(1);
  });

  it("a shape is a sixteenth of the talk clip, between two keys or in a node with few of them", () => {
    const l = lip();
    const clip = talkClip();
    // Shape 14 falls at fifteen sixteenths: a sixteenth of the way into the last gap.
    l.keyframes = [{ uuid: "a", time: 0, shape: 14 }, { uuid: "b", time: 1, shape: 14 }];
    const between = host();
    LipSyncPlayer.pose(l, between);
    expect(between.jaw.quaternion.angleTo(open.clone().slerp(shut, 15 * 15 / 16 - 14))).toBeLessThan(1e-5);

    const keys = clip.nodes[0].controllers.get(OdysseyModelControllerType.Orientation)!;
    keys.data = [keys.data[0], keys.data[15]];
    l.keyframes = [{ uuid: "a", time: 0, shape: 7 }, { uuid: "b", time: 1, shape: 7 }];
    const sparse = { ...host(), animationMap: new Map([["talk", clip]]) };
    LipSyncPlayer.pose(l, sparse);
    expect(sparse.jaw.quaternion.angleTo(open.clone().slerp(shut, 0.5))).toBeLessThan(1e-5);
  });

  it("only a lip file with keys from start to end counts", () => {
    const l = lip();
    expect(LipSyncPlayer.isComplete(l)).toBe(true);
    l.keyframes[1].time = 0.9;
    expect(LipSyncPlayer.isComplete(l)).toBe(false);
    l.keyframes = [{ uuid: "a", time: 0.1, shape: 0 }, { uuid: "b", time: 1, shape: 0 }];
    expect(LipSyncPlayer.isComplete(l)).toBe(false);
  });

  it("several models follow one clock", () => {
    const l = lip();
    l.elapsed = 0.25;
    const a = host(), b = host();
    LipSyncPlayer.pose(l, a);
    LipSyncPlayer.pose(l, b);
    expect(a.jaw.quaternion.angleTo(b.jaw.quaternion)).toBeLessThan(1e-6);
  });

  it("update advances the clock and clears the game object's lip at the end", () => {
    const l = lip();
    const gameObject: { lipObject?: LIPObject } = { lipObject: l };
    const model = { ...host(), userData: { gameObject } };
    LipSyncPlayer.update(l, 0.6, model);
    expect(l.elapsed).toBeCloseTo(0.6);
    expect(l.anim?.name).toBe("talk");
    LipSyncPlayer.update(l, 0.6, model);
    LipSyncPlayer.update(l, 0.6, model);
    expect(gameObject.lipObject).toBeUndefined();
  });

  it("advance moves the clock without posing and clears the owner's lip at the end", () => {
    const l = lip();
    const owner: { lipObject?: LIPObject } = { lipObject: l };
    LipSyncPlayer.advance(l, 0.6, owner);
    expect(l.elapsed).toBeCloseTo(0.6);
    expect(l.anim).toBeFalsy();
    LipSyncPlayer.advance(l, 0.6, owner);
    expect(owner.lipObject).toBe(l);
    // The line is over, but its last shape still has half a second to ease away.
    LipSyncPlayer.advance(l, 0.6, owner);
    expect(owner.lipObject).toBe(l);
    LipSyncPlayer.advance(l, 0.1, owner);
    expect(owner.lipObject).toBeUndefined();
  });

  it("eases the last mouth shape into the face's own pose over half a second", () => {
    const l = lip();
    const model = host();
    const at = (time: number) => {
      l.elapsed = time;
      model.jaw.quaternion.copy(open);
      LipSyncPlayer.pose(l, model);
      return model.jaw.quaternion.angleTo(shut);
    };
    expect(at(1)).toBeLessThan(1e-5);
    expect(at(1.25)).toBeCloseTo(0.2, 4);
    expect(at(1.5)).toBeCloseTo(0.4, 4);
  });

  it("does nothing without keyframes or a talk clip", () => {
    const l = lip();
    expect(LipSyncPlayer.pose(l, { nodes: new Map() })).toBe(false);
    l.keyframes = [];
    expect(LipSyncPlayer.pose(l, host())).toBe(false);
  });
});
