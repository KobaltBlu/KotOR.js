import React, { useEffect, useRef } from "react";
import { Vector3, type Matrix4 } from "@math";
import { follow } from "@apps/forge/components/tabs/tab-spell-designer/dragging";
import * as KotOR from "@apps/forge/KotOR";
import { middleOf, type Place } from "@apps/forge/spell-designer/editLayers";
import { fromScreen, toScreen } from "@apps/forge/spell-designer/handles";
import { topsOf, type Layer } from "@apps/forge/spell-designer/layers";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

/** What one press of an arrow key does, in meters. */
const STEP = 0.05;

/** The handle over the stage that moves a whole layer. */
export function LayerHandle({ tab, layer }: { tab: TabSpellDesignerState; layer: Layer }) {
  const { stage, odysseyModel: model } = tab;
  const boxRef = useRef<HTMLDivElement>(null);
  const gripRef = useRef<HTMLButtonElement>(null);
  /** What is being dragged, until it is let go. */
  const draft = useRef<Vector3>(undefined);
  /** Where the effect last was, for while there is none to be seen. */
  const root = useRef<Matrix4>(undefined);

  const view = () => {
    const [camera, box] = [stage?.lens, boxRef.current];
    const top = topsOf(model, layer)[0];
    root.current = (top && stage?.findPart(KotOR.modelName(model), model.rootNode.name, top.name)?.root) ?? root.current;
    if (!camera || !box || !root.current) return undefined;
    const place = draft.current ?? new Vector3(...tab.placeOfLayer(layer));
    const middle = new Vector3(...middleOf(model, layer));
    return { camera, middle, place, root: root.current, width: box.clientWidth, height: box.clientHeight, origin: place.clone().add(middle).applyMatrix4(root.current) };
  };

  const draw = useRef<() => void>(() => {});
  draw.current = () => {
    const seen = view();
    const at = seen && toScreen(seen.origin, seen.camera, seen.width, seen.height);
    if (!gripRef.current) return;
    gripRef.current.style.visibility = at ? "" : "hidden";
    if (at) gripRef.current.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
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

  const put = (to: Vector3, isStep: boolean): void => tab.placeLayer(layer.name, [to.x, to.y, to.z].map((each) => Number(each.toFixed(4))) as unknown as Place, isStep);
  const onPointerDown = (e: React.PointerEvent) => {
    const seen = view();
    const box = boxRef.current?.getBoundingClientRect();
    if (!seen || !box) return;
    const back = seen.root.clone().invert();
    follow(e, (_dx, _dy, to) => {
      draft.current = fromScreen({ x: to.clientX - box.left, y: to.clientY - box.top }, seen.origin, seen.camera, seen.width, seen.height).applyMatrix4(back).sub(seen.middle);
    }, (stays) => {
      const to = draft.current;
      draft.current = undefined;
      if (stays && to) put(to, true);
    });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key] ?? [0, 0];
    const seen = x || y ? view() : undefined;
    if (!seen) return;
    e.preventDefault();
    e.stopPropagation();
    const { elements } = seen.camera.matrixWorld;
    const by = new Vector3(elements[0], elements[1], elements[2]).multiplyScalar(x).add(new Vector3(elements[4], elements[5], elements[6]).multiplyScalar(y));
    put(seen.origin.clone().addScaledVector(by, STEP).applyMatrix4(seen.root.clone().invert()).sub(seen.middle), false);
  };

  return (
    <div className="stage-handles" ref={boxRef}>
      <button ref={gripRef} type="button" className="stage-handles__grip" title="Drag to put the layer elsewhere" aria-label={`Move ${layer.name}. Use the arrow keys`} onPointerDown={onPointerDown} onKeyDown={onKeyDown}>
        <span>Move</span>
      </button>
    </div>
  );
}
