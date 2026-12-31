import React, { useState } from "react";
import { clamp, follow, useWidth } from "@apps/forge/components/tabs/tab-spell-designer/dragging";
import { cssColor, GraphDot } from "@apps/forge/components/tabs/tab-spell-designer/CurveGraph";
import { ForgeButton } from "@apps/forge/components/ui";
import * as KotOR from "@apps/forge/KotOR";
import { topOf } from "@apps/forge/spell-designer/curves";
import { readValue, setRestValue } from "@apps/forge/spell-designer/parts";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

const { OdysseyModelControllerType: Values } = KotOR;
const TALL = 56;
const EDGE = 7;
/** What a part has as the moment its particles are new when it has none: they then go straight from new to old. */
const STRAIGHT = 255;
const AGES = ["new", "midway", "at the end"];
const COLORS = [Values.ColorStart, Values.ColorMid, Values.ColorEnd];
const SIZES = [Values.SizeStart, Values.SizeMid, Values.SizeEnd];
const OPACITIES = [Values.AlphaStart, Values.AlphaMid, Values.AlphaEnd];
const WHENS = [Values.PercentStart, Values.PercentMid, Values.PercentEnd];

const PLOTS = [
  { label: "Size", unit: "m", types: SIZES, scale: 1 },
  { label: "Opacity", unit: "%", types: OPACITIES, scale: 100, max: 100 },
];

/** How a particle's size, opacity and colour go from when it is new until it is gone. The games keep three points of each, and one middle for all. */
export function LifeGraph({ tab, node }: { tab: TabSpellDesignerState; node: KotOR.OdysseyModelNode }) {
  const [ref, width] = useWidth<HTMLDivElement>(300);
  /** What is being dragged, until it is let go. */
  const [drag, setDrag] = useState<{ type: number; value: number; middle: number; high: number }>();
  const all = (type: number) => {
    const { rest, changes } = readValue(tab.odysseyModel, node, type);
    const keys = changes.flatMap((change) => change.keys);
    // One that changes as the effect plays is drawn as the most it is, and has a graph of its own.
    return { isFixed: keys.length > 0, values: keys.length ? keys.reduce((a, b) => (Math.hypot(...b.values) > Math.hypot(...a.values) ? b : a)).values : rest };
  };
  const one = (type: number, otherwise = 0) => (drag?.type === type ? drag.value : all(type).values?.[0] ?? otherwise);
  if (one(Values.LifeExp, -1) < 0) return <p className="part-details__say">It stays as it is when new, since it lives as long as the effect does.</p>;

  const isStraight = one(WHENS[0], STRAIGHT) >= STRAIGHT - 0.5;
  const whens = isStraight ? [0, 0.5, 1] : [one(WHENS[0]), drag?.middle ?? one(WHENS[1], 0.5), one(WHENS[2], 1)];
  const points = isStraight ? [0, 2] : [0, 1, 2];
  const inside = Math.max(1, width - EDGE * 2);
  const xOf = (when: number) => EDGE + clamp(when, 0, 1) * inside;
  const colors = COLORS.map((type) => all(type).values ?? [1, 1, 1]);
  const shades = points.map((i) => `${cssColor(colors[i], clamp(one(OPACITIES[i]), 0, 1))} ${clamp(whens[i], 0, 1) * 100}%`);

  const commit = (label: string, type: number, value: number, middle: number | undefined, key?: string) => {
    const edit = () => {
      setRestValue(node, type, [value]);
      if (middle !== undefined) setRestValue(node, WHENS[1], [middle]);
    };
    if (key) tab.editModel(`life:${key}:${node.uuid}`, label, edit, "look", node);
    else tab.drop(label, edit, node);
  };

  return (
    <div className="life-graph" ref={ref}>
      <div className="life-graph__colors" style={{ marginInline: EDGE, background: `linear-gradient(to right, ${shades.join(", ")})` }} title="Colour and opacity, from new until gone" />
      {PLOTS.map(({ label, unit, types, scale, max }) => {
        const values = types.map((type) => one(type) * scale);
        const high = types.includes(drag?.type ?? NaN) ? drag!.high : max ?? topOf(Math.max(...points.map((i) => values[i])));
        const yOf = (value: number) => EDGE + (1 - clamp(value / high, 0, 1)) * (TALL - EDGE * 2);
        const [first, last] = [points[0], points[points.length - 1]];
        const line = [[EDGE, values[first]], ...points.map((i) => [xOf(whens[i]), values[i]]), [EDGE + inside, values[last]]];
        const say = `${label} of ${node.name}`;
        const tidy = (value: number) => Number(clamp(value, 0, high).toPrecision(3)) / scale;
        const isMiddleFixed = all(WHENS[1]).isFixed;
        const middleAt = (when: number) => Number(clamp(when, whens[0] + 0.01, whens[2] - 0.01).toFixed(2));
        return (
          <div key={label} className="life-graph__plot">
            <span className="life-graph__label">{label}<span>{Number(high.toFixed(3))} {unit}</span></span>
            <svg width="100%" height={TALL} role="group" aria-label={`${label} over a particle's life`}>
              <rect className="graph__back" x={EDGE} y={EDGE} width={inside} height={TALL - EDGE * 2} />
              {!isStraight && <line className="graph__zero" x1={xOf(whens[1])} x2={xOf(whens[1])} y1={EDGE} y2={TALL - EDGE} />}
              <polyline className="graph__line is-0" points={line.map(([x, y]) => `${x.toFixed(1)},${yOf(y).toFixed(1)}`).join(" ")} />
              {points.filter((i) => !all(types[i]).isFixed).map((i) => {
                const type = types[i];
                const canSlide = i === 1 && !isMiddleFixed;
                return (
                  <GraphDot
                    key={type} x={xOf(whens[i])} y={yOf(values[i])} value={values[i]} className="is-0" name={`${label}, ${AGES[i]}`}
                    text={`${Number(values[i].toFixed(3))} ${unit}, ${AGES[i]}${i === 1 ? ` at ${Math.round(whens[1] * 100)}% of its life` : ""}`}
                    onPointerDown={(e) => {
                      let next = { type, value: values[i] / scale, middle: whens[1], high };
                      follow(e, (dx, dy) => {
                        next = { type, value: tidy(values[i] - dy / (TALL - EDGE * 2) * high), middle: canSlide ? middleAt(whens[1] + dx / inside) : whens[1], high };
                        setDrag(next);
                      }, (stays) => {
                        setDrag(undefined);
                        if (stays) commit(say, type, next.value, canSlide ? next.middle : undefined);
                      });
                    }}
                    onKeyDown={(e) => {
                      const up = { ArrowUp: 1, ArrowDown: -1 }[e.key];
                      const along = canSlide ? { ArrowLeft: -0.05, ArrowRight: 0.05 }[e.key] : undefined;
                      if (!up && !along) return;
                      e.preventDefault();
                      commit(say, type, up ? tidy(values[i] + up * high / (e.shiftKey ? 10 : 50)) : values[i] / scale, along ? middleAt(whens[1] + along) : undefined, String(type));
                    }}
                  />
                );
              })}
            </svg>
          </div>
        );
      })}
      {isStraight && (
        <p className="part-details__say">
          It goes straight from new to the end, so Midway does nothing.{" "}
          <ForgeButton size="sm" onClick={() => tab.drop(`Midway of ${node.name}`, () => WHENS.forEach((type, i) => setRestValue(node, type, [i / 2])), node)}>Use Midway</ForgeButton>
        </p>
      )}
    </div>
  );
}
