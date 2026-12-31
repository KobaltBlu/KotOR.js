import React, { useId, useState } from "react";
import type * as KotOR from "@apps/forge/KotOR";
import { castablePowers, nameOfPower } from "@apps/forge/combat-sim/castForm";
import { cellOf, MOST_NEEDED, neededPowers, POWER_FIELDS, valuesIn, type PowerField } from "@apps/forge/combat-sim/powerTable";
import type { PowerChange } from "@apps/forge/combat-sim/ProjectTables";
import { TextureCanvas } from "@apps/forge/components/texture-canvas/TextureCanvas";
import { ForgeButton, ForgeDialog, ForgeInput, ForgeSelect, ForgeTextArea } from "@apps/forge/components/ui";

const ICON = 40;

export interface PowerDialogProps {
  title: string;
  table: KotOR.TwoDAObject;
  /** Its row, or none for a new power. */
  row?: number;
  /** For a new one: the row it begins as a copy of. */
  like?: number;
  wording: { name: string; description: string };
  /** The script it runs, when that is not to be changed here. */
  script?: string;
  saveLabel: string;
  /** Returns why it could not be saved. */
  onSave: (change: PowerChange) => Promise<string | undefined>;
  onHide: () => void;
}

/** Edits a power's row of the project's spells.2da, or adds one. */
export function PowerDialog({ title, table, row, like: first = 0, wording, script, saveLabel, onSave, onHide }: PowerDialogProps) {
  const id = useId();
  const [like, setLike] = useState(first);
  const power = row ?? like;
  const [name, setName] = useState(wording.name);
  const [description, setDescription] = useState(wording.description);
  const [isChoosing, setChoosing] = useState(false);
  const [cells, setCells] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const valueOf = (column: string) => cells[column] ?? cellOf(table, power, column);
  const set = (column: string, value: string) => setCells({ ...cells, [column]: value });
  // A new power needs none before it, whatever the one it is like needs.
  const needed = neededPowers(row === undefined ? cells.prerequisites ?? '' : valueOf('prerequisites'));
  const icon = valueOf('iconresref').toLowerCase();

  const save = async () => {
    setSaving(true);
    setProblem('');
    const failed = await onSave({ row, ...(row === undefined ? { like } : {}), cells, name, description });
    setSaving(false);
    if (failed) setProblem(failed);
    else onHide();
  };

  const field = (group: keyof typeof POWER_FIELDS) => ({ column, label, kind, choices, about }: PowerField) => {
    if (!table.columns.includes(column) || (script !== undefined && column === 'impactscript')) return null;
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
    if (column === 'iconresref') {
      input = (
        <div className="move-form__icon">
          <span aria-hidden="true">{icon && <TextureCanvas key={icon} texture={icon} width={ICON} height={ICON} />}</span>
          {input}
          <ForgeButton size="sm" aria-expanded={isChoosing} onClick={() => setChoosing(!isChoosing)}>{isChoosing ? 'Close' : 'Choose'}</ForgeButton>
          {isChoosing && (
            <div className="move-form__icons" role="group" aria-label="Icons of the game's powers">
              {known.map((each) => (
                <button key={each} type="button" title={each} aria-label={each} aria-pressed={each.toLowerCase() === icon} onClick={() => set(column, each)}>
                  <TextureCanvas texture={each.toLowerCase()} width={ICON} height={ICON} />
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }
    return <React.Fragment key={column}><label htmlFor={key}>{label}</label>{input}</React.Fragment>;
  };

  return (
    <ForgeDialog show onHide={onHide} size="md" backdrop="static">
      <ForgeDialog.Header closeButton><ForgeDialog.Title>{title}</ForgeDialog.Title></ForgeDialog.Header>
      <ForgeDialog.Body>
        <form id={`${id}-form`} className="move-form" onSubmit={(e) => { e.preventDefault(); if (!saving) void save(); }}>
          <label htmlFor={`${id}-name`}>Name</label>
          <ForgeInput id={`${id}-name`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <label htmlFor={`${id}-about`}>Description</label>
          <ForgeTextArea id={`${id}-about`} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          {row === undefined && (
            <>
              <label htmlFor={`${id}-like`}>Cast like</label>
              <ForgeSelect id={`${id}-like`} value={like} onChange={(e) => setLike(Number(e.target.value))}>
                {castablePowers().filter(({ id: each }) => table.rows[each]).map(({ id: each, name: called }) => <option key={each} value={each}>{called} ({each})</option>)}
              </ForgeSelect>
              <p>The rest begins as that power has it.</p>
            </>
          )}
          {(['Casting', 'Looks'] as const).map((group) => (
            <fieldset key={group}><legend>{group}</legend>{POWER_FIELDS[group].map(field(group))}</fieldset>
          ))}
          <fieldset>
            <legend>Learning</legend>
            <p>The level each class can learn it at. -1 means that class can’t.</p>
            {POWER_FIELDS.Learning.map(field('Learning'))}
            <label htmlFor={`${id}-needs`}>Needs first</label>
            <div>
              {needed.map((one) => (
                <span key={one} className="move-form__needed">
                  {nameOfPower(one)}
                  <ForgeButton size="sm" aria-label={`Remove ${nameOfPower(one)}`} onClick={() => set('prerequisites', needed.filter((each) => each !== one).join('_'))}>Remove</ForgeButton>
                </span>
              ))}
              {needed.length < MOST_NEEDED && (
                <ForgeSelect id={`${id}-needs`} value="" onChange={(e) => set('prerequisites', [...needed, e.target.value].join('_'))}>
                  <option value="">{needed.length ? 'And another' : 'Nothing'}</option>
                  {castablePowers().filter(({ id: each }) => each !== row && !needed.includes(each)).map(({ id: each, name: called }) => <option key={each} value={each}>{called} ({each})</option>)}
                </ForgeSelect>
              )}
            </div>
          </fieldset>
          {problem && <p className="move-form__problem" role="alert">{problem}</p>}
        </form>
      </ForgeDialog.Body>
      <ForgeDialog.Footer>
        <ForgeButton onClick={onHide}>Cancel</ForgeButton>
        <ForgeButton type="submit" form={`${id}-form`} variant="primary" disabled={saving || !name.trim()}>{saving ? 'Saving...' : saveLabel}</ForgeButton>
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
}
