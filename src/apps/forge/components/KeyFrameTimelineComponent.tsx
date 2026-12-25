/**
 * The model tab's animation timeline: which animation plays, its keys
 * track by track, its events, and the tools to change them.
 *
 * The model's own animations are edited here. Those it takes from a
 * supermodel are shown locked: they play, but nothing about them is kept,
 * and "Copy into model" makes an own copy to change.
 *
 * @file KeyFrameTimelineComponent.tsx
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { pressable } from "@apps/forge/helpers/pressable";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import * as KotOR from "@apps/forge/KotOR";
import {
  ModelViewerEditableTrack,
  ModelViewerTrackFilterScope,
  TabModelViewerState,
} from "@apps/forge/states/tabs";
import { useContextMenu, type ContextMenuItem } from "@apps/forge/components/common/ContextMenu";
import "@/apps/forge/components/KeyFrameTimelineComponent.scss";

type Key = KotOR.IOdysseyControllerFrameGeneric;

const LABEL_W = 220;
/** Room left of 0s so the first keys aren't cut by the labels. */
const PAD = 12;
/** Where 0s sits in the scrolled content. */
const ORIGIN = LABEL_W + PAD;
const RULER_H = 24;
const ROW_H = 22;
/** One frame at 30 per second (the tab snaps keys to the same). */
const FRAME = 1 / 30;

/** `0:01.25` */
function clock(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) seconds = 0;
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}

function trackName(track: ModelViewerEditableTrack): string {
  return KotOR.controllerTypeToAscii(track.controllerType, track.nodeType);
}

/** The colour family of a track's keys. */
function trackKind(type: number): string {
  if (type === KotOR.OdysseyModelControllerType.Position) return 'position';
  if (type === KotOR.OdysseyModelControllerType.Orientation) return 'orientation';
  if (type === KotOR.OdysseyModelControllerType.Scale) return 'scale';
  return 'value';
}

type Row =
  | { kind: 'events' }
  | { kind: 'node'; nodeName: string; nodeType: number; tracks: ModelViewerEditableTrack[] }
  | { kind: 'track'; track: ModelViewerEditableTrack };

/** A small form shown over the timeline (names, lengths). */
interface PromptState {
  title: string;
  fields: { key: string; label: string; value: string; type?: 'text' | 'number' }[];
  submit: (values: Record<string, string>) => string | undefined | void;
}

/** Re-render on the tab's events. */
function useTabVersion(tab: TabModelViewerState, events: string[]): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    for (const e of events) tab.addEventListener(e as any, bump);
    return () => { for (const e of events) tab.removeEventListener(e as any, bump); };
  }, [tab]);
  return version;
}

export const KeyFrameTimelineComponent = function (props: { tab: TabModelViewerState }) {
  const tab = props.tab;
  useTabVersion(tab, [
    'onEditorFileLoad', 'onAnimationChange', 'onKeyframeEditorChange', 'onKeyFramesChange',
    'onTrackSelectionChange', 'onKeySelectionChange', 'onLoopChange', 'onPlay', 'onPause',
    'onNodeSelect', 'onTransformTargetChange', 'onKeyFrameTrackZoomIn', 'onKeyFrameTrackZoomOut',
  ]);
  const [, setLocal] = useState(0);
  const rerender = () => setLocal((v) => v + 1);

  const bodyRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [nodeFilter, setNodeFilter] = useState('');
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | undefined>();
  const [status, setStatus] = useState<{ text: string; error: boolean } | undefined>();
  const [prompt, setPrompt] = useState<PromptState | undefined>();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [eventDrag, setEventDrag] = useState<{ index: number; time: number } | undefined>();
  const { showContextMenu, ContextMenuComponent } = useContextMenu();

  const animation = tab.currentAnimation;
  const length = tab.getCurrentAnimationLength();
  const zoom = tab.timelineZoom;
  const editable = tab.canEditAnimation;
  const source = tab.animationSourceName(animation);
  const paused = tab.paused;

  const report = (error: string | undefined | void, done?: string) => {
    if (error) setStatus({ text: error, error: true });
    else if (done) setStatus({ text: done, error: false });
  };
  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(undefined), status.error ? 6000 : 2500);
    return () => clearTimeout(t);
  }, [status]);

  // ------------------------------------------------------------- rows
  const tracks = tab.getEditableTracks();
  const rows: Row[] = useMemo(() => {
    const list: Row[] = [{ kind: 'events' }];
    const byNode = new Map<string, ModelViewerEditableTrack[]>();
    for (const track of tracks) {
      if (nodeFilter && !track.nodeName.toLowerCase().includes(nodeFilter.toLowerCase())) continue;
      const arr = byNode.get(track.nodeName) ?? [];
      arr.push(track);
      byNode.set(track.nodeName, arr);
    }
    for (const [nodeName, nodeTracks] of byNode) {
      const nodeType = tab.odysseyModel?.nodes.get(nodeName.toLowerCase())?.nodeType ?? nodeTracks[0].nodeType;
      list.push({ kind: 'node', nodeName, nodeType, tracks: nodeTracks });
      if (!collapsed[nodeName]) for (const track of nodeTracks) list.push({ kind: 'track', track });
    }
    return list;
  }, [tracks, collapsed, nodeFilter]);

  const [bodyWidth, setBodyWidth] = useState(0);
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    setBodyWidth(body.clientWidth);
    const observer = new ResizeObserver(() => setBodyWidth(body.clientWidth));
    observer.observe(body);
    return () => observer.disconnect();
  }, []);
  const laneWidth = Math.max(PAD + length * zoom + 60, (bodyWidth || 600) - LABEL_W);
  const contentHeight = RULER_H + rows.length * ROW_H;
  const selectedNodeName = tab.selectedModelNode?.name?.toLowerCase();

  // ------------------------------------------------------------- playhead
  const placePlayhead = useCallback(() => {
    const t = tab.getCurrentAnimationElapsed();
    if (playheadRef.current) playheadRef.current.style.transform = `translateX(${ORIGIN + t * tab.timelineZoom}px)`;
    if (clockRef.current) clockRef.current.textContent = `${clock(t)} · ${Math.round(t / FRAME)}`;
  }, [tab]);
  useEffect(() => {
    tab.addEventListener('onAnimate', placePlayhead);
    return () => tab.removeEventListener('onAnimate', placePlayhead);
  }, [tab, placePlayhead]);
  useLayoutEffect(placePlayhead);

  // ------------------------------------------------------------- geometry
  const pointAt = (e: { clientX: number; clientY: number }) => {
    const body = bodyRef.current!;
    const rect = body.getBoundingClientRect();
    return { x: e.clientX - rect.left + body.scrollLeft, y: e.clientY - rect.top + body.scrollTop };
  };
  const timeAt = (x: number) => Math.max(0, Math.min(length, (x - ORIGIN) / zoom));
  const rowAt = (y: number) => Math.floor((y - RULER_H) / ROW_H);

  const seek = (time: number) => {
    if (tab.transformTarget !== 'animation') tab.setTransformTarget('animation');
    tab.pause();
    tab.seek(time);
    placePlayhead();
  };

  // ------------------------------------------------------------- zoom
  const setZoom = (next: number, anchorClientX?: number) => {
    const body = bodyRef.current;
    const clamped = Math.max(tab.min_timeline_zoom / 2, Math.min(tab.max_timeline_zoom * 2, next));
    if (body && anchorClientX !== undefined) {
      const rect = body.getBoundingClientRect();
      const x = anchorClientX - rect.left;
      const time = (x + body.scrollLeft - ORIGIN) / tab.timelineZoom;
      tab.timelineZoom = clamped;
      body.scrollLeft = Math.max(0, time * clamped + ORIGIN - x);
    } else {
      tab.timelineZoom = clamped;
    }
    rerender();
  };
  const fit = () => {
    const width = (bodyRef.current?.clientWidth ?? 600) - ORIGIN - 40;
    setZoom(length > 0 ? width / length : 250);
    if (bodyRef.current) bodyRef.current.scrollLeft = 0;
  };
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setZoom(tab.timelineZoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX);
    };
    body.addEventListener('wheel', onWheel, { passive: false });
    return () => body.removeEventListener('wheel', onWheel);
  });

  // ------------------------------------------------------------- keys
  const keysOfRow = (row: Row): { trackId: string; key: Key }[] => {
    if (row.kind === 'track') return row.track.keys.map((key) => ({ trackId: row.track.id, key }));
    if (row.kind === 'node') return row.tracks.flatMap((t) => t.keys.map((key) => ({ trackId: t.id, key })));
    return [];
  };

  const onKeyPointerDown = (e: React.PointerEvent, picked: { trackId: string; key: Key }[]) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    bodyRef.current?.focus();
    const additive = e.shiftKey;
    const toggle = e.ctrlKey || e.metaKey;
    const already = picked.every((p) => tab.selectedKeys.has(p.key));
    if (toggle) tab.selectKeys(picked, 'toggle');
    else if (additive) tab.selectKeys(picked, 'add');
    else if (!already) tab.selectKeys(picked, 'replace');
    if (toggle || !editable) return;
    const startX = e.clientX;
    let moved = false;
    const dragging = tab.beginKeyDrag();
    const move = (ev: PointerEvent) => {
      if (!dragging) return;
      if (!moved && Math.abs(ev.clientX - startX) < 3) return;
      moved = true;
      tab.dragKeys((ev.clientX - startX) / tab.timelineZoom, ev.altKey);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (dragging) tab.endKeyDrag();
      // A plain click on a key of a larger selection picks just it.
      if (!moved && !additive && already) tab.selectKeys(picked, 'replace');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onLanePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    bodyRef.current?.focus();
    const p0 = pointAt(e);
    if (p0.x < LABEL_W) return;
    let box: typeof marquee;
    const move = (ev: PointerEvent) => {
      const p = pointAt(ev);
      if (Math.abs(p.x - p0.x) + Math.abs(p.y - p0.y) < 4) return;
      box = { x0: p0.x, y0: p0.y, x1: p.x, y1: p.y };
      setMarquee(box);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarquee(undefined);
      if (!box) {
        // A click: move the playhead there.
        if (!e.shiftKey) tab.selectKeys([], 'replace');
        seek(timeAt(p0.x));
        return;
      }
      const t0 = timeAt(Math.min(box.x0, box.x1));
      const t1 = timeAt(Math.max(box.x0, box.x1));
      const r0 = Math.max(0, rowAt(Math.min(box.y0, box.y1)));
      const r1 = Math.min(rows.length - 1, rowAt(Math.max(box.y0, box.y1)));
      const picked: { trackId: string; key: Key }[] = [];
      for (let r = r0; r <= r1; r++) {
        for (const entry of keysOfRow(rows[r])) if (entry.key.time >= t0 - 1e-6 && entry.key.time <= t1 + 1e-6) picked.push(entry);
      }
      tab.selectKeys(picked, e.shiftKey ? 'add' : 'replace');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onRulerPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    seek(timeAt(pointAt(e).x));
    const move = (ev: PointerEvent) => seek(timeAt(pointAt(ev).x));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ------------------------------------------------------------- transport
  const keyTimes = useMemo(() => {
    const times = new Set<number>();
    for (const track of tracks) for (const key of track.keys) times.add(Math.round(key.time * 1000) / 1000);
    return [...times].sort((a, b) => a - b);
  }, [tracks]);
  const stepKey = (dir: 1 | -1) => {
    const t = tab.getCurrentAnimationElapsed();
    const next = dir > 0 ? keyTimes.find((k) => k > t + 1e-4) : [...keyTimes].reverse().find((k) => k < t - 1e-4);
    seek(next ?? (dir > 0 ? length : 0));
  };
  const stepFrame = (dir: 1 | -1) => seek(Math.round(tab.getCurrentAnimationElapsed() / FRAME + dir) * FRAME);
  const playPause = () => (tab.paused ? tab.play() : tab.pause());

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, select, textarea')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const handled = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === ' ') { handled(); playPause(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { handled(); tab.deleteSelectedKeys(); }
    else if (ctrl && e.key.toLowerCase() === 'c') { handled(); tab.copySelectedKeys(); report(undefined, `Copied ${tab.selectedKeys.size} keys`); }
    else if (ctrl && e.key.toLowerCase() === 'v') { handled(); report(tab.pasteKeys()); }
    else if (ctrl && e.key.toLowerCase() === 'a') { handled(); tab.selectKeys(rows.flatMap((r) => (r.kind === 'track' ? keysOfRow(r) : []))); }
    else if (e.key === 'ArrowRight') { handled(); e.shiftKey ? stepKey(1) : stepFrame(1); }
    else if (e.key === 'ArrowLeft') { handled(); e.shiftKey ? stepKey(-1) : stepFrame(-1); }
    else if (e.key === 'Home') { handled(); seek(0); }
    else if (e.key === 'End') { handled(); seek(length); }
    else if (!ctrl && e.key.toLowerCase() === 'k') { handled(); report(tab.keySelectedNode(), 'Keyed'); }
    else if (!ctrl && e.key.toLowerCase() === 'f') { handled(); fit(); }
    else if (e.key === 'Escape') { handled(); tab.selectKeys([], 'replace'); }
  };

  // ------------------------------------------------------------- menus
  const lockedNote = 'Copy the animation into the model to change it.';
  const keyMenu = (e: React.MouseEvent, picked: { trackId: string; key: Key }[]) => {
    e.preventDefault();
    e.stopPropagation();
    if (!picked.every((p) => tab.selectedKeys.has(p.key))) tab.selectKeys(picked, 'replace');
    showContextMenu(e.clientX, e.clientY, [
      { id: 'copy', label: 'Copy Keys', shortcut: 'Ctrl+C', onClick: () => tab.copySelectedKeys() },
      { id: 'paste', label: 'Paste at Playhead', shortcut: 'Ctrl+V', disabled: !editable || !TabModelViewerState.keyClipboard, onClick: () => report(tab.pasteKeys()) },
      { id: 'sep', separator: true },
      { id: 'delete', label: 'Delete Keys', shortcut: 'Del', disabled: !editable, onClick: () => tab.deleteSelectedKeys() },
    ]);
  };

  const nodeMenu = (e: React.MouseEvent, nodeName: string, nodeType: number, existing: ModelViewerEditableTrack[]) => {
    e.preventDefault();
    e.stopPropagation();
    const has = new Set(existing.map((t) => t.controllerType));
    const types = KotOR.trackTypesFor(nodeType).filter((t) => !has.has(t.type));
    showContextMenu(e.clientX, e.clientY, [
      { id: 'select', label: 'Select Node', onClick: () => tab.selectNodeByName(nodeName) },
      {
        id: 'key', label: 'Key Position & Rotation', shortcut: 'K', disabled: !editable,
        onClick: () => { tab.selectNodeByName(nodeName); report(tab.keySelectedNode(), 'Keyed'); },
      },
      {
        id: 'add', label: 'Add Track', disabled: !editable || !types.length,
        submenu: types.map((t) => ({ id: `t${t.type}`, label: t.label, onClick: () => report(tab.addTrack(nodeName, t.type)) })),
      },
    ]);
  };

  const trackMenu = (e: React.MouseEvent, track: ModelViewerEditableTrack, time?: number) => {
    e.preventDefault();
    e.stopPropagation();
    showContextMenu(e.clientX, e.clientY, [
      {
        id: 'addkey', label: time === undefined ? 'Add Key at Playhead' : 'Add Key Here', disabled: !editable,
        onClick: () => { if (time !== undefined) seek(time); tab.addKeyAtCurrentTime(track.id); },
      },
      { id: 'paste', label: 'Paste Keys at Playhead', disabled: !editable || !TabModelViewerState.keyClipboard, onClick: () => report(tab.pasteKeys()) },
      { id: 'sep', separator: true },
      { id: 'select', label: 'Select Keys on Track', onClick: () => tab.selectKeys(track.keys.map((key) => ({ trackId: track.id, key }))) },
      { id: 'delete', label: 'Delete Track', disabled: !editable, onClick: () => report(tab.deleteTrack(track.nodeName, track.controllerType)) },
    ]);
  };

  const eventPrompt = (index?: number, time?: number) => {
    const event = index !== undefined ? animation?.events?.[index] : undefined;
    setPrompt({
      title: event ? 'Event' : 'Add Event',
      fields: [
        { key: 'name', label: 'Name', value: event?.name ?? 'snd_footstep' },
        { key: 'time', label: 'Time (s)', value: String(Number((event?.length ?? time ?? tab.getCurrentAnimationElapsed()).toFixed(3))), type: 'number' },
      ],
      submit: (v) => tab.setAnimationEvent(index, { name: v.name, time: Number(v.time) }),
    });
  };

  const eventMenu = (e: React.MouseEvent, index?: number) => {
    e.preventDefault();
    e.stopPropagation();
    const time = timeAt(pointAt(e).x);
    showContextMenu(e.clientX, e.clientY, index === undefined
      ? [{ id: 'add', label: 'Add Event Here', disabled: !editable, onClick: () => eventPrompt(undefined, time) }]
      : [
        { id: 'edit', label: 'Edit Event…', disabled: !editable, onClick: () => eventPrompt(index) },
        { id: 'delete', label: 'Delete Event', disabled: !editable, onClick: () => report(tab.deleteAnimationEvent(index)) },
      ]);
  };

  const onEventPointerDown = (e: React.PointerEvent, index: number) => {
    e.stopPropagation();
    if (e.button !== 0 || !editable || !animation) return;
    const event = animation.events[index];
    const startX = e.clientX;
    const start = event.length;
    let time = start;
    const move = (ev: PointerEvent) => {
      let t = start + (ev.clientX - startX) / tab.timelineZoom;
      if (!ev.altKey) t = Math.round(t / FRAME) * FRAME;
      time = Math.max(0, Math.min(length, t));
      setEventDrag({ index, time });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setEventDrag(undefined);
      if (Math.abs(time - start) > 1e-6) report(tab.setAnimationEvent(index, { name: event.name, time }));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ------------------------------------------------------------- animation actions
  const animationMenuItems = (): ContextMenuItem[] => {
    const own = tab.isOwnAnimation(animation);
    return [
      {
        id: 'new', label: 'New Animation…',
        onClick: () => setPrompt({
          title: 'New Animation',
          fields: [
            { key: 'name', label: 'Name', value: KotOR.freeAnimationName(tab.odysseyModel, 'new_anim') },
            { key: 'length', label: 'Length (s)', value: '1', type: 'number' },
          ],
          submit: (v) => tab.newAnimation(v.name, Number(v.length)),
        }),
      },
      { id: 'dup', label: own ? 'Duplicate' : 'Copy into Model', disabled: !animation, onClick: () => animation && report(tab.copyAnimationIntoModel(animation)) },
      { id: 'sep', separator: true },
      {
        id: 'rename', label: 'Rename…', disabled: !own,
        onClick: () => animation && setPrompt({
          title: 'Rename Animation',
          fields: [{ key: 'name', label: 'Name', value: animation.name }],
          submit: (v) => tab.renameAnimation(animation, v.name),
        }),
      },
      {
        id: 'timing', label: 'Length & Transition…', disabled: !own,
        onClick: () => animation && setPrompt({
          title: 'Animation Timing',
          fields: [
            { key: 'length', label: 'Length (s)', value: String(animation.length), type: 'number' },
            { key: 'transition', label: 'Transition (s)', value: String(animation.transition), type: 'number' },
            { key: 'animRoot', label: 'Anim Root', value: animation.animRoot || tab.odysseyModel?.rootNode?.name || '' },
          ],
          submit: (v) => tab.setAnimationTiming({ length: Number(v.length), transition: Number(v.transition), animRoot: v.animRoot }),
        }),
      },
      { id: 'sep2', separator: true },
      { id: 'delete', label: 'Delete Animation', disabled: !own, onClick: () => animation && report(tab.deleteAnimation(animation)) },
    ];
  };

  // ------------------------------------------------------------- ruler
  const ruler = useMemo(() => {
    const steps = [FRAME, 2 * FRAME, 5 * FRAME, 0.25, 0.5, 1, 2, 5, 10, 30];
    const major = steps.find((s) => s * zoom >= 70) ?? 30;
    const minor = FRAME * zoom >= 6 && major > FRAME ? FRAME : major / 5;
    const ticks: React.ReactElement[] = [];
    const end = Math.max(length, (laneWidth - 20) / zoom);
    for (let i = 0, t = 0; t <= end + 1e-9 && i < 5000; i++, t = i * minor) {
      const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
      ticks.push(
        <div key={i} className={`mvt-tick${isMajor ? ' is-major' : ''}${t > length + 1e-6 ? ' is-past' : ''}`} style={{ left: PAD + t * zoom }}>
          {isMajor ? <span>{major < 1 ? `${Number(t.toFixed(2))}s` : `${Math.round(t)}s`}</span> : null}
        </div>,
      );
    }
    return ticks;
  }, [zoom, length, laneWidth]);

  // ------------------------------------------------------------- render helpers
  const keyDiamond = (picked: { trackId: string; key: Key }[], time: number, kind: string, k: string, summary = false) => {
    const selected = picked.length > 0 && picked.every((p) => tab.selectedKeys.has(p.key));
    return (
      <div
        key={k}
        className={`mvt-key mvt-key--${kind}${selected ? ' is-selected' : ''}${summary ? ' is-summary' : ''}`}
        style={{ left: PAD + time * zoom }}
        title={`${clock(time)} (frame ${Math.round(time / FRAME)})`}
        onPointerDown={(e) => onKeyPointerDown(e, picked)}
        onContextMenu={(e) => keyMenu(e, picked)}
      />
    );
  };

  const renderRow = (row: Row, index: number) => {
    const top = RULER_H + index * ROW_H;
    if (row.kind === 'events') {
      const events = animation?.events ?? [];
      return (
        <div key="events" className="mvt-row mvt-row--events" style={{ top, width: LABEL_W + laneWidth }}>
          <div className="mvt-label" onContextMenu={(e) => eventMenu(e)}>
            <i className="fa-solid fa-bolt" />
            <span>Events</span>
            {editable ? <button className="mvt-icon-btn" title="Add an event at the playhead" onClick={() => eventPrompt()}><i className="fa-solid fa-plus" /></button> : null}
          </div>
          <div className="mvt-lane" onContextMenu={(e) => eventMenu(e)} onDoubleClick={(e) => editable && eventPrompt(undefined, timeAt(pointAt(e).x))}>
            {events.map((event, i) => {
              const t = eventDrag?.index === i ? eventDrag.time : event.length;
              // The name is cut short where the next event starts.
              const next = events[i + 1] && eventDrag?.index !== i + 1 ? events[i + 1].length : undefined;
              const room = next !== undefined ? Math.max(8, (next - t) * zoom - 2) : undefined;
              return (
                <div
                  key={`${i}-${event.name}`}
                  className="mvt-event"
                  style={{ left: PAD + t * zoom, maxWidth: room, zIndex: eventDrag?.index === i ? 4 : undefined }}
                  title={`${event.name} at ${clock(t)}`}
                  onPointerDown={(e) => onEventPointerDown(e, i)}
                  onDoubleClick={(e) => { e.stopPropagation(); if (editable) eventPrompt(i); }}
                  onContextMenu={(e) => eventMenu(e, i)}
                >
                  <span>{event.name}</span>
                </div>
              );
            })}
          </div>
        </div>
      );
    }
    if (row.kind === 'node') {
      const isOpen = !collapsed[row.nodeName];
      const times = new Map<number, { trackId: string; key: Key }[]>();
      for (const track of row.tracks) {
        for (const key of track.keys) {
          const t = Math.round(key.time * 1000) / 1000;
          const arr = times.get(t) ?? [];
          arr.push({ trackId: track.id, key });
          times.set(t, arr);
        }
      }
      const isSelectedNode = selectedNodeName === row.nodeName.toLowerCase();
      return (
        <div key={`n:${row.nodeName}`} className={`mvt-row mvt-row--node${isSelectedNode ? ' is-node-selected' : ''}`} style={{ top, width: LABEL_W + laneWidth }}>
          <div
            className="mvt-label"
            {...pressable(() => tab.selectNodeByName(row.nodeName))}
            onContextMenu={(e) => nodeMenu(e, row.nodeName, row.nodeType, row.tracks)}
            title={row.nodeName}
          >
            <i
              className={`mvt-caret fa-solid ${isOpen ? 'fa-caret-down' : 'fa-caret-right'}`}
              aria-expanded={isOpen}
              {...pressable((e) => { e.stopPropagation(); setCollapsed((c) => ({ ...c, [row.nodeName]: isOpen })); }, { label: `Tracks of ${row.nodeName}` })}
            />
            <i className={`fa-solid ${row.tracks[0]?.isCameraHook ? 'fa-video' : 'fa-cube'} mvt-node-icon`} />
            <span className="mvt-name">{row.nodeName}</span>
            <span className="mvt-count">{row.tracks.length}</span>
          </div>
          <div className="mvt-lane" onPointerDown={onLanePointerDown}>
            {[...times].map(([t, picked]) => keyDiamond(picked, t, 'summary', `s${t}`, true))}
          </div>
        </div>
      );
    }
    const track = row.track;
    const isSelectedTrack = tab.selectedTrack?.id === track.id;
    return (
      <div key={`t:${track.id}`} className={`mvt-row mvt-row--track${isSelectedTrack ? ' is-track-selected' : ''}`} style={{ top, width: LABEL_W + laneWidth }}>
        <div
          className="mvt-label"
          {...pressable(() => tab.selectTrack(track.id))}
          onContextMenu={(e) => trackMenu(e, track)}
        >
          <span className={`mvt-swatch mvt-swatch--${trackKind(track.controllerType)}`} />
          <span className="mvt-name">{trackName(track)}</span>
          <span className="mvt-count">{track.keys.length}</span>
        </div>
        <div className="mvt-lane" onPointerDown={onLanePointerDown} onContextMenu={(e) => trackMenu(e, track, timeAt(pointAt(e).x))}>
          {track.keys.map((key, i) => keyDiamond([{ trackId: track.id, key }], key.time, trackKind(track.controllerType), `${i}`))}
        </div>
      </div>
    );
  };

  // ------------------------------------------------------------- render
  const shown = tab.animations.filter((a) => {
    if (tab.animationFilter === 'own') return tab.isOwnAnimation(a);
    if (tab.animationFilter === 'inherited') return !tab.isOwnAnimation(a);
    return true;
  });

  return (
    <div className={`mvt${editable ? '' : ' is-locked'}`}>
      <div className="mvt-toolbar">
        <div className="mvt-group">
          <button className="mvt-btn" title="Start (Home)" onClick={() => seek(0)}><i className="fa-solid fa-backward-fast" /></button>
          <button className="mvt-btn" title="Previous key (Shift+←)" onClick={() => stepKey(-1)}><i className="fa-solid fa-backward-step" /></button>
          <button className="mvt-btn mvt-btn--play" title={paused ? 'Play (Space)' : 'Pause (Space)'} onClick={playPause}>
            <i className={`fa-solid ${paused ? 'fa-play' : 'fa-pause'}`} />
          </button>
          <button className="mvt-btn" title="Next key (Shift+→)" onClick={() => stepKey(1)}><i className="fa-solid fa-forward-step" /></button>
          <button className="mvt-btn" title="End (End)" onClick={() => seek(length)}><i className="fa-solid fa-forward-fast" /></button>
          <button className="mvt-btn" title="Stop" onClick={() => tab.stopAnimation()}><i className="fa-solid fa-stop" /></button>
          <button className={`mvt-btn${tab.looping ? ' is-active' : ''}`} title="Loop" onClick={() => tab.setLooping(!tab.looping)}><i className="fa-solid fa-repeat" /></button>
          <span className="mvt-clock" title="Playhead · frame (30 per second)">
            <span ref={clockRef} />
            <span className="mvt-clock__total"> / {clock(length)}</span>
          </span>
        </div>

        <div className="mvt-group mvt-group--anim">
          <AnimationPicker
            tab={tab}
            open={pickerOpen}
            setOpen={setPickerOpen}
            shown={shown}
            onPick={(a) => { tab.setAnimationByIndex(tab.animations.indexOf(a)); setPickerOpen(false); }}
          />
          {animation && !editable ? (
            <button className="mvt-btn mvt-btn--copy" title="Make the model's own copy of this animation to change it" onClick={() => report(tab.copyAnimationIntoModel(animation))}>
              <i className="fa-solid fa-copy" /> Copy into Model
            </button>
          ) : null}
          <button
            className="mvt-btn"
            title="Animation actions"
            onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); showContextMenu(r.left, r.bottom, animationMenuItems()); }}
          >
            <i className="fa-solid fa-ellipsis" />
          </button>
        </div>

        <div className="mvt-spacer" />

        <div className="mvt-group">
          <select
            className="mvt-select"
            value={tab.trackFilterScope}
            title="Which nodes' tracks show"
            onChange={(e) => tab.setTrackFilterScope(e.target.value as ModelViewerTrackFilterScope)}
          >
            <option value="all">All nodes</option>
            <option value="selectedNode">Selected node</option>
            <option value="cameraHook">Camera hook</option>
          </select>
          <button className="mvt-btn" title="Key the selected node's position and rotation at the playhead (K)" disabled={!editable} onClick={() => report(tab.keySelectedNode(), 'Keyed')}>
            <i className="fa-solid fa-key" />
          </button>
          <button className="mvt-btn" title="Zoom out (Ctrl+wheel)" onClick={() => setZoom(zoom / 1.4)}><i className="fa-solid fa-magnifying-glass-minus" /></button>
          <button className="mvt-btn" title="Fit the animation (F)" onClick={fit}><i className="fa-solid fa-arrows-left-right-to-line" /></button>
          <button className="mvt-btn" title="Zoom in (Ctrl+wheel)" onClick={() => setZoom(zoom * 1.4)}><i className="fa-solid fa-magnifying-glass-plus" /></button>
        </div>
      </div>

      {animation && !editable ? (
        <div className="mvt-banner">
          <i className="fa-solid fa-lock" />
          <span>
            <b>{animation.name}</b> comes from the supermodel <b>{source ?? '…'}</b>. It plays here but is never saved with this model.
            {' '}Copy it into the model to change it; the copy then plays in its place.
          </span>
        </div>
      ) : null}
      {status ? <div className={`mvt-status${status.error ? ' is-error' : ''}`}>{status.text}</div> : null}

      <div className="mvt-body" ref={bodyRef} tabIndex={0} onKeyDown={onKeyDown}>
        <div className="mvt-content" style={{ width: LABEL_W + laneWidth, height: contentHeight }}>
          <div className="mvt-ruler" style={{ width: LABEL_W + laneWidth }}>
            <div className="mvt-corner">
              <i className="fa-solid fa-magnifying-glass" />
              <input
                className="mvt-filter"
                placeholder="Filter nodes"
                value={nodeFilter}
                onChange={(e) => setNodeFilter(e.target.value)}
              />
              <button
                className="mvt-icon-btn"
                title="Collapse or expand every node"
                onClick={() => {
                  const nodes = [...new Set(tracks.map((t) => t.nodeName))];
                  const anyOpen = nodes.some((n) => !collapsed[n]);
                  setCollapsed(Object.fromEntries(nodes.map((n) => [n, anyOpen])));
                }}
              >
                <i className="fa-solid fa-layer-group" />
              </button>
            </div>
            <div className="mvt-ticks" onPointerDown={onRulerPointerDown}>
              {ruler}
              <div className="mvt-end" style={{ left: PAD + length * zoom }} title={`End: ${clock(length)}`} />
            </div>
          </div>
          {rows.map(renderRow)}
          <div className="mvt-past" style={{ left: ORIGIN + length * zoom, height: contentHeight }} />
          <div className="mvt-playhead" ref={playheadRef} style={{ height: contentHeight }}>
            <div className="mvt-playhead__head" />
          </div>
          {marquee ? (
            <div
              className="mvt-marquee"
              style={{
                left: Math.min(marquee.x0, marquee.x1),
                top: Math.min(marquee.y0, marquee.y1),
                width: Math.abs(marquee.x1 - marquee.x0),
                height: Math.abs(marquee.y1 - marquee.y0),
              }}
            />
          ) : null}
          {rows.length <= 1 && animation ? (
            <div className="mvt-empty" style={{ top: RULER_H + ROW_H + 8 }}>
              {editable
                ? 'No keys yet. Select a node and press K, or right-click a node in the list to add a track.'
                : 'This animation keys no nodes shown here.'}
            </div>
          ) : null}
          {!animation ? (
            <div className="mvt-empty" style={{ top: RULER_H + 8 }}>
              The model has no animations. Use <i className="fa-solid fa-ellipsis" /> › New Animation to make one.
            </div>
          ) : null}
        </div>
      </div>

      {prompt ? <TimelinePrompt prompt={prompt} onClose={() => setPrompt(undefined)} report={report} /> : null}
      {ContextMenuComponent ? createPortal(ContextMenuComponent, document.body) : null}
    </div>
  );
};

/** The animation list: the model's own first, then each supermodel's, locked. */
function AnimationPicker(props: {
  tab: TabModelViewerState;
  open: boolean;
  setOpen: (open: boolean) => void;
  shown: KotOR.OdysseyModelAnimation[];
  onPick: (animation: KotOR.OdysseyModelAnimation) => void;
}) {
  const { tab, open, setOpen, shown, onPick } = props;
  const [search, setSearch] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<React.CSSProperties>({});
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { const target = e.target as Node;
      if (!ref.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false); };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  const current = tab.currentAnimation;
  const own = tab.animations.filter((a) => tab.isOwnAnimation(a)).length;
  const inherited = tab.animations.length - own;
  const matches = shown.filter((a) => a.name.toLowerCase().includes(search.toLowerCase()));
  const groups = new Map<string, KotOR.OdysseyModelAnimation[]>();
  for (const a of matches) {
    const key = tab.isOwnAnimation(a) ? '' : (tab.animationSourceName(a) ?? 'supermodel');
    const arr = groups.get(key) ?? [];
    arr.push(a);
    groups.set(key, arr);
  }
  const ordered = [...groups].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : 0));
  const setFilter = (f: TabModelViewerState['animationFilter']) => { tab.animationFilter = f; setSearch(search); tab.processEventListener('onAnimationChange', [tab]); };

  // The menu opens above the button, outside the panel that would clip it.
  const toggle = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPlace({ position: 'fixed', left: r.left, bottom: window.innerHeight - r.top + 4, top: 'auto' });
    setOpen(!open);
  };

  return (
    <div className="mvt-picker" ref={ref}>
      <button className={`mvt-picker__button${tab.isOwnAnimation(current) ? '' : ' is-locked'}`} onClick={toggle} title="Choose the animation">
        <i className={`fa-solid ${current && !tab.isOwnAnimation(current) ? 'fa-lock' : 'fa-person-running'}`} />
        <span>{current?.name ?? 'No animation'}</span>
        <i className="fa-solid fa-chevron-down mvt-picker__chevron" />
      </button>
      {open ? (
        createPortal(<div className="mvt-picker__menu" ref={menuRef} style={place}>
          <input autoFocus className="mvt-picker__search" placeholder="Search animations" value={search} onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); if (e.key === 'Enter' && matches[0]) onPick(matches[0]); }} />
          <div className="mvt-chips">
            <button className={tab.animationFilter === 'all' ? 'is-active' : ''} onClick={() => setFilter('all')}>All {tab.animations.length}</button>
            <button className={tab.animationFilter === 'own' ? 'is-active' : ''} onClick={() => setFilter('own')}><i className="fa-solid fa-person-running" /> Own {own}</button>
            <button className={tab.animationFilter === 'inherited' ? 'is-active' : ''} onClick={() => setFilter('inherited')}><i className="fa-solid fa-lock" /> Supermodel {inherited}</button>
          </div>
          <div className="mvt-picker__list">
            {ordered.map(([group, list]) => (
              <React.Fragment key={group || 'own'}>
                <div className="mvt-picker__group">
                  {group ? <><i className="fa-solid fa-lock" /> From {group} · read-only</> : <><i className="fa-solid fa-person-running" /> {KotOR.modelName(tab.odysseyModel)} · own</>}
                </div>
                {list.map((a) => (
                  <div
                    key={a.name}
                    className={`mvt-picker__item${a === current ? ' is-current' : ''}${group ? ' is-locked' : ''}`}
                    {...pressable(() => onPick(a))}
                  >
                    <i className={`fa-solid ${group ? 'fa-lock' : 'fa-person-running'}`} />
                    <span>{a.name}</span>
                    <span className="mvt-picker__len">{clock(a.length)}</span>
                  </div>
                ))}
              </React.Fragment>
            ))}
            {!ordered.length ? <div className="mvt-picker__none">No animations match.</div> : null}
          </div>
        </div>, document.body)
      ) : null}
    </div>
  );
}

/** A small form over the timeline, in place of the browser's prompt (which Electron lacks). */
function TimelinePrompt(props: { prompt: PromptState; onClose: () => void; report: (error: string | undefined | void) => void }) {
  const { prompt, onClose } = props;
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(prompt.fields.map((f) => [f.key, f.value])));
  const [error, setError] = useState<string>();
  const submit = () => {
    const refused = prompt.submit(values);
    if (refused) setError(refused);
    else onClose();
  };
  return (
    <div className="mvt-prompt" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onClose(); if (e.key === 'Enter') submit(); }}>
      <div className="mvt-prompt__title">{prompt.title}</div>
      {prompt.fields.map((field, i) => (
        <label key={field.key} className="mvt-prompt__field">
          <span>{field.label}</span>
          <input
            autoFocus={i === 0}
            type={field.type ?? 'text'}
            step={field.type === 'number' ? 'any' : undefined}
            value={values[field.key]}
            onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}
          />
        </label>
      ))}
      {error ? <div className="mvt-prompt__error">{error}</div> : null}
      <div className="mvt-prompt__actions">
        <button className="mvt-btn" onClick={onClose}>Cancel</button>
        <button className="mvt-btn is-primary" onClick={submit}>OK</button>
      </div>
    </div>
  );
}
