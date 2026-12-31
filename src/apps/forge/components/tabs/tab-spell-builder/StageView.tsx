import React, { useEffect, useRef } from "react";
import type * as KotOR from "@apps/forge/KotOR";

export interface StageViewProps {
  /** Where the game goes. */
  hostRef: React.Ref<HTMLDivElement>;
  /** The stage, once it is there to look at. */
  stage?: KotOR.SpellStage;
  /** Said while there is no stage. */
  idle: string;
  onPause: () => void;
  onPlay: () => void;
  children?: React.ReactNode;
}

/** The stage, with the mouse and keys that look around it. */
export function StageView({ hostRef, stage, idle, onPause, onPlay, children }: StageViewProps) {
  const glassRef = useRef<HTMLDivElement>(null);
  useEffect(() => (stage && glassRef.current ? stage.camera.listen(glassRef.current) : undefined), [stage]);

  return (
    <div className="tab-spell-builder__stage">
      <div className="tab-spell-builder__game" ref={hostRef} />
      {stage ? (
        <div
          ref={glassRef}
          className="tab-spell-builder__glass"
          role="group"
          aria-label="Stage. Drag or use the arrow keys to look around, the wheel or plus and minus to move closer or away, and Space to pause."
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key !== " ") return;
            e.preventDefault();
            if (stage.isPlaying) onPause();
            else onPlay();
          }}
        />
      ) : <p className="tab-spell-builder__idle" role="status">{idle}</p>}
      {children}
    </div>
  );
}
