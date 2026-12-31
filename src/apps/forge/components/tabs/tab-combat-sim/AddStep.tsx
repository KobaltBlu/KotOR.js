import React, { useId, useState } from "react";
import { STEP_FORMS, takesSeconds, type ScriptStep, type StepKind } from "@apps/forge/combat-sim/scriptSteps";
import { ForgeButton, ForgeInput, ForgeNumberField, ForgeSelect } from "@apps/forge/components/ui";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";

const KINDS = Object.keys(STEP_FORMS) as StepKind[];

function beginning(kind: StepKind): ScriptStep {
  const { what = '', amount = 0, seconds = 0 } = STEP_FORMS[kind];
  return { kind, on: '', near: 0, after: 0, what, amount, seconds };
}

/** Fills in one step of script, plays it, and adds it. */
export function AddStep({ tab }: { tab: TabCombatSimState }) {
  const id = useId();
  const [step, setStep] = useState(() => beginning('damage'));
  const [chosen, setChosen] = useState('');
  const functions = tab.stepFunctions();
  const within = functions.includes(chosen) ? chosen : functions.includes('main') && functions.length > 1 ? functions.find((name) => name !== 'main')! : functions[0];
  const target = tab.stepTarget(within);
  const objects = [...target?.place.objects ?? [], 'OBJECT_SELF'];
  // Most steps are for whoever the move is aimed at; a caster moves and sounds for itself.
  const forSelf = step.kind === 'animation' || step.kind === 'sound' || step.kind === 'heal';
  const on = objects.includes(step.on) ? step.on : forSelf ? 'OBJECT_SELF' : objects[0];
  const form = STEP_FORMS[step.kind];
  const change = (part: Partial<ScriptStep>) => setStep({ ...step, ...part });
  const ready = { ...step, on };
  const { added } = tab.workshop;

  const number = (name: string, key: 'amount' | 'seconds' | 'after' | 'near', title: string, whole = false) => (
    <label className="value-field" title={title}>
      <span>{name}</span>
      <ForgeNumberField className="forge-input" min={0} step={whole ? '1' : '0.1'} value={step[key]} title={title} onCommit={(value) => change({ [key]: value })} />
    </label>
  );

  return (
    <details className="add-step">
      <summary>Add a Step</summary>
      <form onSubmit={(e) => { e.preventDefault(); if (target) void tab.addStep(target, ready); }}>
        <label htmlFor={`${id}-kind`}>Step</label>
        <ForgeSelect id={`${id}-kind`} value={step.kind} onChange={(e) => setStep({ ...beginning(e.target.value as StepKind), after: step.after })}>
          {KINDS.map((kind) => <option key={kind} value={kind}>{STEP_FORMS[kind].name}</option>)}
        </ForgeSelect>
        {form.choices ? (
          <>
            <label htmlFor={`${id}-what`}>Which</label>
            <ForgeSelect id={`${id}-what`} value={step.what} onChange={(e) => change({ what: e.target.value })}>
              {tab.gameConstants(form.choices).map((name) => <option key={name}>{name}</option>)}
            </ForgeSelect>
          </>
        ) : step.kind === 'sound' && (
          <>
            <label htmlFor={`${id}-what`}>File</label>
            <ForgeInput id={`${id}-what`} value={step.what} spellCheck={false} onChange={(e) => change({ what: e.target.value.trim() })} />
          </>
        )}
        <label htmlFor={`${id}-on`}>{step.kind === 'animation' || step.kind === 'sound' ? 'By' : 'On'}</label>
        <ForgeSelect id={`${id}-on`} value={on} onChange={(e) => change({ on: e.target.value })}>
          {objects.map((name) => <option key={name} value={name}>{name === 'OBJECT_SELF' ? 'The caster' : name}</option>)}
        </ForgeSelect>
        <div className="add-step__numbers">
          {form.amount !== undefined && number('Amount', 'amount', 'Vitality points', true)}
          {takesSeconds(step) && number('Lasts (s)', 'seconds', 'How long it lasts, in seconds')}
          {form.spreads && number('Enemies within (m)', 'near', 'Every enemy this near is hit instead. 0 is only the one above')}
          {number('Wait before it (s)', 'after', 'Seconds after the line before it has run')}
        </div>
        {tab.picked === undefined && functions.length > 1 && (
          <>
            <label htmlFor={`${id}-in`}>In</label>
            <ForgeSelect id={`${id}-in`} value={within} onChange={(e) => setChosen(e.target.value)}>
              {functions.map((name) => <option key={name}>{name}</option>)}
            </ForgeSelect>
          </>
        )}
        <p className="tab-combat-sim__message">
          {target ? `${target.label}.` : 'Choose part of a script above, or make a new move. The game’s own scripts can’t be added to, only copied.'}
        </p>
        <div className="add-step__do">
          <ForgeButton size="sm" title="Play this step alone, without adding it" onClick={() => void tab.tryStep(ready)}>Play Step</ForgeButton>
          <ForgeButton size="sm" type="submit" variant="primary" disabled={!target}>Add to Script</ForgeButton>
          {added && <ForgeButton size="sm" title={`Take it out of ${added.file}.nss again`} onClick={() => void tab.undoStep()}>Undo {added.name}</ForgeButton>}
        </div>
      </form>
    </details>
  );
}
