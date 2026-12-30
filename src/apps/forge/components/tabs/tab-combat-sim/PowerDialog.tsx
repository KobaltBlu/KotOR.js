import React, { useId, useState } from "react";
import * as KotOR from "@apps/forge/KotOR";
import { castablePowers, nameOfPower } from "@apps/forge/combat-sim/castForm";
import { cellOf, MOST_NEEDED, neededPowers, POWER_FIELDS, valuesIn, type PowerField } from "@apps/forge/combat-sim/powerTable";
import { ForgeButton, ForgeDialog, ForgeInput, ForgeSelect, ForgeTextArea } from "@apps/forge/components/ui";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";

/** Edits a power's row of the project's spells.2da. */
export function PowerDialog({ tab, power, onHide }: { tab: TabCombatSimState; power: number; onHide: () => void }) {
  const id = useId();
  const [table] = useState(() => KotOR.TwoDAManager.datatables.get('spells')!);
  const wording = (column: string) => KotOR.TLKManager.GetStringById(Number(cellOf(table, power, column) || -1))?.Value ?? '';
  const [name, setName] = useState(() => wording('name'));
  const [description, setDescription] = useState(() => wording('spelldesc'));
  const [cells, setCells] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const valueOf = (column: string) => cells[column] ?? cellOf(table, power, column);
  const set = (column: string, value: string) => setCells({ ...cells, [column]: value });
  const needed = neededPowers(valueOf('prerequisites'));

  const save = async () => {
    setSaving(true);
    setProblem('');
    const failed = await tab.savePower({ row: power, cells, name, description });
    setSaving(false);
    if (failed) setProblem(failed);
    else onHide();
  };

  const field = (group: keyof typeof POWER_FIELDS) => ({ column, label, kind, choices, about }: PowerField) => {
    if (!table.columns.includes(column)) return null;
    const key = `${id}-${column}`;
    const value = valueOf(column);
    const known = choices || kind === 'choice' || kind === 'text' ? valuesIn(table, column) : [];
    let input: React.ReactNode;
    if (kind === 'check') {
      input = <input id={key} type="checkbox" checked={value === '1'} onChange={(e) => set(column, e.target.checked ? '1' : '0')} />;
    } else if (kind === 'choice') {
      const options: Record<string, string> = choices ? { ...Object.fromEntries(known.map((each) => [each, each])), ...choices } : { '': 'None', ...Object.fromEntries(known.map((each) => [each, each])) };
      if (!(value in options)) options[value] = value || 'None';
      input = (
        <ForgeSelect id={key} value={value} onChange={(e) => set(column, e.target.value)}>
          {Object.entries(options).map(([option, shown]) => <option key={option} value={option}>{shown}</option>)}
        </ForgeSelect>
      );
    } else {
      input = (
        <>
          <ForgeInput
            id={key} value={value} title={about} spellCheck={false}
            type={kind === 'number' ? 'number' : 'text'} min={group === 'Learning' ? -1 : 0} maxLength={kind === 'text' ? 16 : undefined}
            list={kind === 'text' && column !== 'impactscript' ? `${key}-known` : undefined}
            onChange={(e) => set(column, e.target.value)}
          />
          {kind === 'text' && column !== 'impactscript' && <datalist id={`${key}-known`}>{known.map((each) => <option key={each} value={each} />)}</datalist>}
        </>
      );
    }
    return <React.Fragment key={column}><label htmlFor={key}>{label}</label>{input}</React.Fragment>;
  };

  return (
    <ForgeDialog show onHide={onHide} size="md" backdrop="static">
      <ForgeDialog.Header closeButton><ForgeDialog.Title>{nameOfPower(power)}, row {power}</ForgeDialog.Title></ForgeDialog.Header>
      <ForgeDialog.Body>
        <form id={`${id}-form`} className="move-form" onSubmit={(e) => { e.preventDefault(); if (!saving) void save(); }}>
          <label htmlFor={`${id}-name`}>Name</label>
          <ForgeInput id={`${id}-name`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <label htmlFor={`${id}-about`}>Description</label>
          <ForgeTextArea id={`${id}-about`} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          {(['Casting', 'Looks'] as const).map((group) => (
            <fieldset key={group}><legend>{group}</legend>{POWER_FIELDS[group].map(field(group))}</fieldset>
          ))}
          <fieldset>
            <legend>Learning</legend>
            <p>The level each class can learn it at. -1 means that class can’t.</p>
            {POWER_FIELDS.Learning.map(field('Learning'))}
            <label htmlFor={`${id}-needs`}>Needs first</label>
            <div>
              {needed.map((row) => (
                <span key={row} className="move-form__needed">
                  {nameOfPower(row)}
                  <ForgeButton size="sm" aria-label={`Remove ${nameOfPower(row)}`} onClick={() => set('prerequisites', needed.filter((each) => each !== row).join('_'))}>Remove</ForgeButton>
                </span>
              ))}
              {needed.length < MOST_NEEDED && (
                <ForgeSelect id={`${id}-needs`} value="" onChange={(e) => set('prerequisites', [...needed, e.target.value].join('_'))}>
                  <option value="">{needed.length ? 'And another' : 'Nothing'}</option>
                  {castablePowers().filter(({ id: row }) => row !== power && !needed.includes(row)).map(({ id: row, name: each }) => <option key={row} value={row}>{each} ({row})</option>)}
                </ForgeSelect>
              )}
            </div>
          </fieldset>
          {problem && <p className="move-form__problem" role="alert">{problem}</p>}
        </form>
      </ForgeDialog.Body>
      <ForgeDialog.Footer>
        <ForgeButton onClick={onHide}>Cancel</ForgeButton>
        <ForgeButton type="submit" form={`${id}-form`} variant="primary" disabled={saving || !name.trim()}>{saving ? 'Saving...' : 'Save to Project'}</ForgeButton>
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
}
