import React, { useEffect, useId, useRef, useState } from "react";
import { ForgeButton, ForgeInput, ForgeSelect } from "@apps/forge/components/ui";
import { EffectForm } from "@apps/forge/components/tabs/tab-spell-builder/EffectForm";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { layerCall, type EffectPlace } from "@apps/forge/spell-builder/effectLine";
import type { EffectKind, StageEffect } from "@apps/forge/spell-builder/effectList";
import { DEEDS, isHold, isHostile, isLooping, LONGEST, SHORTEST, type DeedKind, type NewLayer } from "@apps/forge/spell-builder/spell";
import type { TabSpellBuilderState } from "@apps/forge/states/tabs/TabSpellBuilderState";

const KINDS: Record<EffectKind, string> = {
  flash: "Plays once and ends by itself",
  lasting: "Stays for as long as the script says",
  beam: "A beam from the caster's hand to the target",
};
export const PLACES: Record<EffectPlace, string> = { target: "Target", caster: "Caster", ground: "Ground", near: "Everyone near" };
export const ABOUT_DEEDS: Record<DeedKind, string> = {
  damage: "Takes vitality",
  heal: "Gives vitality back",
  stun: "Can't act for a while",
  knockdown: "Falls, and lies there for a while",
  paralyze: "Stands frozen for a while",
  fear: "Cowers for a while",
  choke: "Gasps for breath for a while",
  whirlwind: "Hangs spinning in the air for a while",
  push: "Is thrown back, away from the caster",
  droidstun: "Shuts a droid down for a while",
  crush: "Is gripped and crushed for a while",
  code: "Runs a function that you write",
};
/** The one line of script that does a layer, if a line is all it takes. */
export const lineOf = (layer: NewLayer): string | undefined =>
  (layer.on === "near" || layer.repeats || isHostile(layer) || layer.kind === "code" ? undefined : `${layerCall(layer)};`);
const COPIED_MS = 1500;

export function CopyButton({ text, what }: { text: string; what: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    setState("idle");
    return () => clearTimeout(timer.current);
  }, [text]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), COPIED_MS);
  };
  return (
    <span className="tab-spell-builder__copy">
      <ForgeButton size="sm" onClick={() => void copy()}>Copy {what}</ForgeButton>
      <span role="status">{state === "copied" ? "Copied" : state === "failed" ? "The browser did not allow it" : ""}</span>
    </span>
  );
}

function Names({ title, names, missing = [] }: { title: string; names: string[]; missing?: string[] }) {
  if (!names.length) return null;
  return (
    <>
      <dt>{title}</dt>
      <dd>
        <ul>
          {names.map((name) => <li key={name}>{name}{missing.includes(name) && <strong> (not in the game)</strong>}</li>)}
        </ul>
      </dd>
    </>
  );
}

export function EffectFacts({ effect }: { effect: StageEffect }) {
  return (
    <>
      {effect.isEmpty && <p className="tab-spell-builder__note">The game's table has nothing to show for this one.</p>}
      {effect.missing.length > 0 && (
        <p className="tab-spell-builder__note">
          {effect.missing.length === effect.models.length
            ? "The game does not have the model this uses, so there may be nothing to see."
            : "The game does not have every model this uses, so part of it is not shown."}
        </p>
      )}
      <dl>
        <dt>Number</dt>
        <dd>{effect.id}</dd>
        <dt>Plays</dt>
        <dd>{KINDS[effect.kind]}</dd>
        {effect.places.length > 0 && <><dt>Shows on</dt><dd>{effect.places.join(", ")}</dd></>}
        {effect.shakes && <><dt>Camera</dt><dd>Shakes</dd></>}
        <Names title="Models" names={effect.models} missing={effect.missing} />
        <Names title="Sounds" names={effect.sounds} />
      </dl>
    </>
  );
}

/** What is known of the picked effect or sound, and what to write in a script for it. */
export function PickDetails({ tab }: { tab: TabSpellBuilderState }) {
  const id = useId();
  const [typed, setTyped] = useState(String(tab.seconds));
  const { picked, pickedLayer } = tab;
  const hasProject = ProjectFileSystem.hasRoot();
  if (!picked || "power" in picked || !pickedLayer) return null;
  const line = lineOf(pickedLayer);
  const deed = "deed" in picked ? picked.deed : undefined;
  const effect = "effect" in picked ? picked.effect : undefined;
  const name = effect ? effect.constant ?? String(effect.id) : "sound" in picked ? picked.sound : "animation" in picked ? picked.animation : "";
  const isSound = "sound" in picked;
  const places = tab.placesOf(picked);
  const lasts = effect ? effect.kind !== "flash" : (!!deed && isHold(deed)) || isLooping(name);

  return (
    <>
      <h2>{deed ? DEEDS[deed] : effect?.name ?? name}</h2>
      {deed && <p>{ABOUT_DEEDS[deed]}.</p>}
      <div className="tab-spell-builder__buttons">
        <ForgeButton size="sm" variant="primary" onClick={() => tab.addLayer(picked)}>Add to Spell</ForgeButton>
        {deed !== "code" && <ForgeButton size="sm" disabled={tab.isOpening} onClick={() => void tab.play()}>Play Alone</ForgeButton>}
      </div>
      <p className="tab-spell-builder__note">Adds it at {Number(tab.playhead.toFixed(2))} s, where the playhead is. Enter or a double click in the list adds it too, and you can drag it to the timeline.</p>
      {places.length > 1 && !isSound && (
        <div className="tab-spell-builder__field">
          <label htmlFor={`${id}-place`}>On</label>
          <ForgeSelect id={`${id}-place`} value={tab.placed} onChange={(e) => tab.setPlace(e.target.value as EffectPlace)}>
            {places.map((place) => <option key={place} value={place}>{PLACES[place]}</option>)}
          </ForgeSelect>
        </div>
      )}
      {lasts && (
        <form
          className="tab-spell-builder__field"
          onSubmit={(e) => {
            e.preventDefault();
            void tab.play();
          }}
        >
          <label htmlFor={`${id}-seconds`}>Seconds</label>
          <ForgeInput
            id={`${id}-seconds`}
            type="number"
            min={SHORTEST}
            max={LONGEST}
            step={0.1}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              tab.setSeconds(Number(e.target.value));
            }}
            onBlur={() => setTyped(String(tab.seconds))}
          />
        </form>
      )}
      {effect?.own !== undefined && <EffectForm key={effect.id} tab={tab} effect={effect} />}
      {!deed && <CopyButton text={name} what={isSound ? "Name" : effect && !effect.constant ? "Number" : "Constant"} />}
      {effect && !effect.constant && effect.own === undefined && <p className="tab-spell-builder__note">nwscript.nss has no name for this effect, so a script uses its number.</p>}
      {effect && effect.own === undefined && effect.kind !== "beam" && (
        <>
          <div className="tab-spell-builder__buttons">
            <ForgeButton size="sm" disabled={!hasProject} onClick={() => void tab.makeEffect(effect)}>Make My Own from This</ForgeButton>
          </div>
          <p className="tab-spell-builder__note">{hasProject ? "Adds an effect to the project that begins as this one, to change as you like." : "Your own effects are kept in a project. Open one to make them."}</p>
        </>
      )}
      {effect?.kind === "beam" && <p className="tab-spell-builder__note">The games have a fixed set of beams, so you can&apos;t make your own from this.</p>}
      {effect && <EffectFacts effect={effect} />}
      {line && (
        <>
          <h3>In a script</h3>
          <pre tabIndex={0} aria-label="Line of script"><code>{line}</code></pre>
          <CopyButton text={line} what="Line" />
        </>
      )}
      {line && !isSound && <p className="tab-spell-builder__note">In a spell script, <code>object oTarget = GetSpellTargetObject();</code> comes before it.</p>}
    </>
  );
}
