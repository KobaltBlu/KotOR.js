import React, { useEffect, useRef } from "react";
import { Quaternion, Vector3, type Matrix4 } from "@math";
import { follow } from "@apps/forge/components/tabs/tab-spell-designer/dragging";
import * as KotOR from "@apps/forge/KotOR";
import { valueAt } from "@apps/forge/spell-designer/curves";
import { aimed, directionOf, fan, fromScreen, restingParent, spreadAt, toScreen } from "@apps/forge/spell-designer/handles";
import { keysIn, readValue, setRestValue, type EffectPart } from "@apps/forge/spell-designer/parts";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

const { OdysseyModelControllerType: Values } = KotOR;
/** How far the handles stand from the part, as a share of how far the camera does. The one for width is further out, so they never cover each other. */
const AIM = 0.13;
const WIDTH = 0.19;
const FAN_STEPS = 24;
/** What one press of an arrow key does. */
const KEY_METRES = 0.05;
const KEY_TURN = Math.PI / 36;

type Grip = "move" | "aim" | "width";
const GRIPS: Record<Grip, { label: string; title: string }> = {
  move: { label: "Move", title: "Drag to put the part elsewhere" },
  aim: { label: "Aim", title: "Drag to say which way its particles go" },
  width: { label: "Width", title: "Drag to say how wide it sprays" },
};

interface Look { place: Vector3; turn: Quaternion; spread: number }

/** Handles over the stage for the selected part: where it is, which way it points and how wide it sprays. */
export function StageHandles({ tab, part }: { tab: TabSpellDesignerState; part: EffectPart }) {
  const { stage, odysseyModel: model } = tab;
  const { node, kind } = part;
  const boxRef = useRef<HTMLDivElement>(null);
  const linesRef = useRef<SVGPathElement>(null);
  const wayRef = useRef<SVGPathElement>(null);
  const gripRefs = useRef<Partial<Record<Grip, HTMLButtonElement | null>>>({});
  /** What is being dragged, until it is let go. */
  const draft = useRef<Partial<Look>>({});
  /** Where the effect last was, for while there is none to be seen. */
  const root = useRef<Matrix4 | undefined>(undefined);
  const parent = useRef<Matrix4 | undefined>(undefined);

  const sprays = kind === "stream" || kind === "burst";
  const isTurning = readValue(model, node, Values.Orientation).changes.length > 0;
  const grips: Grip[] = ["move", ...(sprays && !isTurning ? ["aim" as const] : []), ...(sprays && !isTurning && !readValue(model, node, Values.Spread).changes.length ? ["width" as const] : [])];

  const look = (): Look => {
    const { animation } = tab;
    const keys = animation ? keysIn(animation, node, Values.Position) : [];
    const [x, y, z] = keys.length ? valueAt(keys, tab.playheadHere ?? 0) : [node.position.x, node.position.y, node.position.z];
    const turn = new Quaternion(node.quaternion.x, node.quaternion.y, node.quaternion.z, node.quaternion.w);
    return { place: new Vector3(x, y, z), turn, spread: readValue(model, node, Values.Spread).rest?.[0] ?? 0, ...draft.current };
  };
  /** All there is to draw and drag by, while the part can be seen. */
  const view = () => {
    const [camera, box] = [stage?.lens, boxRef.current];
    if (!camera || !box || !parent.current) return undefined;
    const now = look();
    const origin = now.place.clone().applyMatrix4(parent.current);
    const { elements } = camera.matrixWorld;
    const away = origin.distanceTo(new Vector3(elements[12], elements[13], elements[14]));
    return { ...now, camera, origin, width: box.clientWidth, height: box.clientHeight, away, parent: parent.current, direction: directionOf(parent.current, now.turn) };
  };

  const draw = useRef<() => void>(() => {});
  draw.current = () => {
    const found = stage?.findPart(KotOR.modelName(model), model.rootNode.name, node.name);
    if (found) root.current = found.root;
    // A part that was just added is not on the stage before the next time round.
    parent.current = found?.parent ?? (root.current && restingParent(node, root.current));
    const seen = view();
    const points: Partial<Record<Grip, Vector3>> = {};
    let lines = "";
    let way = "";
    if (seen) {
      const path = (at: Vector3[]) => at.map((point) => toScreen(point, seen.camera, seen.width, seen.height)).filter(Boolean).map((p, i) => `${i ? "L" : "M"}${p!.x.toFixed(1)} ${p!.y.toFixed(1)}`).join("");
      const keys = tab.animation ? keysIn(tab.animation, node, Values.Position) : [];
      if (keys.length > 1) way = path(keys.map(({ values: [x, y, z] }) => new Vector3(x, y, z).applyMatrix4(seen.parent)));
      const { origin, direction, camera, away, spread, width, height } = seen;
      points.move = origin;
      if (sprays) {
        const half = Math.min(Math.PI, spread / 2);
        const far = (share: number) => away * share;
        [points.aim] = fan(origin, direction, far(AIM), camera, [0]);
        [points.width] = fan(origin, direction, far(WIDTH), camera, [half]);
        const edge = fan(origin, direction, far(WIDTH), camera, Array.from({ length: FAN_STEPS + 1 }, (_, i) => (i / FAN_STEPS * 2 - 1) * half));
        lines = path([origin, points.aim]) + (half >= Math.PI - 0.01 ? path(edge) : path([origin, ...edge, origin]));
      }
    }
    linesRef.current?.setAttribute("d", lines);
    wayRef.current?.setAttribute("d", way);
    for (const grip of ["move", "aim", "width"] as const) {
      const el = gripRefs.current[grip];
      const at = seen && points[grip] && toScreen(points[grip], seen.camera, seen.width, seen.height);
      if (!el) continue;
      el.style.visibility = at ? "" : "hidden";
      if (at) el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    }
  };
  useEffect(() => {
    let frame = 0;
    const each = () => {
      draw.current();
      frame = requestAnimationFrame(each);
    };
    each();
    return () => cancelAnimationFrame(frame);
  }, []);

  const label = (grip: Grip) => `${GRIPS[grip].label} ${node.name}`;
  const edit = (now: Partial<Look>, was: Look) => () => {
    // One that moves goes its whole way from somewhere else.
    if (now.place) setRestValue(node, Values.Position, [node.position.x + now.place.x - was.place.x, node.position.y + now.place.y - was.place.y, node.position.z + now.place.z - was.place.z].map((each) => Number(each.toFixed(4))));
    if (now.turn) KotOR.setNodeRestOrientation(node, now.turn);
    if (now.spread !== undefined) setRestValue(node, Values.Spread, [now.spread]);
  };
  const press = (e: React.PointerEvent, grip: Grip) => {
    const seen = view();
    const box = boxRef.current?.getBoundingClientRect();
    if (!seen || !box) return;
    const { place, turn, spread, origin, direction, camera, away, width, height } = seen;
    const was = { place, turn, spread };
    const held = seen.parent.clone();
    const back = held.clone().invert();
    follow(e, (_dx, _dy, to) => {
      const at = { x: to.clientX - box.left, y: to.clientY - box.top };
      if (grip === "move") draft.current = { place: fromScreen(at, origin, camera, width, height).applyMatrix4(back) };
      else if (grip === "aim") {
        const way = fromScreen(at, fan(origin, direction, away * AIM, camera, [0])[0], camera, width, height).sub(origin);
        if (way.lengthSq() > 1e-6) draft.current = { turn: aimed(held, turn, way) };
      } else draft.current = { spread: spreadAt(at, origin, direction, away * WIDTH, camera, width, height) };
    }, (stays) => {
      const now = draft.current;
      draft.current = {};
      if (stays && Object.keys(now).length) tab.drop(label(grip), edit(now, was), node);
    });
  };
  const onKeyDown = (e: React.KeyboardEvent, grip: Grip) => {
    const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key] ?? [0, 0];
    const seen = x || y ? view() : undefined;
    if (!seen) return;
    e.preventDefault();
    e.stopPropagation();
    const { elements } = seen.camera.matrixWorld;
    const by = new Vector3(elements[0], elements[1], elements[2]).multiplyScalar(x).add(new Vector3(elements[4], elements[5], elements[6]).multiplyScalar(y));
    const now: Partial<Look> = grip === "move" ? { place: seen.origin.clone().addScaledVector(by, KEY_METRES).applyMatrix4(seen.parent.clone().invert()) }
      : grip === "aim" ? { turn: aimed(seen.parent, seen.turn, seen.direction.clone().addScaledVector(by, KEY_TURN)) }
        : { spread: Math.min(Math.PI * 2, Math.max(0, seen.spread + (x + y) * KEY_TURN)) };
    tab.editModel(`handle:${grip}:${node.uuid}`, label(grip), edit(now, seen), "look", node);
  };

  return (
    <div className="stage-handles" ref={boxRef}>
      <svg aria-hidden="true"><path ref={linesRef} /><path ref={wayRef} className="stage-handles__way" /></svg>
      {grips.map((grip) => (
        <button
          key={grip} type="button" ref={(el) => { gripRefs.current[grip] = el; }} className={`stage-handles__grip is-${grip}`} title={GRIPS[grip].title}
          aria-label={`${label(grip)}. Use the arrow keys`} onPointerDown={(e) => press(e, grip)} onKeyDown={(e) => onKeyDown(e, grip)}
        >
          <span>{GRIPS[grip].label}</span>
        </button>
      ))}
    </div>
  );
}
