import React from "react";
import * as KotOR from "@apps/game/KotOR";
import type { CameraFocus } from "@apps/game/KotOR";
import { Segmented, Slider, TextField } from "./controls";

/** The form for a camera focus: what stays sharp, and how soft the rest goes. Used for the sequence's focus, a shot's and a key's. */

/** The distance a focus starts at when it stops following an object. */
const START_DISTANCE = 3;

export const FocusEditor: React.FC<{
  focus: CameraFocus;
  /** The id of the list of tags to suggest. */
  tagList: string;
  /** The new focus and the part of it that changed, to group undo by. */
  onChange: (focus: CameraFocus, field: string) => void;
}> = ({ focus, tagList, onChange }) => {
  const byTag = focus.tag !== undefined;
  const { tag, distance, ...lens } = focus;
  const range = focus.range ?? KotOR.FOCUS_RANGE;
  const amount = focus.amount ?? KotOR.FOCUS_AMOUNT;
  const metres = distance ?? START_DISTANCE;
  return (
    <>
      <Segmented size="sm" label="Keep sharp" value={byTag ? 'object' : 'distance'}
        onChange={(id) => onChange(id === 'object' ? { tag: tag ?? 'pc', ...lens } : { distance: metres, ...lens }, 'mode')}
        options={[{ id: 'object', label: 'Object', hint: 'Stays sharp wherever it and the camera go' }, { id: 'distance', label: 'Distance', hint: 'A fixed distance ahead of the camera' }]} />
      {byTag
        ? <TextField label="Keep sharp" value={tag ?? ''} placeholder="pc" list={tagList} mono onChange={(v) => onChange({ ...focus, tag: v }, 'tag')} />
        : (
          // Finer steps up close, where a small move shows most.
          <Slider label="Distance" hint="How far ahead of the camera is sharp" value={Math.log(metres)} min={Math.log(0.3)} max={Math.log(60)} step={0.01} text={`${metres.toFixed(metres < 10 ? 2 : 1)} m`}
            onChange={(v) => onChange({ ...focus, distance: Math.round(Math.exp(v) * 100) / 100 }, 'distance')} />
        )}
      <Slider label="Blur" hint="How soft everything else goes" value={amount} min={0} max={1} step={0.01} text={`${Math.round(amount * 100)}%`} onChange={(v) => onChange({ ...focus, amount: v }, 'amount')} />
      <Slider label="Sharp depth" hint="How much depth around it stays sharp" value={range} min={0} max={10} step={0.1} text={`${range.toFixed(1)} m`} onChange={(v) => onChange({ ...focus, range: v }, 'range')} />
    </>
  );
};
