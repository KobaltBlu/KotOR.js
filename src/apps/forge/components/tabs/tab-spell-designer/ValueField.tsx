import React from "react";
import { PropRow } from "@apps/forge/components/tabs/tab-model-viewer/panels/ModelFields";
import { ForgeNumberField } from "@apps/forge/components/ui";
import { hexToRgb01, rgb01ToHex } from "@apps/forge/helpers/forgeColor";
import type * as KotOR from "@apps/forge/KotOR";
import { readValue, setKeyValues, setRestValue } from "@apps/forge/spell-designer/parts";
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
      </span>
    </PropRow>
  );
}

/** What a value is at each time it is told to change. */
export function ChangeList({ tab, node, type, label, unit, title, ...how }: Omit<ValueFieldProps, "otherwise">) {
  const { changes } = readValue(tab.odysseyModel, node, type);
  return (
    <>
      {changes.map(({ animation, keys }) => (
        <details key={animation} className="part-changes" open={keys.length <= FEW || undefined}>
          <summary title={title}>
            {unit ? `${label} (${unit})` : label}
            <span className="part-changes__about">{changes.length > 1 ? `${animation}, ` : ""}{keys.length === 1 ? "set as it plays" : `changes ${keys.length} times`}</span>
          </summary>
          <ul>
            {keys.map(({ frame, time, values }, i) => {
              const at = `${Number(time.toFixed(3))} s`;
              return (
                <li key={i}>
                  <span>{at}</span>
                  <span className="part-value">
                    <ValueInput
                      name={`${label} at ${at}`} values={values} {...how}
                      onCommit={(next) => tab.editModel(`key:${animation}:${i}:${type}:${node.uuid}`, `${label} of ${node.name} at ${at}`, () => setKeyValues(node, type, frame, next), "look", node)}
                    />
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
      ))}
    </>
  );
}
