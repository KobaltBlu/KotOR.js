import React, { useEffect, useId, useState } from "react";
import { ForgeButton, ForgeInput, ForgeNumberField, ForgeSelect } from "@apps/forge/components/ui";
import { CopyButton, EffectFacts, lineOf, PLACES } from "@apps/forge/components/tabs/tab-spell-builder/PickDetails";
import { placesFor, type EffectPlace } from "@apps/forge/spell-builder/effectLine";
import {
  canBeSaved, damageName, DEEDS, FASTEST, functionNameProblem, FURTHEST, isDeed, isMiddleReached, LATEST, LONGEST, MOST_AMOUNT, MOST_TIMES, SHORTEST, shownTwice,
  type BeamOrigin, type NearBy, type SavingThrow, type SpellLayer,
} from "@apps/forge/spell-builder/spell";
import type { TabSpellBuilderState } from "@apps/forge/states/tabs/TabSpellBuilderState";

const ORIGINS: Record<BeamOrigin, string> = { hand: "Hand", chest: "Chest", head: "Head" };
const SAVES: Record<SavingThrow, string> = { will: "Will", fortitude: "Fortitude", reflex: "Reflex" };
const SHOWS_ALREADY: Record<EffectPlace, string> = { target: "The target shows", caster: "The caster shows", near: "Those near show", ground: "The ground shows" };
/** Where these begin when they are turned on. */
const EVERY = 1;
const SPEED = 10;

/** Where a layer can be moved to. One whose effect the game does not have stays where it is. */
export function placesOfLayer(tab: TabSpellBuilderState, layer: SpellLayer): EffectPlace[] {
  if (layer.kind === "beam") return ["target", "near"];
  if (isDeed(layer.kind)) return ["target", "caster", "near"];
  if (layer.kind !== "effect") return ["target", "caster"];
  const effect = tab.effectOf(layer);
  const places = effect ? placesFor(effect) : [];
  return places.includes(layer.on) ? places : [...places, layer.on];
}

interface NumberRowProps {
  label: string;
  value: number;
  least: number;
  most: number;
  step?: number;
  unit?: string;
  onCommit: (value: number) => void;
}

function NumberRow({ label, value, least, most, step = 0.05, unit, onCommit }: NumberRowProps) {
  const id = useId();
  return (
    <div className="tab-spell-builder__field">
      <label htmlFor={id}>{label}</label>
      <ForgeNumberField id={id} className="forge-input" value={value} min={least} max={most} step={String(step)} onCommit={(typed) => typed >= least && onCommit(typed)} />
      {unit && <span>{unit}</span>}
    </div>
  );
}

function ChoiceRow<T extends string>({ label, value, choices, onChange }: { label: string; value: T; choices: Partial<Record<T, string>>; onChange: (value: T) => void }) {
  const id = useId();
  return (
    <div className="tab-spell-builder__field">
      <label htmlFor={id}>{label}</label>
      <ForgeSelect id={id} value={value} disabled={Object.keys(choices).length < 2} onChange={(e) => onChange(e.target.value as T)}>
        {(Object.entries(choices) as [T, string][]).map(([choice, shown]) => <option key={choice} value={choice}>{shown}</option>)}
      </ForgeSelect>
    </div>
  );
}

/** The function of one's own that a layer runs. */
function OwnCode({ tab, layer }: { tab: TabSpellBuilderState; layer: SpellLayer }) {
  const id = useId();
  const [typed, setTyped] = useState(layer.what);
  useEffect(() => setTyped(layer.what), [layer.what]);
  const problem = functionNameProblem(typed);
  return (
    <>
      <div className="tab-spell-builder__field">
        <label htmlFor={`${id}-name`}>Function</label>
        <ForgeInput
          id={`${id}-name`} value={typed} spellCheck={false} aria-invalid={!!problem} aria-describedby={problem ? `${id}-problem` : undefined}
          onChange={(e) => {
            setTyped(e.target.value);
            if (!functionNameProblem(e.target.value)) tab.changeLayer(layer.id, { what: e.target.value }, "what");
          }}
          onBlur={() => setTyped(layer.what)}
        />
      </div>
      {problem && <p id={`${id}-problem`} className="tab-spell-builder__warning">{problem}</p>}
      <ForgeButton size="sm" onClick={() => void tab.openOwnCode()}>Open My Code</ForgeButton>
      <p className="tab-spell-builder__note">Kept in a script of its own, which exporting never changes. The stage runs it as you type, saved or not.</p>
    </>
  );
}

/** What is set for the picked layer of the spell. */
export function LayerDetails({ tab, layer }: { tab: TabSpellBuilderState; layer: SpellLayer }) {
  const { id, kind, what, on, at, seconds, amount, from = "hand", near, repeats, save, saveStops, muted, under } = layer;
  const effect = tab.effectOf(layer);
  const places = placesOfLayer(tab, layer);
  const line = lineOf(layer);
  const isUnknown = (kind === "effect" || kind === "beam") && tab.effects.length > 0 && !effect;
  const setNear = (change: Partial<NearBy>, key?: string) => near && tab.changeLayer(id, { near: { ...near, ...change } }, key);
  /** Nobody means to hurt the caster, so a blast of theirs leaves them out until told otherwise. */
  const setMiddle = (change: Partial<Pick<NearBy, "who" | "around">>) => {
    const next = { ...near!, ...change };
    setNear({ ...change, ...(next.who === "everyone" && next.around === "caster" && kind !== "heal" ? { spares: true } : {}) });
  };

  return (
    <>
      <h2>{isDeed(kind) ? DEEDS[kind] : effect?.name ?? layer.called ?? what}</h2>
      {isUnknown && <p className="tab-spell-builder__warning">{layer.called ? "This is an effect of a project's own, and the open project does not have it." : "The loaded game has no effect by this name."}</p>}
      {shownTwice(tab.spell.layers).has(id) && (
        <p className="tab-spell-builder__warning">{SHOWS_ALREADY[on]} this already at that moment, and only once at a time.</p>
      )}
      {kind === "code" && <OwnCode tab={tab} layer={layer} />}
      {amount !== undefined && <NumberRow label="Vitality" value={amount} least={1} most={MOST_AMOUNT} step={1} onCommit={(value) => tab.changeLayer(id, { amount: value }, "amount")} />}
      {kind === "damage" && (
        <ChoiceRow
          label="Type" value={what} choices={Object.fromEntries([...new Set([...tab.damageTypes, what])].map((type) => [type, damageName(type)]))}
          onChange={(value) => tab.changeLayer(id, { what: value })}
        />
      )}
      <ChoiceRow
        label={kind === "beam" ? "To" : "On"} value={on} choices={Object.fromEntries(places.map((place) => [place, PLACES[place]])) as Partial<Record<EffectPlace, string>>}
        onChange={(value) => tab.changeLayer(id, { on: value })}
      />
      {on === "ground" && (
        <ChoiceRow label="Under" value={under ?? "target"} choices={{ target: "The target", caster: "The caster" }} onChange={(who) => tab.changeLayer(id, { under: who === "caster" ? who : undefined })} />
      )}
      {near && (
        <>
          <ChoiceRow label="Who" value={near.who} choices={{ enemies: "The caster's enemies", friends: "The caster's friends", everyone: "Everyone, friend or foe" }} onChange={(who) => setMiddle({ who })} />
          <ChoiceRow label="Around" value={near.around} choices={{ target: "The target", caster: "The caster" }} onChange={(around) => setMiddle({ around })} />
          {isMiddleReached(near) && (
            <ChoiceRow
              label="Reaches" value={near.spares ? "others" : "all"}
              choices={{ all: `The ${near.around} too`, others: `Everyone but the ${near.around}` }}
              onChange={(whom) => setNear({ spares: whom === "others" })}
            />
          )}
          <NumberRow label="Within" value={near.within} least={0.5} most={FURTHEST} step={0.5} unit="m" onCommit={(within) => setNear({ within }, "within")} />
          <ChoiceRow
            label="Spreads" value={near.speed ? "ripple" : "once"} choices={{ once: "Everyone at once", ripple: "The nearest first" }}
            onChange={(way) => setNear({ speed: way === "ripple" ? SPEED : undefined })}
          />
          {near.speed !== undefined && <NumberRow label="Speed" value={near.speed} least={0.5} most={FASTEST} step={0.5} unit="m a second" onCommit={(speed) => setNear({ speed }, "speed")} />}
        </>
      )}
      {kind === "beam" && <ChoiceRow label="From" value={from} choices={ORIGINS} onChange={(value) => tab.changeLayer(id, { from: value })} />}
      <NumberRow label="Starts at" value={at} least={0} most={LATEST} unit="s" onCommit={(value) => tab.changeLayer(id, { at: value }, "at")} />
      {seconds !== undefined && <NumberRow label="Lasts" value={seconds} least={SHORTEST} most={LONGEST} unit="s" onCommit={(value) => tab.changeLayer(id, { seconds: value }, "seconds")} />}
      <NumberRow
        label="Times" value={repeats?.times ?? 1} least={1} most={MOST_TIMES} step={1}
        onCommit={(times) => tab.changeLayer(id, { repeats: { times, every: repeats?.every ?? EVERY } }, "times")}
      />
      {repeats && <NumberRow label="Every" value={repeats.every} least={SHORTEST} most={LONGEST} unit="s" onCommit={(every) => tab.changeLayer(id, { repeats: { ...repeats, every } }, "every")} />}
      {canBeSaved(layer) && (
        <ChoiceRow
          label="Save" value={save ?? "none"} choices={{ none: "None", ...SAVES }}
          onChange={(value) => tab.changeLayer(id, value === "none" ? { save: undefined, saveStops: undefined } : { save: value })}
        />
      )}
      {save && kind === "damage" && (
        <ChoiceRow label="If it succeeds" value={saveStops ? "none" : "half"} choices={{ half: "Half the damage", none: "No damage" }} onChange={(value) => tab.changeLayer(id, { saveStops: value === "none" || undefined })} />
      )}
      {save && kind !== "damage" && <p className="tab-spell-builder__note">Nothing of this happens to whoever succeeds.</p>}
      <div className="tab-spell-builder__buttons">
        <label className="tab-spell-builder__check" title="Leave it out, of the exported script too (M on the timeline)">
          <input type="checkbox" checked={!!muted} onChange={(e) => tab.changeLayer(id, { muted: e.target.checked || undefined })} /> Mute
        </label>
        <label className="tab-spell-builder__check" title="Play only this one, and others that are soloed. The exported script still has them all (S on the timeline)">
          <input type="checkbox" checked={tab.soloed.has(id)} onChange={() => tab.toggleSolo(id)} /> Solo
        </label>
      </div>
      <div className="tab-spell-builder__buttons">
        <ForgeButton size="sm" title="Ctrl+D" onClick={() => tab.duplicateLayer(id)}>Duplicate</ForgeButton>
        {effect?.own !== undefined && <ForgeButton size="sm" onClick={() => tab.pick({ effect })}>Change Effect</ForgeButton>}
        <ForgeButton size="sm" variant="danger" title="Delete key" onClick={() => tab.removeLayer(id)}>Delete</ForgeButton>
      </div>
      {effect && <EffectFacts effect={effect} />}
      {line && (
        <>
          <h3>In a script</h3>
          <pre tabIndex={0} aria-label="Line of script"><code>{line}</code></pre>
          <CopyButton text={line} what="Line" />
        </>
      )}
    </>
  );
}
