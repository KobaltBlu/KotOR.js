import React from "react";
import { ForgeNumberField } from "./ForgeNumberField";
import { ForgeScrubLabel } from "./ForgeScrubLabel";

export type Vector3Axis = 'x' | 'y' | 'z';

export interface ForgeVector3FieldProps {
  value: { x: number; y: number; z: number };
  /** Called with the axis and its new value, whether typed or scrubbed. */
  onCommit: (axis: Vector3Axis, value: number) => void;
  /** Scrub change per pixel (default 0.01). */
  step?: number;
  /** Axes whose value differs across the selection; they show a dash. */
  mixed?: Partial<Record<Vector3Axis, boolean>>;
  /** Called while an axis tag is scrubbed; defaults to onCommit. */
  onScrub?: (axis: Vector3Axis, value: number) => void;
}

const AXES: Vector3Axis[] = ['x', 'y', 'z'];

/**
 * X, Y and Z on one row, each with a colored axis tag that can be dragged to
 * scrub its value, like the vector fields of the Unity and Godot inspectors.
 */
export const ForgeVector3Field = function(props: ForgeVector3FieldProps){
  const { value, onCommit, step, mixed, onScrub } = props;
  return (
    <div className="forge-vec3">
      {AXES.map((axis) => (
        <div key={axis} className={`forge-vec3__axis forge-vec3__axis--${axis}`}>
          <ForgeScrubLabel
            className="forge-vec3__tag"
            value={value[axis]}
            step={step}
            onScrub={(next) => (onScrub ?? onCommit)(axis, next)}
            title={`${axis.toUpperCase()}: drag to change (Shift: faster, Alt: finer)`}
          >
            {axis.toUpperCase()}
          </ForgeScrubLabel>
          <ForgeNumberField
            className="forge-vec3__input"
            value={value[axis]}
            mixed={mixed?.[axis]}
            onCommit={(next) => onCommit(axis, next)}
          />
        </div>
      ))}
    </div>
  );
};
