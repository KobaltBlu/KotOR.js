import React, { useState } from "react";
import { PropRow } from "@apps/forge/components/tabs/tab-model-viewer/panels/ModelFields";
import { ForgeButton, ForgeNumberField } from "@apps/forge/components/ui";
import * as KotOR from "@apps/forge/KotOR";
import { spanOf } from "@apps/forge/spell-designer/curves";
import { keysIn, partsOf, type EffectPart } from "@apps/forge/spell-designer/parts";
import { followPath, setSpin, spinOf, type Path, type PathKind, type PathPace, type Ring } from "@apps/forge/spell-designer/paths";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

const { OdysseyModelControllerType: Values } = KotOR;
const KINDS: Record<PathKind, string> = { line: "Line", circle: "Circle", spiral: "Spiral" };
const PACES: Record<PathPace, string> = { even: "Even", faster: "Faster and faster", slower: "Slower and slower" };
const MOST_COPIES = 36;
/** Nearer to the middle than this, copies are on top of each other. */
const OFF_CENTRE = 0.02;

interface ToolProps { tab: TabSpellDesignerState; part: EffectPart }

function Num({ label, value, onCommit, title, step = 0.1, min, max }: { label: string; value: number; onCommit: (value: number) => void; title?: string; step?: number; min?: number; max?: number }) {
  return (
    <PropRow label={label} title={title}>
      <ForgeNumberField aria-label={label} step={String(step)} min={min} max={max} value={Number(value.toFixed(3))} onCommit={(next) => onCommit(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, next)))} />
    </PropRow>
  );
}

function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string>; onChange: (value: T) => void }) {
  return (
    <PropRow label={label}>
      <select className="input" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {(Object.keys(options) as T[]).map((each) => <option key={each} value={each}>{options[each]}</option>)}
      </select>
    </PropRow>
  );
}

/** How fast a part turns on the spot. */
export function SpinRow({ tab, node }: { tab: TabSpellDesignerState; node: KotOR.OdysseyModelNode }) {
  const { animation, odysseyModel: model } = tab;
  if (!animation) return null;
  const speed = spinOf(animation, node);
  const commit = (degrees: number) => tab.editModel(`spin:${node.uuid}`, `Spin of ${node.name}`, () => setSpin(model, animation, node, degrees), "look", node);
  if (speed === undefined) {
    return (
      <PropRow label="Spin">
        <ForgeButton size="sm" title="It turns in a way of its own now, which this takes away" onClick={() => commit(0)}>Stop Its Own Turning</ForgeButton>
      </PropRow>
    );
  }
  return (
    <Num
      label="Spin (°/s)" value={speed} step={5} min={-1440} max={1440} onCommit={commit}
      title={animation.name.toLowerCase() === "duration" ? "Less than 0 turns the other way. A part that loops makes whole turns, so this is rounded" : "Less than 0 turns the other way"}
    />
  );
}

function PathTool({ tab, part: { node } }: ToolProps) {
  const { animation, odysseyModel: model } = tab;
  const [path, setPath] = useState<Path>(() => {
    const { x, y, z } = node.position;
    const span = animation && spanOf(model, animation, node);
    const away = Math.hypot(x, y);
    return { kind: "circle", from: span?.from ?? 0, to: span?.to ?? animation?.length ?? 1, pace: "even", end: [x, y, z + 2], radius: away > OFF_CENTRE ? away : 1.5, endRadius: 0, turns: 1, rise: 0 };
  });
  if (!animation) return null;
  const set = (change: Partial<Path>) => setPath((was) => ({ ...was, ...change }));
  const isMoving = keysIn(animation, node, Values.Position).length > 0;
  const { kind, from, end } = path;
  const to = Math.min(path.to, animation.length);
  return (
    <details className="part-tool">
      <summary>Move Along a Path</summary>
      <Pick label="Path" value={kind} options={KINDS} onChange={(next) => set({ kind: next })} />
      {kind === "line" ? ["X", "Y", "Z"].map((axis, i) => <Num key={axis} label={`To ${axis} (m)`} value={end[i]} onCommit={(value) => set({ end: end.map((each, at) => (at === i ? value : each)) })} />) : (
        <>
          <Num label="Radius (m)" value={path.radius} min={0} onCommit={(radius) => set({ radius })} title="It goes round what it hangs on, from the side it is on now" />
          {kind === "spiral" && <Num label="Radius at the end (m)" value={path.endRadius} min={0} onCommit={(endRadius) => set({ endRadius })} />}
          <Num label="Turns" value={path.turns} step={0.25} min={-20} max={20} onCommit={(turns) => set({ turns })} title="Less than 0 goes the other way round" />
          <Num label="Rises (m)" value={path.rise} onCommit={(rise) => set({ rise })} />
        </>
      )}
      <Num label="Sets off at (s)" value={from} min={0} max={animation.length} onCommit={(next) => set({ from: next })} />
      <Num label="Arrives at (s)" value={to} min={0} max={animation.length} onCommit={(next) => set({ to: next })} />
      <Pick label="Speed" value={path.pace} options={PACES} onChange={(pace) => set({ pace })} />
      <div className="part-tool__do">
        <ForgeButton
          size="sm" disabled={to <= from} title={to <= from ? "It has to arrive after it sets off" : isMoving ? "In place of how it moves now" : undefined}
          onClick={() => tab.drop(`Path of ${node.name}`, () => followPath(model, animation, node, { ...path, to }), node)}
        >
          {isMoving ? "Replace Its Path" : "Move Along This"}
        </ForgeButton>
      </div>
    </details>
  );
}

function RingTool({ tab, part }: ToolProps) {
  const { node } = part;
  const { animation, odysseyModel: model } = tab;
  const [ring, setRing] = useState<Ring>({ count: 6, later: 0, isTogether: false });
  if (!animation) return null;
  const set = (change: Partial<Ring>) => setRing((was) => ({ ...was, ...change }));
  const isInMiddle = Math.hypot(node.position.x, node.position.y) < OFF_CENTRE && !keysIn(animation, node, Values.Position).some(({ values: [x, y] }) => Math.hypot(x, y) >= OFF_CENTRE);
  const parts = partsOf(model);
  const at = parts.findIndex((each) => each.node === node);
  const after = parts.slice(at + 1);
  const next = after.findIndex(({ depth }) => depth <= part.depth);
  const hasBurst = [part, ...(next < 0 ? after : after.slice(0, next))].some(({ kind }) => kind === "burst");
  return (
    <details className="part-tool">
      <summary>Repeat Around a Ring</summary>
      <Num label="How many" value={ring.count} min={2} max={MOST_COPIES} step={1} title="With this one" onCommit={(count) => set({ count: Math.round(count) })} />
      <Num label="Each later by (s)" value={ring.later} min={0} max={animation.length} step={0.05} onCommit={(later) => set({ later })} />
      <PropRow label="All end together">
        <input type="checkbox" className="ui-checkbox" aria-label="All end together" checked={ring.isTogether} disabled={!ring.later} onChange={(e) => set({ isTogether: e.target.checked })} />
      </PropRow>
      {isInMiddle && <p className="part-details__say">It is in the middle, so its copies will be too. Move it out first to have a ring.</p>}
      {hasBurst && ring.later > 0 && <p className="part-details__say">Bursts are never later: all of an effect's go off at once.</p>}
      <div className="part-tool__do">
        <ForgeButton size="sm" onClick={() => tab.repeatPart(part, ring)}>Repeat</ForgeButton>
      </div>
    </details>
  );
}

/** Ways to move a part, and to have more of it. */
export function MotionTools(props: ToolProps) {
  return (
    <>
      <PathTool {...props} />
      <RingTool {...props} />
    </>
  );
}
