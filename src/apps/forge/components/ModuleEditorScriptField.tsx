import { askText, notifyError } from "@apps/forge/messages/ForgeMessages";
import { PropertyRow } from "@apps/forge/components/PropertyRow";
import React, { useEffect, useState } from "react";
import * as KotOR from "@apps/forge/KotOR";
import { EditorFile } from "@apps/forge/EditorFile";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { openScriptBrowser } from "@apps/forge/helpers/openGameResRefPicker";
import { loadNssSourceBuffer } from "@apps/forge/helpers/ForgeNWScriptCompile";
import {
  createProjectScript,
  findModuleArchiveWith,
  indexProjectFiles,
  indexProjectScripts,
  locateConversation,
  locateScript,
  scriptSlotsOf,
  suggestScriptResRef,
  type ScriptLocation,
} from "@apps/forge/module-editor/moduleScripts";

/**
 * Open a script for editing: the project's own source, else the game's
 * source (read-only until saved into the project), else say it can't.
 */
export async function openScriptForEdit(resref: string): Promise<boolean> {
  const lower = String(resref || '').trim().toLowerCase();
  if(!lower) return false;
  const project = await indexProjectScripts();
  const rel = project.nss.get(lower);
  if(rel){
    FileTypeManager.onOpenResource(new EditorFile({
      path: EditorFile.referenceURIForProjectRelative(rel),
      useProjectFileSystem: true,
    }));
    return true;
  }
  const buffer = await loadNssSourceBuffer(lower);
  if(buffer?.length){
    FileTypeManager.onOpenResource(new EditorFile({ resref: lower, reskey: KotOR.ResourceTypes.nss, buffer }));
    return true;
  }
  notifyError(project.ncs.has(lower) || (await locateScript(lower, project)) === 'game'
    ? `${lower} is only there compiled (.ncs); there's no source to open.`
    : `There's no script named ${lower} in the project or the game.`);
  return false;
}

/** Make a new project script for this slot from the event's template and open it. */
async function newScriptForSlot(current: string, owner: string, event: string): Promise<string | undefined> {
  if(!ProjectFileSystem.hasRoot()){
    notifyError('Open a project folder first: new scripts are written into it.');
    return undefined;
  }
  const suggested = String(current || '').trim().toLowerCase() || suggestScriptResRef(owner, event);
  const typed = await askText({
    title: `New ${event} script`,
    label: 'Name (up to 16 letters, digits and _)',
    value: suggested,
    maxLength: 16,
    confirmLabel: 'Create',
    problem: (value) => /^\w+$/.test(value.trim()) ? undefined : 'Use only letters, digits and _.',
  });
  if(typed == null) return undefined;
  const resref = typed.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 16);
  if(!resref) return undefined;
  const rel = await createProjectScript(resref, event);
  if(!rel){
    notifyError(`Couldn't write ${resref}.nss into the project.`);
    return undefined;
  }
  await openScriptForEdit(resref);
  return resref;
}

function useScriptLocation(value: string): ScriptLocation | undefined {
  const [location, setLocation] = useState<ScriptLocation | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const lower = String(value || '').trim().toLowerCase();
    if(!lower){
      setLocation(undefined);
      return;
    }
    // Wait for typing to settle before looking the name up.
    const timer = setTimeout(() => {
      void locateScript(lower).then((found) => { if(live) setLocation(found); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [value]);
  return location;
}

const LOCATION_TEXT: Record<ScriptLocation, string> = {
  project: 'In this project',
  game: 'From the game',
  missing: 'Not found in the project or the game',
};

/**
 * A script slot: its ResRef, browse, and Edit (open the source) or New
 * (write one from the event's template). A name that isn't in the project
 * or the game is marked.
 */
export function ScriptSlotField(props: {
  value: string;
  onChange?: (value: string) => void;
  /** The event, e.g. "OnEnter": picks the template and the name. */
  event: string;
  /** Names new scripts: the area or module or object tag. */
  owner: string;
}){
  const { value, onChange, event, owner } = props;
  const location = useScriptLocation(value);
  const readOnly = !onChange;
  return (
    <span className="script-slot-field">
      <input
        className={`property-editor-input${location === 'missing' ? ' script-slot-field__input--missing' : ''}`}
        type="text"
        maxLength={16}
        value={value}
        readOnly={readOnly}
        title={location ? `${value}: ${LOCATION_TEXT[location]}` : undefined}
        onChange={(e) => onChange?.(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 16))}
      />
      {!readOnly ? (
        <button className="forge-btn" title="Browse scripts" onClick={() => openScriptBrowser((resref) => onChange?.(resref), value)}>…</button>
      ) : null}
      {value && location !== 'missing' ? (
        <button className="forge-btn" title={`Open ${value}.nss`} onClick={() => { void openScriptForEdit(value); }}>Edit</button>
      ) : null}
      {!readOnly && (!value || location === 'missing') ? (
        <button
          className="forge-btn"
          title={`Write a new ${event} script into the project from a template`}
          onClick={() => { void newScriptForSlot(value, owner, event).then((resref) => { if(resref) onChange?.(resref); }); }}
        >New</button>
      ) : null}
    </span>
  );
}

/**
 * An object's scripts. They're set on its blueprint, so they're shown here
 * to open, and changed in the blueprint.
 */
export function ObjectScriptsList(props: { object: object; owner: string }){
  const slots = scriptSlotsOf(props.object).filter((slot) => String((props.object as any)[slot.property] || '').trim());
  if(!slots.length){
    return <div className="git-instance-properties-editor__hint">No scripts set on this object's blueprint.</div>;
  }
  return (
    <>
      {slots.map((slot) => (
        <PropertyRow key={slot.property}>
          <label className="property-editor-label property-editor-label--ellipsis">{slot.label}:</label>
          <ScriptSlotField value={(props.object as any)[slot.property]} event={slot.label} owner={props.owner} />
        </PropertyRow>
      ))}
      <div className="git-instance-properties-editor__hint">Set on the blueprint: change them with Edit Blueprint.</div>
    </>
  );
}

/** Open a conversation: the project's copy, else the game's. */
export async function openConversation(resref: string): Promise<boolean> {
  const lower = String(resref || '').trim().toLowerCase();
  if(!lower) return false;
  const rel = (await indexProjectFiles('dlg')).get(lower);
  if(rel){
    FileTypeManager.onOpenResource(new EditorFile({
      path: EditorFile.referenceURIForProjectRelative(rel),
      useProjectFileSystem: true,
    }));
    return true;
  }
  try{
    const archive = findModuleArchiveWith(lower, KotOR.ResourceTypes.dlg);
    const buffer = archive
      ? await archive.getResourceBufferByResRef(lower, KotOR.ResourceTypes.dlg)
      : await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.dlg, lower);
    if(buffer?.length){
      FileTypeManager.onOpenResource(new EditorFile({ resref: lower, reskey: KotOR.ResourceTypes.dlg, buffer }));
      return true;
    }
  }catch{
    // Not in the game either.
  }
  notifyError(`There's no conversation named ${lower} in the project or the game.`);
  return false;
}

/** The conversation an object's blueprint names, to open. */
export function ObjectConversationRow(props: { object: { conversation?: string } }){
  const value = String(props.object.conversation || '').trim().toLowerCase();
  const [location, setLocation] = useState<ScriptLocation | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setLocation(undefined);
    if(value) void locateConversation(value).then((found) => { if(live) setLocation(found); });
    return () => { live = false; };
  }, [value]);
  if(typeof props.object.conversation !== 'string') return null;
  return (
    <PropertyRow>
      <label className="property-editor-label property-editor-label--ellipsis">Conversation:</label>
      <span className="script-slot-field">
        <input
          className={`property-editor-input${location === 'missing' ? ' script-slot-field__input--missing' : ''}`}
          readOnly
          value={value}
          placeholder="none"
          title={location ? `${value}: ${LOCATION_TEXT[location]}` : undefined}
        />
        {value && location !== 'missing' ? (
          <button className="forge-btn" title={`Open ${value}.dlg`} onClick={() => { void openConversation(value); }}>Open</button>
        ) : null}
      </span>
    </PropertyRow>
  );
}
