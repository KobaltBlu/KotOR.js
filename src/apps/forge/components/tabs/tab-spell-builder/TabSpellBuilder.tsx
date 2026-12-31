import React, { useEffect, useId, useMemo, useReducer, useRef, useState } from "react";
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import { ForgeButton, ForgeInput, ForgeSelect } from "@apps/forge/components/ui";
import { LayerDetails } from "@apps/forge/components/tabs/tab-spell-builder/LayerDetails";
import { ABOUT_DEEDS, PickDetails } from "@apps/forge/components/tabs/tab-spell-builder/PickDetails";
import { PowerDetails } from "@apps/forge/components/tabs/tab-spell-builder/PowerDetails";
import { Vitality } from "@apps/forge/components/tabs/tab-spell-builder/Vitality";
import { PickList } from "@apps/forge/components/tabs/tab-spell-builder/PickList";
import { ScriptPanel } from "@apps/forge/components/tabs/tab-spell-builder/ScriptPanel";
import { SpellTimeline } from "@apps/forge/components/tabs/tab-spell-builder/SpellTimeline";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { useForgeHasGameData } from "@apps/forge/helpers/useForgeHasGameData";
import { matches, type EffectKind } from "@apps/forge/spell-builder/effectList";
import { DEEDS, deedsOf, endOf, STAGE_STOPS } from "@apps/forge/spell-builder/spell";
import type { ListPick, TabSpellBuilderState } from "@apps/forge/states/tabs/TabSpellBuilderState";
import "@/apps/forge/components/tabs/tab-spell-builder/TabSpellBuilder.scss";

type Shown = "effects" | EffectKind | "sounds" | "animations" | "deeds" | "powers" | "own";

const SHOWN: Record<Shown, string> = {
  effects: "All effects",
  flash: "Effects that play once",
  lasting: "Effects that last",
  beam: "Beams",
  own: "Your own effects",
  sounds: "Sounds",
  animations: "Animations",
  deeds: "Damage, stun and more",
  powers: "The game's Force powers",
};
const GAMES = { k1: "KotOR", k2: "KotOR II" };
const KINDS: Record<EffectKind, string> = { flash: "Once", lasting: "Lasts", beam: "Beam" };
const SAVES = { fail: "Fail", pass: "Succeed", roll: "Are rolled" };
const SPEEDS = [0.1, 0.25, 0.5, 1, 2];

const NOUNS: Partial<Record<Shown, string>> = { sounds: "sound", animations: "animation", beam: "beam", deeds: "thing", powers: "Force power" };

const keyOf = (pick: ListPick): string => ("power" in pick ? `p:${pick.power.id}` : "sound" in pick ? `s:${pick.sound}` : "animation" in pick ? `a:${pick.animation}` : "deed" in pick ? `d:${pick.deed}` : `e:${pick.effect.id}`);

function Row({ pick }: { pick: ListPick }) {
  if ("power" in pick) {
    return (
      <>
        <span className="spell-pick-list__name">{pick.power.name}</span>
        <span className="spell-pick-list__about">{pick.power.id} · {pick.power.aim === "target" ? "On the target" : "On the caster"}</span>
      </>
    );
  }
  if ("deed" in pick) {
    return (
      <>
        <span className="spell-pick-list__name">{DEEDS[pick.deed]}</span>
        <span className="spell-pick-list__about">{ABOUT_DEEDS[pick.deed]}</span>
      </>
    );
  }
  if (!("effect" in pick)) return <span className="spell-pick-list__name">{"sound" in pick ? pick.sound : pick.animation}</span>;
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
  const { effects, sounds, animations, powers, picked, layer, spell, stage } = tab;
  const isBusy = tab.isOpening || tab.isCopying;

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

  const items = useMemo<ListPick[]>(() => {
    if (shown === "powers") return powers.filter(({ name, id: row, label }) => matches(typed, name, row, label)).map((power) => ({ power }));
    if (shown === "deeds") return deedsOf(spell.game).filter((deed) => matches(typed, DEEDS[deed], ABOUT_DEEDS[deed])).map((deed) => ({ deed }));
    if (shown === "animations") return animations.filter((animation) => matches(typed, animation)).map((animation) => ({ animation }));
    if (shown === "sounds") return sounds.filter((sound) => matches(typed, sound)).map((sound) => ({ sound }));
    return effects
      .filter((effect) => (shown === "effects" || effect.kind === shown || (shown === "own" && effect.own !== undefined))
        && matches(typed, effect.name, effect.id, ...effect.models, ...effect.sounds, ...effect.places))
      .map((effect) => ({ effect }));
  }, [effects, sounds, animations, powers, spell.game, shown, typed]);

  if (!hasGameData) {
    return (
      <div className="tab-spell-builder tab-spell-builder--empty">
        <p>The effects come from the game&apos;s files. Use File, Load Game Directory to choose where the game is.</p>
      </div>
    );
  }

  const noun = NOUNS[shown] ?? "effect";
  const hasProject = ProjectFileSystem.hasRoot();
  const isSound = !!picked && "sound" in picked;
  const canPlay = tab.audible.length > 0;
  const isPower = !!picked && "power" in picked;
  const canSave = isPower || tab.audible.some(({ save }) => save);
  const end = endOf(tab.audible);
  const isLoadingList = !tab.listProblem && shown !== "deeds" && !(shown === "sounds" ? sounds : shown === "animations" ? animations : shown === "powers" ? powers : effects).length;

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
        {shown === "own" && (
          <div className="tab-spell-builder__make">
            <ForgeButton size="sm" disabled={!hasProject} onClick={() => void tab.makeEffect()}>New Effect</ForgeButton>
            {!hasProject && <p className="tab-spell-builder__note">Your own effects are kept in a project. Open one to make them.</p>}
          </div>
        )}
        {shown === "own" && !items.length && !typed.trim() ? (
          <div className="tab-spell-builder__none">
            {hasProject && !isLoadingList && <p>The project has none yet. Make an empty one here, or pick one of the game&apos;s and press Make My Own from This.</p>}
          </div>
        ) : !isLoadingList && !tab.listProblem && !items.length ? (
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
            onDrag={shown === "powers" ? undefined : (pick) => tab.drag(pick && !("power" in pick) ? pick : undefined)}
          >
            {(pick) => <Row pick={pick} />}
          </PickList>
        )}
      </div>

      <div className="tab-spell-builder__show">
        <div className="tab-spell-builder__bar">
          <ForgeButton variant="primary" disabled={!canPlay || isBusy} title={canPlay ? undefined : "Add something to the spell first"} onClick={() => tab.playSpell()}>Play Spell</ForgeButton>
          <ForgeButton disabled={!stage?.isPlaying || isBusy} onClick={() => tab.togglePause()}>
            {stage?.isPlaying && stage.paused ? "Resume" : "Pause"}
          </ForgeButton>
          <ForgeButton disabled={!stage?.isPlaying || isBusy} title="Pause, and let one sixtieth of a second go by" onClick={() => stage?.step()}>Step</ForgeButton>
          <label htmlFor={`${id}-speed`}>Speed</label>
          <ForgeSelect id={`${id}-speed`} value={tab.speed} onChange={(e) => tab.setSpeed(Number(e.target.value))}>
            {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed}x</option>)}
          </ForgeSelect>
          <label className="tab-spell-builder__check">
            <input type="checkbox" checked={tab.repeat} disabled={!picked && !canPlay} onChange={(e) => tab.setRepeat(e.target.checked)} />
            Loop
          </label>
          {canSave && (
            <>
              <label htmlFor={`${id}-saves`}>Saving throws</label>
              <ForgeSelect id={`${id}-saves`} value={tab.saves} title="On the stage. In the game they are rolled" onChange={(e) => tab.setSaves(e.target.value as keyof typeof SAVES)}>
                {Object.entries(SAVES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </ForgeSelect>
            </>
          )}
          {stage && (
            <span className="tab-spell-builder__stage-buttons">
              <ForgeButton onClick={() => stage.camera.reset()}>Reset View</ForgeButton>
              <ForgeButton title="Let the game go, for a fight or a module preview" onClick={() => tab.closeStage()}>Close Stage</ForgeButton>
            </span>
          )}
        </div>
        {spell.game !== tab.loadedGame && (
          <p className="tab-spell-builder__problem" role="status">This spell is for {GAMES[spell.game]}, and {GAMES[tab.loadedGame]} is loaded. Its effects may look different here or be missing.</p>
        )}
        {end > STAGE_STOPS && <p className="tab-spell-builder__problem" role="status">This goes on for {end.toFixed(1)} seconds. The stage shows the first {STAGE_STOPS}.</p>}
        {tab.problem && <p className="tab-spell-builder__problem" role="alert">{tab.problem}</p>}
        <div className="tab-spell-builder__stage">
          <div className="tab-spell-builder__game" ref={hostRef} />
          {stage && !isBusy ? (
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
                else tab.playAgain();
              }}
            />
          ) : (
            <p className="tab-spell-builder__idle" role="status">
              {tab.isOpening ? "Loading the stage…" : tab.isCopying ? "Using the power and writing down what it does…" : isSound ? "Sounds play without the stage." : "Pick an effect to see it here."}
            </p>
          )}
          {stage && !isBusy && <Vitality stage={stage} />}
        </div>
        <SpellTimeline tab={tab} />
      </div>

      <section className="tab-spell-builder__side" aria-label="Details and script">
        <div className="tab-spell-builder__tabs" role="tablist">
          {(["details", "script"] as const).map((panel) => (
            <button
              key={panel} type="button" role="tab" id={`${id}-${panel}`} aria-controls={`${id}-panel`}
              aria-selected={tab.panel === panel} tabIndex={tab.panel === panel ? 0 : -1}
              onClick={() => tab.showPanel(panel)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                const other = panel === "details" ? "script" : "details";
                tab.showPanel(other);
                document.getElementById(`${id}-${other}`)?.focus();
              }}
            >
              {panel === "details" ? "Details" : "Script"}
            </button>
          ))}
        </div>
        <div className="tab-spell-builder__details" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab.panel}`}>
          {tab.panel === "script" ? <ScriptPanel tab={tab} />
            : layer ? <LayerDetails key={layer.id} tab={tab} layer={layer} />
              : picked && "power" in picked ? <PowerDetails tab={tab} power={picked.power} />
                : picked ? <PickDetails tab={tab} />
                  : <p className="tab-spell-builder__note">Pick an effect in the list to see it, and add it to the spell. Pick a layer on the timeline to change it.</p>}
        </div>
      </section>
    </div>
  );
}
