import React, { useState } from "react";
import { clamp, follow, snap, SNAP, timeStep, useWidth } from "@apps/forge/components/tabs/tab-spell-designer/dragging";
import { topOf, valueAt, type CurveKey } from "@apps/forge/spell-designer/curves";

const TALL = 84;
const STRIP = 26;
/** Around the graph, so that a dot at its edge is seen whole. */
const EDGE = 7;
/** Pixels for each key, under which the dots are small. */
const CROWDED = 14;
const AXES = ["X", "Y", "Z"];

export const cssColor = (values: readonly number[], times = 1): string => `rgb(${values.map((each) => Math.round(clamp(each * times, 0, 1) * 255)).join(" ")})`;

export interface GraphDotProps {
  name: string;
  x: number;
  y: number;
  /** Said of where it is. */
  text: string;
  value: number;
  isPicked?: boolean;
  /** One of so many that they would cover each other. */
  isSmall?: boolean;
  className?: string;
  fill?: string;
  onPointerDown: (e: React.PointerEvent) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onFocus?: () => void;
}

/** A point of a graph, to drag or to move with the arrow keys. */
export function GraphDot({ name, x, y, text, value, isPicked, isSmall, className = "", fill, ...on }: GraphDotProps) {
  return (
    <circle
      className={`graph__dot ${className}${isPicked ? " is-picked" : ""}`} cx={x} cy={y} r={isSmall && !isPicked ? 2.5 : 5} style={{ fill }}
      tabIndex={0} role="slider" aria-label={name} aria-valuenow={Number(value.toFixed(3))} aria-valuetext={text} {...on}
    >
      <title>{text}</title>
    </circle>
  );
}

export interface CurveGraphProps {
  name: string;
  keys: readonly CurveKey[];
  /** Of the animation, in seconds. */
  length: number;
  isColor?: boolean;
  /** What one of the file's is worth in what is shown. */
  scale?: number;
  min?: number;
  max?: number;
  unit?: string;
  /** The key that is looked at. */
  picked?: number;
  onPick: (index: number | undefined) => void;
  /** A moment to mark. */
  now?: number;
  /** `isTyped` when it came from a key, and more may follow. */
  onCommit: (keys: CurveKey[], isTyped?: boolean) => void;
}

/** A value over the length of an animation. Its keys can be dragged, and a double click makes one. */
export function CurveGraph({ name, keys: given, length, isColor, scale = 1, min, max, unit = "", picked, onPick, now, onCommit }: CurveGraphProps) {
  const [ref, width] = useWidth<HTMLDivElement>(300);
  const [drag, setDrag] = useState<{ keys: CurveKey[]; low: number; high: number }>();
  const keys = drag?.keys ?? given;
  const shown = keys.flatMap(({ values }) => values.map((value) => value * scale));
  // The scale keeps still under the pointer.
  const high = drag?.high ?? max ?? topOf(Math.max(...shown));
  const low = drag?.low ?? min ?? (Math.min(...shown) < 0 ? -topOf(-Math.min(...shown)) : 0);
  const tall = isColor ? STRIP : TALL;
  const inside = Math.max(1, width - EDGE * 2);
  const xOf = (time: number) => EDGE + (length > 0 ? time / length : 0) * inside;
  const yOf = (value: number) => EDGE + (1 - (value * scale - low) / (high - low)) * (tall - EDGE * 2);
  const lines = isColor ? [] : keys[0].values.map((_, i) => [
    [EDGE, keys[0]] as const, ...keys.map((key) => [xOf(key.time), key] as const), [EDGE + inside, keys[keys.length - 1]] as const,
  ].map(([x, { values }]) => `${x.toFixed(1)},${yOf(values[i]).toFixed(1)}`).join(" "));

  /** `key` at another time and value, kept between those beside it. */
  const moved = (index: number, axis: number, time: number, value?: number): CurveKey[] => {
    const key = given[index];
    const [least, most] = [given[index - 1]?.time, given[index + 1]?.time];
    const at = clamp(time, least === undefined ? 0 : least + 0.001, most === undefined ? length : most - 0.001);
    const values = value === undefined ? key.values : key.values.map((each, i) => (i === axis ? Number(clamp(value, low, high).toPrecision(3)) / scale : each));
    return given.map((each, i) => (i === index ? { ...key, time: at, values } : each));
  };
  const start = (e: React.PointerEvent, index: number, axis: number) => {
    onPick(index);
    const { time, values } = given[index];
    let next: CurveKey[] = [...given];
    follow(e, (dx, dy) => {
      next = moved(index, axis, dx === 0 ? time : snap(time + dx / inside * length), isColor || !dy ? undefined : values[axis] * scale - dy / (tall - EDGE * 2) * (high - low));
      setDrag({ keys: next, low, high });
    }, (stays) => {
      setDrag(undefined);
      if (stays) onCommit(next);
    });
  };
  const remove = (index: number) => {
    onPick(undefined);
    onCommit(given.filter((_, i) => i !== index));
  };
  const onKeyDown = (e: React.KeyboardEvent, index: number, axis: number) => {
    const { time, values } = given[index];
    const by = timeStep(e);
    const up = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (by) onCommit(moved(index, axis, snap(time + by)), true);
    else if (up && !isColor) onCommit(moved(index, axis, time, values[axis] * scale + up * (high - low) / (e.shiftKey ? 10 : 50)), true);
    else if ((e.key === "Delete" || e.key === "Backspace") && given.length > 1) remove(index);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="graph" ref={ref}>
      <svg
        width="100%" height={tall} role="group" aria-label={name}
        onDoubleClick={(e) => {
          const time = snap(clamp((e.clientX - e.currentTarget.getBoundingClientRect().left - EDGE) / inside, 0, 1) * length);
          if (!given.some((key) => Math.abs(key.time - time) < SNAP / 2)) onCommit([...given, { time, values: valueAt(given, time) }]);
        }}
      >
        <title>Double-click to add a point</title>
        <rect className="graph__back" x={EDGE} y={isColor ? EDGE - 2 : EDGE} width={inside} height={isColor ? tall - EDGE * 2 + 4 : tall - EDGE * 2} />
        {isColor && (
          <foreignObject x={EDGE} y={EDGE - 2} width={inside} height={tall - EDGE * 2 + 4}>
            <div className="graph__colors" style={{ background: `linear-gradient(to right, ${keys.map(({ time, values }) => `${cssColor(values)} ${length > 0 ? time / length * 100 : 0}%`).join(", ")}${keys.length === 1 ? `, ${cssColor(keys[0].values)}` : ""})` }} />
          </foreignObject>
        )}
        {!isColor && low < 0 && <line className="graph__zero" x1={EDGE} x2={EDGE + inside} y1={yOf(0)} y2={yOf(0)} />}
        {lines.map((points, i) => <polyline key={i} className={`graph__line is-${i}`} points={points} />)}
        {now !== undefined && <line className="graph__now" x1={xOf(now)} x2={xOf(now)} y1={0} y2={tall} />}
        {keys.map(({ time, values }, index) => (isColor ? [values[0]] : values).map((value, axis) => (
          <GraphDot
            key={`${index}:${axis}`} x={xOf(time)} y={isColor ? tall / 2 : yOf(value)} value={isColor ? time : value * scale} isPicked={picked === index} isSmall={inside / keys.length < CROWDED}
            className={isColor ? "is-color" : `is-${axis}`} fill={isColor ? cssColor(values) : undefined}
            name={`${name}${values.length > 1 && !isColor ? ` ${AXES[axis]}` : ""}, point ${index + 1} of ${keys.length}`}
            text={`${Number(time.toFixed(3))} s${isColor ? "" : `: ${Number((value * scale).toFixed(3))}${unit && ` ${unit}`}`}`}
            onPointerDown={(e) => start(e, index, axis)} onFocus={() => onPick(index)} onKeyDown={(e) => onKeyDown(e, index, axis)}
          />
        )))}
      </svg>
      <div className="graph__scale" aria-hidden="true">
        <span>0 s</span>
        {!isColor && <span>{low < 0 ? `${low} to ${high} ${unit}` : `${high} ${unit} at the top`}</span>}
        <span>{Number(length.toFixed(2))} s</span>
      </div>
    </div>
  );
}
