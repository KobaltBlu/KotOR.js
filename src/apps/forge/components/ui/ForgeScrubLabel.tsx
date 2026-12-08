import React, { useRef } from "react";

/**
 * The value a scrub has reached: `start` moved by `dx` pixels at `step` per
 * pixel, ten times faster with Shift and ten times finer with Alt. Rounded to
 * the step's precision so values stay tidy.
 */
export function scrubValue(start: number, dx: number, step: number, modifiers: { fast?: boolean; fine?: boolean } = {}): number {
  let rate = step;
  if(modifiers.fast) rate *= 10;
  if(modifiers.fine) rate /= 10;
  const decimals = Math.min(6, Math.max(0, Math.ceil(-Math.log10(rate))));
  return Number((start + dx * rate).toFixed(decimals));
}

export interface ForgeScrubLabelProps {
  /** The value when the drag starts. */
  value: number;
  /** Called with each new value while dragging. */
  onScrub: (value: number) => void;
  /** Change per pixel dragged (default 0.01). */
  step?: number;
  className?: string;
  title?: string;
  children: React.ReactNode;
}

/**
 * A label that changes its field's value when dragged sideways, as in the
 * Unity, Unreal and Godot inspectors. Shift drags faster, Alt finer.
 */
export const ForgeScrubLabel = function(props: ForgeScrubLabelProps){
  const { value, onScrub, step = 0.01, className, title, children } = props;
  const drag = useRef<{ startX: number; startValue: number; moved: boolean } | null>(null);

  return (
    <span
      className={`forge-scrub-label${className ? ` ${className}` : ''}`}
      title={title ?? 'Drag to change (Shift: faster, Alt: finer)'}
      onPointerDown={(e) => {
        if(e.button !== 0) return;
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        drag.current = { startX: e.clientX, startValue: Number.isFinite(value) ? value : 0, moved: false };
      }}
      onPointerMove={(e) => {
        const state = drag.current;
        if(!state) return;
        const dx = e.clientX - state.startX;
        if(!state.moved && Math.abs(dx) < 2) return;
        state.moved = true;
        onScrub(scrubValue(state.startValue, dx, step, { fast: e.shiftKey, fine: e.altKey }));
      }}
      onPointerUp={(e) => {
        drag.current = null;
        (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
      }}
      onPointerCancel={() => { drag.current = null; }}
    >
      {children}
    </span>
  );
};
