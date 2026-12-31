import React, { useId, useState } from "react";
import { castablePowers } from "@apps/forge/combat-sim/castForm";
import { MOVE_SHAPES, namesFor, type MoveKind, type MoveShape } from "@apps/forge/combat-sim/moveTemplates";
import type { NewMove } from "@apps/forge/combat-sim/MoveWorkshop";
import { ForgeButton, ForgeDialog, ForgeInput, ForgeSelect } from "@apps/forge/components/ui";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";

const SHAPES = Object.keys(MOVE_SHAPES) as MoveShape[];

/** Asks what to make, and what to begin it from. */
export function NewMoveDialog({ tab, onHide }: { tab: TabCombatSimState; onHide: () => void }) {
  const id = useId();
  const { form } = tab;
  const called = form.kind === 'script' ? /^\s*(\w+)/.exec(form.call)?.[1] : undefined;
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<MoveKind>('attack');
  const [from, setFrom] = useState<string>('area');
  const [power, setPower] = useState(form.power);
  const [problem, setProblem] = useState('');
  const [making, setMaking] = useState(false);
  const copies = kind === 'power' ? { name: 'Copy of a power', about: 'The same power in a script of its own, to change.' }
    : called && { name: `Copy of ${called}`, about: `${called} from ${form.script}.nss with all it uses, in a script of its own.` };
  const begins = from === 'copy' && !copies ? 'area' : from;
  const { script } = namesFor(title);

  const make = async () => {
    setMaking(true);
    setProblem('');
    const source: NewMove['from'] = begins !== 'copy' ? { shape: begins as MoveShape }
      : kind === 'power' ? { power } : { script: form.script, function: called! };
    const failed = await tab.newMove({ title, kind, from: source });
    setMaking(false);
    if (failed) setProblem(failed);
    else onHide();
  };

  return (
    <ForgeDialog show onHide={onHide} size="sm">
      <ForgeDialog.Header closeButton><ForgeDialog.Title>New Move</ForgeDialog.Title></ForgeDialog.Header>
      <ForgeDialog.Body>
        <form id={`${id}-form`} className="move-form" onSubmit={(e) => { e.preventDefault(); if (!making) void make(); }}>
          <label htmlFor={`${id}-title`}>Name</label>
          <ForgeInput id={`${id}-title`} data-autofocus value={title} maxLength={60} aria-describedby={`${id}-file`} onChange={(e) => setTitle(e.target.value)} />
          <label htmlFor={`${id}-kind`}>Kind</label>
          <ForgeSelect id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value as MoveKind)}>
            <option value="attack">Scripted attack</option>
            <option value="power">Force power</option>
          </ForgeSelect>
          <label htmlFor={`${id}-from`}>Begin from</label>
          <ForgeSelect id={`${id}-from`} value={begins} onChange={(e) => setFrom(e.target.value)}>
            {SHAPES.map((shape) => <option key={shape} value={shape}>{MOVE_SHAPES[shape].name}</option>)}
            {copies && <option value="copy">{copies.name}</option>}
          </ForgeSelect>
          {begins === 'copy' && kind === 'power' && (
            <>
              <label htmlFor={`${id}-power`}>Power</label>
              <ForgeSelect id={`${id}-power`} value={power} onChange={(e) => setPower(Number(e.target.value))}>
                {power < 0 && <option value={-1}>Choose</option>}
                {castablePowers().map(({ id: row, name }) => <option key={row} value={row}>{name} ({row})</option>)}
              </ForgeSelect>
            </>
          )}
          <p>{begins === 'copy' && copies ? copies.about : MOVE_SHAPES[begins as MoveShape].about}</p>
          <p id={`${id}-file`}>
            {script ? `Makes ${script}.nss in the project${kind === 'power' ? ', and adds a row to its spells.2da and a name to its dialog.tlk' : ''}.` : 'The script is named after it.'}
          </p>
          {problem && <p className="move-form__problem" role="alert">{problem}</p>}
        </form>
      </ForgeDialog.Body>
      <ForgeDialog.Footer>
        <ForgeButton onClick={onHide}>Cancel</ForgeButton>
        <ForgeButton type="submit" form={`${id}-form`} variant="primary" disabled={making || !script || (begins === 'copy' && kind === 'power' && power < 0)}>
          {making ? 'Making...' : 'Make Move'}
        </ForgeButton>
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
}
