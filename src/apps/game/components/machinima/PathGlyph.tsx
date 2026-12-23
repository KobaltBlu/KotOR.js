import React from "react";
import * as KotOR from "@apps/game/KotOR";
import type { MachinimaSequence } from "@apps/game/KotOR";

/**
 * A top-down sketch of a sequence's camera path: one stroke per shot, a dot
 * where each shot starts and a ring on the character's mark. Used as the
 * map in the inspector.
 */

interface PathGlyphProps {
  sequence: MachinimaSequence | null | undefined;
  width?: number;
  height?: number;
  /** 0..1 along the sequence: draws the camera's place on the path. */
  progress?: number | null;
}

export const PathGlyph: React.FC<PathGlyphProps> = ({ sequence, width = 84, height = 56, progress = null }) => {
  // Keys are edited in place, so this is worked out on every render (it is cheap).
  const drawn = (() => {
    const flown = KotOR.shotRanges(sequence).filter(({ shot }) => !KotOR.isGameShot(shot) && shot.keys.length)
      .map(({ shot }) => shot.keys.map((k): [number, number] => [k.pos[0], k.pos[1]]));
    const mark = sequence?.mark ? [sequence.mark.pos[0], sequence.mark.pos[1]] as [number, number] : null;
    const all = mark ? [...flown.flat(), mark] : flown.flat();
    if (!all.length) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [px, py] of all) { minX = Math.min(minX, px); minY = Math.min(minY, py); maxX = Math.max(maxX, px); maxY = Math.max(maxY, py); }
    const pad = 7;
    const spanX = Math.max(maxX - minX, 1e-3);
    const spanY = Math.max(maxY - minY, 1e-3);
    const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
    const ox = (width - spanX * scale) / 2;
    const oy = (height - spanY * scale) / 2;
    // World +Y is up the screen.
    const map = ([px, py]: [number, number]): [number, number] => [ox + (px - minX) * scale, height - (oy + (py - minY) * scale)];
    const shots = flown.map((points) => points.map(map));
    let head: [number, number] | null = null;
    // None in a shot the game films.
    const pose = progress !== null && sequence ? KotOR.evaluateCamera(sequence, progress * KotOR.sequenceDuration(sequence)) : null;
    if (pose) head = map([pose.position.x, pose.position.y]);
    return { shots, mark: mark ? map(mark) : null, head };
  })();

  return (
    <svg className="mglyph" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <defs>
        <pattern id="mglyph-grid" width="8" height="8" patternUnits="userSpaceOnUse">
          <path d="M8 0H0V8" fill="none" stroke="currentColor" strokeOpacity="0.07" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width={width} height={height} fill="url(#mglyph-grid)" />
      {drawn?.shots.map((pts, i) => (
        <g key={i} className={`mglyph-shot s${i % 4}`}>
          <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx={pts[0][0]} cy={pts[0][1]} r="2" />
        </g>
      ))}
      {drawn?.mark && <circle className="mglyph-mark" cx={drawn.mark[0]} cy={drawn.mark[1]} r="3.2" fill="none" strokeWidth="1.4" />}
      {drawn?.head && <circle className="mglyph-head" cx={drawn.head[0]} cy={drawn.head[1]} r="3" />}
    </svg>
  );
};
