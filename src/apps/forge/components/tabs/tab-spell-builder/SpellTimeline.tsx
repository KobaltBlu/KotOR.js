import React, { useEffect, useRef, useState } from "react";
import { layOutTimeline, type TimelineSpan } from "@apps/forge/combat-sim/layOutTimeline";
import { placesOfLayer } from "@apps/forge/components/tabs/tab-spell-builder/LayerDetails";
import { useTimelineZoom } from "@apps/forge/components/tabs/tab-spell-builder/timelineZoom";
import type { EffectPlace } from "@apps/forge/spell-builder/effectLine";
import { endOf, LATEST, layerName, shownTwice, startsOf, tidyLength, tidyTime, movedTo, type SpellLayer, type SpellPick } from "@apps/forge/spell-builder/spell";
import type { TabSpellBuilderState } from "@apps/forge/states/tabs/TabSpellBuilderState";

const ROW = 24;
/** Dragging keeps to steps of this many seconds. */
const SNAP = 0.05;
/** Pixels the pointer has to go before a press is a drag. */
const SLACK = 4;
/** Seconds shown when the spell is shorter, and pixels left after its end for a name, if there are that many. */
const LEAST_SHOWN = 3;
const ROOM = 170;

type LaneId = EffectPlace | "beam" | "sound";

const LANES: readonly { id: LaneId; name: string; empty: string }[] = [
  { id: "caster", name: "Caster", empty: "Effects and animations of the caster" },
  { id: "beam", name: "Caster to target", empty: "Beams" },
  { id: "target", name: "Target", empty: "Effects and animations of the target" },
  { id: "near", name: "Everyone near", empty: "What happens to everyone near someone" },
  { id: "ground", name: "Ground", empty: "Effects that stay where they begin" },
  { id: "sound", name: "Sounds", empty: "Sounds" },
];

const laneOf = ({ kind, on }: SpellLayer): LaneId => (kind === "sound" || (kind === "beam" && on !== "near") ? kind : on);
/** Whom something in a lane happens to, for a layer that can be there. */
const placeOf = (lane: string | undefined, isBeam: boolean): string | undefined => (isBeam && lane === "beam" ? "target" : isBeam && lane === "target" ? undefined : lane);

/** Where a pick lands when it is let go over a lane, if it can be there. */
function placeIn(tab: TabSpellBuilderState, pick: SpellPick, lane: LaneId): EffectPlace | undefined {
  if ("sound" in pick) return lane === "sound" ? "target" : undefined;
  const wanted = placeOf(lane, "effect" in pick && pick.effect.kind === "beam");
  return tab.placesOf(pick).find((place) => place === wanted);
}

const snap = (seconds: number): number => Math.round(seconds / SNAP) * SNAP;
const shortName = (name: string): string => name.replace(/^VFX_|^ANIMATION_(?:LOOPING|FIREFORGET)_/, "");

interface Span extends TimelineSpan {
  layer: SpellLayer;
}

/** A layer on its way to another time, length or lane. */
interface Drag {
  id: number;
  what: "move" | "length";
  x: number;
  scale: number;
  from: SpellLayer;
  at: number;
  seconds?: number;
  on: EffectPlace;
  moved: boolean;
}

function Playhead({ tab, scale, scrolled }: { tab: TabSpellBuilderState; scale: number; scrolled: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const isMoving = tab.showing === "spell" && tab.held === undefined && !!tab.stage?.isPlaying && !tab.stage.paused;
  useEffect(() => {
    let frame = 0;
    const place = () => {
      if (ref.current) ref.current.style.transform = `translateX(${tab.playhead * scale - scrolled}px)`;
      if (isMoving) frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  });
  return <div className="spell-timeline__over" aria-hidden="true"><div ref={ref} className="spell-timeline__playhead" /></div>;
}

function Ruler({ tab, scale, shown }: { tab: TabSpellBuilderState; scale: number; shown: number }) {
  const isDown = useRef(false);
  const step = [0.1, 0.25, 0.5, 1, 2, 5].find((each) => each * scale >= 45) ?? 5;
  const seekTo = (e: React.PointerEvent) => tab.seek((e.clientX - e.currentTarget.getBoundingClientRect().left) / scale);
  const canSeek = tab.audible.length > 0;
  return (
    <div
      className="spell-timeline__ruler"
      role="slider"
      tabIndex={canSeek ? 0 : -1}
      aria-disabled={!canSeek}
      aria-label="Playhead"
      aria-valuemin={0}
      aria-valuemax={LATEST}
      aria-valuenow={Number(tab.playhead.toFixed(2))}
      aria-valuetext={`${tab.playhead.toFixed(2)} seconds`}
      title={canSeek ? "Drag to look at any moment" : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0 || !canSeek) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        isDown.current = true;
        seekTo(e);
      }}
      onPointerMove={(e) => isDown.current && seekTo(e)}
      onPointerUp={() => { isDown.current = false; }}
      onPointerCancel={() => { isDown.current = false; }}
      onKeyDown={(e) => {
        const by = e.shiftKey ? 0.5 : SNAP;
        const to = { ArrowRight: tab.playhead + by, ArrowLeft: tab.playhead - by, Home: 0, End: endOf(tab.audible) }[e.key];
        if (to === undefined || !canSeek) return;
        e.preventDefault();
        tab.seek(to);
      }}
    >
      {Array.from({ length: Math.floor(shown / step) + 1 }, (_, i) => (
        <span key={i} style={{ left: i * step * scale }}>{Number((i * step).toFixed(2))}</span>
      ))}
    </div>
  );
}

/** The spell's layers in time, one lane for each place they happen. */
export function SpellTimeline({ tab }: { tab: TabSpellBuilderState }) {
  const root = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [drag, setDrag] = useState<Drag>();
  const [over, setOver] = useState<{ lane: LaneId; at: number }>();
  useEffect(() => {
    if (!track.current) return undefined;
    const watch = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    watch.observe(track.current);
    return () => watch.disconnect();
  }, []);

  const { spell, selected, soloed } = tab;
  const fitting = (width - Math.min(ROOM, width * 0.35)) / Math.max(LEAST_SHOWN, endOf(spell.layers));
  const { zoom, left: scrolled, inner, controls } = useTimelineZoom({ root, track, width, playhead: () => tab.playhead * fitting, held: drag ? undefined : tab.held });
  // The ruler keeps still under the pointer.
  const scale = drag?.scale ?? fitting * zoom;
  const shown = width * zoom / scale;
  const layers = spell.layers.map((layer) => (drag?.moved && drag.id === layer.id ? { ...movedTo(layer, drag.on), at: drag.at, seconds: drag.seconds } : layer));
  const twice = shownTwice(layers);
  const audible = new Set(tab.audible.map(({ id }) => id));

  const start = (e: React.PointerEvent, layer: SpellLayer, what: Drag["what"]) => {
    if (e.button !== 0) return;
    tab.select(layer.id);
    setDrag({ id: layer.id, what, x: e.clientX, scale, from: layer, at: layer.at, seconds: layer.seconds, on: layer.on, moved: false });
  };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    const by = e.clientX - drag.x;
    const isHere = !drag.moved && Math.abs(by) < SLACK;
    if (drag.what === "length") {
      if (!isHere) setDrag({ ...drag, moved: true, seconds: tidyLength(snap(drag.from.seconds! + by / drag.scale)) });
      return;
    }
    const lane = document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest<HTMLElement>("[data-lane]")?.dataset.lane).find(Boolean);
    const on = drag.from.kind === "sound" ? drag.from.on : placesOfLayer(tab, drag.from).find((place) => place === placeOf(lane, drag.from.kind === "beam")) ?? drag.on;
    if (isHere && on === drag.on) return;
    setDrag({ ...drag, moved: true, on, at: tidyTime(snap(drag.from.at + by / drag.scale)) });
  };
  const drop = () => {
    if (!drag) return;
    setDrag(undefined);
    if (drag.moved) tab.changeLayer(drag.id, drag.what === "length" ? { seconds: drag.seconds } : { at: drag.at, on: drag.on });
  };
  // A block that changes rows or lanes is made anew on the way, so it can't be what listens.
  const isDragging = !!drag;
  const listeners = useRef({ move, drop });
  listeners.current = { move, drop };
  useEffect(() => {
    if (!isDragging) return undefined;
    const over = new AbortController();
    const cancel = () => setDrag(undefined);
    window.addEventListener("pointermove", (e) => listeners.current.move(e), over);
    window.addEventListener("pointerup", () => listeners.current.drop(), over);
    window.addEventListener("pointercancel", cancel, over);
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      cancel();
    }, { signal: over.signal, capture: true });
    return () => {
      over.abort();
      root.current?.querySelector<HTMLElement>(".spell-timeline__layer.is-picked")?.focus();
    };
  }, [isDragging]);

  // The keys go along from a layer to its copy, and stay here when it is deleted.
  const count = spell.layers.length;
  const before = useRef(count);
  useEffect(() => {
    const { activeElement } = document;
    if (root.current?.contains(activeElement) && activeElement?.matches(".spell-timeline__layer:not(.is-picked)")) root.current.querySelector<HTMLElement>(".spell-timeline__layer.is-picked")?.focus();
    else if (count < before.current && activeElement === document.body) root.current?.focus();
    before.current = count;
  }, [count, selected]);

  const onKeyDown = (e: React.KeyboardEvent, layer: SpellLayer) => {
    if (e.ctrlKey || e.metaKey) return;
    const letter = e.altKey ? "" : e.key.toLowerCase();
    const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    const by = (way ?? 0) * (e.shiftKey ? 0.5 : SNAP);
    if (way && e.altKey && layer.seconds !== undefined) tab.changeLayer(layer.id, { seconds: layer.seconds + by }, "seconds");
    else if (way && !e.altKey) tab.changeLayer(layer.id, { at: layer.at + by }, "at");
    else if (letter === "m") tab.changeLayer(layer.id, { muted: !layer.muted || undefined });
    else if (letter === "s") tab.toggleSolo(layer.id);
    else return;
    e.preventDefault();
  };

  return (
    <section className="spell-timeline" aria-label="Timeline" tabIndex={-1} ref={root}>
      <div className="spell-timeline__lanes">
        <div className="spell-timeline__lane is-ruler">
          <span className="spell-timeline__name">Seconds</span>
          <div className="spell-timeline__track" ref={track}>
            <div className="spell-timeline__inner" style={inner}><Ruler tab={tab} scale={scale} shown={shown} /></div>
          </div>
        </div>
        {LANES.map(({ id: lane, name, empty }) => {
          const spans = layers.filter((layer) => laneOf(layer) === lane)
            .map((layer): Span => ({ layer, at: layer.at, until: endOf([layer]), label: shortName(tab.effectOf(layer)?.name ?? layerName(layer)) }));
          const { placed, rows } = layOutTimeline(spans, scale, Infinity);
          const pick = tab.dragged;
          const place = pick && placeIn(tab, pick, lane);
          return (
            <div className={`spell-timeline__lane${pick ? (place ? " is-open" : " is-shut") : ""}`} key={lane} data-lane={lane} role="group" aria-label={name}>
              <span className="spell-timeline__name">{name}</span>
              <div
                className="spell-timeline__track"
                style={{ height: Math.max(1, rows) * ROW + 2 }}
                onDragOver={(e) => {
                  if (!place) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "copy";
                  const at = tidyTime(snap((e.clientX - e.currentTarget.getBoundingClientRect().left + scrolled) / scale));
                  if (over?.lane !== lane || over.at !== at) setOver({ lane, at });
                }}
                onDragLeave={() => setOver(undefined)}
                onDrop={(e) => {
                  e.preventDefault();
                  if (pick && place && over) tab.addLayer(pick, place, over.at);
                  setOver(undefined);
                }}
              >
                <div
                  className="spell-timeline__inner" style={inner}
                  onPointerDown={(e) => {
                    // Where there is nothing. A layer sees to its own presses.
                    if (e.button !== 0 || e.target !== e.currentTarget) return;
                    tab.select(undefined);
                    if (tab.audible.length) tab.seek((e.clientX - e.currentTarget.getBoundingClientRect().left) / scale);
                  }}
                >
                  {!spans.length && <span className="spell-timeline__empty">{empty}</span>}
                  {pick && over?.lane === lane && <span className="spell-timeline__drop" style={{ left: over.at * scale }}>{over.at.toFixed(2)}</span>}
                  {placed.map(({ span: { layer, label }, row, left, width: wide }) => {
                    const isPicked = layer.id === selected;
                    const length = layer.seconds === undefined ? undefined : Math.max(4, layer.seconds * scale);
                    const notes = [
                      `${layer.at.toFixed(2)} s`, length === undefined ? undefined : `for ${layer.seconds} s`,
                      layer.repeats && `${layer.repeats.times} times`, layer.save && `${layer.save} save`,
                      layer.muted ? "muted" : undefined, soloed.has(layer.id) ? "soloed" : undefined,
                      twice.has(layer.id) ? "shown there already" : undefined,
                    ].filter(Boolean).join(", ");
                    return (
                      <React.Fragment key={layer.id}>
                        <button
                          type="button"
                          className={`spell-timeline__layer is-${layer.kind}${isPicked ? " is-picked" : ""}${audible.has(layer.id) ? "" : " is-silent"}${twice.has(layer.id) ? " is-twice" : ""}`}
                          style={{ left, top: row * ROW + 2, width: wide }}
                          title={`${label}: ${notes}`}
                          aria-label={`${label}, ${notes}`}
                          aria-pressed={isPicked}
                          onPointerDown={(e) => start(e, layer, "move")}
                          onClick={() => tab.select(layer.id)}
                          onFocus={() => layer.id !== selected && tab.select(layer.id)}
                          onKeyDown={(e) => onKeyDown(e, layer)}
                        >
                          <span className="spell-timeline__length" style={{ width: length ?? 4 }} />
                          {startsOf(layer).slice(1).map((at) => <span key={at} className="spell-timeline__again" style={{ left: (at - layer.at) * scale, width: length ?? 2 }} />)}
                          <span className="spell-timeline__label">{label}</span>
                        </button>
                        {length !== undefined && (
                          <span
                            className="spell-timeline__end"
                            style={{ left: left + length, top: row * ROW + 2 }}
                            title="Drag to change how long it lasts"
                            aria-hidden="true"
                            onPointerDown={(e) => start(e, layer, "length")}
                          />
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
        <Playhead tab={tab} scale={scale} scrolled={scrolled} />
      </div>
      {controls}
    </section>
  );
}
