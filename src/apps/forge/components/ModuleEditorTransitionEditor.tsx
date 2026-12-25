import React, { useEffect, useId, useState } from "react";
import { PropertyRow } from "@apps/forge/components/PropertyRow";
import type { TabModuleEditorState } from "@apps/forge/states/tabs";
import type { ForgeDoor } from "@apps/forge/module-editor/ForgeDoor";
import type { ForgeTrigger } from "@apps/forge/module-editor/ForgeTrigger";
import { CExoLocStringEditor } from "@apps/forge/components/cexolocstring-editor/CExoLocStringEditor";
import { modulePackFilename } from "@apps/forge/helpers/exportProjectModule";
import {
  listGameModules,
  readGameModuleTargets,
  TRANSITION_NONE,
  TRANSITION_TO_DOOR,
  TRANSITION_TO_WAYPOINT,
  type TransitionTarget,
} from "@apps/forge/module-editor/moduleTransitions";
import * as KotOR from "@apps/forge/KotOR";

type TransitionObject = ForgeDoor | ForgeTrigger;

/** The name the game knows this project's module by (its .mod file name). */
export function projectModuleName(tab: TabModuleEditorState): string {
  return modulePackFilename(tab.module?.tag).replace(/\.mod$/, '').toLowerCase();
}

/** The doors and waypoints in this project's own area, as transition targets. */
function liveTargets(tab: TabModuleEditorState): TransitionTarget[] {
  const area = tab.module?.area;
  if(!area) return [];
  return [
    ...area.doors.filter((d) => d.tag).map((d) => ({ tag: d.tag, kind: 'door' as const })),
    ...area.waypoints.filter((w) => w.tag).map((w) => ({ tag: w.tag, kind: 'waypoint' as const })),
  ];
}

/**
 * Where a door or trigger sends the party: the module, the door or waypoint
 * arrived at there, and the name shown for it. The target is checked against
 * the module's own doors and waypoints.
 */
export const TransitionEditor = function(props: { object: TransitionObject; tab: TabModuleEditorState }){
  const { object, tab } = props;
  const [, setTick] = useState(0);
  const [targets, setTargets] = useState<TransitionTarget[] | null | undefined>(undefined);
  const listId = useId();
  const modules = React.useMemo(() => listGameModules(), []);
  const own = projectModuleName(tab);
  const module = String(object.linkedToModule || '').trim().toLowerCase();
  const sameModule = !module || module === own;
  const flags = object.linkedToFlags;
  const kind = flags === TRANSITION_TO_DOOR ? 'door' : flags === TRANSITION_TO_WAYPOINT ? 'waypoint' : undefined;

  useEffect(() => {
    let live = true;
    if(sameModule){
      setTargets(liveTargets(tab));
      return;
    }
    setTargets(undefined);
    void readGameModuleTargets(module).then((found) => { if(live) setTargets(found); });
    return () => { live = false; };
  }, [module, sameModule, tab]);

  const commit = (label: string) => {
    tab.updateFile({ coalesceKey: `transition-${label}`, label: `Change Transition ${label}` });
    setTick((n) => n + 1);
  };

  const options = (targets ?? [])
    .filter((t) => !kind || t.kind === kind)
    .filter((t, i, all) => all.findIndex((o) => o.kind === t.kind && o.tag.toLowerCase() === t.tag.toLowerCase()) === i);
  const tag = String(object.linkedTo || '').trim();
  const match = targets?.find((t) => t.tag.toLowerCase() === tag.toLowerCase());
  let status = '';
  let warn = false;
  if(flags !== TRANSITION_NONE){
    if(!sameModule && !modules.includes(module)){
      status = `No module named ${module} in the game's Modules folder.`;
      warn = true;
    }else if(!tag){
      status = `Pick the ${kind ?? 'door or waypoint'} to arrive at.`;
      warn = true;
    }else if(targets === undefined){
      status = `Reading ${module}…`;
    }else if(targets === null){
      status = `Couldn't read ${module}'s doors and waypoints.`;
    }else if(!match){
      status = `${sameModule ? 'This module' : module} has no ${kind ?? 'door or waypoint'} tagged ${tag}.`;
      warn = true;
    }else if(kind && match.kind !== kind){
      status = `${tag} is a ${match.kind}; Leads To says ${kind}.`;
      warn = true;
    }else{
      status = `Arrives at ${match.kind} ${match.tag} in ${sameModule ? 'this module' : module}.`;
    }
  }

  const selectTarget = () => {
    const area = tab.module?.area;
    if(!area) return;
    const list = match?.kind === 'door' ? area.doors : area.waypoints;
    const found = (list as Array<{ tag: string }>).find((o) => o.tag.toLowerCase() === tag.toLowerCase());
    if(found){
      tab.selectGameObject(found as any);
      tab.focusSelection();
    }
  };

  return (
    <div className="transition-editor">
      <PropertyRow>
        <label className="property-editor-label">Leads To:</label>
        <select
          className="property-editor-input"
          value={flags}
          onChange={(e) => { object.linkedToFlags = Number(e.target.value); commit('flags'); }}
        >
          <option value={TRANSITION_NONE}>Nowhere (not a transition)</option>
          <option value={TRANSITION_TO_DOOR}>A door</option>
          <option value={TRANSITION_TO_WAYPOINT}>A waypoint</option>
        </select>
      </PropertyRow>
      {flags !== TRANSITION_NONE ? (
        <>
          <PropertyRow>
            <label className="property-editor-label">Module:</label>
            <input
              className="property-editor-input"
              list={`${listId}-modules`}
              value={object.linkedToModule}
              placeholder={`${own} (this module)`}
              onChange={(e) => { object.linkedToModule = e.target.value.slice(0, 16); commit('module'); }}
            />
            <datalist id={`${listId}-modules`}>
              {[own, ...modules.filter((m) => m !== own)].map((m) => <option key={m} value={m}>{m === own ? 'this module' : undefined}</option>)}
            </datalist>
          </PropertyRow>
          <PropertyRow>
            <label className="property-editor-label">{kind === 'door' ? 'Door Tag:' : 'Waypoint Tag:'}</label>
            <input
              className="property-editor-input"
              list={`${listId}-targets`}
              value={object.linkedTo}
              onChange={(e) => { object.linkedTo = e.target.value; commit('target'); }}
            />
            <datalist id={`${listId}-targets`}>
              {options.map((t) => <option key={`${t.kind}:${t.tag}`} value={t.tag}>{t.kind}</option>)}
            </datalist>
          </PropertyRow>
          <PropertyRow>
            <label className="property-editor-label property-editor-label--ellipsis">Destination Name:</label>
            <CExoLocStringEditor
              value={object.transitionDestin instanceof KotOR.CExoLocString ? object.transitionDestin : new KotOR.CExoLocString(-1)}
              onChange={(value) => { object.transitionDestin = value; commit('destination'); }}
            />
          </PropertyRow>
          {status ? (
            <div className={`git-instance-properties-editor__hint${warn ? ' git-instance-properties-editor__hint--warn' : ''}`}>{status}</div>
          ) : null}
        </>
      ) : null}
      <div className="git-instance-properties-editor__object-actions">
        {flags !== TRANSITION_NONE && sameModule && match ? (
          <button className="git-instance-properties-editor__action-btn" onClick={selectTarget}>Select Target</button>
        ) : null}
        <button
          className="git-instance-properties-editor__action-btn"
          title="Place a waypoint beside this, on the side toward the module entry, for transitions coming back here to arrive at"
          onClick={() => { tab.addArrivalWaypoint(object); setTick((n) => n + 1); }}
        >Add Arrival Waypoint</button>
      </div>
    </div>
  );
};
