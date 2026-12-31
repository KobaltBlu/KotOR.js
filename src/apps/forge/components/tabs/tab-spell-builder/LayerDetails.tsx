import React, { useId } from "react";
import { ForgeButton, ForgeNumberField, ForgeSelect } from "@apps/forge/components/ui";
import { CopyButton, EffectFacts, PLACES } from "@apps/forge/components/tabs/tab-spell-builder/PickDetails";
import { layerCall, placesFor, type EffectPlace } from "@apps/forge/spell-builder/effectLine";
import { LATEST, LONGEST, SHORTEST, shownTwice, type BeamOrigin, type SpellLayer } from "@apps/forge/spell-builder/spell";
import type { TabSpellBuilderState } from "@apps/forge/states/tabs/TabSpellBuilderState";

const ORIGINS: Record<BeamOrigin, string> = { hand: "Hand", chest: "Chest", head: "Head" };

/** Where a layer can be moved to. One whose effect the game does not have stays where it is. */
export function placesOfLayer(tab: TabSpellBuilderState, layer: SpellLayer): EffectPlace[] {
  if (layer.kind === "beam") return ["target"];
  if (layer.kind !== "effect") return ["target", "caster"];
  const effect = tab.effectOf(layer);
  const places = effect ? placesFor(effect) : [];
  return places.includes(layer.on) ? places : [...places, layer.on];
}

/** What is set for the picked layer of the spell. */
export function LayerDetails({ tab, layer }: { tab: TabSpellBuilderState; layer: SpellLayer }) {
  const id = useId();
  const { kind, what, on, at, seconds, from = "hand", muted } = layer;
  const effect = tab.effectOf(layer);
  const places = placesOfLayer(tab, layer);
  const line = `${layerCall(layer)};`;
  const isUnknown = (kind === "effect" || kind === "beam") && tab.effects.length > 0 && !effect;

  return (
    <>
      <h2>{effect?.name ?? what}</h2>
      {isUnknown && <p className="tab-spell-builder__warning">The loaded game has no effect by this name.</p>}
      {shownTwice(tab.spell.layers).has(layer.id) && (
        <p className="tab-spell-builder__warning">The {on} shows this already at that moment, and shows it only once at a time.</p>
      )}
      {kind !== "beam" && (
        <div className="tab-spell-builder__field">
          <label htmlFor={`${id}-on`}>On</label>
          <ForgeSelect id={`${id}-on`} value={on} disabled={places.length < 2} onChange={(e) => tab.changeLayer(layer.id, { on: e.target.value as EffectPlace })}>
            {places.map((place) => <option key={place} value={place}>{PLACES[place]}</option>)}
          </ForgeSelect>
        </div>
      )}
      {kind === "beam" && (
        <div className="tab-spell-builder__field">
          <label htmlFor={`${id}-from`}>From</label>
          <ForgeSelect id={`${id}-from`} value={from} onChange={(e) => tab.changeLayer(layer.id, { from: e.target.value as BeamOrigin })}>
            {Object.entries(ORIGINS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </ForgeSelect>
        </div>
      )}
      <div className="tab-spell-builder__field">
        <label htmlFor={`${id}-at`}>Starts at</label>
        <ForgeNumberField
          id={`${id}-at`} className="forge-input" value={at} min={0} max={LATEST} step="0.05"
          onCommit={(value) => tab.changeLayer(layer.id, { at: value }, "at")}
        />
        <span>s</span>
      </div>
      {seconds !== undefined && (
        <div className="tab-spell-builder__field">
          <label htmlFor={`${id}-seconds`}>Lasts</label>
          <ForgeNumberField
            id={`${id}-seconds`} className="forge-input" value={seconds} min={SHORTEST} max={LONGEST} step="0.05"
            onCommit={(value) => value > 0 && tab.changeLayer(layer.id, { seconds: value }, "seconds")}
          />
          <span>s</span>
        </div>
      )}
      <div className="tab-spell-builder__buttons">
        <label className="tab-spell-builder__check" title="Leave it out, of the exported script too (M on the timeline)">
          <input type="checkbox" checked={!!muted} onChange={(e) => tab.changeLayer(layer.id, { muted: e.target.checked || undefined })} /> Mute
        </label>
        <label className="tab-spell-builder__check" title="Play only this one, and others that are soloed. The exported script still has them all (S on the timeline)">
          <input type="checkbox" checked={tab.soloed.has(layer.id)} onChange={() => tab.toggleSolo(layer.id)} /> Solo
        </label>
      </div>
      <div className="tab-spell-builder__buttons">
        <ForgeButton size="sm" onClick={() => tab.duplicateLayer(layer.id)}>Duplicate</ForgeButton>
        <ForgeButton size="sm" variant="danger" onClick={() => tab.removeLayer(layer.id)}>Delete</ForgeButton>
      </div>
      {effect && <EffectFacts effect={effect} />}
      <h3>In a script</h3>
      <pre tabIndex={0} aria-label="Line of script"><code>{line}</code></pre>
      <CopyButton text={line} what="Line" />
    </>
  );
}
