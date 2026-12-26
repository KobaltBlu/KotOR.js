/**
 * The parts of the module editor's inspector for one placed object: the
 * card that names it, the blueprint actions, the blueprint's values (which
 * belong to the blueprint, so they're locked here), what the object sets
 * for itself over them, and who else uses the blueprint.
 *
 * @file ModuleEditorInspectorParts.tsx
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { askConfirm } from "@apps/forge/messages/ForgeMessages";
import React, { useEffect, useState } from "react";
import type { TabModuleEditorState } from "@apps/forge/states/tabs";
import type { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";
import { blueprintSource, locateBlueprint, type BlueprintLocation } from "@apps/forge/module-editor/blueprints/blueprintClone";
import { diffBlueprintGff, type BlueprintFieldDiff } from "@apps/forge/module-editor/assets/BlueprintVariantDiff";
import { blueprintDetailsOf } from "@apps/forge/module-editor/blueprints/blueprintDetails";
import { instanceOverrides, revertValue, type InstanceOverride, type OverridableField } from "@apps/forge/module-editor/blueprints/instanceOverrides";
import { useContextMenu, type ContextMenuItem } from "@apps/forge/components/common/ContextMenu";
import * as KotOR from "@apps/forge/KotOR";

type BlueprintExt = NonNullable<ReturnType<TabModuleEditorState['blueprintExtOf']>>;

/** A section that folds away, with a short note beside its title. */
export function CollapsibleSection(props: { title: string; children: React.ReactNode; defaultOpen?: boolean; aside?: React.ReactNode; note?: string }){
  const [open, setOpen] = useState(props.defaultOpen !== false);
  return (
    <div className="git-instance-properties-editor__collapsible">
      <button
        type="button"
        className="git-instance-properties-editor__section"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <i className={`fa-solid ${open ? "fa-chevron-down" : "fa-chevron-right"}`} aria-hidden="true" />
        <span>{props.title}</span>
        {props.note ? <span className="git-instance-properties-editor__section-note">{props.note}</span> : null}
        {props.aside ? <span className="git-instance-properties-editor__section-aside">{props.aside}</span> : null}
      </button>
      {open ? <div className="git-instance-properties-editor__section-body">{props.children}</div> : null}
    </div>
  );
}

const TYPE_ICONS: Record<string, string> = {
  ForgeRoom: 'fa-solid fa-dungeon',
  ForgeCreature: 'fa-solid fa-person',
  ForgeDoor: 'fa-solid fa-door-open',
  ForgePlaceable: 'fa-solid fa-toolbox',
  ForgeItem: 'fa-solid fa-wand-sparkles',
  ForgeTrigger: 'fa-solid fa-triangle-exclamation',
  ForgeWaypoint: 'fa-solid fa-location-pin',
  ForgeSound: 'fa-solid fa-music',
  ForgeStore: 'fa-solid fa-store',
  ForgeEncounter: 'fa-solid fa-paw',
  ForgeCamera: 'fa-solid fa-video',
};

const LOCATION_BADGE: Record<BlueprintLocation, { label: string; title: string }> = {
  project: { label: 'Project', title: "The blueprint is the project's own" },
  module: { label: 'Module', title: "The blueprint is read from this module's archive" },
  game: { label: 'Game', title: 'The blueprint is read from the game' },
  missing: { label: 'Missing', title: 'No blueprint has this name' },
};

export interface BlueprintInfo {
  location: BlueprintLocation;
  /** The blueprint this one was cloned from, when it is a clone. */
  source?: string;
  /** What the clone changed from its source (its name aside). */
  changes?: BlueprintFieldDiff[];
}

/** Where an object's blueprint is read from, and what it was cloned from; read again when `revision` changes. */
export function useBlueprintInfo(ext: string | undefined, resref: string, revision: number): BlueprintInfo | undefined {
  const [info, setInfo] = useState<BlueprintInfo | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setInfo(undefined);
    if(!ext || !resref) return;
    void (async () => {
      const [located, source] = await Promise.all([locateBlueprint(resref, ext as any), blueprintSource(resref, ext as any)]);
      let changes: BlueprintFieldDiff[] | undefined;
      if(source && located.buffer){
        const original = await locateBlueprint(source, ext as any);
        if(original.buffer){
          changes = diffBlueprintGff(new KotOR.GFFObject(original.buffer), new KotOR.GFFObject(located.buffer))
            .filter((diff) => diff.changed && diff.label !== 'TemplateResRef' && diff.label !== 'ResRef');
        }
      }
      if(live) setInfo({ location: located.location, source, changes });
    })();
    return () => { live = false; };
  }, [ext, resref, revision]);
  return info;
}

/** "Placeable", from ForgePlaceable. */
export function objectKind(object: ForgeGameObject): string {
  return object.constructor.name.replace('Forge', '');
}

/** The card at the top: what the object is called, what kind it is and where its blueprint comes from. */
export function InspectorHeaderCard(props: { object: ForgeGameObject; ext?: string; info?: BlueprintInfo; warnings: string[] }){
  const { object, ext, info, warnings } = props;
  const resref = String(object.templateResRef || (object as any).roomName || '').trim();
  const tag = String((object as any).tag || '').trim();
  const badge = info ? LOCATION_BADGE[info.location] : undefined;
  return (
    <div className="inspector-card">
      <div className="inspector-card__icon"><i className={TYPE_ICONS[object.constructor.name] ?? 'fa-solid fa-cube'} aria-hidden="true" /></div>
      <div className="inspector-card__main">
        <div className="inspector-card__name" title={object.getEditorName() || undefined}>{object.getEditorName() || 'Untitled Object'}</div>
        <div className="inspector-card__sub">
          {resref ? <span title="The blueprint (or model) it is made from">ResRef: <b>{resref}</b></span> : null}
          {tag ? <span title="The tag scripts find it by">Tag: <b>{tag}</b></span> : null}
        </div>
      </div>
      <div className="inspector-card__aside">
        <div className="inspector-card__kind">{objectKind(object)}{ext ? ` (${ext.toUpperCase()})` : ''}</div>
        {badge ? <span className={`inspector-card__source inspector-card__source--${info!.location}`} title={badge.title}>{badge.label}</span> : null}
      </div>
      {warnings.length ? (
        <div className="inspector-card__warnings">
          {warnings.map((warning) => <span key={warning} className="git-instance-properties-editor__badge git-instance-properties-editor__badge--warn">{warning}</span>)}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Edit Blueprint, the main action, with the other ways to change which
 * blueprint the object uses behind its arrow.
 */
export function BlueprintActionBar(props: { object: ForgeGameObject; tab: TabModuleEditorState; ext: BlueprintExt; info?: BlueprintInfo; onChanged: () => void }){
  const { object, tab, ext, info, onChanged } = props;
  const { showContextMenu, ContextMenuComponent } = useContextMenu();
  const resref = String(object.templateResRef || '').trim().toLowerCase();
  const users = tab.objectsUsingBlueprint(resref, ext);
  const fromGame = info?.location === 'game' || info?.location === 'module';
  const items: ContextMenuItem[] = [
    {
      id: 'make-unique',
      label: users.length > 1 ? 'Clone for This Object Only…' : 'Clone Blueprint…',
      onClick: () => { void tab.cloneBlueprintOf(object).then(onChanged); },
    },
    {
      id: 'save-as-new',
      label: 'Save As New Blueprint…',
      onClick: () => { void tab.cloneBlueprint(resref, ext, { open: true }).then(onChanged); },
    },
    { id: 'sep', separator: true },
    {
      id: 'replace',
      label: users.length > 1 ? `Replace on All ${users.length}…` : 'Replace with Another…',
      onClick: () => tab.pickReplacementBlueprint(users.length ? users : [object]),
    },
  ];
  return (
    <div className="inspector-blueprint-actions">
      <div className="inspector-split-button">
        <button
          type="button"
          className="inspector-split-button__main"
          disabled={info?.location === 'missing'}
          title={fromGame
            ? `Open ${resref}.${ext} to change it (it comes from ${info?.location === 'game' ? 'the game' : "this module's archive"}, so it is copied into the project first)`
            : `Open ${resref}.${ext} to change it`}
          onClick={() => { void tab.editBlueprintOf(object).then(onChanged); }}
        >
          <i className="fa-solid fa-pen" aria-hidden="true" /> Edit Blueprint
        </button>
        <button
          type="button"
          className="inspector-split-button__menu"
          aria-label="More blueprint actions"
          title="Clone, save as new or replace the blueprint"
          onClick={(e) => {
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            showContextMenu(rect.left - 160, rect.bottom + 2, items);
          }}
        >
          <i className="fa-solid fa-caret-down" aria-hidden="true" />
        </button>
      </div>
      {ContextMenuComponent}
    </div>
  );
}

/**
 * The blueprint's values, read-only: they belong to the blueprint. A row
 * opens the blueprint to change it. A clone also lists what it changed from
 * the blueprint it was made from, each with a way back.
 */
export function BlueprintLockedSection(props: { object: ForgeGameObject; tab: TabModuleEditorState; ext: BlueprintExt; info?: BlueprintInfo; onChanged: () => void }){
  const { object, tab, ext, info, onChanged } = props;
  const [resetting, setResetting] = useState(false);
  const resref = String(object.templateResRef || '').trim().toLowerCase();
  const root = object.blueprint?.RootNode;
  const details = root ? blueprintDetailsOf(root, ext) : undefined;
  const reset = async (labels?: string[]) => {
    if(resetting) return;
    if(!labels && !(await askConfirm({
      title: `Reset ${resref}.${ext}?`,
      message: `Every changed field goes back to ${info?.source}'s values. Its name and tag stay its own.\n\nThis changes the blueprint file, and every object made from it.`,
      confirmLabel: 'Reset',
      danger: true,
    }))) return;
    setResetting(true);
    try{
      await tab.resetBlueprintFields(resref, ext, labels);
    }finally{
      setResetting(false);
      onChanged();
    }
  };
  const rows = details ? [...details.fields, ...details.scripts] : [];
  return (
    <CollapsibleSection title="Blueprint" note="read-only" defaultOpen>
      {rows.length ? (
        <ul className="inspector-locked-list">
          {rows.map((row) => (
            <li key={row.label}>
              <button
                type="button"
                className="inspector-locked-row"
                title={`${row.label} belongs to ${resref}.${ext}: open it to change`}
                onClick={() => { void tab.editBlueprintOf(object).then(onChanged); }}
              >
                <span className="inspector-locked-row__label">{row.label}</span>
                <span className="inspector-locked-row__value">{row.value || '—'}</span>
                <i className="fa-solid fa-lock inspector-locked-row__lock" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="git-instance-properties-editor__hint">
          {info?.location === 'missing' ? `There's no blueprint named ${resref}.${ext}.` : "Its blueprint hasn't loaded, or has no values to show."}
        </div>
      )}
      {info?.source ? (
        <div className="inspector-clone-source">
          Cloned from <b>{info.source}.{ext}</b>.
          {info.changes ? (
            info.changes.length ? (
              <details className="blueprint-source-line__changes">
                <summary>{info.changes.length} field{info.changes.length === 1 ? '' : 's'} changed from {info.source}</summary>
                <ul>
                  {info.changes.map((diff) => (
                    <li key={diff.label}>
                      <span className="blueprint-source-line__label">{diff.label}</span>
                      {' '}{diff.inherited || '(none)'} → {diff.override || '(none)'}
                      <button
                        type="button"
                        className="blueprint-source-line__reset"
                        disabled={resetting}
                        title={`Put ${diff.label} back to ${info.source}'s value (${diff.inherited || 'none'}) in ${resref}.${ext}`}
                        onClick={() => { void reset([diff.label]); }}
                      >Reset</button>
                    </li>
                  ))}
                </ul>
                {info.changes.some((diff) => diff.label !== 'Tag') ? (
                  <button
                    type="button"
                    className="forge-btn forge-btn--sm blueprint-source-line__reset-all"
                    disabled={resetting}
                    onClick={() => { void reset(); }}
                  >Reset all to {info.source}</button>
                ) : null}
              </details>
            ) : <> No changes from it yet.</>
          ) : null}
        </div>
      ) : null}
    </CollapsibleSection>
  );
}

/**
 * The fields the object sets for itself over its blueprint, each with a
 * way back to the blueprint's value. Only fields both have count: its
 * place and facing are its own, not overrides.
 */
export function OverridesSection(props: { object: ForgeGameObject; tab: TabModuleEditorState; fields: OverridableField[]; onChanged: () => void }){
  const { object, tab, fields, onChanged } = props;
  const root = object.blueprint?.RootNode;
  const overrides = instanceOverrides(object, root, fields);
  const revert = (list: InstanceOverride[]) => {
    if(!list.length) return;
    for(const override of list){
      object.setProperty(override.field.propertyName as keyof ForgeGameObject, revertValue(override) as never);
    }
    const what = list.length === 1 ? list[0].field.label : `${list.length} fields`;
    tab.updateFile({ label: `Use Blueprint's ${what} on ${tab.selectionHistoryName([object])}` });
    tab.processEventListener('onObjectsEdited', [[object]]);
    onChanged();
  };
  if(!root || !fields.length) return null;
  return (
    <CollapsibleSection
      // Opens on its own when the first override appears.
      key={overrides.length ? 'overridden' : 'clean'}
      title="Overrides"
      note="vs. blueprint"
      aside={overrides.length ? `${overrides.length} override${overrides.length === 1 ? '' : 's'}` : 'none'}
      defaultOpen={overrides.length > 0}
    >
      {overrides.length ? (
        <>
          <ul className="inspector-override-list">
            {overrides.map((override) => (
              <li key={override.field.gffLabel} className="inspector-override-row">
                <span className="inspector-override-row__label">{override.field.label}</span>
                <span className="inspector-override-row__value" title={`Blueprint: ${override.blueprintText || '(none)'}`}>
                  {override.instanceText || '(none)'}
                  <span className="inspector-override-row__was">blueprint: {override.blueprintText || '(none)'}</span>
                </span>
                <button
                  type="button"
                  className="inspector-override-row__revert"
                  title={`Use the blueprint's ${override.field.label} (${override.blueprintText || 'none'})`}
                  aria-label={`Use the blueprint's ${override.field.label}`}
                  onClick={() => revert([override])}
                >
                  <i className="fa-solid fa-rotate-left" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {overrides.length > 1 ? (
            <button type="button" className="forge-btn forge-btn--sm" onClick={() => revert(overrides)}>Use Blueprint for All</button>
          ) : null}
        </>
      ) : (
        <div className="git-instance-properties-editor__hint">
          It uses its blueprint's value for every field it could set for itself.
        </div>
      )}
    </CollapsibleSection>
  );
}

/** Who else is made from the blueprint, and what an edit to it reaches. */
export function BlueprintUsageSection(props: { object: ForgeGameObject; tab: TabModuleEditorState; ext: BlueprintExt; info?: BlueprintInfo }){
  const { object, tab, ext, info } = props;
  const resref = String(object.templateResRef || '').trim().toLowerCase();
  const users = tab.objectsUsingBlueprint(resref, ext);
  const others = users.filter((user) => user !== object).length;
  const fromGame = info?.location === 'game' || info?.location === 'module';
  return (
    <CollapsibleSection title="Blueprint Use" aside={`${users.length || 1} placed`} defaultOpen>
      {others ? (
        <div className="inspector-propagation" role="note">
          <i className="fa-solid fa-circle-info" aria-hidden="true" />
          <span>Edits to {resref}.{ext} change all {users.length} objects made from it in this area.</span>
        </div>
      ) : (
        <div className="git-instance-properties-editor__hint">Only this object uses {resref}.{ext} here.</div>
      )}
      {fromGame ? (
        <div className="git-instance-properties-editor__hint">
          It comes from {info?.location === 'game' ? 'the game' : "this module's archive"}: Edit Blueprint copies it into the project first.
        </div>
      ) : null}
      <div className="inspector-usage-actions">
        {others ? (
          <button
            type="button"
            className="forge-btn forge-btn--sm"
            title={`Select every object made from ${resref}.${ext}`}
            onClick={() => tab.selectBlueprintUsers(resref, ext)}
          ><i className="fa-solid fa-object-group" aria-hidden="true" /> Select All Using It</button>
        ) : null}
        <button
          type="button"
          className="forge-btn forge-btn--sm"
          title={others ? `Pick another blueprint for all ${users.length} objects made from ${resref}.${ext}` : 'Pick another blueprint for this object'}
          onClick={() => tab.pickReplacementBlueprint(users.length ? users : [object])}
        ><i className="fa-solid fa-right-left" aria-hidden="true" /> {others ? `Replace on All ${users.length}…` : 'Replace…'}</button>
      </div>
    </CollapsibleSection>
  );
}
