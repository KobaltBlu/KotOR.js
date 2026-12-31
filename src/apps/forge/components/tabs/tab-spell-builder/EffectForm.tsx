import React, { useEffect, useId, useState } from "react";
import { ForgeButton, ForgeInput, ForgeNumberField, ForgeSelect } from "@apps/forge/components/ui";
import type { StageEffect } from "@apps/forge/spell-builder/effectList";
import type { EffectLook, ModelPlace } from "@apps/forge/spell-builder/ownEffects";
import type { TabSpellBuilderState } from "@apps/forge/states/tabs/TabSpellBuilderState";

const MODELS: Record<ModelPlace, string> = { head: "Head", chest: "Chest", feet: "Feet" };
const LONGEST_SHAKE = 10;
/** What a camera shake begins as when it is turned on. */
const SHAKE = 1;

interface NameRowProps {
  label: string;
  value: string;
  /** What there is to pick from. Anything else can be typed too. */
  known?: readonly string[];
  most?: number;
  problemOf?: (typed: string) => string | undefined;
  onCommit: (value: string) => void;
  children?: React.ReactNode;
}

/** A name that is taken when it is picked, or when typing it is done. */
function NameRow({ label, value, known, most = 16, problemOf, onCommit, children }: NameRowProps) {
  const id = useId();
  const [typed, setTyped] = useState(value);
  useEffect(() => setTyped(value), [value]);
  const problem: string | undefined = problemOf?.(typed);
  const commit = (next: string): void => {
    if (next.trim() !== value && !problemOf?.(next)) onCommit(next.trim());
  };
  return (
    <>
      <div className="tab-spell-builder__field">
        <label htmlFor={id}>{label}</label>
        <ForgeInput
          id={id} value={typed} maxLength={most} spellCheck={false} list={known && `${id}-known`} placeholder={known && "None"}
          aria-invalid={!!problem} aria-describedby={problem ? `${id}-problem` : undefined}
          onChange={(e) => {
            const next = e.target.value;
            setTyped(next);
            // One picked from the list comes all at once.
            if (known?.includes(next) && Math.abs(next.length - typed.length) > 1) commit(next);
          }}
          onBlur={() => commit(typed)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit(typed);
          }}
        />
        {children}
        {known && <datalist id={`${id}-known`}>{known.map((name) => <option key={name} value={name} />)}</datalist>}
      </div>
      {problem && <p id={`${id}-problem`} className="tab-spell-builder__warning">{problem}</p>}
    </>
  );
}

/** What one of the user's own effects is made of. */
export function EffectForm({ tab, effect }: { tab: TabSpellBuilderState; effect: StageEffect }) {
  const id = useId();
  const look = tab.lookOf(effect.id);
  if (!look) return null;
  const change = (part: Partial<EffectLook>): void => void tab.changeEffect(effect.id, part);

  return (
    <div className="tab-spell-builder__form">
      <NameRow label="Name" value={look.name} most={40} problemOf={(name) => tab.lookNameProblem(name, effect.id)} onCommit={(name) => change({ name })} />
      <div className="tab-spell-builder__field">
        <label htmlFor={`${id}-kind`}>Plays</label>
        <ForgeSelect id={`${id}-kind`} value={look.lasts ? "lasts" : "once"} onChange={(e) => change({ lasts: e.target.value === "lasts" })}>
          <option value="once">Once</option>
          <option value="lasts">For as long as the script says</option>
        </ForgeSelect>
      </div>
      <h3>Models</h3>
      {(Object.keys(MODELS) as ModelPlace[]).map((place) => (
        <NameRow key={place} label={MODELS[place]} value={look[place]} known={tab.models} onCommit={(name) => change({ [place]: name })}>
          {look[place] && (tab.isOwnModel(look[place])
            ? <ForgeButton size="sm" aria-label={`Edit ${look[place]}`} onClick={() => void tab.openModel(look[place], place)}>Edit</ForgeButton>
            : <ForgeButton size="sm" aria-label={`Edit a copy of ${look[place]}`} disabled={effect.missing.includes(look[place].toLowerCase())} onClick={() => void tab.editModelCopy(effect.id, place)}>Edit a Copy</ForgeButton>)}
        </NameRow>
      ))}
      <p className="tab-spell-builder__note">Edit a Copy puts the model into the project under a new name and opens it in the Spell Designer, to change its particles, colors and lights. Save it there and come back to see it here.</p>
      <h3>Over the body</h3>
      <div className="tab-spell-builder__field">
        <label htmlFor={`${id}-body`}>Look</label>
        <ForgeSelect id={`${id}-body`} value={look.body} disabled={!!look.feet} onChange={(e) => change({ body: e.target.value })}>
          <option value="">None</option>
          {look.body && !tab.bodies.has(look.body) && <option value={look.body}>{look.body}</option>}
          {[...tab.bodies].map(([number, name]) => <option key={number} value={number}>{name} ({number})</option>)}
        </ForgeSelect>
      </div>
      {look.feet && <p className="tab-spell-builder__note">The games show no look over the body of someone with a model at the feet.</p>}
      <h3>Sound and camera</h3>
      <NameRow label="Begins with" value={look.sound} known={tab.effectSounds} onCommit={(sound) => change({ sound })} />
      {look.lasts && <NameRow label="Goes on with" value={look.hum} known={tab.effectSounds} onCommit={(hum) => change({ hum })} />}
      <div className="tab-spell-builder__field">
        <label className="tab-spell-builder__check">
          <input type="checkbox" checked={look.shake > 0} onChange={(e) => change({ shake: e.target.checked ? SHAKE : 0 })} /> Shake the camera
        </label>
        {look.shake > 0 && (
          <>
            <ForgeNumberField className="forge-input" aria-label="Seconds the camera shakes" value={look.shake} min={0.1} max={LONGEST_SHAKE} step="0.1" onCommit={(shake) => shake >= 0.1 && shake <= LONGEST_SHAKE && change({ shake })} />
            <span>s</span>
          </>
        )}
      </div>
      <div className="tab-spell-builder__buttons">
        <ForgeButton size="sm" onClick={() => void tab.makeEffect(effect)}>Duplicate</ForgeButton>
        <ForgeButton size="sm" variant="danger" onClick={() => void tab.deleteEffect(effect)}>Delete</ForgeButton>
      </div>
    </div>
  );
}
