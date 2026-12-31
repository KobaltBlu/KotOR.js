import type { CastReach } from "@engine/combat-sim/CastRecord";
import { DebugDraw, DebugDrawChannel } from "@engine/debug/DebugDraw";
import { GizmoLines } from "@engine/debug/LightGizmos";
import { Color, Vector3 } from "@math";

const ID = 'cast-reach';
const AREA = new Color(0xffc23d);
const INSIDE = new Color(0xff5a4f);
const OUTSIDE = new Color(0xb8c4d0);
/** Off the floor, so it isn't lost in it. */
const LIFT = 0.06;
const MARK = 0.45;

const lines = new GizmoLines();
const mark = new Vector3();

/** Shows areas a script asked about on the ground, with a ring under everyone it asked about: red inside, grey outside. */
export function drawReach(reaches: readonly CastReach[]): void {
  lines.reset();
  for (const { outline, asked } of reaches) {
    for (let i = 1; i < outline.length; i++) {
      const [ax, ay, az] = outline[i - 1];
      const [bx, by, bz] = outline[i];
      lines.segment(ax, ay, az + LIFT, bx, by, bz + LIFT, AREA);
    }
    for (const { position, inside } of asked) {
      mark.set(position[0], position[1], position[2] + LIFT);
      for (const scale of [1, 0.8]) lines.circle(mark, MARK * scale, 'xy', inside ? INSIDE : OUTSIDE);
    }
  }
  if (!lines.count) {
    clearReach();
    return;
  }
  const { positions, colors } = lines.view();
  DebugDraw.lines(ID, DebugDrawChannel.REACH, positions, colors);
}

export function clearReach(): void {
  DebugDraw.remove(ID);
}
