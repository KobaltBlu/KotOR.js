import React, { useState } from "react";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import * as KotOR from "@apps/forge/KotOR";
import type { TabModelViewerState } from "@apps/forge/states/tabs";
import { NumberProp, PropRow, SelectProp } from "./ModelFields";

export interface CutSectionProps {
  tab: TabModelViewerState;
}

const AXES: KotOR.CutAxis[] = ['x', 'y', 'z'];
const fmt = (v: number) => (Number.isFinite(v) ? String(Number(v.toFixed(3))) : '—');

let cuts = 0;

/**
 * Cut the model at a plane square to one of its axes and keep one side:
 * faces the plane crosses are cut along it, keeping their texture and
 * lightmap coordinates. Walkmeshes are left as they are.
 */
export const CutSection: React.FC<CutSectionProps> = ({ tab }) => {
  const [axis, setAxis] = useState<KotOR.CutAxis>('x');
  const [position, setPosition] = useState(0);
  const [keep, setKeep] = useState<'below' | 'above'>('below');
  const [message, setMessage] = useState('');
  const model = tab.odysseyModel;
  if (!model?.modelHeader) return null;
  const key = axis.toUpperCase();
  const extent = KotOR.modelExtent(model);
  const min = extent ? extent.min[axis] : NaN, max = extent ? extent.max[axis] : NaN;

  const cut = () => {
    let result: KotOR.CutResult | undefined;
    const error = tab.editModel(`cut:${++cuts}`, 'Cut model', () => {
      result = KotOR.cutModelAtPlane(model, { axis, position, keep });
    }, 'model');
    if (error || !result) { setMessage(error ?? ''); return; }
    const parts = [
      result.cut.length ? `Cut ${result.cut.length} mesh${result.cut.length === 1 ? '' : 'es'}` : '',
      result.emptied.length ? `emptied ${result.emptied.join(', ')}` : '',
      result.skipped.length ? `left ${result.skipped.join(', ')} as ${result.skipped.length === 1 ? 'it was' : 'they were'}` : '',
    ].filter(Boolean);
    setMessage(`${parts.join('; ')}.`);
  };

  return (
    <SectionContainer name="Cut" collapsible>
      <SelectProp
        label="Axis"
        value={AXES.indexOf(axis)}
        editable
        options={AXES.map((a, i) => [i, a.toUpperCase()])}
        onChange={(i) => setAxis(AXES[i] ?? 'x')}
      />
      <NumberProp
        label="Position"
        title={`Where the plane crosses the ${key} axis, in the model's space (the model spans ${fmt(min)} to ${fmt(max)})`}
        value={position}
        editable
        onCommit={setPosition}
      />
      <SelectProp
        label="Keep"
        value={keep === 'below' ? 0 : 1}
        editable
        options={[[0, `Below (${key} < position)`], [1, `Above (${key} > position)`]]}
        onChange={(v) => setKeep(v ? 'above' : 'below')}
      />
      <PropRow label="Model Spans">{`${fmt(min)} to ${fmt(max)}`}</PropRow>
      <PropRow label="" title="Cut every mesh the plane crosses and drop what lies on the other side. Walkmeshes stay as they are.">
        <div className="button-group">
          <button className="forge-btn forge-btn--sm" onClick={cut}>Cut Model</button>
        </div>
      </PropRow>
      {message ? <PropRow label="">{message}</PropRow> : null}
    </SectionContainer>
  );
};
