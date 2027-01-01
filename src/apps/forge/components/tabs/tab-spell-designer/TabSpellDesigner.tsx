import React, { useEffect, useId, useReducer, useRef } from "react";
import { EffectStart } from "@apps/forge/components/tabs/tab-spell-designer/EffectStart";
import { EffectTimeline } from "@apps/forge/components/tabs/tab-spell-designer/EffectTimeline";
import { StageHandles } from "@apps/forge/components/tabs/tab-spell-designer/StageHandles";
import { EffectDetails } from "@apps/forge/components/tabs/tab-spell-designer/EffectDetails";
import { PartDetails } from "@apps/forge/components/tabs/tab-spell-designer/PartDetails";
import { PartList } from "@apps/forge/components/tabs/tab-spell-designer/PartList";
import { PanelEdge } from "@apps/forge/components/tabs/tab-spell-builder/PanelEdge";
import { StageView } from "@apps/forge/components/tabs/tab-spell-builder/StageView";
import { ForgeButton, ForgeNumberField, ForgeSelect } from "@apps/forge/components/ui";
import { useForgeHasGameData } from "@apps/forge/helpers/useForgeHasGameData";
import type { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import type { ModelPlace } from "@apps/forge/spell-builder/ownEffects";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";
import "@/apps/forge/components/tabs/tab-spell-builder/TabSpellBuilder.scss";
import "@/apps/forge/components/tabs/tab-spell-designer/TabSpellDesigner.scss";

const SPEEDS = [0.1, 0.25, 0.5, 1, 2];
const PLACES: Record<ModelPlace, string> = { feet: "At the feet", chest: "On the chest", head: "On the head" };

export function TabSpellDesigner(props: BaseTabProps) {
  const tab = props.tab as TabSpellDesignerState;
  const id = useId();
  const hasGameData = useForgeHasGameData();
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const hostRef = useRef<HTMLDivElement>(null);
  const { stage, part } = tab;
  const isOpen = !!tab.odysseyModel;

  useEffect(() => {
    tab.onChange = refresh;
    refresh();
    return () => { tab.onChange = undefined; };
  }, [tab]);

  useEffect(() => {
    tab.setHost(hostRef.current);
    return () => tab.setHost(null);
  // The stage's place is only on the page while there is something to show on it.
  }, [tab, hasGameData, isOpen]);

  if (!hasGameData) {
    return (
      <div className="tab-spell-builder tab-spell-builder--empty">
        <p>Effects are played by the game. Use File, Load Game Directory to choose where it is.</p>
      </div>
    );
  }
  if (!isOpen) return <EffectStart tab={tab} />;

  return (
    <div className="tab-spell-builder tab-spell-designer">
      <PartList tab={tab} />

      <PanelEdge panel="list" label="Width of the list" />
      <div className="tab-spell-builder__show">
        <div className="tab-spell-builder__bar">
          <ForgeButton variant="primary" disabled={tab.isOpening} title="From the start. Space plays and pauses" onClick={() => void tab.play()}>Play</ForgeButton>
          <ForgeButton disabled={!stage?.isPlaying} onClick={() => tab.togglePause()}>{stage?.isPlaying && stage.paused ? "Resume" : "Pause"}</ForgeButton>
          <ForgeButton disabled={!stage?.isPlaying} title="Pause, and let one sixtieth of a second go by" onClick={() => tab.step()}>Step</ForgeButton>
          <label htmlFor={`${id}-speed`}>Speed</label>
          <ForgeSelect id={`${id}-speed`} value={tab.speed} onChange={(e) => tab.setSpeed(Number(e.target.value))}>
            {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed}x</option>)}
          </ForgeSelect>
          <label className="tab-spell-builder__check">
            <input type="checkbox" checked={tab.repeat} onChange={(e) => tab.setRepeat(e.target.checked)} />
            Loop
          </label>
          <label className="tab-spell-builder__check" title="Move, aim and widen the selected part on the stage">
            <input type="checkbox" checked={tab.hasHandles} onChange={(e) => tab.setHandles(e.target.checked)} />
            Handles
          </label>
          <label htmlFor={`${id}-place`}>Show</label>
          <ForgeSelect id={`${id}-place`} value={tab.place} title="On the stage. Each spell has its own say in this" onChange={(e) => tab.setPlace(e.target.value as ModelPlace)}>
            {Object.entries(PLACES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </ForgeSelect>
          {tab.lasts && (
            <>
              <label htmlFor={`${id}-seconds`}>For</label>
              <ForgeNumberField id={`${id}-seconds`} className="forge-input tab-spell-designer__seconds" min={0.5} max={20} step="0.5" value={tab.seconds} onCommit={(seconds) => tab.setSeconds(seconds)} />
              <span>seconds</span>
            </>
          )}
          {stage && (
            <span className="tab-spell-builder__stage-buttons">
              <ForgeButton onClick={() => stage.camera.reset()}>Reset View</ForgeButton>
              <ForgeButton title="Let the game go, for a fight or a module preview" onClick={() => tab.closeStage()}>Close Stage</ForgeButton>
            </span>
          )}
        </div>
        {tab.problem && <p className="tab-spell-builder__problem" role="alert">{tab.problem}</p>}
        <StageView
          hostRef={hostRef}
          stage={tab.isOpening ? undefined : stage}
          idle={tab.isOpening ? "Loading the stage…" : "Press Play to see the effect here."}
        >
          {stage && !tab.isOpening && part && part.kind !== "other" && tab.hasHandles && <StageHandles tab={tab} part={part} />}
        </StageView>
        <EffectTimeline tab={tab} />
      </div>

      <PanelEdge panel="details" label="Width of the details" />
      <section className="tab-spell-builder__side" aria-label="Details">
        {/* A fresh one for each part, so that what is being typed does not land on the next. */}
        {part ? <PartDetails key={part.node.uuid} tab={tab} part={part} /> : <EffectDetails tab={tab} />}
      </section>
    </div>
  );
}
