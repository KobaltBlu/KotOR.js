import React, { useEffect, useRef, useState } from "react";
import { clamp, follow, snap, timeStep, useWidth } from "@apps/forge/components/tabs/tab-spell-designer/dragging";
import { ForgeSelect } from "@apps/forge/components/ui";
import * as KotOR from "@apps/forge/KotOR";
import { moveSpan, SHORTEST_SPAN, spanOf, type PartSpan } from "@apps/forge/spell-designer/curves";
import { burstsOf, readValue, setBurst, type EffectPart } from "@apps/forge/spell-designer/parts";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

const { OdysseyModelControllerType: Values } = KotOR;
/** Room after the end, as a share of the length, to drag it later. */
const ROOM = 0.15;
const SHORTEST = 0.1;

type Grip = "move" | "from" | "to";
interface Drag { what: string; from: number; to: number; scale: number }

function Playhead({ tab, scale }: { tab: TabSpellDesignerState; scale: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const isMoving = tab.held === undefined && !!tab.stage?.isPlaying && !tab.stage.paused;
  useEffect(() => {
    let frame = 0;
    const place = () => {
      const at = tab.playheadHere;
      if (ref.current) {
        ref.current.style.visibility = at === undefined ? "hidden" : "";
        ref.current.style.transform = `translateX(${(at ?? 0) * scale}px)`;
      }
      if (isMoving) frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  });
  return <div className="spell-timeline__over" aria-hidden="true"><div ref={ref} className="spell-timeline__playhead" /></div>;
}

/** The parts of the effect in time. A bar is dragged to another time, and its ends to stretch it. */
export function EffectTimeline({ tab }: { tab: TabSpellDesignerState }) {
  const [track, width] = useWidth<HTMLDivElement>(600);
  const root = useRef<HTMLElement>(null);
  const [drag, setDrag] = useState<Drag>();
  const { animation, odysseyModel: model, part: picked } = tab;

  useEffect(() => {
    root.current?.querySelector(".effect-timeline__row.is-picked")?.scrollIntoView({ block: "nearest" });
  }, [picked?.node.uuid]);

  if (!animation) return null;
  const { length } = animation;
  const until = drag?.what === "end" ? drag.to : length;
  // The ruler keeps still under the pointer.
  const scale = drag?.scale ?? width / (Math.max(SHORTEST, length) * (1 + ROOM));
  const step = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10].find((each) => each * scale >= 45) ?? 10;
  const at = tab.playheadHere ?? 0;

  const slide = (span: { from: number; to: number }, grip: Grip, by: number) => {
    const { from, to } = span;
    if (grip === "from") return { from: clamp(snap(from + by), 0, to - SHORTEST_SPAN), to };
    if (grip === "to") return { from, to: clamp(snap(to + by), from + SHORTEST_SPAN, length) };
    const start = clamp(snap(from + by), 0, length - (to - from));
    return { from: start, to: start + to - from };
  };
  const press = (e: React.PointerEvent, { node }: EffectPart, span: PartSpan, grip: Grip) => {
    e.stopPropagation();
    tab.select(node.name);
    let next = { from: span.from, to: span.to };
    follow(e, (dx) => {
      next = slide(span, grip, dx / scale);
      setDrag({ what: node.name, ...next, scale });
    }, (stays) => {
      setDrag(undefined);
      if (stays) tab.drop(`Time of ${node.name}`, () => moveSpan(model, animation, node, next.from, next.to), node);
    });
  };
  const bursts = burstsOf(model).filter((burst) => burst.animation === animation);
  const pressBurst = (e: React.PointerEvent, name: string, burst: typeof bursts[number]) => {
    tab.select(name);
    let time = burst.time;
    follow(e, (dx) => {
      time = clamp(snap(burst.time + dx / scale), 0, length);
      setDrag({ what: `burst ${burst.index}`, from: time, to: time, scale });
    }, (stays) => {
      setDrag(undefined);
      if (stays) tab.drop("Time of the bursts", () => setBurst(burst, time));
    });
  };
  const seek = (e: { clientX: number }, on: Element) => tab.seek((e.clientX - on.getBoundingClientRect().left) / scale);
  const setEnd = (seconds: number, key?: string) => {
    const edit = () => KotOR.setAnimationTiming(animation, { length: seconds });
    if (key) tab.editModel(key, `Length of ${animation.name}`, edit, "none");
    else tab.drop(`Length of ${animation.name}`, edit);
  };

  const bars = (part: EffectPart) => {
    const { node, kind } = part;
    const life = Math.max(0, readValue(model, node, Values.LifeExp).rest?.[0] ?? 0);
    if (kind === "burst") {
      if (!bursts.length) return <span className="spell-timeline__empty">Never goes off here</span>;
      return bursts.map((burst) => {
        const time = drag?.what === `burst ${burst.index}` ? drag.from : burst.time;
        return (
          <React.Fragment key={burst.index}>
            <span className="effect-timeline__fade" style={{ left: time * scale, width: life * scale }} />
            <button
              type="button" className="effect-timeline__burst" style={{ left: time * scale }}
              title="Drag to say when it goes off. Every burst of the effect goes off then" aria-label={`${node.name} goes off at ${time.toFixed(2)} s`}
              onPointerDown={(e) => pressBurst(e, node.name, burst)} onClick={() => tab.select(node.name)}
              onKeyDown={(e) => {
                const by = timeStep(e);
                if (!by) return;
                e.preventDefault();
                tab.editModel(`burst:${animation.name}:${burst.index}`, "Time of the bursts", () => setBurst(burst, clamp(snap(burst.time + by), 0, length)), "none");
              }}
            />
          </React.Fragment>
        );
      });
    }
    const span = spanOf(model, animation, node);
    if (!span) return <span className="spell-timeline__empty">{kind === "point" || kind === "end" ? "Keeps still" : "Shows nothing"}</span>;
    const { from, to } = drag?.what === node.name ? drag : span;
    const wide = Math.max(4, (to - from) * scale);
    const long = span.to - span.from;
    const outline = span.amounts.map(({ time, amount }) => `${((time - span.from) / long * 100).toFixed(2)},${(18 - amount * 16).toFixed(2)}`).join(" ");
    return (
      <>
        {to < length && kind !== "point" && kind !== "shape" && kind !== "light" && <span className="effect-timeline__fade" style={{ left: to * scale, width: life * scale }} />}
        <button
          type="button" className={`effect-timeline__bar${kind === "point" ? " is-moving" : ""}`} style={{ left: from * scale, width: wide }}
          title={`${kind === "point" ? "Moves" : "Shows"} from ${from.toFixed(2)} to ${to.toFixed(2)} s. Drag to move it, or its ends to stretch it`}
          aria-label={`${node.name}, from ${from.toFixed(2)} to ${to.toFixed(2)} s. Left and right move it, with Alt they move its end`}
          onPointerDown={(e) => press(e, part, span, "move")} onClick={() => tab.select(node.name)}
          onKeyDown={(e) => {
            const by = timeStep(e);
            if (!by || e.ctrlKey || e.metaKey) return;
            e.preventDefault();
            const next = slide(span, e.altKey ? "to" : "move", by);
            tab.editModel(`span:${node.uuid}`, `Time of ${node.name}`, () => moveSpan(model, animation, node, next.from, next.to), "look", node);
          }}
        >
          {outline && <svg viewBox="0 0 100 18" preserveAspectRatio="none" aria-hidden="true"><polygon points={`0,18 ${outline} 100,18`} /></svg>}
        </button>
        {(["from", "to"] as const).map((grip) => (
          <span key={grip} className="effect-timeline__end" style={{ left: (grip === "from" ? from : to) * scale }} aria-hidden="true" onPointerDown={(e) => press(e, part, span, grip)} />
        ))}
      </>
    );
  };

  return (
    <section className="spell-timeline effect-timeline" aria-label="Timeline" ref={root}>
      <div className="spell-timeline__lanes">
        <div className="spell-timeline__lane is-ruler">
          <span className="spell-timeline__name">
            {model.animations.length > 1 ? (
              <ForgeSelect aria-label="Animation" value={animation.name} onChange={(e) => tab.setAnimation(e.target.value)}>
                {model.animations.map(({ name }) => <option key={name} value={name}>{name}</option>)}
              </ForgeSelect>
            ) : "Seconds"}
          </span>
          <div className="spell-timeline__track" ref={track}>
            <div
              className="spell-timeline__ruler" role="slider" tabIndex={0} aria-label="Playhead" title="Drag to look at any moment"
              aria-valuemin={0} aria-valuemax={length} aria-valuenow={Number(at.toFixed(2))} aria-valuetext={`${at.toFixed(2)} seconds`}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                const on = e.currentTarget;
                seek(e, on);
                follow(e, (_dx, _dy, to) => seek(to, on), () => {});
              }}
              onKeyDown={(e) => {
                const by = timeStep(e);
                const to = by ? at + by : { Home: 0, End: length }[e.key];
                if (to === undefined) return;
                e.preventDefault();
                tab.seek(to);
              }}
            >
              {Array.from({ length: Math.floor(width / scale / step) + 1 }, (_, i) => <span key={i} style={{ left: i * step * scale }}>{Number((i * step).toFixed(2))}</span>)}
            </div>
            <button
              type="button" className="effect-timeline__stop" style={{ left: until * scale }} title="The end of the effect. Drag it to change how long it is"
              aria-label={`End, at ${until.toFixed(2)} s`}
              onPointerDown={(e) => {
                e.stopPropagation();
                let to = length;
                follow(e, (dx) => {
                  to = Math.max(SHORTEST, snap(length + dx / scale));
                  setDrag({ what: "end", from: 0, to, scale });
                }, (stays) => {
                  setDrag(undefined);
                  if (stays) setEnd(to);
                });
              }}
              onKeyDown={(e) => {
                const by = timeStep(e);
                if (!by) return;
                e.preventDefault();
                e.stopPropagation();
                setEnd(Math.max(SHORTEST, snap(length + by)), `length:${animation.name}`);
              }}
            >
              End
            </button>
          </div>
        </div>
        {tab.parts.map((part) => (
          <div
            key={part.node.uuid} role="group" aria-label={part.node.name}
            className={`spell-timeline__lane effect-timeline__row${picked?.node === part.node ? " is-picked" : ""}${tab.isSilent(part.node.name) ? " is-silent" : ""}`}
          >
            <button type="button" className="spell-timeline__name effect-timeline__name" tabIndex={-1} title={part.node.name} onClick={() => tab.select(part.node.name)}>{part.node.name}</button>
            <div className="spell-timeline__track">
              {bars(part)}
              <span className="effect-timeline__after" style={{ left: until * scale }} />
            </div>
          </div>
        ))}
        <Playhead tab={tab} scale={scale} />
      </div>
    </section>
  );
}
