import React, { useEffect, useId, useMemo, useReducer, useRef, useState } from "react";
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import { ForgeButton, ForgeInput, ForgeSelect } from "@apps/forge/components/ui";
import { PickDetails } from "@apps/forge/components/tabs/tab-spell-builder/PickDetails";
import { PickList } from "@apps/forge/components/tabs/tab-spell-builder/PickList";
import { useForgeHasGameData } from "@apps/forge/helpers/useForgeHasGameData";
import { placesFor, type EffectPlace } from "@apps/forge/spell-builder/effectLine";
import { matches, type EffectKind } from "@apps/forge/spell-builder/effectList";
import type { SpellPick, TabSpellBuilderState } from "@apps/forge/states/tabs/TabSpellBuilderState";
import "@/apps/forge/components/tabs/tab-spell-builder/TabSpellBuilder.scss";

type Shown = "effects" | EffectKind | "sounds";

const SHOWN: Record<Shown, string> = {
  effects: "All effects",
  flash: "Effects that play once",
  lasting: "Effects that last",
  beam: "Beams",
  sounds: "Sounds",
};
const KINDS: Record<EffectKind, string> = { flash: "Once", lasting: "Lasts", beam: "Beam" };
const PLACES: Record<EffectPlace, string> = { target: "Target", caster: "Caster", ground: "Ground" };
const SPEEDS = [0.1, 0.25, 0.5, 1, 2];

const keyOf = (pick: SpellPick): string => ("sound" in pick ? `s:${pick.sound}` : `e:${pick.effect.id}`);

function Row({ pick }: { pick: SpellPick }) {
  if ("sound" in pick) return <span className="spell-pick-list__name">{pick.sound}</span>;
  const { effect } = pick;
  const about = effect.isEmpty ? "Shows nothing" : effect.missing.length ? "Model missing" : effect.places.join(", ");
  return (
    <>
      <span className="spell-pick-list__name">{effect.name}</span>
      <span className="spell-pick-list__about">{[KINDS[effect.kind], about].filter(Boolean).join(" · ")}</span>
    </>
  );
}

export function TabSpellBuilder(props: BaseTabProps) {
  const tab = props.tab as TabSpellBuilderState;
  const id = useId();
  const hasGameData = useForgeHasGameData();
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const [typed, setTyped] = useState("");
  const [shown, setShown] = useState<Shown>("effects");
  const hostRef = useRef<HTMLDivElement>(null);
  const glassRef = useRef<HTMLDivElement>(null);
  const { effects, sounds, picked, stage, isOpening } = tab;

  useEffect(() => {
    tab.host = hostRef.current;
    tab.onChange = refresh;
    refresh();
    return () => {
      tab.host = null;
      tab.onChange = undefined;
    };
  // The stage's place is only on the page once there is a game.
  }, [tab, hasGameData]);

  useEffect(() => (stage && glassRef.current ? stage.camera.listen(glassRef.current) : undefined), [stage]);

  const items = useMemo<SpellPick[]>(() => {
    if (shown === "sounds") return sounds.filter((sound) => matches(typed, sound)).map((sound) => ({ sound }));
    return effects
      .filter((effect) => (shown === "effects" || effect.kind === shown)
        && matches(typed, effect.name, effect.id, ...effect.models, ...effect.sounds, ...effect.places))
      .map((effect) => ({ effect }));
  }, [effects, sounds, shown, typed]);

  if (!hasGameData) {
    return (
      <div className="tab-spell-builder tab-spell-builder--empty">
        <p>The effects come from the game&apos;s files. Use File, Load Game Directory to choose where the game is.</p>
      </div>
    );
  }

  const noun = shown === "sounds" ? "sound" : shown === "beam" ? "beam" : "effect";
  const isSound = !!picked && "sound" in picked;
  const places: EffectPlace[] = !picked ? ["target", "caster", "ground"] : "effect" in picked ? placesFor(picked.effect) : [];
  const isLoadingList = !tab.listProblem && !(shown === "sounds" ? sounds.length : effects.length);

  return (
    <div className="tab-spell-builder">
      <div className="tab-spell-builder__browse">
        <div className="tab-spell-builder__find">
          <label htmlFor={`${id}-find`}>Find</label>
          <ForgeInput id={`${id}-find`} type="search" value={typed} placeholder="Name, number, model or sound" onChange={(e) => setTyped(e.target.value)} />
          <label htmlFor={`${id}-shown`}>Show</label>
          <ForgeSelect id={`${id}-shown`} value={shown} onChange={(e) => setShown(e.target.value as Shown)}>
            {Object.entries(SHOWN).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </ForgeSelect>
        </div>
        <p className="tab-spell-builder__count" role="status">
          {tab.listProblem ?? (isLoadingList ? "Loading…" : `${items.length.toLocaleString()} ${noun}${items.length === 1 ? "" : "s"}`)}
        </p>
        {!isLoadingList && !tab.listProblem && !items.length ? (
          <div className="tab-spell-builder__none">
            <p>No {noun} has &ldquo;{typed.trim()}&rdquo; in it.</p>
            <ForgeButton size="sm" onClick={() => setTyped("")}>Clear Search</ForgeButton>
          </div>
        ) : (
          <PickList
            label={SHOWN[shown]}
            items={items}
            keyOf={keyOf}
            picked={picked && keyOf(picked)}
            onPick={(pick) => tab.pick(pick)}
            onAgain={() => void tab.play()}
          >
            {(pick) => <Row pick={pick} />}
          </PickList>
        )}
      </div>

      <div className="tab-spell-builder__show">
        <div className="tab-spell-builder__bar">
          <ForgeButton variant="primary" disabled={!picked || isOpening} onClick={() => void tab.play()}>Play</ForgeButton>
          <ForgeButton disabled={!stage?.isPlaying} onClick={() => tab.togglePause()}>
            {stage?.isPlaying && stage.paused ? "Resume" : "Pause"}
          </ForgeButton>
          <ForgeButton disabled={!stage?.isPlaying} title="Pause, and let one sixtieth of a second go by" onClick={() => stage?.step()}>Step</ForgeButton>
          <label htmlFor={`${id}-speed`}>Speed</label>
          <ForgeSelect id={`${id}-speed`} value={tab.speed} onChange={(e) => tab.setSpeed(Number(e.target.value))}>
            {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed}x</option>)}
          </ForgeSelect>
          <label htmlFor={`${id}-place`}>Play on</label>
          <ForgeSelect
            id={`${id}-place`}
            value={tab.placed}
            disabled={places.length < 2}
            title={places.length > 2 ? undefined : isSound ? "A sound is not put on anyone" : places.length < 2 ? "A beam goes from the caster to the target" : "This changes how someone looks, so there is nothing to see on the ground"}
            onChange={(e) => tab.setPlace(e.target.value as EffectPlace)}
          >
            {(Object.keys(PLACES) as EffectPlace[]).map((place) => (
              <option key={place} value={place} disabled={!places.includes(place)}>{PLACES[place]}</option>
            ))}
          </ForgeSelect>
          <label className="tab-spell-builder__check">
            <input type="checkbox" checked={tab.repeat} disabled={!picked} onChange={(e) => tab.setRepeat(e.target.checked)} />
            Repeat
          </label>
          {stage && (
            <span className="tab-spell-builder__stage-buttons">
              <ForgeButton onClick={() => stage.camera.reset()}>Reset View</ForgeButton>
              <ForgeButton title="Let the game go, for a fight or a module preview" onClick={() => tab.closeStage()}>Close Stage</ForgeButton>
            </span>
          )}
        </div>
        {tab.problem && <p className="tab-spell-builder__problem" role="alert">{tab.problem}</p>}
        <div className="tab-spell-builder__stage">
          <div className="tab-spell-builder__game" ref={hostRef} />
          {stage && !isOpening ? (
            <div
              ref={glassRef}
              className="tab-spell-builder__glass"
              role="group"
              aria-label="Stage. Drag or use the arrow keys to look around, the wheel or plus and minus to move closer or away, and Space to pause."
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key !== " ") return;
                e.preventDefault();
                if (stage.isPlaying) tab.togglePause();
                else void tab.play();
              }}
            />
          ) : (
            <p className="tab-spell-builder__idle" role="status">
              {isOpening ? "Loading the stage…" : isSound ? "Sounds play without the stage." : "Pick an effect to see it here."}
            </p>
          )}
        </div>
      </div>

      <PickDetails tab={tab} />
    </div>
  );
}
