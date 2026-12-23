import React, { useEffect, useRef, useState } from "react";
import * as KotOR from "@apps/game/KotOR";

/**
 * Over the game view while the filter is compared with the picture before it:
 * the line between the two, or a reminder that the filter is off. The picture
 * itself is split by the renderer, and none of this is in a take.
 */

/** The game's picture on the page: a sequence's bars or output size can leave it smaller than the window. */
const pictureBox = () => KotOR.GpuAreaView.instance?.canvas.getBoundingClientRect() ?? { left: 0, width: window.innerWidth };

export const CompareView: React.FC<{ split: boolean; onDone: () => void }> = ({ split, onDone }) => {
  const [at, setAt] = useState(KotOR.Machinima.splitAt);
  const [box, setBox] = useState(pictureBox);
  const dragging = useRef(false);
  useEffect(() => {
    const measure = () => setBox(pictureBox());
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [split]);
  const move = (to: number) => {
    const next = Math.max(0, Math.min(1, to));
    KotOR.Machinima.splitAt = next;
    setAt(next);
  };
  if (!split) return <button type="button" className="mbtn mbtn-sm mbefore" onClick={onDone}>Filter off <kbd>B</kbd></button>;
  return (
    <div className="msplit" style={{ left: box.left + at * box.width }} role="slider" tabIndex={0} aria-label="Line between before and after"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(at * 100)}
      onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); dragging.current = true; }}
      onPointerMove={(e) => { if (dragging.current) move((e.clientX - box.left) / Math.max(1, box.width)); }}
      onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }}
      onKeyDown={(e) => {
        const step = e.code === 'ArrowLeft' ? -0.01 : e.code === 'ArrowRight' ? 0.01 : 0;
        if (!step) return;
        e.preventDefault();
        e.stopPropagation();
        move(at + step * (e.shiftKey ? 10 : 1));
      }}>
      <span className="msplit-label is-before">Before</span>
      <span className="msplit-label is-after">After</span>
    </div>
  );
};
