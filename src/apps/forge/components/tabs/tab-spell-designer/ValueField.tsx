import React, { useState } from "react";
import { CurveGraph } from "@apps/forge/components/tabs/tab-spell-designer/CurveGraph";
import { PropRow } from "@apps/forge/components/tabs/tab-model-viewer/panels/ModelFields";
import { ForgeButton, ForgeNumberField } from "@apps/forge/components/ui";
import { hexToRgb01, rgb01ToHex } from "@apps/forge/helpers/forgeColor";
import type * as KotOR from "@apps/forge/KotOR";
import { setKeys, startChanging, stopChanging, valueAt, type CurveKey } from "@apps/forge/spell-designer/curves";
import { readValue, setKeyValues, setRestValue, type PartKey } from "@apps/forge/spell-designer/parts";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

/** More keys than this are folded away. */
const FEW = 4;
const AXES = ["X", "Y", "Z", "W"];

export interface ValueInputProps {
  /** Read out with each number. */
  name: string;
  values: readonly number[];
  isColor?: boolean;
  /** What one of the file's is worth in what is shown. */
  scale?: number;
  min?: number;
  max?: number;
  step?: number;
  onCommit: (values: number[]) => void;
}

/** One number, a place or a colour. */
export function ValueInput({ name, values, isColor, scale = 1, min, max, step = 0.1, onCommit }: ValueInputProps) {
  if (isColor) {
    const [r, g, b] = values;
    return (
      <input
        type="color" aria-label={name} value={rgb01ToHex({ r, g, b })}
        onChange={(e) => {
          const picked = hexToRgb01(e.target.value);
          if (picked) onCommit([picked.r, picked.g, picked.b]);
        }}
      />
    );
  }
  const within = (value: number): number => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value));
  return (
    <>
      {values.map((value, i) => (
        <ForgeNumberField
          key={i} aria-label={values.length > 1 ? `${name} ${AXES[i]}` : name} min={min} max={max} step={String(step)}
          value={Number((value * scale).toFixed(scale > 1 ? 2 : 4))}
          onCommit={(typed) => onCommit(values.map((each, at) => (at === i ? within(typed) / scale : each)))}
        />
      ))}
    </>
  );
}

export interface ValueFieldProps extends Pick<ValueInputProps, "isColor" | "scale" | "min" | "max" | "step"> {
  tab: TabSpellDesignerState;
  node: KotOR.OdysseyModelNode;
  type: number;
  label: string;
  /** What the games take it as when the part does not say. */
  otherwise?: readonly number[];
  unit?: string;
  title?: string;
}

/** A value of a part: what it is at rest, or what it is at each time while the effect plays, since that wins. */
export function ValueField({ tab, node, type, label, otherwise = [0], unit, title, ...how }: ValueFieldProps) {
  const { rest, changes } = readValue(tab.odysseyModel, node, type);
  if (changes.length) return <ChangeList tab={tab} node={node} type={type} label={label} unit={unit} title={title} {...how} />;
  return (
    <PropRow label={unit ? `${label} (${unit})` : label} title={title}>
      <span className="part-value">
        <ValueInput
          name={label} values={rest ?? otherwise} {...how}
          onCommit={(values) => tab.editModel(`rest:${type}:${node.uuid}`, `${label} of ${node.name}`, () => setRestValue(node, type, values), "look", node)}
        />
        {tab.animation && (
          <ForgeButton
            size="sm" className="part-value__change" aria-label={`Change ${label.toLowerCase()} over time`} title="Change it over time, with a graph"
            onClick={() => tab.drop(`${label} of ${node.name} over time`, () => startChanging(tab.odysseyModel, tab.animation!, node, type, otherwise), node)}
          >
            <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true"><path d="M1 11 C6 11 5 1 10 1 S13 6 15 6" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
          </ForgeButton>
        )}
      </span>
    </PropRow>
  );
}

/** What a value is over the time the effect plays: a graph, and its numbers. */
export function ChangeList(props: Omit<ValueFieldProps, "otherwise">) {
  const { changes } = readValue(props.tab.odysseyModel, props.node, props.type);
  return <>{changes.map((change) => <Change key={change.animation} {...props} {...change} isOneOfMany={changes.length > 1} />)}</>;
}

function Change({ tab, node, type, label, unit, title, animation: name, keys, isOneOfMany, ...how }: Omit<ValueFieldProps, "otherwise"> & { animation: string; keys: PartKey[]; isOneOfMany: boolean }) {
  const [picked, setPicked] = useState<number>();
  const animation = tab.odysseyModel.animations.find((each) => each.name === name)!;
  const say = `${label} of ${node.name}`;
  const at = picked === undefined ? undefined : keys[picked];
  const commit = (next: CurveKey[], isTyped = false): void => {
    const edit = () => setKeys(tab.odysseyModel, animation, node, type, next);
    if (isTyped) tab.editModel(`curve:${name}:${type}:${node.uuid}`, say, edit, "look", node);
    else tab.drop(say, edit, node);
  };
  /** In the middle of the widest gap, or where the effect is held. */
  const add = (): void => {
    const held = tab.held === undefined || tab.animation !== animation ? undefined : tab.playheadHere;
    const times = [0, ...keys.map(({ time }) => time), animation.length];
    const gaps = times.slice(1).map((time, i) => ({ wide: time - times[i], middle: (time + times[i]) / 2 }));
    const time = held !== undefined && !keys.some((key) => Math.abs(key.time - held) < 0.01) ? held : gaps.reduce((a, b) => (b.wide > a.wide ? b : a)).middle;
    setPicked(keys.filter((key) => key.time <= time).length);
    commit([...keys, { time, values: valueAt(keys, time) }]);
  };
  // A turn is four numbers that mean nothing one by one.
  const hasGraph = keys[0].values.length < 4;
  return (
    <div className="part-changes">
      <p className="part-changes__name" title={title}>
        {unit ? `${label} (${unit})` : label}
        <span className="part-changes__about">{isOneOfMany ? `in ${name}` : "as it plays"}</span>
      </p>
      {hasGraph && (
        <>
          <CurveGraph name={say} keys={keys} length={animation.length} {...how} unit={unit} picked={picked} onPick={setPicked} onCommit={commit} now={tab.held !== undefined && tab.animation === animation ? tab.playheadHere : undefined} />
          <div className="part-changes__do">
            <ForgeButton size="sm" title="Or double-click on the graph" onClick={add}>Add Point</ForgeButton>
            <ForgeButton size="sm" disabled={!at || keys.length < 2} onClick={() => { setPicked(undefined); commit(keys.filter((key) => key !== at)); }}>Delete Point</ForgeButton>
            <ForgeButton size="sm" title="One value all the time: the most it is now" onClick={() => tab.drop(say, () => stopChanging(tab.odysseyModel, node, type), node)}>Keep Constant</ForgeButton>
          </div>
        </>
      )}
      <details open={(!hasGraph && keys.length <= FEW) || (how.isColor && keys.length <= FEW) || undefined}>
        <summary>{how.isColor ? "Colours" : "Numbers"} ({keys.length})</summary>
        <ul>
          {keys.map(({ frame, time, values }, i) => {
            const when = `${Number(time.toFixed(3))} s`;
            return (
              <li key={i} className={i === picked ? "is-picked" : undefined}>
                <span>{when}</span>
                <span className="part-value">
                  <ValueInput
                    name={`${label} at ${when}`} values={values} {...how}
                    onCommit={(next) => tab.editModel(`key:${name}:${i}:${type}:${node.uuid}`, `${say} at ${when}`, () => setKeyValues(node, type, frame, next), "look", node)}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      </details>
    </div>
  );
}
