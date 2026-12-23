import React from "react";
import * as KotOR from "@apps/game/KotOR";
import type { ShotRange, ShotTransition, TransitionSide, Vec3Tuple } from "@apps/game/KotOR";
import { ColorField, CommitNumber, Segmented, Slider } from "./controls";

/** The transitions the studio offers: a dip is there twice, by its colour. */
export const TRANSITIONS: ReadonlyArray<{ id: string; label: string; hint: string; like: Omit<ShotTransition, 'length'> }> = [
  { id: 'dissolve', label: 'Dissolve', hint: 'One shot fades into the other', like: { type: 'dissolve' } },
  { id: 'dipBlack', label: 'Dip to black', hint: 'Out to black, then into the new shot', like: { type: 'dip' } },
  { id: 'dipWhite', label: 'Dip to white', hint: 'Out to white, then into the new shot', like: { type: 'dip', color: [1, 1, 1] } },
  { id: 'wipe', label: 'Wipe', hint: 'An edge crosses the picture and uncovers the new shot', like: { type: 'wipe' } },
  { id: 'push', label: 'Push', hint: 'The new shot slides in and pushes the old one out', like: { type: 'push' } },
  { id: 'clock', label: 'Clock', hint: 'A hand goes round and uncovers the new shot', like: { type: 'clock' } },
  { id: 'iris', label: 'Iris', hint: 'A circle opens on the new shot, or closes on the old one', like: { type: 'iris' } },
  { id: 'blur', label: 'Blur', hint: 'The old shot blurs away and the new one comes into focus', like: { type: 'blur' } },
];

const isLike = (transition: ShotTransition, like: Omit<ShotTransition, 'length'>): boolean =>
  transition.type === like.type && (like.type !== 'dip' || String(transition.color ?? [0, 0, 0]) === String(like.color ?? [0, 0, 0]));

export const transitionId = (transition: ShotTransition | undefined): string =>
  transition ? TRANSITIONS.find((choice) => isLike(transition, choice.like))?.id ?? 'dipColor' : '';

/** Another kind of transition into a shot, as long as the one it has. */
export function changeTransition(range: ShotRange, id: string): ShotTransition | undefined {
  const choice = TRANSITIONS.find((c) => c.id === id);
  if (!choice) return undefined;
  const { like } = choice;
  const softness = range.shot.transition?.softness;
  return { ...like, ...(softness !== undefined && KotOR.hasEdge(like.type) ? { softness } : {}), ...(like.color ? { color: [...like.color] as Vec3Tuple } : {}), length: Math.min(range.shot.transition?.length ?? KotOR.TRANSITION_SECONDS, range.shot.length) };
}

const SIDES: Array<{ id: TransitionSide; label: string }> = [
  { id: 'left', label: 'Left' }, { id: 'right', label: 'Right' }, { id: 'top', label: 'Top' }, { id: 'bottom', label: 'Bottom' },
];

/** The form for the transition into a shot. */
export const TransitionEditor: React.FC<{
  range: ShotRange;
  shots: readonly ShotRange[];
  /** The new transition (undefined for a plain cut) and the part of it that changed, to group undo by. */
  onChange: (transition: ShotTransition | undefined, field: string) => void;
}> = ({ range, shots, onChange }) => {
  const transition = range.shot.transition;
  const id = transitionId(transition);
  const problem = KotOR.transitionProblem(shots, range);
  const fromGame = KotOR.isGameShot(shots[range.index - 1]?.shot);
  const both = fromGame && KotOR.isGameShot(range.shot);
  return (
    <>
      <label className="mfield mfield-wide">
        <span className="mfield-label">Type</span>
        <span className="mfield-box">
          <select value={id} onChange={(e) => onChange(changeTransition(range, e.target.value), 'type')}>
            <option value="">None (cut)</option>
            {TRANSITIONS.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
            {id === 'dipColor' && <option value="dipColor">Dip to a colour</option>}
          </select>
        </span>
      </label>
      {transition && (
        <>
          <div className="mgrid2">
            <CommitNumber key={range.id} label="Length" unit="s" step={0.1} min={KotOR.MIN_TRANSITION_SECONDS} max={range.shot.length} value={Math.min(transition.length, range.shot.length)}
              onCommit={(length) => onChange({ ...transition, length }, 'length')} />
            {transition.type === 'dip' && <ColorField label="Colour" value={transition.color ?? [0, 0, 0]} onChange={(color) => onChange({ ...transition, color }, 'color')} />}
          </div>
          {(transition.type === 'wipe' || transition.type === 'push') && (
            <>
              <div className="mfield-label mfield-label-block">New shot comes from the</div>
              <Segmented size="sm" label="New shot comes from the" value={KotOR.transitionSide(transition)} options={SIDES} onChange={(from) => onChange({ ...transition, from }, 'from')} />
            </>
          )}
          {(transition.type === 'clock' || transition.type === 'iris') && (
            <Segmented size="sm" label="Direction" value={transition.reverse ? 1 : 0} onChange={(way) => {
              const { reverse: _, ...rest } = transition;
              onChange(way ? { ...rest, reverse: true } : rest, 'reverse');
            }} options={transition.type === 'clock' ? [{ id: 0, label: 'Clockwise' }, { id: 1, label: 'Anticlockwise' }] : [{ id: 0, label: 'Opens' }, { id: 1, label: 'Closes' }]} />
          )}
          {KotOR.hasEdge(transition.type) && (
            <Slider label="Soft edge" hint="How gradually one shot turns into the other at the edge" value={transition.softness ?? KotOR.TRANSITION_SOFTNESS} min={0} max={0.5} step={0.01}
              text={`${Math.round((transition.softness ?? KotOR.TRANSITION_SOFTNESS) * 100)}%`} onChange={(softness) => onChange({ ...transition, softness }, 'softness')} />
          )}
          <p className="mnote">{problem ?? (fromGame
            ? 'It starts at the cut. The view the game\u2019s camera had there holds still underneath, while everyone in it carries on.'
            : 'It starts at the cut. The shot before carries on underneath, so nothing on the timeline moves.')}{both && transition.type !== 'dip' && transition.type !== 'blur' && ' It only shows in previews and takes, and most where the game\u2019s view changes.'}</p>
        </>
      )}
    </>
  );
};
