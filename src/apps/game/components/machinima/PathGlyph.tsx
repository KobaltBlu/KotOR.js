import React from "react";
import type { MachinimaTrack } from "@apps/game/KotOR";
import { shotsOf } from "./Timeline";

/**
 * A top-down sketch of a track's camera path: one stroke per shot, a dot
 * where each shot starts and a ring on the character's mark. Used as the
 * map in the inspector.
 */

interface PathGlyphProps {
  track: MachinimaTrack | null | undefined;
  width?: number;
  height?: number;
  /** 0..1 along the track: draws the camera's place on the path. */
  progress?: number | null;
}

export const PathGlyph: React.FC<PathGlyphProps> = ({ track, width = 84, height = 56, progress = null }) => {
  // Keys are edited in place, so this is worked out on every render (it is cheap).
  const drawn = (() => {
    const keys = track?.cameraKeys ?? [];
    if (!keys.length) return null;
    const points: Array<[number, number]> = keys.map((k) => [k.pos[0], k.pos[1]]);
    const mark = track?.mark ? [track.mark.pos[0], track.mark.pos[1]] as [number, number] : null;
    const all = mark ? [...points, mark] : points;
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
    const shots = shotsOf(keys).map((shot) => points.slice(shot.first, shot.last + 1).map(map));
    let head: [number, number] | null = null;
    if (progress !== null && track) {
      const duration = keys[keys.length - 1].t || 1;
      const t = progress * duration;
      let i = 0;
      while (i < keys.length - 2 && keys[i + 1].t < t) i++;
      const a = keys[i], b = keys[i + 1] ?? a;
      const u = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
      head = map([a.pos[0] + (b.pos[0] - a.pos[0]) * u, a.pos[1] + (b.pos[1] - a.pos[1]) * u]);
    }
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
