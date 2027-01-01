import React, { useEffect, useRef, useState } from "react";
import { useTimelineZoom } from "@apps/forge/components/tabs/tab-spell-builder/timelineZoom";
import { clamp, follow, snap, timeStep, useWidth } from "@apps/forge/components/tabs/tab-spell-designer/dragging";
import { ForgeSelect } from "@apps/forge/components/ui";
import * as KotOR from "@apps/forge/KotOR";
import { moveSpan, SHORTEST_SPAN, spanOf, type PartSpan } from "@apps/forge/spell-designer/curves";
import { BEGINS, burstsOf, readValue, setBurst, type EffectPart } from "@apps/forge/spell-designer/parts";
import { partsIn, type Layer } from "@apps/forge/spell-designer/layers";
import { fadeOf, SETTING_LIMITS, settingsFor, timesOf } from "@apps/forge/spell-designer/layerSettings";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

const { OdysseyModelControllerType: Values } = KotOR;
/** Room after the end, as a share of the length, to drag it later. */
const ROOM = 0.15;
const SHORTEST = 0.1;

type Grip = "move" | "from" | "to";
interface Drag { what: string; from: number; to: number; scale: number }

function Playhead({ tab, scale, left }: { tab: TabSpellDesignerState; scale: number; left: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const isMoving = tab.held === undefined && !!tab.stage?.isPlaying && !tab.stage.paused;
  useEffect(() => {
    let frame = 0;
    const place = () => {
      const at = tab.playheadHere;
      if (ref.current) {
        ref.current.style.visibility = at === undefined ? "hidden" : "";
        ref.current.style.transform = `translateX(${(at ?? 0) * scale - left}px)`;
      }
      if (isMoving) frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  });
  return <div className="spell-timeline__over" aria-hidden="true"><div ref={ref} className="spell-timeline__playhead" /></div>;
}

/** When any of a layer shows in an animation. */
function shownIn(model: KotOR.OdysseyModel, animation: KotOR.OdysseyModelAnimation, layer: Layer): { from: number; to: number } | undefined {
  const spans = partsIn(model, layer).map((node) => spanOf(model, animation, node)).filter((span) => span !== undefined);
  return spans.length ? { from: Math.min(...spans.map(({ from }) => from)), to: Math.max(...spans.map(({ to }) => to)) } : undefined;
}

/** The layers of the effect in time, or the parts of one. A bar is dragged to another time, and its ends to stretch it. */
export function EffectTimeline({ tab }: { tab: TabSpellDesignerState }) {
  const [track, width] = useWidth<HTMLDivElement>(600);
  const root = useRef<HTMLElement>(null);
  const [drag, setDrag] = useState<Drag>();
  const { animation, odysseyModel: model, part: picked, isInParts, selectedLayer } = tab;

  useEffect(() => {
    root.current?.querySelector(".effect-timeline__row.is-picked")?.scrollIntoView({ block: "nearest" });
  }, [picked?.node.uuid, selectedLayer]);

  const length = animation?.length ?? 0;
  const until = drag?.what === "end" ? drag.to : length;
  const fitting = width / (Math.max(SHORTEST, length) * (1 + ROOM));
  const { zoom, left, inner, controls } = useTimelineZoom({ root, track, width, playhead: () => (tab.playheadHere ?? 0) * fitting, held: drag ? undefined : tab.held });
  // The ruler keeps still under the pointer.
  const scale = drag?.scale ?? fitting * zoom;

  if (!animation) return null;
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
    e.stopPropagation();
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
  /** From bar to bar. Tab only stops at that of what is selected, which would change on the way through otherwise. */
  const onUpDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const way = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!way || e.altKey || e.ctrlKey || e.metaKey) return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("button.effect-timeline__bar, .effect-timeline__burst")];
    const at = all.indexOf(e.target as HTMLElement);
    const next = at < 0 ? undefined : all[at + way];
    if (at >= 0) e.preventDefault();
    next?.focus();
    next?.click();
  };
  const deselect = () => (isInParts ? tab.select(undefined) : tab.selectLayer(undefined));
  /** From a press on the ruler, or where a track has nothing. */
  const pressTime = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const on = e.currentTarget;
    seek(e, on);
    follow(e, (_dx, _dy, to) => seek(to, on), () => {});
  };

  const bars = (part: EffectPart) => {
    const { node, kind } = part;
    const tabIndex = !picked || node === picked.node ? 0 : -1;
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
              onPointerDown={(e) => pressBurst(e, node.name, burst)} onClick={() => tab.select(node.name)} tabIndex={tabIndex}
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
    const long = span.to - span.from;
    const outline = span.amounts.map(({ time, amount }) => `${((time - span.from) / long * 100).toFixed(2)},${(18 - amount * 16).toFixed(2)}`).join(" ");
    return (
      <>
        {to < length && kind !== "point" && kind !== "shape" && kind !== "light" && <span className="effect-timeline__fade" style={{ left: to * scale, width: life * scale }} />}
        <button
          type="button" className={`effect-timeline__bar${kind === "point" ? " is-moving" : ""}`} style={{ left: from * scale, width: Math.max(4, (to - from) * scale) }}
          title={`${kind === "point" ? "Moves" : "Shows"} from ${from.toFixed(2)} to ${to.toFixed(2)} s. Drag to move it, or its ends to stretch it`}
          aria-label={`${node.name}, from ${from.toFixed(2)} to ${to.toFixed(2)} s. Left and right move it, with Alt they move its end`}
          onPointerDown={(e) => press(e, part, span, "move")} onClick={() => tab.select(node.name)} tabIndex={tabIndex}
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

  const layerBar = (layer: Layer) => {
    const { name } = layer;
    const times = animation.name.toLowerCase() === BEGINS ? timesOf(model, layer) : undefined;
    const offered = times ? settingsFor(model, layer) : undefined;
    if (!times || !offered?.has("starts")) {
      const shown = shownIn(model, animation, layer);
      if (!shown) return <span className="spell-timeline__empty">Shows nothing here</span>;
      return <span
        className="effect-timeline__bar is-fixed" onPointerDown={(e) => { e.stopPropagation(); tab.selectLayer(name); }} title="A spell says how long the effect lasts. Edit Parts can change when this shows" style={{ left: shown.from * scale, width: Math.max(4, (shown.to - shown.from) * scale) }} />;
    }
    const span = { from: times.starts, to: times.starts + times.lasts };
    const canStretch = offered.has("lasts");
    const [, latest] = SETTING_LIMITS.starts;
    const slideLayer = (grip: Grip, by: number) => {
      const long = span.to - span.from;
      if (grip === "from") return { from: clamp(snap(span.from + by), 0, span.to - SHORTEST_SPAN), to: span.to };
      if (grip === "to") return { from: span.from, to: clamp(snap(span.to + by), span.from + SHORTEST_SPAN, span.from + SETTING_LIMITS.lasts[1]) };
      const from = clamp(snap(span.from + by), 0, latest);
      return { from, to: from + long };
    };
    const settingsOf = (grip: Grip, next: typeof span) => ({ ...(grip !== "to" && { starts: next.from }), ...(grip !== "move" && { lasts: next.to - next.from }) });
    const pressBar = (e: React.PointerEvent, grip: Grip) => {
      e.stopPropagation();
      tab.selectLayer(name);
      let next = span;
      follow(e, (dx) => {
        next = slideLayer(grip, dx / scale);
        setDrag({ what: name, ...next, scale });
      }, (stays) => {
        setDrag(undefined);
        if (stays) void tab.changeLayer(name, settingsOf(grip, next), true);
      });
    };
    const { from, to } = drag?.what === name ? drag : span;
    const fade = fadeOf(model, layer);
    const label = canStretch ? `from ${from.toFixed(2)} to ${to.toFixed(2)} s` : `at ${from.toFixed(2)} s`;
    return (
      <>
        {fade > 0 && <span className="effect-timeline__fade" style={{ left: to * scale, width: fade * scale }} />}
        <button
          type="button" className="effect-timeline__bar is-layer" style={{ left: from * scale, width: Math.max(8, (to - from) * scale) }}
          title={`${canStretch ? "Shows" : "Goes off"} ${label}. Drag to move it${canStretch ? ", or its ends to stretch it" : ""}`}
          aria-label={`${name}, ${label}. Left and right move it${canStretch ? ", with Alt they move its end" : ""}`}
          onPointerDown={(e) => pressBar(e, "move")} onClick={() => tab.selectLayer(name)} tabIndex={!selectedLayer || name === selectedLayer ? 0 : -1}
          onKeyDown={(e) => {
            const by = timeStep(e);
            if (!by || e.ctrlKey || e.metaKey || (e.altKey && !canStretch)) return;
            e.preventDefault();
            const grip = e.altKey ? "to" : "move";
            void tab.changeLayer(name, settingsOf(grip, slideLayer(grip, by)));
          }}
        />
        {canStretch && (["from", "to"] as const).map((grip) => (
          <span key={grip} className="effect-timeline__end" style={{ left: (grip === "from" ? from : to) * scale }} aria-hidden="true" onPointerDown={(e) => pressBar(e, grip)} />
        ))}
      </>
    );
  };
  const rows = isInParts
    ? tab.shownParts.map((part) => ({ key: part.node.uuid, name: part.node.name, isPicked: picked?.node === part.node, isSilent: tab.isSilent(part.node.name), select: () => tab.select(part.node.name), bar: () => bars(part) }))
    : tab.layers.map((layer) => ({ key: layer.name, name: layer.name, isPicked: layer.name === selectedLayer, isSilent: tab.isLayerIn("silent", layer), select: () => tab.selectLayer(layer.name), bar: () => layerBar(layer) }));
  const needed = isInParts || tab.lasts ? "The end of the effect. Drag it to change how long it is" : "The end of the effect. Drag it to change how long it is, which is no less than its layers need";

  return (
    <section className="spell-timeline effect-timeline" aria-label="Timeline" ref={root}>
      <div className="spell-timeline__lanes" onKeyDown={onUpDown}>
        <div className="spell-timeline__lane is-ruler">
          <span className="spell-timeline__name">
            {model.animations.length > 1 ? (
              <ForgeSelect aria-label="Animation" value={animation.name} onChange={(e) => tab.setAnimation(e.target.value)}>
                {model.animations.map(({ name }) => <option key={name} value={name}>{name}</option>)}
              </ForgeSelect>
            ) : "Seconds"}
          </span>
          <div className="spell-timeline__track" ref={track}>
            <div className="spell-timeline__inner" style={inner}>
              <div
                className="spell-timeline__ruler" role="slider" tabIndex={0} aria-label="Playhead" title="Drag to look at any moment"
                aria-valuemin={0} aria-valuemax={length} aria-valuenow={Number(at.toFixed(2))} aria-valuetext={`${at.toFixed(2)} seconds`}
                onPointerDown={pressTime}
                onKeyDown={(e) => {
                  const by = timeStep(e);
                  const to = by ? at + by : { Home: 0, End: length }[e.key];
                  if (to === undefined) return;
                  e.preventDefault();
                  tab.seek(to);
                }}
              >
                {Array.from({ length: Math.floor(width * zoom / scale / step) + 1 }, (_, i) => <span key={i} style={{ left: i * step * scale }}>{Number((i * step).toFixed(2))}</span>)}
              </div>
              <button
                type="button" className="effect-timeline__stop" style={{ left: until * scale }} title={needed}
                aria-label={`End, at ${until.toFixed(2)} s`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  let to = length;
                  follow(e, (dx) => {
                    to = Math.max(SHORTEST, snap(length + dx / scale));
                    setDrag({ what: "end", from: 0, to, scale });
                  }, (stays) => {
                    setDrag(undefined);
                    if (stays) tab.setLength(animation, to, true);
                  });
                }}
                onKeyDown={(e) => {
                  const by = timeStep(e);
                  if (!by) return;
                  e.preventDefault();
                  e.stopPropagation();
                  tab.setLength(animation, Math.max(SHORTEST, snap(length + by)));
                }}
              >
                End
              </button>
            </div>
          </div>
        </div>
        {rows.map(({ key, name, isPicked, isSilent, select, bar }) => (
          <div key={key} role="group" aria-label={name} className={`spell-timeline__lane effect-timeline__row${isPicked ? " is-picked" : ""}${isSilent ? " is-silent" : ""}`}>
            <button type="button" className="spell-timeline__name effect-timeline__name" tabIndex={-1} title={name} onClick={select}>{name}</button>
            <div className="spell-timeline__track">
              <div
                className="spell-timeline__inner" style={inner} title="Click to put the playhead here"
                onPointerDown={(e) => {
                  if (e.button === 0) deselect();
                  pressTime(e);
                }}
              >
                {bar()}
                <span className="effect-timeline__after" style={{ left: until * scale }} />
              </div>
            </div>
          </div>
        ))}
        <Playhead tab={tab} scale={scale} left={left} />
      </div>
      {controls}
    </section>
  );
}
