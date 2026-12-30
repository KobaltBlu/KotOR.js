import React, { useId, useMemo } from "react";
import * as KotOR from "@apps/forge/KotOR";
import { castablePowers, type CastForm } from "@apps/forge/combat-sim/castForm";
import { ForgeButton, ForgeInput, ForgeSelect } from "@apps/forge/components/ui";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";

/** Chooses a power or a piece of script, and plays it. */
export function CastPanel({ tab }: { tab: TabCombatSimState }) {
  const id = useId();
  // A new list when a power was added or renamed.
  const powers = useMemo(castablePowers, [KotOR.GameState.SWRuleSet.spells, KotOR.TLKManager.TLKStrings]);
  const { form, session } = tab;
  const people = session?.people() ?? [];
  const casts = tab.loaded.scenario?.casts ?? [];
  const casting = !!session?.casting;
  const nameOf = (person: (typeof people)[number]) =>
    (people.filter((other) => other.name === person.name).length > 1 ? `${person.name} (${person.id})` : person.name || person.tag);

  const who = (field: 'by' | 'at', label: string) => (
    <>
      <label htmlFor={`${id}-${field}`}>{label}</label>
      <ForgeSelect id={`${id}-${field}`} value={form[field] ?? ''} onChange={(e) => tab.setForm({ [field]: Number(e.target.value) })}>
        {!people.some((person) => person.id === form[field]) && <option value="">Choose</option>}
        {people.map((person) => <option key={person.id} value={person.id} title={person.tag}>{nameOf(person)}</option>)}
      </ForgeSelect>
    </>
  );

  return (
    <section className="cast-panel">
      <h3>Cast</h3>
      {casts.length > 0 && (
        <div className="cast-panel__saved">
          {casts.map((cast, i) => (
            <ForgeButton key={i} size="sm" onClick={() => void tab.castSaved(cast)}>{cast.name ?? cast.call ?? String(cast.power)}</ForgeButton>
          ))}
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void tab.cast(); }}>
        {who('by', 'By')}
        <label htmlFor={`${id}-kind`}>What</label>
        <ForgeSelect id={`${id}-kind`} value={form.kind} onChange={(e) => tab.setForm({ kind: e.target.value as CastForm['kind'] })}>
          <option value="power">Power</option>
          <option value="script" disabled={!tab.scriptNames.length}>Part of a script</option>
        </ForgeSelect>
        {form.kind === 'power' ? (
          <>
            <label htmlFor={`${id}-power`}>Power</label>
            <ForgeSelect id={`${id}-power`} value={form.power} onChange={(e) => tab.setForm({ power: Number(e.target.value) })}>
              {form.power < 0 && <option value={-1}>Choose</option>}
              {powers.map(({ id: row, name }) => <option key={row} value={row}>{name} ({row})</option>)}
            </ForgeSelect>
          </>
        ) : (
          <>
            <label htmlFor={`${id}-script`}>Script</label>
            <ForgeSelect id={`${id}-script`} value={form.script} onChange={(e) => tab.setForm({ script: e.target.value })}>
              {!form.script && <option value="">Choose</option>}
              {tab.scriptNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </ForgeSelect>
            <label htmlFor={`${id}-call`}>Call</label>
            <ForgeInput
              id={`${id}-call`}
              list={`${id}-calls`}
              value={form.call}
              spellCheck={false}
              title="A function of the script, as a script would call it. oTarget is who it is aimed at."
              onChange={(e) => tab.setForm({ call: e.target.value })}
            />
            <datalist id={`${id}-calls`}>{tab.callNames.map((name) => <option key={name} value={name} />)}</datalist>
          </>
        )}
        {who('at', 'Aimed at')}
        <label htmlFor={`${id}-apart`}>Apart (m)</label>
        <ForgeInput
          id={`${id}-apart`}
          type="number"
          min={0.5}
          max={40}
          step="any"
          placeholder="As they stand"
          value={form.apart}
          onChange={(e) => tab.setForm({ apart: e.target.value })}
        />
        <label htmlFor={`${id}-saves`}>Saves</label>
        <ForgeSelect id={`${id}-saves`} value={form.saves} onChange={(e) => tab.setForm({ saves: e.target.value as CastForm['saves'] })}>
          <option value="roll">Roll</option>
          <option value="pass">Always pass</option>
          <option value="fail">Always fail</option>
        </ForgeSelect>
        <label className="cast-panel__check" title="Creatures don't react while a cast is recorded, so only the cast is seen">
          <input type="checkbox" checked={form.quiet} onChange={(e) => tab.setForm({ quiet: e.target.checked })} /> Others keep still
        </label>
        <label className="cast-panel__check" title="Cast again each time one ends, with the scripts saved by then">
          <input type="checkbox" checked={tab.repeat} onChange={(e) => tab.setRepeat(e.target.checked)} /> Repeat
        </label>
        <div className="cast-panel__do">
          <ForgeButton type="submit" variant="primary">{casting ? 'Cast Again' : 'Cast'}</ForgeButton>
          <ForgeButton disabled={casting} title="Every cast begins from how everyone stands now" onClick={() => session?.setStage()}>Begin From Here</ForgeButton>
          <ForgeButton title="Put everyone back where a cast begins" onClick={() => session?.resetStage()}>Put Back</ForgeButton>
        </div>
      </form>
    </section>
  );
}
