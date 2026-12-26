import { rovingIndex } from "@apps/forge/helpers/rovingKeys";
import { PropertyRow } from "@apps/forge/components/PropertyRow";
import { notifyError } from "@apps/forge/messages/ForgeMessages";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TabModuleEditorState } from "@apps/forge/states/tabs";
import { SceneGraphTreeView } from "@apps/forge/components/SceneGraphTreeView";
import { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";
import { Euler, Quaternion, Vector3 } from "@math";
import { BlueprintType } from "@apps/forge/states/modal/ModalBlueprintBrowserState";
import { openBlueprintBrowser, openResRefBrowser } from "@apps/forge/helpers/openGameResRefPicker";
import { overridableFields, type OverridableField } from "@apps/forge/module-editor/blueprints/instanceOverrides";
import {
  BlueprintActionBar,
  BlueprintLockedSection,
  BlueprintUsageSection,
  CollapsibleSection,
  InspectorHeaderCard,
  OverridesSection,
  useBlueprintInfo,
} from "@apps/forge/components/ModuleEditorInspectorParts";
import { CExoLocStringEditor } from "@apps/forge/components/cexolocstring-editor/CExoLocStringEditor";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { fitNumber } from "@apps/forge/helpers/gffForm";
import { ForgeColorField, ForgeNumberField, ForgeScrubLabel, ForgeTwoDAIndexField, ForgeVector3Field } from "@apps/forge/components/ui";
import { ForgeCreature } from "@apps/forge/module-editor/ForgeCreature";
import { ForgeCamera } from "@apps/forge/module-editor/ForgeCamera";
import { ForgeDoor } from "@apps/forge/module-editor/ForgeDoor";
import { ForgeEncounter } from "@apps/forge/module-editor/ForgeEncounter";
import { ForgeItem } from "@apps/forge/module-editor/ForgeItem";
import { ForgePlaceable } from "@apps/forge/module-editor/ForgePlaceable";
import { ForgeSound } from "@apps/forge/module-editor/ForgeSound";
import { ForgeStore } from "@apps/forge/module-editor/ForgeStore";
import { ForgeTrigger } from "@apps/forge/module-editor/ForgeTrigger";
import { ForgeWaypoint } from "@apps/forge/module-editor/ForgeWaypoint";
import { ForgeRoom } from "@apps/forge/module-editor/ForgeRoom";
import { ForgeMiniGame } from "@apps/forge/module-editor/ForgeMiniGame";
import { MiniGameNestedEditors } from "@apps/forge/components/ModuleEditorMiniGameEditors";
import { dwordToRgb01, rgb01ToDword } from "@apps/forge/helpers/forgeColor";
import { facingFromYaw } from "@apps/forge/helpers/gitFacing";
import { nearlyEqual, offsetAll, sharedDefinitions, sharedValue } from "@apps/forge/module-editor/multiEdit";
import { changeLabel, humanizeKey } from "@apps/forge/helpers/historyLabels";
import * as KotOR from "@apps/forge/KotOR";
import { GroupType } from "@apps/forge/UI3DRenderer";
import { decodeTga, worldToMapPixel } from "@apps/forge/module-editor/ForgeAreaMapGenerator";
import { ObjectConversationRow, ObjectScriptsList, ScriptSlotField } from "@apps/forge/components/ModuleEditorScriptField";
import type { AreaLookMode } from "@apps/forge/module-editor/areaLook";
import { TransitionEditor } from "@apps/forge/components/ModuleEditorTransitionEditor";
import { forgeModuleSettings, SIDEBAR_SCENE_MIN_HEIGHT } from "@apps/forge/settings/forgeEditorsSettings";
import "@/apps/forge/components/ModuleEditorSidebarComponent.scss";

/**
 * The textures a room draws with, each with a button to draw it with another
 * instead (the room's own copy of the model changes, not the game's).
 */
function RoomTextures(props: { room: ForgeRoom; tab: TabModuleEditorState }) {
  const { room, tab } = props;
  const [names, setNames] = useState<{ textures: string[]; lightmaps: string[] } | undefined>(undefined);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    setNames(undefined);
    void room.textureNames().then((next) => { if(live) setNames(next); }, () => { if(live) setNames({ textures: [], lightmaps: [] }); });
    return () => { live = false; };
  }, [room, room.roomName, revision]);
  if(!names) return <div className="git-instance-properties-editor__hint">Reading the model…</div>;
  const row = (name: string) => (
    <li key={name} className="git-instance-properties-editor__list-item room-textures__row">
      <span className="room-textures__name" title={name}>{name}</span>
      <button
        className="git-instance-properties-editor__action-btn"
        title={`Draw ${room.roomName} with another texture in place of ${name}`}
        onClick={() => openResRefBrowser('texture', (to) => {
          void tab.retextureRoom(room, name, to).then((changed) => { if(changed) setRevision((n) => n + 1); });
        }, name)}
      >Change…</button>
    </li>
  );
  return (
    <ul className="git-instance-properties-editor__list room-textures">
      {names.textures.length ? names.textures.map(row) : <li className="git-instance-properties-editor__hint">No textures.</li>}
      {names.lightmaps.length ? <li className="git-instance-properties-editor__hint">Lightmaps</li> : null}
      {names.lightmaps.map(row)}
    </ul>
  );
}

const SCENE_TYPE_CHIPS: Array<{ key: GroupType; label: string; icon: string }> = [
  { key: GroupType.ROOMS, label: 'Rooms', icon: 'fa-solid fa-dungeon' },
  { key: GroupType.CREATURE, label: 'Creatures', icon: 'fa-solid fa-person' },
  { key: GroupType.DOOR, label: 'Doors', icon: 'fa-solid fa-door-open' },
  { key: GroupType.PLACEABLE, label: 'Placeables', icon: 'fa-solid fa-toolbox' },
  { key: GroupType.ITEM, label: 'Items', icon: 'fa-solid fa-wand-sparkles' },
  { key: GroupType.TRIGGER, label: 'Triggers', icon: 'fa-solid fa-triangle-exclamation' },
  { key: GroupType.WAYPOINT, label: 'Waypoints', icon: 'fa-solid fa-location-pin' },
  { key: GroupType.SOUND, label: 'Sounds', icon: 'fa-solid fa-music' },
  { key: GroupType.STORE, label: 'Stores', icon: 'fa-solid fa-store' },
  { key: GroupType.ENCOUNTER, label: 'Encounters', icon: 'fa-solid fa-paw' },
  { key: GroupType.CAMERA, label: 'Cameras', icon: 'fa-solid fa-video' },
];

/**
 * The scene's objects as a tree, with a filter by name and by kind. The
 * workbench's Hierarchy tab shows it; without the workbench (or with its
 * side panel closed) it sits above the inspector.
 */
export const SceneHierarchy = function(props: { tab: TabModuleEditorState; header?: boolean }){
  const { tab } = props;
  const [sceneFilter, setSceneFilter] = useState('');
  const [sceneTypeFilter, setSceneTypeFilter] = useState<GroupType | ''>('');
  return (
    <div className="nodes-container">
      {props.header ? (
        <div className="toolbar-header">
          <b>Scene</b>
        </div>
      ) : null}
      <div className="module-editor-scene-filter">
        <input
          type="search"
          value={sceneFilter}
          placeholder="Filter scene..."
          onChange={(event) => setSceneFilter(event.target.value)}
        />
      </div>
      <div className="module-editor-scene-type-chips">
        <button
          type="button"
          className={`module-editor-scene-type-chip${!sceneTypeFilter ? ' is-active' : ''}`}
          onClick={() => setSceneTypeFilter('')}
        >All</button>
        {SCENE_TYPE_CHIPS.map((chip) => (
          <button
            key={chip.key}
            type="button"
            title={chip.label}
            className={`module-editor-scene-type-chip${sceneTypeFilter === chip.key ? ' is-active' : ''}`}
            onClick={() => setSceneTypeFilter(sceneTypeFilter === chip.key ? '' : chip.key)}
          >
            <i className={chip.icon} />
          </button>
        ))}
      </div>
      {tab.ui3DRenderer?.sceneGraphManager ? (
        <SceneGraphTreeView
          manager={tab.ui3DRenderer.sceneGraphManager}
          listStyle={{ height: "100%", overflow: "auto" }}
          filter={sceneFilter}
          typeFilter={sceneTypeFilter}
          tab={tab}
        />
      ) : (
        <div className="git-instance-properties-editor__hint">The scene will appear once it is ready.</div>
      )}
    </div>
  );
};

/** Whether the workbench's side panel (with its Hierarchy tab) is showing. */
function useWorkbenchHierarchyShown(tab: TabModuleEditorState): boolean {
  const shown = () => !!forgeModuleSettings.get().workbenchEnabled && !!tab.getWorkspace?.()?.layout?.westOpen;
  const [value, setValue] = useState(shown);
  useEffect(() => {
    const onWorkspace = () => setValue(shown());
    tab.addEventListener('onWorkspaceChanged', onWorkspace);
    setValue(shown());
    return () => tab.removeEventListener('onWorkspaceChanged', onWorkspace);
  }, [tab]);
  return value;
}

/** The inspector below the scene tree always keeps at least this much room. */
const SIDEBAR_INSPECTOR_MIN_HEIGHT = 160;

const SIDEBAR_TABS: Array<{ id: string; label: string }> = [
  { id: 'object-properties', label: 'Object' },
  { id: 'area-properties', label: 'Area' },
  { id: 'audio-properties', label: 'Audio' },
  { id: 'module-properties', label: 'Module' },
];

/**
 * The bar between the scene tree and the inspector: drag it to share the
 * column between them. The height is kept for the next session.
 */
function SceneSplitter(props: { sidebar: React.RefObject<HTMLDivElement>; height: number; onHeight: (height: number) => void }){
  const clamp = (height: number) => {
    const total = props.sidebar.current?.getBoundingClientRect().height || 0;
    const max = Math.max(SIDEBAR_SCENE_MIN_HEIGHT, total - SIDEBAR_INSPECTOR_MIN_HEIGHT);
    return Math.round(Math.min(max, Math.max(SIDEBAR_SCENE_MIN_HEIGHT, height)));
  };
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if(event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const startY = event.clientY;
    const startHeight = props.height;
    let next = startHeight;
    const onMove = (e: PointerEvent) => { next = clamp(startHeight + e.clientY - startY); props.onHeight(next); };
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      forgeModuleSettings.set({ sidebarSceneHeight: next });
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 80 : 20;
    let next: number | undefined;
    if(event.key === 'ArrowUp') next = props.height - step;
    else if(event.key === 'ArrowDown') next = props.height + step;
    if(next === undefined) return;
    event.preventDefault();
    next = clamp(next);
    props.onHeight(next);
    forgeModuleSettings.set({ sidebarSceneHeight: next });
  };
  return (
    <div
      className="module-editor-sidebar__splitter"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize scene tree"
      aria-valuenow={props.height}
      tabIndex={0}
      title="Drag to resize the scene tree"
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
    />
  );
}

export const ModuleEditorSidebarComponent = function(props: any){
  const tab: TabModuleEditorState = props.tab as TabModuleEditorState;

  const [selectedTab, setSelectedTab] = useState<string>('object-properties');
  const [selectedGameObject, setSelectedGameObject] = useState<ForgeGameObject | undefined>(undefined);
  const [selectedCount, setSelectedCount] = useState(0);
  // The workbench's Hierarchy tab shows the tree: the inspector takes the whole column then.
  const hierarchyElsewhere = useWorkbenchHierarchyShown(tab);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const [sceneHeight, setSceneHeight] = useState(() => forgeModuleSettings.get().sidebarSceneHeight);
  // Each inspector tab keeps its own scroll position.
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollByTab = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    if(containerRef.current) containerRef.current.scrollTop = scrollByTab.current.get(selectedTab) || 0;
  }, [selectedTab]);

  useEffect(() => {
    const onSelectionChanged = (gameObject: ForgeGameObject | undefined) => {
      setSelectedGameObject(gameObject);
      setSelectedCount(tab.selectedGameObjects?.length || (gameObject ? 1 : 0));
      if(gameObject instanceof ForgeGameObject){
        setSelectedTab('object-properties');
      }
    };

    tab.addEventListener('onSelectionChanged', onSelectionChanged);
    
    // Set initial selection
    setSelectedGameObject(tab.selectedGameObject);
    setSelectedCount(tab.selectedGameObjects?.length || (tab.selectedGameObject ? 1 : 0));

    return () => {
      tab.removeEventListener('onSelectionChanged', onSelectionChanged);
    };
  }, [tab]);

  return (
    <div className="module-editor-sidebar" ref={sidebarRef}>
      {hierarchyElsewhere ? (
        <div className="toolbar-header module-editor-sidebar__title"><b>Inspector</b></div>
      ) : (
        <>
          <div className="module-editor-sidebar__scene" style={{ flexBasis: sceneHeight }}>
            <SceneHierarchy tab={tab} header />
          </div>
          <SceneSplitter sidebar={sidebarRef} height={sceneHeight} onHeight={setSceneHeight} />
        </>
      )}
      <div className="tab-host">
        <div className="tabs">
          <ul
            className="tabs-menu tabs-flex-wrap"
            role="tablist"
            aria-label="Module panels"
            onKeyDown={(e) => {
              const next = rovingIndex(e.key, SIDEBAR_TABS.findIndex((entry) => entry.id === selectedTab), SIDEBAR_TABS.length);
              if (next === undefined) return;
              e.preventDefault();
              setSelectedTab(SIDEBAR_TABS[next].id);
              (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
            }}
          >
            {SIDEBAR_TABS.map((entry) => (
              <li
                key={entry.id}
                role="tab"
                tabIndex={selectedTab === entry.id ? 0 : -1}
                aria-selected={selectedTab === entry.id}
                className={`forge-tab ${selectedTab === entry.id ? 'active' : ''}`}
                onClick={() => setSelectedTab(entry.id)}
                onKeyDown={(e) => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); setSelectedTab(entry.id); } }}
              ><a>{entry.label}</a></li>
            ))}
          </ul>
        </div>
        <div
          className="tab-container"
          ref={containerRef}
          onScroll={(e) => scrollByTab.current.set(selectedTab, e.currentTarget.scrollTop)}
        >
          {selectedTab === 'object-properties' && (
            <>
              {selectedCount > 1 ? (
                <div className="module-editor-multi-select" role="status">
                  Editing {selectedCount} objects. Changes apply to all of them; fields that differ show —.
                </div>
              ) : null}
              <GITInstancePropertiesEditor gameObject={selectedGameObject} tab={tab} />
            </>
          )}
          {selectedTab === 'area-properties' && (
            <AreaPropertiesEditor tab={tab} />
          )}
          {selectedTab === 'audio-properties' && (
            <AudioPropertiesEditor tab={tab} />
          )}
          {selectedTab === 'module-properties' && (
            <ModulePropertiesEditor tab={tab} />
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Property definition for GIT instance properties
 */
interface GITPropertyDef {
  /** Property name on the ForgeGameObject class */
  propertyName: string;
  /** Display label */
  label: string;
  /** Property type */
  type: 'number' | 'string' | 'boolean' | 'CExoLocString' | 'position' | 'rotation' | 'quaternion' | 'vector3' | 'array' | 'cameraFacing' | 'transition';
  /** GFF field label (for reference) */
  gitFieldLabel?: string;
  /** Optional nested property path (e.g., 'position.x') */
  nestedPath?: string;
  /** Edit yaw/bearing as degrees; store radians on the object */
  asDegrees?: boolean;
  /** Show read-only XOrientation/YOrientation derived from yaw (GIT facing vector) */
  showFacingVector?: boolean;
  /** Hide this property unless the predicate returns true */
  visibleWhen?: (gameObject: ForgeGameObject) => boolean;
  /** Collapsible section grouping */
  section?: 'Identity' | 'Transform' | 'Transition' | 'Scripts' | 'Combat' | 'Advanced';
}

/**
 * Get the blueprint type for a game object based on its class type
 */
function getBlueprintTypeForGameObject(gameObject: ForgeGameObject): BlueprintType | null {
  if(gameObject instanceof ForgeCreature) return 'utc';
  if(gameObject instanceof ForgeDoor) return 'utd';
  if(gameObject instanceof ForgeEncounter) return 'ute';
  if(gameObject instanceof ForgeItem) return 'uti';
  if(gameObject instanceof ForgePlaceable) return 'utp';
  if(gameObject instanceof ForgeStore) return 'utm';
  if(gameObject instanceof ForgeSound) return 'uts';
  if(gameObject instanceof ForgeTrigger) return 'utt';
  if(gameObject instanceof ForgeWaypoint) return 'utw';
  return null;
}

/**
 * Get property definitions for a ForgeGameObject based on its class type
 */
function getGITPropertyDefinitions(gameObject: ForgeGameObject): GITPropertyDef[] {
  const className = gameObject.constructor.name;
  let props: GITPropertyDef[] = [];

  // Common properties for all game objects
  props.push(
    { propertyName: 'templateResRef', label: 'Template ResRef', type: 'string', gitFieldLabel: 'TemplateResRef', section: 'Identity' },
    { propertyName: 'position', label: 'Position', type: 'position', section: 'Transform' },
    {
      propertyName: 'rotation',
      label: 'Facing (yaw °)',
      type: 'rotation',
      nestedPath: 'rotation.z',
      asDegrees: true,
      showFacingVector: true,
      section: 'Transform',
    }
  );

  // Class-specific properties
  switch(className){
    case 'ForgeRoom':
      props = [];
      props.push(
        { propertyName: 'roomName', label: 'Model', type: 'string', gitFieldLabel: 'ResRef', section: 'Identity' },
        { propertyName: 'ambientScale', label: 'Ambient Scale', type: 'number', gitFieldLabel: 'AmbientScale', section: 'Advanced' },
        { propertyName: 'envAudio', label: 'Env Audio', type: 'number', gitFieldLabel: 'EnvAudio', section: 'Advanced' },
        { propertyName: 'position', label: 'Position', type: 'vector3', gitFieldLabel: 'Position', section: 'Transform' }
      );
      break;
    case 'ForgeCreature':
      // XOrientation/YOrientation derived from facing yaw (no ZO on creature GIT)
      break;

    case 'ForgeDoor':
      // Door GIT uses Bearing (radians), not XO/YO facing vector
      props = props.map((p) =>
        p.propertyName === 'rotation'
          ? { ...p, label: 'Bearing (°)', showFacingVector: false }
          : p
      );
      props.push(
        { propertyName: 'tag', label: 'Tag', type: 'string', gitFieldLabel: 'Tag', section: 'Identity' },
        { propertyName: 'transition', label: 'Transition', type: 'transition', gitFieldLabel: 'LinkedTo', section: 'Transition' }
      );
      break;

    case 'ForgeItem':
      // Items: position + facing vector
      break;

    case 'ForgePlaceable':
      props = props.map((p) =>
        p.propertyName === 'rotation'
          ? { ...p, label: 'Bearing (°)', showFacingVector: false }
          : p
      );
      break;

    case 'ForgeTrigger':
      props.push(
        {
          propertyName: 'zOrientation',
          label: 'Orientation Z',
          type: 'number',
          gitFieldLabel: 'ZOrientation',
          section: 'Transform',
        },
        { propertyName: 'vertices', label: 'Vertices', type: 'array', gitFieldLabel: 'Geometry', section: 'Advanced' },
        { propertyName: 'tag', label: 'Tag', type: 'string', gitFieldLabel: 'Tag', section: 'Identity' },
        { propertyName: 'transition', label: 'Transition', type: 'transition', gitFieldLabel: 'LinkedTo', section: 'Transition' }
      );
      break;

    case 'ForgeWaypoint':
      props.push(
        { propertyName: 'appearance', label: 'Appearance', type: 'number', gitFieldLabel: 'Appearance', section: 'Identity' },
        { propertyName: 'localizedName', label: 'Localized Name', type: 'CExoLocString', gitFieldLabel: 'LocalizedName', section: 'Identity' },
        { propertyName: 'description', label: 'Description', type: 'CExoLocString', gitFieldLabel: 'Description', section: 'Identity' },
        { propertyName: 'hasMapNote', label: 'Has Map Note', type: 'boolean', gitFieldLabel: 'HasMapNote', section: 'Advanced' },
        { propertyName: 'linkedTo', label: 'Linked To', type: 'string', gitFieldLabel: 'LinkedTo', section: 'Advanced' },
        {
          propertyName: 'mapNote',
          label: 'Map Note',
          type: 'CExoLocString',
          gitFieldLabel: 'MapNote',
          section: 'Advanced',
          visibleWhen: (go) => !!(go as ForgeWaypoint).hasMapNote,
        },
        {
          propertyName: 'mapNoteEnabled',
          label: 'Map Note Enabled',
          type: 'boolean',
          gitFieldLabel: 'MapNoteEnabled',
          section: 'Advanced',
          visibleWhen: (go) => !!(go as ForgeWaypoint).hasMapNote,
        },
        { propertyName: 'tag', label: 'Tag', type: 'string', gitFieldLabel: 'Tag', section: 'Identity' }
      );
      break;

    case 'ForgeStore':
      props = [
        { propertyName: 'templateResRef', label: 'Template ResRef', type: 'string', gitFieldLabel: 'ResRef', section: 'Identity' },
        { propertyName: 'position', label: 'Position', type: 'position', section: 'Transform' },
        {
          propertyName: 'rotation',
          label: 'Facing (yaw °)',
          type: 'rotation',
          nestedPath: 'rotation.z',
          asDegrees: true,
          showFacingVector: true,
          section: 'Transform',
        }
      ];
      break;

    case 'ForgeSound':
      props = [
        { propertyName: 'templateResRef', label: 'Template ResRef', type: 'string', gitFieldLabel: 'TemplateResRef', section: 'Identity' },
        { propertyName: 'position', label: 'Position', type: 'position', section: 'Transform' },
        { propertyName: 'generatedType', label: 'Generated Type', type: 'number', gitFieldLabel: 'GeneratedType', section: 'Advanced' }
      ];
      break;

    case 'ForgeCamera':
      props = [
        { propertyName: 'cameraID', label: 'Camera ID', type: 'number', gitFieldLabel: 'CameraID', section: 'Identity' },
        { propertyName: 'position', label: 'Position', type: 'vector3', gitFieldLabel: 'Position', section: 'Transform' },
        { propertyName: 'facingYaw', label: 'Facing (yaw °)', type: 'cameraFacing', gitFieldLabel: 'Orientation', section: 'Transform' },
        { propertyName: 'pitch', label: 'Pitch', type: 'number', gitFieldLabel: 'Pitch', section: 'Transform' },
        { propertyName: 'height', label: 'Height', type: 'number', gitFieldLabel: 'Height', section: 'Transform' },
        { propertyName: 'orientation', label: 'Orientation', type: 'quaternion', gitFieldLabel: 'Orientation', section: 'Advanced' },
        { propertyName: 'fov', label: 'Field of View', type: 'number', gitFieldLabel: 'FieldOfView', section: 'Advanced' },
        { propertyName: 'micRange', label: 'Mic Range', type: 'number', gitFieldLabel: 'MicRange', section: 'Advanced' },
      ];
      break;

    case 'ForgeEncounter':
      // encounter GIT has no orientation — position only from common props
      props = [
        { propertyName: 'templateResRef', label: 'Template ResRef', type: 'string', gitFieldLabel: 'TemplateResRef', section: 'Identity' },
        { propertyName: 'position', label: 'Position', type: 'position', section: 'Transform' },
        { propertyName: 'vertices', label: 'Vertices', type: 'array', gitFieldLabel: 'Geometry', section: 'Advanced' },
        { propertyName: 'spawnPointList', label: 'Spawn Points', type: 'array', gitFieldLabel: 'SpawnPointList', section: 'Advanced' }
      ];
      break;
  }

  return props;
}

/**
 * Component for editing GIT instance properties of a selected game object
 * This edits the class properties directly, not GFF fields
 */
const GITInstancePropertiesEditor = function(props: { gameObject: ForgeGameObject | undefined; tab: TabModuleEditorState }){
  const { gameObject, tab } = props;
  const [selectedObject, setSelectedObject] = useState<ForgeGameObject | undefined>(gameObject);
  const [selection, setSelection] = useState<ForgeGameObject[]>(tab.selectedGameObjects || []);
  const [tick, setTick] = useState(0);
  const [blueprintRevision, setBlueprintRevision] = useState(0);
  const blueprintExt = selectedObject ? tab.blueprintExtOf(selectedObject) : undefined;
  const blueprintResRef = String(selectedObject?.templateResRef || '').trim().toLowerCase();
  const blueprintInfo = useBlueprintInfo(blueprintExt, blueprintResRef, blueprintRevision);

  // A blueprint saved or reset elsewhere is read again here.
  useEffect(() => {
    const onPropagated = () => setBlueprintRevision((n) => n + 1);
    tab.addEventListener('onBlueprintPropagated', onPropagated);
    return () => tab.removeEventListener('onBlueprintPropagated', onPropagated);
  }, [tab]);

  useEffect(() => {
    const onSelection = (primary: ForgeGameObject | undefined, list?: ForgeGameObject[]) => {
      setSelectedObject(primary);
      setSelection(list && list.length ? list : (primary ? [primary] : []));
    };
    tab.addEventListener('onSelectionChanged', onSelection);
    setSelectedObject(gameObject);
    setSelection(tab.selectedGameObjects?.length ? tab.selectedGameObjects : (gameObject ? [gameObject] : []));
    return () => tab.removeEventListener('onSelectionChanged', onSelection);
  }, [tab, gameObject]);

  // Edits made in the viewport (gizmo drags, rotate and floor keys, undo)
  // change the values shown here: redraw once per frame while they come in.
  useEffect(() => {
    let frame = 0;
    const onEdited = () => {
      if(frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setTick((n) => n + 1);
      });
    };
    const events = ['onObjectsEdited', 'onUndoApplied', 'onRedoApplied'] as const;
    for(const name of events) tab.addEventListener(name, onEdited);
    return () => {
      if(frame) cancelAnimationFrame(frame);
      for(const name of events) tab.removeEventListener(name, onEdited);
    };
  }, [tab]);

  if(selection.length > 1){
    const typeCounts = new Map<string, number>();
    for(let i = 0; i < selection.length; i++){
      const name = selection[i].constructor.name.replace('Forge', '');
      typeCounts.set(name, (typeCounts.get(name) || 0) + 1);
    }
    return (
      <div className="git-instance-properties-editor">
        <div className="git-instance-properties-editor__header">
          {selection.length} objects selected
        </div>
        <ul className="git-instance-properties-editor__multi-list">
          {Array.from(typeCounts.entries()).map(([type, count]) => (
            <li key={type}>{count}× {type}</li>
          ))}
        </ul>
        <div className="git-instance-properties-editor__object-actions">
          <button className="git-instance-properties-editor__action-btn" onClick={() => {
            tab.focusSelection();
          }}>Focus</button>
          <button className="git-instance-properties-editor__action-btn" disabled={!tab.canDuplicateSelection()} title="Duplicate (Ctrl+D)" onClick={() => tab.duplicateSelectedGameObjects()}>Duplicate</button>
          <button className="git-instance-properties-editor__action-btn" onClick={() => void tab.deleteSelectedGameObject()}>Delete</button>
        </div>
        <MultiObjectSections objects={selection} tab={tab} onEdited={() => setTick((n) => n + 1)} />
        <span style={{ display: 'none' }}>{tick}</span>
      </div>
    );
  }

  if(!selectedObject){
    return (
      <div className="git-instance-properties-editor__empty-state">
        No object selected. Select a game object to edit its GIT instance properties.
      </div>
    );
  }

  const propertyDefs = getGITPropertyDefinitions(selectedObject).filter(
    (prop) => !prop.visibleWhen || prop.visibleWhen(selectedObject)
  );
  const sectionOrder: Array<NonNullable<GITPropertyDef['section']>> = ['Identity', 'Transform', 'Transition', 'Scripts', 'Combat', 'Advanced'];
  const bySection = new Map<string, GITPropertyDef[]>();
  for(let i = 0; i < propertyDefs.length; i++){
    const section = propertyDefs[i].section || 'Advanced';
    const list = bySection.get(section) || [];
    list.push(propertyDefs[i]);
    bySection.set(section, list);
  }

  const missingTemplate = selectedObject.templateResType !== KotOR.ResourceTypes.NA
    && !String(selectedObject.templateResRef || '').trim();
  const selTag = String((selectedObject as any).tag || '').trim().toLowerCase();
  let duplicateTag = false;
  if(selTag && tab.module?.area){
    const area = tab.module.area;
    const objects: ForgeGameObject[] = [
      ...area.cameras, ...area.creatures, ...area.doors, ...area.encounters,
      ...area.items, ...area.placeables, ...area.sounds, ...area.stores,
      ...area.triggers, ...area.waypoints,
    ];
    let count = 0;
    for(let i = 0; i < objects.length; i++){
      if(String((objects[i] as any).tag || '').trim().toLowerCase() === selTag){
        count++;
        if(count > 1){ duplicateTag = true; break; }
      }
    }
  }

  const warnings: string[] = [];
  if(missingTemplate) warnings.push('missing template');
  if(duplicateTag) warnings.push('duplicate tag');
  const overridable = blueprintExt ? overridableFields(
    selectedObject.constructor.name,
    propertyDefs
      .filter((prop) => prop.gitFieldLabel && !prop.nestedPath && ['string', 'number', 'boolean', 'CExoLocString'].includes(prop.type))
      .map((prop) => ({ propertyName: prop.propertyName, label: prop.label, gffLabel: prop.gitFieldLabel!, type: prop.type as OverridableField['type'] })),
  ) : [];
  const changed = () => { setBlueprintRevision((n) => n + 1); setTick((n) => n + 1); };
  const sectionFor = (section: NonNullable<GITPropertyDef['section']>) => {
    const defs = bySection.get(section);
    if(!defs?.length){
      return null;
    }
    return (
      <CollapsibleSection key={section} title={section} defaultOpen={section === 'Identity' || section === 'Transform' || section === 'Transition'}>
        <ul className="git-instance-properties-editor__list">
          {defs.map((prop, index) => (
            <li
              key={`${prop.propertyName}-${index}`}
              className="git-instance-properties-editor__list-item"
            >
              <PropertyEditor
                propertyDef={prop}
                gameObject={selectedObject}
                tab={tab}
                onEdited={() => setTick((n) => n + 1)}
              />
            </li>
          ))}
        </ul>
      </CollapsibleSection>
    );
  };

  return (
    <div className="git-instance-properties-editor">
      <div>
        <InspectorHeaderCard object={selectedObject} ext={blueprintExt} info={blueprintInfo} warnings={warnings} />
        {blueprintExt && blueprintResRef ? (
          <BlueprintActionBar object={selectedObject} tab={tab} ext={blueprintExt} info={blueprintInfo} onChanged={changed} />
        ) : null}
        <div className="git-instance-properties-editor__object-actions">
          <button className="git-instance-properties-editor__action-btn" onClick={() => tab.focusSelection()}>Focus</button>
          <button
            className="git-instance-properties-editor__action-btn"
            title={selectedObject instanceof ForgeRoom ? 'Copy this room under a name of its own (Ctrl+D)' : 'Duplicate (Ctrl+D)'}
            onClick={() => tab.duplicateSelectedGameObjects()}
          >Duplicate</button>
          <button className="git-instance-properties-editor__action-btn" onClick={() => void tab.deleteSelectedGameObject()}>Delete</button>
          <button className="git-instance-properties-editor__action-btn" onClick={() => {
            tab.selectGameObject(selectedObject);
            tab.setEntryFromSelection();
            tab.updateFile({ label: `Set Module Entry to ${tab.selectionHistoryName()}` });
          }}>Set Entry</button>
          {selectedObject instanceof ForgeWaypoint ? (
            <button className="git-instance-properties-editor__action-btn" onClick={() => {
              tab.selectGameObject(selectedObject);
              tab.placeWaypointAtEntry();
            }}>Clone at Entry</button>
          ) : null}
          {selectedObject instanceof ForgeWaypoint ? (
            <button className="git-instance-properties-editor__action-btn" onClick={() => {
              tab.selectGameObject(selectedObject);
              if(!tab.setPreviewWarpFromSelection()){
                notifyError("Waypoint needs a Tag to pin as preview warp.");
              }
            }}>Pin Preview Warp</button>
          ) : null}
          {selectedObject instanceof ForgeCamera ? (
            <button
              className="git-instance-properties-editor__action-btn"
              title="Move and turn this camera to show what the viewport shows"
              onClick={() => { tab.matchCameraToView(selectedObject); setTick((n) => n + 1); }}
            >Match View</button>
          ) : null}
          {selectedObject instanceof ForgeCamera ? (
            <button
              className="git-instance-properties-editor__action-btn"
              title="Move the viewport to this camera, looking the way it looks"
              onClick={() => { tab.viewThroughCamera(selectedObject); }}
            >View Through</button>
          ) : null}
        </div>
        {sectionFor('Identity')}
        {blueprintExt && blueprintResRef ? (
          <>
            <BlueprintLockedSection object={selectedObject} tab={tab} ext={blueprintExt} info={blueprintInfo} onChanged={changed} />
            <OverridesSection object={selectedObject} tab={tab} fields={overridable} onChanged={changed} />
            <BlueprintUsageSection object={selectedObject} tab={tab} ext={blueprintExt} info={blueprintInfo} />
          </>
        ) : null}
        {sectionOrder.filter((section) => section !== 'Identity').map(sectionFor)}
        {selectedObject instanceof ForgeRoom ? (
          <CollapsibleSection title="Textures" defaultOpen={false}>
            <RoomTextures room={selectedObject} tab={tab} />
          </CollapsibleSection>
        ) : null}
        <CollapsibleSection title="Scripts" defaultOpen={false}>
          <ObjectConversationRow object={selectedObject as { conversation?: string }} />
          <ObjectScriptsList object={selectedObject} owner={String((selectedObject as any).tag || selectedObject.templateResRef || 'obj')} />
        </CollapsibleSection>
        <span style={{ display: 'none' }}>{tick}</span>
      </div>
    </div>
  );
}

/** Field types the multi-object inspector can edit across a selection. */
const MULTI_EDIT_TYPES = new Set<GITPropertyDef['type']>(['number', 'string', 'boolean', 'position', 'rotation']);

/**
 * The fields every selected object has, which the multi-object inspector can
 * edit. A template ResRef is only shared by objects of one blueprint type.
 */
function multiEditDefinitions(objects: ForgeGameObject[]): GITPropertyDef[] {
  const lists = objects.map((object) => getGITPropertyDefinitions(object).filter(
    (prop) => MULTI_EDIT_TYPES.has(prop.type)
      && (prop.type !== 'rotation' || prop.nestedPath === 'rotation.z')
      && (!prop.visibleWhen || prop.visibleWhen(object)),
  ));
  const blueprintTypes = new Set(objects.map((object) => getBlueprintTypeForGameObject(object) ?? object.constructor.name));
  const key = (prop: GITPropertyDef) => `${prop.propertyName}|${prop.nestedPath ?? ''}|${prop.type}|${prop.asDegrees ? 'deg' : ''}`;
  return sharedDefinitions(lists, key)
    .filter((prop) => blueprintTypes.size === 1 || (prop.gitFieldLabel !== 'TemplateResRef' && prop.gitFieldLabel !== 'ResRef'))
    .map((prop) => {
      // Types name the same field differently (a door's Bearing, a waypoint's Facing).
      const labels = new Set(lists.map((list) => list.find((other) => key(other) === key(prop))?.label));
      return labels.size > 1 ? { ...prop, label: prop.asDegrees ? 'Facing (°)' : prop.propertyName } : prop;
    });
}

/** The shared fields of a multi-object selection, in the single-object sections. */
const MultiObjectSections = function(props: { objects: ForgeGameObject[]; tab: TabModuleEditorState; onEdited: () => void }){
  const { objects, tab, onEdited } = props;
  const defs = multiEditDefinitions(objects);
  if(!defs.length){
    return (
      <div className="git-instance-properties-editor__empty-state">
        These objects have no fields in common.
      </div>
    );
  }
  const sectionOrder: Array<NonNullable<GITPropertyDef['section']>> = ['Identity', 'Transform', 'Transition', 'Scripts', 'Combat', 'Advanced'];
  return (
    <>
      {sectionOrder.map((section) => {
        const inSection = defs.filter((prop) => (prop.section || 'Advanced') === section);
        if(!inSection.length){
          return null;
        }
        return (
          <CollapsibleSection key={section} title={section} defaultOpen={section === 'Identity' || section === 'Transform'}>
            <ul className="git-instance-properties-editor__list">
              {inSection.map((prop) => (
                <li key={`${prop.propertyName}-${prop.nestedPath ?? ''}`} className="git-instance-properties-editor__list-item">
                  <MultiPropertyEditor propertyDef={prop} objects={objects} tab={tab} onEdited={onEdited} />
                </li>
              ))}
            </ul>
          </CollapsibleSection>
        );
      })}
    </>
  );
};

/** A text field for a selection: shows a dash when the values differ, keeps the draft while focused. */
const MixedTextField = function(props: { value: string; mixed: boolean; onCommit: (value: string) => void; sanitize?: (value: string) => string }){
  const { value, mixed, onCommit, sanitize } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const shown = mixed ? '' : value;
  return (
    <input
      type="text"
      className="property-editor-input"
      placeholder={mixed ? '—' : undefined}
      title={mixed ? 'Different values: type one to set them all' : undefined}
      value={draft ?? shown}
      onFocus={() => setDraft(shown)}
      onBlur={() => setDraft(null)}
      onChange={(e) => {
        const next = sanitize ? sanitize(e.target.value) : e.target.value;
        setDraft(next);
        onCommit(next);
      }}
      autoComplete="off"
    />
  );
};

/** A checkbox for a selection, indeterminate when the values differ. */
const MixedCheckbox = function(props: { checked: boolean; mixed: boolean; onCommit: (value: boolean) => void }){
  const { checked, mixed, onCommit } = props;
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if(ref.current) ref.current.indeterminate = mixed;
  }, [mixed]);
  return (
    <input
      ref={ref}
      type="checkbox"
      className="property-editor-checkbox"
      checked={!mixed && checked}
      onChange={(e) => onCommit(e.target.checked)}
    />
  );
};

/**
 * One field edited across a selection. Typing sets every object to the value;
 * scrubbing a position or facing moves them all by the same amount, so a
 * spread-out group keeps its layout. Each field edit is one undo step.
 */
const MultiPropertyEditor = function(props: {
  propertyDef: GITPropertyDef;
  objects: ForgeGameObject[];
  tab: TabModuleEditorState;
  onEdited: () => void;
}){
  const { propertyDef, objects, tab, onEdited } = props;
  const propertyName = propertyDef.propertyName as keyof ForgeGameObject;
  const selectionKey = objects.map((object) => object.uuid).join(',');
  const commit = (apply: (object: ForgeGameObject, index: number) => void, field = '') => {
    objects.forEach(apply);
    tab.updateFile({
      coalesceKey: `multi-${selectionKey}-${propertyDef.propertyName}${field}`,
      label: changeLabel(propertyDef.label, [tab.selectionHistoryName(objects)]),
    });
    onEdited();
  };
  const label = (
    <label className="property-editor-label property-editor-label--ellipsis">{propertyDef.label}:</label>
  );

  switch(propertyDef.type){
    case 'number': {
      const shared = sharedValue(objects, (object) => Number((object as any)[propertyName]) || 0, nearlyEqual);
      return (
        <PropertyRow>
          {label}
          <ForgeNumberField
            value={shared.value ?? 0}
            mixed={shared.mixed}
            onCommit={(value) => commit((object) => object.setProperty(propertyName, value as any))}
          />
        </PropertyRow>
      );
    }
    case 'string': {
      const shared = sharedValue(objects, (object) => String((object as any)[propertyName] ?? ''));
      const isResRef = propertyDef.gitFieldLabel === 'TemplateResRef' || propertyDef.gitFieldLabel === 'ResRef';
      const isTemplate = propertyDef.gitFieldLabel === 'TemplateResRef';
      const row = (
        <PropertyRow>
          {label}
          <MixedTextField
            value={shared.value ?? ''}
            mixed={shared.mixed}
            sanitize={isResRef ? (value) => objects[0].sanitizeResRef(value) : undefined}
            onCommit={(value) => commit((object) => object.setProperty(propertyName, value as any))}
          />
          {isTemplate ? (
            <button
              onClick={() => tab.pickReplacementBlueprint(objects)}
              title={`Pick a blueprint for all ${objects.length} objects`}
              className="property-editor-browse-button"
            >
              <i className="fa-solid fa-folder-open"></i>
            </button>
          ) : null}
        </PropertyRow>
      );
      if(!isTemplate) return row;
      return (
        <>
          {row}
          <div className="git-instance-properties-editor__hint">
            Changing it reloads all {objects.length} objects from the new blueprint. Each keeps its own position, rotation and other instance values.
          </div>
        </>
      );
    }
    case 'boolean': {
      const shared = sharedValue(objects, (object) => !!(object as any)[propertyName]);
      return (
        <PropertyRow>
          {label}
          <MixedCheckbox
            checked={!!shared.value}
            mixed={shared.mixed}
            onCommit={(value) => commit((object) => object.setProperty(propertyName, value as any))}
          />
        </PropertyRow>
      );
    }
    case 'position': {
      const axes = ['x', 'y', 'z'] as const;
      const shared = Object.fromEntries(axes.map((axis) => [axis, sharedValue(objects, (object) => object.position[axis], nearlyEqual)])) as Record<typeof axes[number], { value: number | undefined; mixed: boolean }>;
      const setAxis = (axis: typeof axes[number], values: number[]) => commit((object, index) => {
        object.position[axis] = values[index];
        object.setProperty('position' as keyof ForgeGameObject, object.position as any);
      }, `-position-${axis}`);
      return (
        <PropertyRow className="property-editor-row--stacked">
          <label className="property-editor-label">{propertyDef.label}:</label>
          <ForgeVector3Field
            value={{ x: shared.x.value ?? 0, y: shared.y.value ?? 0, z: shared.z.value ?? 0 }}
            mixed={{ x: shared.x.mixed, y: shared.y.mixed, z: shared.z.mixed }}
            onCommit={(axis, value) => setAxis(axis, objects.map(() => value))}
            onScrub={(axis, value) => setAxis(axis, offsetAll(objects.map((object) => object.position[axis]), value))}
          />
        </PropertyRow>
      );
    }
    case 'rotation': {
      const toShown = (rad: number) => (propertyDef.asDegrees ? (rad * 180) / Math.PI : rad);
      const fromShown = (value: number) => (propertyDef.asDegrees ? (value * Math.PI) / 180 : value);
      const shared = sharedValue(objects, (object) => object.rotation?.z ?? 0, nearlyEqual);
      const shown = Number(toShown(shared.value ?? 0).toFixed(3));
      const setYaw = (radians: number[]) => commit((object, index) => {
        if(!object.rotation) return;
        object.rotation.z = radians[index];
        object.setProperty('rotation' as keyof ForgeGameObject, object.rotation as any);
      }, '-rotation-z');
      return (
        <PropertyRow>
          <label className="property-editor-label property-editor-label--ellipsis">
            <ForgeScrubLabel
              value={shown}
              step={propertyDef.asDegrees ? 1 : 0.01}
              onScrub={(value) => setYaw(offsetAll(objects.map((object) => object.rotation?.z ?? 0), fromShown(value)))}
            >
              {propertyDef.label}:
            </ForgeScrubLabel>
          </label>
          <ForgeNumberField
            step="0.1"
            value={shown}
            mixed={shared.mixed}
            onCommit={(value) => setYaw(objects.map(() => fromShown(value)))}
          />
        </PropertyRow>
      );
    }
    default:
      return null;
  }
};

/** The blueprint browser's names for where a blueprint comes from. */
const SUGGEST_SOURCE_LABEL: Record<string, string> = { project: 'Project', override: 'Override', module: 'Module', game: 'Game' };

/**
 * String / TemplateResRef field — keeps local draft so parent re-renders do not steal focus.
 */
const StringPropertyEditor = function(props: {
  propertyDef: GITPropertyDef;
  gameObject: ForgeGameObject;
  currentValue: string;
  updateValue: (value: string) => void;
}){
  const { propertyDef, gameObject, currentValue, updateValue } = props;
  const isResRefField = propertyDef.gitFieldLabel === 'TemplateResRef' || propertyDef.gitFieldLabel === 'ResRef';
  const blueprintType = isResRefField ? getBlueprintTypeForGameObject(gameObject) : null;
  const [draft, setDraft] = useState(currentValue);
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<Array<{ resref: string; source?: string; localizedName: string }>>([]);
  // The suggestion Enter takes; -1 means the name as typed.
  const [active, setActive] = useState(-1);

  useEffect(() => {
    setDraft(currentValue);
  }, [currentValue, gameObject.uuid, propertyDef.propertyName]);

  useEffect(() => {
    if(!blueprintType || !open){
      return;
    }
    let cancelled = false;
    void import("@apps/forge/helpers/blueprintResRefSuggest").then(({ suggestBlueprintResRefs }) => {
      suggestBlueprintResRefs(blueprintType, draft, 50).then((items) => {
        if(!cancelled){
          setSuggestions(items);
          setActive(-1);
        }
      }).catch(() => {
        if(!cancelled){
          setSuggestions([]);
        }
      });
    });
    return () => { cancelled = true; };
  }, [blueprintType, draft, open]);

  const handleBrowseClick = () => {
    if(!blueprintType) return;
    openBlueprintBrowser(blueprintType, (blueprint) => {
      const sanitized = gameObject.sanitizeResRef(blueprint.resref);
      setDraft(sanitized);
      updateValue(sanitized);
      setOpen(false);
    }, draft || "", { actionLabel: "Use" });
  };

  const commitSuggestion = (resref: string) => {
    const sanitized = gameObject.sanitizeResRef(resref);
    setDraft(sanitized);
    if(sanitized !== currentValue) updateValue(sanitized);
    setOpen(false);
  };

  // A ResRef is only applied once it is finished (Enter, blur or a pick):
  // applying it per keystroke would load half-typed blueprints.
  const commitDraft = () => {
    if(draft !== currentValue) updateValue(draft);
  };

  const onResRefKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const listShown = open && suggestions.length > 0;
    if(e.key === 'ArrowDown' && listShown){
      e.preventDefault();
      setActive((i) => Math.min(suggestions.length - 1, i + 1));
    }else if(e.key === 'ArrowUp' && listShown){
      e.preventDefault();
      setActive((i) => Math.max(-1, i - 1));
    }else if(e.key === 'Enter'){
      e.preventDefault();
      const typed = draft.toLowerCase();
      const exact = suggestions.some((item) => item.resref.toLowerCase() === typed);
      if(listShown && active >= 0) commitSuggestion(suggestions[active].resref);
      else if(!exact && listShown && typed) commitSuggestion(suggestions[0].resref);
      else { commitDraft(); setOpen(false); }
    }else if(e.key === 'Escape'){
      e.preventDefault();
      setDraft(currentValue);
      setOpen(false);
    }
  };

  return (
    <PropertyRow>
      <label className="property-editor-label property-editor-label--ellipsis">
        {propertyDef.label}:
      </label>
      <div className="property-editor-input-group property-editor-input-group--suggest">
        <input
          type="text"
          value={isResRefField ? draft : currentValue}
          onFocus={() => { if(blueprintType) setOpen(true); }}
          onBlur={() => {
            if(isResRefField) commitDraft();
            window.setTimeout(() => setOpen(false), 150);
          }}
          onChange={(e) => {
            if(isResRefField){
              setDraft(gameObject.sanitizeResRef(e.target.value));
              setOpen(true);
              return;
            }
            updateValue(e.target.value);
          }}
          onKeyDown={isResRefField ? onResRefKeyDown : undefined}
          className="property-editor-input"
          autoComplete="off"
          role={blueprintType ? 'combobox' : undefined}
          aria-expanded={blueprintType ? open && suggestions.length > 0 : undefined}
        />
        {isResRefField && blueprintType && (
          <button
            onClick={handleBrowseClick}
            title={`Browse ${blueprintType.toUpperCase()} blueprints`}
            className="property-editor-browse-button"
          >
            <i className="fa-solid fa-folder-open"></i>
          </button>
        )}
        {open && blueprintType && suggestions.length > 0 && (
          <ul className="property-editor-suggest-list">
            {suggestions.map((item, index) => (
              <li key={`${item.source || 'game'}:${item.resref}`} aria-selected={index === active}>
                <button
                  type="button"
                  tabIndex={-1}
                  ref={index === active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                  className={`property-editor-suggest-item${index === active ? ' is-active' : ''}`}
                  onMouseDown={(e) => { e.preventDefault(); commitSuggestion(item.resref); }}
                >
                  <span className="property-editor-suggest-item__names">
                    <span>{item.localizedName && item.localizedName !== item.resref ? item.localizedName : item.resref}</span>
                    {item.localizedName && item.localizedName !== item.resref ? <small>{item.resref}</small> : null}
                  </span>
                  {item.source && item.source !== 'game' ? (
                    <em className={`property-editor-suggest-item__source property-editor-suggest-item__source--${item.source}`}>
                      {SUGGEST_SOURCE_LABEL[item.source] ?? item.source}
                    </em>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PropertyRow>
  );
};

/**
 * Component for editing a single property on a ForgeGameObject
 */
const PropertyEditor = function(props: {
  propertyDef: GITPropertyDef;
  gameObject: ForgeGameObject;
  tab: TabModuleEditorState;
  onEdited?: () => void;
}){
  const { propertyDef, gameObject, tab, onEdited } = props;
  const propertyName = propertyDef.propertyName;
  const nestedPath = propertyDef.nestedPath;

  // Get current value
  const getValue = (): any => {
    if(nestedPath){
      const parts = nestedPath.split('.');
      let value: any = gameObject;
      for(const part of parts){
        value = value?.[part];
      }
      return value;
    }
    return (gameObject as any)[propertyName];
  };

  const currentValue = getValue();
  /** "Change Tag of g_door01", for the undo history. */
  const historyLabel = changeLabel(propertyDef.label, [tab.selectionHistoryName([gameObject])]);

  // Update value
  const updateValue = (newValue: any) => {
    if(nestedPath){
      const parts = nestedPath.split('.');
      if(parts.length === 2){
        // Handle nested like position.x or rotation.z
        const [objProp, subProp] = parts;
        const obj = (gameObject as any)[objProp];
        if(obj){
          // For position/rotation which are references to container properties,
          // we update the reference directly, then trigger property change
          obj[subProp] = newValue;
          // Trigger property change event for the parent property
          gameObject.setProperty(objProp as keyof ForgeGameObject, obj);
        }
      }
    } else {
      // Direct property update
      gameObject.setProperty(propertyName as keyof ForgeGameObject, newValue);
    }
    // One undo step per field edit, however many keystrokes it took.
    tab.updateFile({ coalesceKey: `prop-${gameObject.uuid}-${propertyName}-${nestedPath ?? ''}`, label: historyLabel });
    onEdited?.();
  };

  switch(propertyDef.type){
    case 'number':
      return (
        <PropertyRow>
          <label className="property-editor-label property-editor-label--ellipsis" title={propertyDef.gitFieldLabel === 'ZOrientation' ? 'Third component of orientation vector; geometry yaw uses full X/Y/Z vector' : undefined}>
            {propertyDef.label}:
          </label>
          <ForgeNumberField
            step={propertyDef.gitFieldLabel === 'ZOrientation' ? '0.01' : undefined}
            value={Number(currentValue) || 0}
            onCommit={(value) => updateValue(value)}
          />
        </PropertyRow>
      );

    case 'cameraFacing':
      if(!(gameObject instanceof ForgeCamera)){
        return null;
      }
      {
        const camera = gameObject as ForgeCamera;
        const degrees = camera.getFacingYawDegrees();
        return (
          <PropertyRow>
            <label
              className="property-editor-label property-editor-label--ellipsis"
              title="GIT Orientation is a yaw-only quaternion; Pitch is a separate field"
            >
              {propertyDef.label}:
            </label>
            <ForgeNumberField
              step="0.1"
              value={Number.isFinite(degrees) ? Number(degrees.toFixed(3)) : 0}
              onCommit={(value) => {
                camera.setFacingYawDegrees(value);
                tab.updateFile({ coalesceKey: `prop-${gameObject.uuid}-facingYaw`, label: historyLabel });
                onEdited?.();
              }}
            />
          </PropertyRow>
        );
      }

    case 'string':
      return (
        <StringPropertyEditor
          propertyDef={propertyDef}
          gameObject={gameObject}
          currentValue={String(currentValue || '')}
          updateValue={updateValue}
        />
      );

    case 'boolean':
      return (
        <PropertyRow>
          <label className="property-editor-label property-editor-label--ellipsis">
            {propertyDef.label}:
          </label>
          <input
            type="checkbox"
            checked={currentValue || false}
            onChange={(e) => updateValue(e.target.checked)}
            className="property-editor-checkbox"
          />
        </PropertyRow>
      );

    case 'position':
      // Position is a reference to container.position, so we update it directly.
      // The vector gets its own line under the label, so every axis fits.
      return (
        <PropertyRow className="property-editor-row--stacked">
          <label className="property-editor-label">
            {propertyDef.label}:
          </label>
          <ForgeVector3Field
            value={{ x: currentValue?.x || 0, y: currentValue?.y || 0, z: currentValue?.z || 0 }}
            onCommit={(axis, value) => {
              if(currentValue){
                currentValue[axis] = value;
                gameObject.setProperty('position' as keyof ForgeGameObject, currentValue);
                tab.updateFile({ coalesceKey: `prop-${gameObject.uuid}-position-${axis}`, label: historyLabel });
                onEdited?.();
              }
            }}
          />
        </PropertyRow>
      );

    case 'rotation':
      if(nestedPath === 'rotation.z'){
        const rad = gameObject.rotation?.z || 0;
        const displayValue = propertyDef.asDegrees ? (rad * 180) / Math.PI : rad;
        const facing = propertyDef.showFacingVector ? facingFromYaw(rad) : null;
        const shownValue = Number.isFinite(displayValue) ? Number(displayValue.toFixed(3)) : 0;
        const commitRotation = (raw: number) => {
          if(gameObject.rotation){
            gameObject.rotation.z = propertyDef.asDegrees ? (raw * Math.PI) / 180 : raw;
            gameObject.setProperty('rotation' as keyof ForgeGameObject, gameObject.rotation);
            tab.updateFile({ coalesceKey: `prop-${gameObject.uuid}-rotation-z`, label: historyLabel });
            onEdited?.();
          }
        };
        return (
          <>
            <PropertyRow>
              <label
                className="property-editor-label property-editor-label--ellipsis"
                title={propertyDef.showFacingVector ? 'GIT stores XOrientation/YOrientation as a facing unit vector' : undefined}
              >
                <ForgeScrubLabel value={shownValue} step={propertyDef.asDegrees ? 1 : 0.01} onScrub={commitRotation}>
                  {propertyDef.label}:
                </ForgeScrubLabel>
              </label>
              <ForgeNumberField
                step="0.1"
                value={shownValue}
                onCommit={commitRotation}
              />
            </PropertyRow>
            {facing ? (
              <PropertyRow className="property-editor-row--hint">
                <label className="property-editor-label property-editor-label--ellipsis">
                  XO / YO:
                </label>
                <span className="git-instance-properties-editor__hint">
                  {facing.x.toFixed(4)}, {facing.y.toFixed(4)}
                </span>
              </PropertyRow>
            ) : null}
          </>
        );
      }
      // Full rotation editor
      return (
        <>
          <PropertyRow>
            <label className="property-editor-label">
              {propertyDef.label} X:
            </label>
            <ForgeNumberField
              value={currentValue?.x || 0}
              onCommit={(value) => {
                const rot = currentValue || new Euler();
                rot.x = value;
                updateValue(rot);
              }}
            />
          </PropertyRow>
          <PropertyRow>
            <label className="property-editor-label">
              {propertyDef.label} Y:
            </label>
            <ForgeNumberField
              value={currentValue?.y || 0}
              onCommit={(value) => {
                const rot = currentValue || new Euler();
                rot.y = value;
                updateValue(rot);
              }}
            />
          </PropertyRow>
          <PropertyRow>
            <label className="property-editor-label">
              {propertyDef.label} Z:
            </label>
            <ForgeNumberField
              value={currentValue?.z || 0}
              onCommit={(value) => {
                const rot = currentValue || new Euler();
                rot.z = value;
                updateValue(rot);
              }}
            />
          </PropertyRow>
        </>
      );

    case 'quaternion':
      return (
        <>
          <PropertyRow>
            <label className="property-editor-label">
              {propertyDef.label} X:
            </label>
            <ForgeNumberField
              value={currentValue?.x || 0}
              onCommit={(value) => {
                const quat = currentValue || new Quaternion();
                quat.x = value;
                updateValue(quat);
              }}
            />
          </PropertyRow>
          <PropertyRow>
            <label className="property-editor-label">
              {propertyDef.label} Y:
            </label>
            <ForgeNumberField
              value={currentValue?.y || 0}
              onCommit={(value) => {
                const quat = currentValue || new Quaternion();
                quat.y = value;
                updateValue(quat);
              }}
            />
          </PropertyRow>
          <PropertyRow>
            <label className="property-editor-label">
              {propertyDef.label} Z:
            </label>
            <ForgeNumberField
              value={currentValue?.z || 0}
              onCommit={(value) => {
                const quat = currentValue || new Quaternion();
                quat.z = value;
                updateValue(quat);
              }}
            />
          </PropertyRow>
          <PropertyRow>
            <label className="property-editor-label">
              {propertyDef.label} W:
            </label>
            <ForgeNumberField
              value={currentValue?.w || 0}
              onCommit={(value) => {
                const quat = currentValue || new Quaternion();
                quat.w = value;
                updateValue(quat);
              }}
            />
          </PropertyRow>
        </>
      );

    case 'vector3':
      return (
        <>
          <PropertyRow>
            <label className="property-editor-label">
              {propertyDef.label} X:
            </label>
            <ForgeNumberField
              value={currentValue?.x || 0}
              onCommit={(value) => {
                const vec = currentValue || new Vector3();
                vec.x = value;
                updateValue(vec);
              }}
            />
          </PropertyRow>
          <PropertyRow>
            <label className="property-editor-label">
              {propertyDef.label} Y:
            </label>
            <ForgeNumberField
              value={currentValue?.y || 0}
              onCommit={(value) => {
                const vec = currentValue || new Vector3();
                vec.y = value;
                updateValue(vec);
              }}
            />
          </PropertyRow>
          <PropertyRow>
            <label className="property-editor-label">
              {propertyDef.label} Z:
            </label>
            <ForgeNumberField
              value={currentValue?.z || 0}
              onCommit={(value) => {
                const vec = currentValue || new Vector3();
                vec.z = value;
                updateValue(vec);
              }}
            />
          </PropertyRow>
        </>
      );

    case 'CExoLocString':
      return (
        <PropertyRow>
          <label className="property-editor-label property-editor-label--ellipsis">
            {propertyDef.label}:
          </label>
          <CExoLocStringEditor
            value={currentValue instanceof KotOR.CExoLocString ? currentValue : new KotOR.CExoLocString(-1)}
            onChange={(value) => updateValue(value)}
          />
        </PropertyRow>
      );

    case 'transition':
      if(gameObject instanceof ForgeDoor || gameObject instanceof ForgeTrigger){
        return <TransitionEditor object={gameObject} tab={tab} />;
      }
      return null;

    case 'array':
      if(propertyDef.propertyName === 'vertices' && (gameObject instanceof ForgeTrigger || gameObject instanceof ForgeEncounter)){
        return <VertexArrayEditor gameObject={gameObject} tab={tab} />;
      }
      if(propertyDef.propertyName === 'spawnPointList' && gameObject instanceof ForgeEncounter){
        return <SpawnPointArrayEditor encounter={gameObject} tab={tab} />;
      }
      return (
        <PropertyRow>
          <label className="property-editor-label property-editor-label--ellipsis">
            {propertyDef.label}:
          </label>
          <div className="property-editor-message property-editor-message--italic">
            Array editing is not available for this field.
          </div>
        </PropertyRow>
      );

    default:
      return (
        <PropertyRow>
          <label className="property-editor-label property-editor-label--ellipsis">
            {propertyDef.label}:
          </label>
          <div className="property-editor-message property-editor-message--italic">
            Editing for this property type is not yet implemented.
          </div>
        </PropertyRow>
      );
  }
}

const VertexArrayEditor = function(props: { gameObject: ForgeTrigger | ForgeEncounter; tab: TabModuleEditorState }){
  const { gameObject, tab } = props;
  const [, setTick] = useState(0);
  const refresh = () => setTick((n) => n + 1);

  return (
    <div>
      <PropertyRow>
        <label className="property-editor-label">Vertices:</label>
        <button className="forge-btn" onClick={() => { gameObject.addVertex(); tab.updateFile(); refresh(); }}>Add</button>
      </PropertyRow>
      {gameObject.vertices.map((vertex, index) => (
        <PropertyRow key={index}>
          <label className="property-editor-label">{index}</label>
          <ForgeNumberField value={vertex.x} onCommit={(value) => {
            vertex.x = value;
            gameObject.buildGeometry();
            gameObject.buildVertexHelpers();
            tab.updateFile({ coalesceKey: `vertex-${index}-x` });
            refresh();
          }} />
          <ForgeNumberField value={vertex.y} onCommit={(value) => {
            vertex.y = value;
            gameObject.buildGeometry();
            gameObject.buildVertexHelpers();
            tab.updateFile({ coalesceKey: `vertex-${index}-y` });
            refresh();
          }} />
          <ForgeNumberField value={vertex.z} onCommit={(value) => {
            vertex.z = value;
            gameObject.buildGeometry();
            gameObject.buildVertexHelpers();
            tab.updateFile({ coalesceKey: `vertex-${index}-z` });
            refresh();
          }} />
          <button className="forge-btn" onClick={() => {
            tab.selectGameObject(gameObject);
            gameObject.selectVertex(index);
            if(gameObject.vertexHelpers[index]){
              tab.ui3DRenderer.transformControls.detach();
              tab.ui3DRenderer.transformControls.attach(gameObject.vertexHelpers[index]);
            }
          }}>Sel</button>
          <button className="forge-btn" onClick={() => { gameObject.removeVertex(index); tab.updateFile(); refresh(); }}>Del</button>
        </PropertyRow>
      ))}
    </div>
  );
};

const SpawnPointArrayEditor = function(props: { encounter: ForgeEncounter; tab: TabModuleEditorState }){
  const { encounter, tab } = props;
  const [, setTick] = useState(0);
  const refresh = () => setTick((n) => n + 1);

  return (
    <div>
      <PropertyRow>
        <label className="property-editor-label">Spawn Points:</label>
        <button className="forge-btn" onClick={() => { encounter.addSpawnPoint(); tab.updateFile(); refresh(); }}>Add</button>
      </PropertyRow>
      {encounter.spawnPointList.map((point, index) => (
        <PropertyRow key={index}>
          <label className="property-editor-label">{index}</label>
          <ForgeNumberField title="X" value={point.position.x} onCommit={(value) => {
            point.position.x = value;
            tab.updateFile({ coalesceKey: `spawn-${index}-x` });
            refresh();
          }} />
          <ForgeNumberField title="Y" value={point.position.y} onCommit={(value) => {
            point.position.y = value;
            tab.updateFile({ coalesceKey: `spawn-${index}-y` });
            refresh();
          }} />
          <ForgeNumberField title="Z" value={point.position.z} onCommit={(value) => {
            point.position.z = value;
            tab.updateFile({ coalesceKey: `spawn-${index}-z` });
            refresh();
          }} />
          <ForgeNumberField
            step="0.1"
            title="Orientation (°)"
            value={Number(((point.orientation * 180) / Math.PI).toFixed(3))}
            onCommit={(deg) => {
              point.orientation = (deg * Math.PI) / 180;
              tab.updateFile({ coalesceKey: `spawn-${index}-o` });
              refresh();
            }}
          />
          <button className="forge-btn" onClick={() => { encounter.removeSpawnPoint(index); tab.updateFile(); refresh(); }}>Del</button>
        </PropertyRow>
      ))}
    </div>
  );
};

/**
 * A counter that moves only when undo or redo changes the file under the
 * panel. Keying the panel on it rebuilds the fields then, and never while the
 * user is typing into one of them.
 */
function useHistoryRevision(tab: TabModuleEditorState): number {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const onHistory = () => setRevision((n) => n + 1);
    const events = ['onUndoApplied', 'onRedoApplied'] as const;
    for(const name of events) tab.addEventListener(name, onHistory);
    return () => { for(const name of events) tab.removeEventListener(name, onHistory); };
  }, [tab]);
  return revision;
}

function ScalarRow(props: { label: string; children: React.ReactNode }){
  return (
    <PropertyRow>
      <label className="property-editor-label property-editor-label--ellipsis">{props.label}:</label>
      {props.children}
    </PropertyRow>
  );
}

/** `type` is how the file stores the number: a decimal with a `step`, else a whole number. */
function NumberField(props: { value: number; onChange: (value: number) => void; step?: string; type?: GFFDataType }){
  const type = props.type ?? (props.step ? GFFDataType.FLOAT : GFFDataType.INT);
  return <ForgeNumberField step={props.step || "1"} value={props.value} onCommit={(value) => props.onChange(fitNumber(type, value))} />;
}

function TextField(props: { value: string; onChange: (value: string) => void; maxLength?: number }){
  return (
    <input
      className="property-editor-input"
      type="text"
      maxLength={props.maxLength}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
    />
  );
}

function BoolField(props: { value: boolean; onChange: (value: boolean) => void }){
  return (
    <input
      className="property-editor-checkbox"
      type="checkbox"
      checked={props.value}
      onChange={(e) => props.onChange(e.target.checked)}
    />
  );
}

function DwordColorField(props: { value: number; onChange: (value: number) => void }){
  return (
    <ForgeColorField
      value={dwordToRgb01(props.value)}
      onChange={(rgb) => props.onChange(rgb01ToDword(rgb))}
    />
  );
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes || []).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

/**
 * The area's map as the game will show it: the drawn image with the module
 * entry placed by the ARE calibration, so a wrong calibration shows at once.
 */
const AreaMapPreview = function(props: { tab: TabModuleEditorState; revision: number }){
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const area = props.tab.module?.area;
  const image = area?.mapImage;
  useEffect(() => {
    const canvas = canvasRef.current;
    if(!canvas || !image || !area) return;
    const decoded = decodeTga(image);
    if(!decoded) return;
    canvas.width = decoded.width;
    canvas.height = decoded.height;
    const ctx = canvas.getContext('2d');
    if(!ctx) return;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(decoded.rgba), decoded.width, decoded.height), 0, 0);
    const tsl = KotOR.ApplicationProfile.GameKey === KotOR.GameEngineType.TSL;
    const toTexture = tsl ? 512 / 588 : 1;
    const module = props.tab.module;
    if(module){
      const at = worldToMapPixel(area.areaMap, module.entryX, module.entryY, tsl ? 'tsl' : 'kotor');
      ctx.fillStyle = '#ff7f50';
      ctx.strokeStyle = '#000';
      ctx.beginPath();
      ctx.arc(at.x * toTexture, at.y * toTexture, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }, [image, area, props.revision]);
  if(!image){
    return <div className="git-instance-properties-editor__empty-state">No map image in the project. Generate one from the walkmesh.</div>;
  }
  return <canvas ref={canvasRef} className="area-map-preview" title="The map as the game will show it; the dot is the module entry" />;
};

const AreaPropertiesEditor = function(props: { tab: TabModuleEditorState }){
  const area = props.tab.module?.area;
  const [tick, setTick] = useState(0);
  const historyRevision = useHistoryRevision(props.tab);
  useEffect(() => {
    const onVis = () => setTick((n) => n + 1);
    props.tab.addEventListener('onRoomVisibilityChanged', onVis);
    return () => props.tab.removeEventListener('onRoomVisibilityChanged', onVis);
  }, [props.tab]);

  if(!area){
    return <div className="git-instance-properties-editor__empty-state">No area loaded.</div>;
  }
  const mark = (coalesceKey?: string) => {
    props.tab.updateFile(coalesceKey
      ? { coalesceKey, label: `Change Area ${humanizeKey(coalesceKey)}` }
      : { label: 'Edit Area Properties' });
    setTick((n) => n + 1);
  };
  const map = area.areaMap;
  const miniGame = area.miniGame;
  return (
    <div className="git-instance-properties-editor" key={historyRevision}>
      <div className="git-instance-properties-editor__header">Area (ARE)</div>
      <div className="git-instance-properties-editor__object-actions">
        <button className="git-instance-properties-editor__action-btn" onClick={() => props.tab.editAreaPath()} title="Add, link and move path points here (R)">
          {area.path ? `Edit Path (${area.path.points.length} points)` : 'Create Path'}
        </button>
        <button className="git-instance-properties-editor__action-btn" onClick={() => { props.tab.generateAreaPathFromWalkmesh(); setTick((n) => n + 1); }} title="Build the path from the room walkmeshes: a line down the middle of each corridor and round big obstacles, like the shipped areas. Replaces the current path (undo brings it back).">Generate from Walkmesh</button>
        <button className="git-instance-properties-editor__action-btn" onClick={() => void props.tab.openAreaPath()}>Open in Path Editor</button>
      </div>

      <CollapsibleSection title="Identity">
      <ScalarRow label="Name">
        <CExoLocStringEditor value={area.name} onChange={(value) => { area.name = value; mark("are-name"); }} />
      </ScalarRow>
      <ScalarRow label="Tag">
        <TextField value={area.tag} onChange={(value) => { area.tag = value; mark("are-tag"); }} />
      </ScalarRow>
      <ScalarRow label="Comments">
        <TextField value={area.comments} onChange={(value) => { area.comments = value; mark("comments"); }} />
      </ScalarRow>
      <ScalarRow label="Load Screen ID">
        <NumberField type={GFFDataType.WORD} value={area.loadScreenId} onChange={(value) => { area.loadScreenId = value; mark("loadScreenId"); }} />
      </ScalarRow>
      <ScalarRow label="Creator ID">
        <NumberField value={area.creatorId} onChange={(value) => { area.creatorId = value; mark("creatorId"); }} />
      </ScalarRow>
      <ScalarRow label="ID">
        <NumberField value={area.id} onChange={(value) => { area.id = value; mark("are-id"); }} />
      </ScalarRow>
      <ScalarRow label="Version">
        <NumberField type={GFFDataType.DWORD} value={area.version} onChange={(value) => { area.version = value; mark("are-version"); }} />
      </ScalarRow>
</CollapsibleSection>

<CollapsibleSection title="Scripts">
      <ScalarRow label="OnEnter">
        <ScriptSlotField event="OnEnter" owner={area.getLayoutResRef?.() || 'area'} value={area.onEnter} onChange={(value) => { area.onEnter = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="OnExit">
        <ScriptSlotField event="OnExit" owner={area.getLayoutResRef?.() || 'area'} value={area.onExit} onChange={(value) => { area.onExit = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="OnHeartbeat">
        <ScriptSlotField event="OnHeartbeat" owner={area.getLayoutResRef?.() || 'area'} value={area.onHeartbeat} onChange={(value) => { area.onHeartbeat = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="OnUserDefined">
        <ScriptSlotField event="OnUserDefined" owner={area.getLayoutResRef?.() || 'area'} value={area.onUserDefined} onChange={(value) => { area.onUserDefined = value; mark(); }} />
      </ScalarRow>
</CollapsibleSection>

<CollapsibleSection title="Behavior">
      <ScalarRow label="Unescapable">
        <BoolField value={area.unescapable} onChange={(value) => { area.unescapable = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="No Rest">
        <BoolField value={area.noRest} onChange={(value) => { area.noRest = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="No Hang Back">
        <BoolField value={area.noHangBack} onChange={(value) => { area.noHangBack = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Player Only">
        <BoolField value={area.playerOnly} onChange={(value) => { area.playerOnly = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Player Vs Player">
        <BoolField value={area.playerVsPlayer} onChange={(value) => { area.playerVsPlayer = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Day/Night">
        <BoolField value={area.dayNightCycle} onChange={(value) => { area.dayNightCycle = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Is Night">
        <BoolField value={area.isNight} onChange={(value) => { area.isNight = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Stealth XP Enabled">
        <BoolField value={area.stealthXPEnabled} onChange={(value) => { area.stealthXPEnabled = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Stealth XP Loss">
        <NumberField type={GFFDataType.DWORD} value={area.stealthXPLoss} onChange={(value) => { area.stealthXPLoss = value; mark("stealthXPLoss"); }} />
      </ScalarRow>
      <ScalarRow label="Stealth XP Max">
        <NumberField type={GFFDataType.DWORD} value={area.stealthXPMax} onChange={(value) => { area.stealthXPMax = value; mark("stealthXPMax"); }} />
      </ScalarRow>
      <ScalarRow label="Flags">
        <NumberField type={GFFDataType.DWORD} value={area.flags} onChange={(value) => { area.flags = value; mark("flags"); }} />
      </ScalarRow>
      <ScalarRow label="Alpha Test">
        <NumberField value={area.alphaTest} step="0.01" onChange={(value) => { area.alphaTest = value; mark("alphaTest"); }} />
      </ScalarRow>
      <ScalarRow label="Camera Style">
        <NumberField value={area.cameraStyle} onChange={(value) => { area.cameraStyle = value; mark("cameraStyle"); }} />
      </ScalarRow>
      <ScalarRow label="Default Env Map">
        <TextField value={area.defaultEnvMap} maxLength={16} onChange={(value) => { area.defaultEnvMap = value; mark("defaultEnvMap"); }} />
      </ScalarRow>
      <ScalarRow label="Lighting Scheme">
        <NumberField type={GFFDataType.BYTE} value={area.lightingScheme} onChange={(value) => { area.lightingScheme = value; mark("lightingScheme"); }} />
      </ScalarRow>
      <ScalarRow label="Mod Listen Check">
        <NumberField value={area.modListenCheck} onChange={(value) => { area.modListenCheck = value; mark("modListenCheck"); }} />
      </ScalarRow>
      <ScalarRow label="Mod Spot Check">
        <NumberField value={area.modSpotCheck} onChange={(value) => { area.modSpotCheck = value; mark("modSpotCheck"); }} />
      </ScalarRow>
      <ScalarRow label="Shadow Opacity">
        <NumberField type={GFFDataType.BYTE} value={area.shadowOpacity} onChange={(value) => { area.shadowOpacity = value; mark("shadowOpacity"); }} />
      </ScalarRow>
      <ScalarRow label="Dyn Ambient">
        <DwordColorField value={area.dynamicAmbientColor} onChange={(value) => { area.dynamicAmbientColor = value; mark(); }} />
      </ScalarRow>
</CollapsibleSection>

<CollapsibleSection title="Look">
      <ScalarRow label="Viewport">
        <select
          className="property-editor-input"
          value={props.tab.areaLookMode}
          onChange={(e) => { props.tab.setAreaLookMode(e.target.value as AreaLookMode); setTick((n) => n + 1); }}
        >
          <option value="editor">Editor lighting</option>
          <option value="day">Area by day (sun)</option>
          <option value="night">Area by night (moon)</option>
        </select>
      </ScalarRow>
      <div className="git-instance-properties-editor__hint">
        {props.tab.areaLookMode === 'editor'
          ? 'Lit evenly for editing. Pick day or night to see the ambient, sun and fog below as the game draws them.'
          : `Showing the ${props.tab.areaLookMode === 'night' ? 'Moon' : 'Sun'} settings; edits show as you make them.${area.isNight ? ' The area starts at night.' : ''}`}
      </div>
</CollapsibleSection>

<CollapsibleSection title="Sun" defaultOpen={false}>
      <ScalarRow label="Ambient">
        <DwordColorField value={area.sunAmbientColor} onChange={(value) => { area.sunAmbientColor = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Diffuse">
        <DwordColorField value={area.sunDiffuseColor} onChange={(value) => { area.sunDiffuseColor = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Fog Color">
        <DwordColorField value={area.sunFogColor} onChange={(value) => { area.sunFogColor = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Fog On">
        <BoolField value={area.sunFogOn} onChange={(value) => { area.sunFogOn = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Fog Near">
        <NumberField value={area.sunFogNear} step="0.1" onChange={(value) => { area.sunFogNear = value; mark("sunFogNear"); }} />
      </ScalarRow>
      <ScalarRow label="Fog Far">
        <NumberField value={area.sunFogFar} step="0.1" onChange={(value) => { area.sunFogFar = value; mark("sunFogFar"); }} />
      </ScalarRow>
      <ScalarRow label="Shadows">
        <BoolField value={area.sunShadows} onChange={(value) => { area.sunShadows = value; mark(); }} />
      </ScalarRow>
</CollapsibleSection>

<CollapsibleSection title="Moon" defaultOpen={false}>
      <ScalarRow label="Ambient">
        <DwordColorField value={area.moonAmbientColor} onChange={(value) => { area.moonAmbientColor = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Diffuse">
        <DwordColorField value={area.moonDiffuseColor} onChange={(value) => { area.moonDiffuseColor = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Fog Color">
        <DwordColorField value={area.moonFogColor} onChange={(value) => { area.moonFogColor = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Fog On">
        <BoolField value={area.moonFogOn} onChange={(value) => { area.moonFogOn = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Fog Near">
        <NumberField value={area.moonFogNear} step="0.1" onChange={(value) => { area.moonFogNear = value; mark("moonFogNear"); }} />
      </ScalarRow>
      <ScalarRow label="Fog Far">
        <NumberField value={area.moonFogFar} step="0.1" onChange={(value) => { area.moonFogFar = value; mark("moonFogFar"); }} />
      </ScalarRow>
      <ScalarRow label="Shadows">
        <BoolField value={area.moonShadows} onChange={(value) => { area.moonShadows = value; mark(); }} />
      </ScalarRow>
</CollapsibleSection>

<CollapsibleSection title="Weather" defaultOpen={false}>
      <ScalarRow label="Chance Rain">
        <NumberField value={area.chanceRain} onChange={(value) => { area.chanceRain = value; mark("chanceRain"); }} />
      </ScalarRow>
      <ScalarRow label="Chance Snow">
        <NumberField value={area.chanceSnow} onChange={(value) => { area.chanceSnow = value; mark("chanceSnow"); }} />
      </ScalarRow>
      <ScalarRow label="Chance Lightning">
        <NumberField value={area.chanceLightning} onChange={(value) => { area.chanceLightning = value; mark("chanceLightning"); }} />
      </ScalarRow>
      <ScalarRow label="Wind Power">
        <NumberField value={area.windPower} onChange={(value) => { area.windPower = value; mark("windPower"); }} />
      </ScalarRow>
</CollapsibleSection>

<CollapsibleSection title="Grass" defaultOpen={false}>
      <ScalarRow label="Density">
        <NumberField value={area.grassDensity} step="0.01" onChange={(value) => { area.grassDensity = value; mark("grassDensity"); }} />
      </ScalarRow>
      <ScalarRow label="Texture">
        <TextField value={area.grassTexName} maxLength={16} onChange={(value) => { area.grassTexName = value; mark("grassTex"); }} />
      </ScalarRow>
      <ScalarRow label="Ambient">
        <DwordColorField value={area.grassAmbient} onChange={(value) => { area.grassAmbient = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Diffuse">
        <DwordColorField value={area.grassDiffuse} onChange={(value) => { area.grassDiffuse = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Prob LL">
        <NumberField value={area.grassProbLL} step="0.01" onChange={(value) => { area.grassProbLL = value; mark("grassProbLL"); }} />
      </ScalarRow>
      <ScalarRow label="Prob LR">
        <NumberField value={area.grassProbLR} step="0.01" onChange={(value) => { area.grassProbLR = value; mark("grassProbLR"); }} />
      </ScalarRow>
      <ScalarRow label="Prob UL">
        <NumberField value={area.grassProbUL} step="0.01" onChange={(value) => { area.grassProbUL = value; mark("grassProbUL"); }} />
      </ScalarRow>
      <ScalarRow label="Prob UR">
        <NumberField value={area.grassProbUR} step="0.01" onChange={(value) => { area.grassProbUR = value; mark("grassProbUR"); }} />
      </ScalarRow>
      <ScalarRow label="Quad Size">
        <NumberField value={area.grassQuadSize} step="0.01" onChange={(value) => { area.grassQuadSize = value; mark("grassQuadSize"); }} />
      </ScalarRow>
</CollapsibleSection>

<CollapsibleSection title="Map" defaultOpen={false}>
      <AreaMapPreview tab={props.tab} revision={tick} />
      <div className="git-instance-properties-editor__object-actions">
        <button className="git-instance-properties-editor__action-btn" onClick={() => { void props.tab.generateAreaMapFromWalkmesh().then(() => setTick((n) => n + 1)); }} title="Draw the map image: a picture of the rooms from above with the walkable floor from their walkmeshes laid over it, and set the fields below to match. Undo brings back the old ones.">Generate from Walkmesh</button>
        <select
          className="git-instance-properties-editor__action-btn"
          value=""
          title="Generate the map turned so this way is up"
          onChange={(e) => { if(e.target.value !== ''){ void props.tab.generateAreaMapFromWalkmesh(Number(e.target.value)).then(() => setTick((n) => n + 1)); } }}
        >
          <option value="">Generate turned…</option>
          <option value="0">+Y up (North Axis 0)</option>
          <option value="1">−Y up (North Axis 1)</option>
          <option value="2">−X up (North Axis 2)</option>
          <option value="3">+X up (North Axis 3)</option>
        </select>
      </div>
      {props.tab.mapNotice ? <div className="git-instance-properties-editor__hint">{props.tab.mapNotice}</div> : null}
      <ScalarRow label="Map Res X">
        <NumberField value={map.mapResX} onChange={(value) => { map.setResX(value); mark("mapResX"); }} />
      </ScalarRow>
      <ScalarRow label="Map Zoom">
        <NumberField value={map.mapZoom} step="0.01" onChange={(value) => { map.mapZoom = value; mark("mapZoom"); }} />
      </ScalarRow>
      <ScalarRow label="North Axis">
        <NumberField value={map.northAxis} onChange={(value) => { map.northAxis = value; mark("northAxis"); }} />
      </ScalarRow>
      <ScalarRow label="World Pt1 X">
        <NumberField value={map.worldPt1X} step="0.01" onChange={(value) => { map.worldPt1X = value; mark("worldPt1X"); }} />
      </ScalarRow>
      <ScalarRow label="World Pt1 Y">
        <NumberField value={map.worldPt1Y} step="0.01" onChange={(value) => { map.worldPt1Y = value; mark("worldPt1Y"); }} />
      </ScalarRow>
      <ScalarRow label="World Pt2 X">
        <NumberField value={map.worldPt2X} step="0.01" onChange={(value) => { map.worldPt2X = value; mark("worldPt2X"); }} />
      </ScalarRow>
      <ScalarRow label="World Pt2 Y">
        <NumberField value={map.worldPt2Y} step="0.01" onChange={(value) => { map.worldPt2Y = value; mark("worldPt2Y"); }} />
      </ScalarRow>
      <ScalarRow label="Map Pt1 X">
        <NumberField value={map.mapPt1X} step="0.01" onChange={(value) => { map.mapPt1X = value; mark("mapPt1X"); }} />
      </ScalarRow>
      <ScalarRow label="Map Pt1 Y">
        <NumberField value={map.mapPt1Y} step="0.01" onChange={(value) => { map.mapPt1Y = value; mark("mapPt1Y"); }} />
      </ScalarRow>
      <ScalarRow label="Map Pt2 X">
        <NumberField value={map.mapPt2X} step="0.01" onChange={(value) => { map.mapPt2X = value; mark("mapPt2X"); }} />
      </ScalarRow>
      <ScalarRow label="Map Pt2 Y">
        <NumberField value={map.mapPt2Y} step="0.01" onChange={(value) => { map.mapPt2Y = value; mark("mapPt2Y"); }} />
      </ScalarRow>
</CollapsibleSection>

<CollapsibleSection title="Rooms" defaultOpen={false}>
      <div className="git-instance-properties-editor__object-actions">
        <button
          className="git-instance-properties-editor__action-btn"
          onClick={() => void props.tab.generateRoomVisibility()}
          title="Work out which rooms each room sees (the VIS), made to match the shipped areas: the rooms it shares a doorway with, and rooms both in line through the doorways and in sight past the room geometry. Rooms without doorways are placed by sight and distance. Replaces every room's list (undo brings it back)."
        >Generate VIS from Doorways</button>
        {props.tab.visPreviewRoom ? (
          <button className="git-instance-properties-editor__action-btn" onClick={() => props.tab.previewRoomVisibility()} title="Show every room in the viewport again">
            Stop VIS Preview
          </button>
        ) : null}
      </div>
      {props.tab.visNotice ? <div className="git-instance-properties-editor__hint">{props.tab.visNotice}</div> : null}
      {area.rooms.length === 0 ? (
        <div className="git-instance-properties-editor__empty-state">No rooms. Use Add Room from the toolbar.</div>
      ) : (
        area.rooms.map((room, index) => {
          const visible = area.getRoomVisibility(room.roomName);
          const visibleSet = new Set(visible.map((n) => n.toLocaleLowerCase()));
          return (
            <div key={`${room.roomName}-${index}`} className="property-editor-room-block">
              <div className="property-editor-room-row">
                <button
                  type="button"
                  className="property-editor-room-row__name"
                  onClick={() => props.tab.selectGameObject(room)}
                  title="Select room in Object tab"
                >
                  {room.roomName || `(room ${index})`}
                </button>
                <label className="property-editor-room-row__field">
                  Env
                  <NumberField
                    value={room.envAudio}
                    onChange={(value) => {
                      room.setEnvAudio(value);
                      mark(`room-env-${index}`);
                    }}
                  />
                </label>
                <label className="property-editor-room-row__field">
                  Amb
                  <NumberField
                    value={room.ambientScale}
                    step="0.01"
                    onChange={(value) => {
                      room.setAmbientScale(value);
                      mark(`room-amb-${index}`);
                    }}
                  />
                </label>
              </div>
              <div className="git-instance-properties-editor__hint">VIS visible from this room</div>
              <div className="git-instance-properties-editor__actions">
                <button onClick={() => {
                  area.ensureLayout();
                  area.rooms.forEach((other) => area.setRoomVisibilityLink(room.roomName, other.roomName, true));
                  area.syncLayoutAndVisInMemory();
                  mark();
                  props.tab.applyRoomVisPreview();
                }}>Select all</button>
                <button onClick={() => {
                  area.ensureLayout();
                  area.rooms.forEach((other) => area.setRoomVisibilityLink(room.roomName, other.roomName, false));
                  area.syncLayoutAndVisInMemory();
                  mark();
                  props.tab.applyRoomVisPreview();
                }}>Clear</button>
                <button
                  aria-pressed={props.tab.visPreviewRoom === room.roomName.toLowerCase()}
                  onClick={() => props.tab.previewRoomVisibility(
                    props.tab.visPreviewRoom === room.roomName.toLowerCase() ? undefined : room.roomName)}
                  title="Show only the rooms seen from this one in the viewport, as the game draws them with the player standing here"
                >{props.tab.visPreviewRoom === room.roomName.toLowerCase() ? 'Stop Preview' : 'Preview'}</button>
              </div>
              {area.rooms.map((other, j) => {
                const linked = visibleSet.has(other.roomName.toLocaleLowerCase());
                return (
                  <label key={`vis-${index}-${j}`} className="property-editor-row">
                    <input
                      type="checkbox"
                      className="property-editor-checkbox"
                      checked={linked}
                      onChange={(e) => {
                        area.ensureLayout();
                        area.setRoomVisibilityLink(room.roomName, other.roomName, e.target.checked);
                        area.syncLayoutAndVisInMemory();
                        mark();
                        props.tab.applyRoomVisPreview();
                      }}
                    />
                    <span className="property-editor-label">{other.roomName}</span>
                  </label>
                );
              })}
            </div>
          );
        })
      )}
</CollapsibleSection>

<CollapsibleSection title="MiniGame" defaultOpen={false}>
      {!miniGame ? (
        <div className="git-instance-properties-editor__empty-state">
          <div>No MiniGame</div>
          <button
            type="button"
            className="forge-btn"
            onClick={() => {
              if(!area) return;
              area.miniGame = ForgeMiniGame.createDefault(KotOR.MiniGameType.SWOOPRACE);
              mark();
            }}
          >
            Add MiniGame
          </button>
        </div>
      ) : (
        <>
          <ScalarRow label="Type">
            <select
              className="property-editor-input"
              value={miniGame.type}
              onChange={(e) => {
                miniGame.type = parseInt(e.target.value, 10) as KotOR.MiniGameType;
                mark("mg-type");
              }}
            >
              <option value={KotOR.MiniGameType.SWOOPRACE}>Swoop (1)</option>
              <option value={KotOR.MiniGameType.TURRET}>Turret (2)</option>
            </select>
          </ScalarRow>
          <div className="git-instance-properties-editor__hint">
            MovementPerSec defaults differ by type (swoop ≈ 6, turret ≈ 90); existing values are not overwritten.
          </div>
          <ScalarRow label="Bump Plane">
            <NumberField type={GFFDataType.DWORD} value={miniGame.bumpPlane} onChange={(value) => { miniGame.bumpPlane = value; mark("mg-bumpPlane"); }} />
          </ScalarRow>
          <ScalarRow label="Camera View Angle">
            <NumberField value={miniGame.cameraViewAngle} step="0.01" onChange={(value) => { miniGame.cameraViewAngle = value; mark("mg-cameraViewAngle"); }} />
          </ScalarRow>
          <ScalarRow label="DOF">
            <NumberField type={GFFDataType.DWORD} value={miniGame.dof} onChange={(value) => { miniGame.dof = value; mark("mg-dof"); }} />
          </ScalarRow>
          <ScalarRow label="Do Bumping">
            <BoolField value={!!miniGame.doBumping} onChange={(value) => { miniGame.doBumping = value ? 1 : 0; mark(); }} />
          </ScalarRow>
          <ScalarRow label="Far Clip">
            <NumberField value={miniGame.farClip} step="0.01" onChange={(value) => { miniGame.farClip = value; mark("mg-farClip"); }} />
          </ScalarRow>
          <ScalarRow label="Near Clip">
            <NumberField value={miniGame.nearClip} step="0.01" onChange={(value) => { miniGame.nearClip = value; mark("mg-nearClip"); }} />
          </ScalarRow>
          <ScalarRow label="Lateral Accel">
            <NumberField value={miniGame.lateralAccel} step="0.01" onChange={(value) => { miniGame.lateralAccel = value; mark("mg-lateralAccel"); }} />
          </ScalarRow>
          <ScalarRow label="Movement / Sec">
            <NumberField value={miniGame.movementPerSec} step="0.01" onChange={(value) => { miniGame.movementPerSec = value; mark("mg-movementPerSec"); }} />
          </ScalarRow>
          <ScalarRow label="Music">
            <TextField value={miniGame.music || ''} maxLength={16} onChange={(value) => { miniGame.music = value; mark("mg-music"); }} />
          </ScalarRow>
          <ScalarRow label="Use Inertia">
            <BoolField value={!!miniGame.useInertia} onChange={(value) => { miniGame.useInertia = value ? 1 : 0; mark(); }} />
          </ScalarRow>
          {miniGame.type === KotOR.MiniGameType.TURRET && miniGame.player ? (
            <>
              <div className="git-instance-properties-editor__hint">
                Turret (Type 2): engine requires Player Camera when loading the player.
              </div>
              <ScalarRow label="Player Camera">
                <TextField
                  value={miniGame.player.cameraName || ''}
                  onChange={(value) => {
                    miniGame.player.cameraName = value;
                    mark("mg-player-camera");
                  }}
                />
              </ScalarRow>
              <ScalarRow label="Camera Rotate">
                <BoolField
                  value={!!miniGame.player.cameraRotate}
                  onChange={(value) => {
                    miniGame.player.cameraRotate = value ? 1 : 0;
                    mark();
                  }}
                />
              </ScalarRow>
            </>
          ) : null}
          {miniGame.mouse ? (
            <>
              <ScalarRow label="Mouse Axis X">
                <NumberField type={GFFDataType.DWORD} value={miniGame.mouse.axisX} onChange={(value) => {
                  miniGame.mouse!.axisX = value;
                  mark("mg-mouse-axisX");
                }} />
              </ScalarRow>
              <ScalarRow label="Mouse Axis Y">
                <NumberField type={GFFDataType.DWORD} value={miniGame.mouse.axisY} onChange={(value) => {
                  miniGame.mouse!.axisY = value;
                  mark("mg-mouse-axisY");
                }} />
              </ScalarRow>
              <ScalarRow label="Flip Axis X">
                <BoolField value={miniGame.mouse.flipAxisX} onChange={(value) => {
                  miniGame.mouse!.flipAxisX = value;
                  mark();
                }} />
              </ScalarRow>
              <ScalarRow label="Flip Axis Y">
                <BoolField value={miniGame.mouse.flipAxisY} onChange={(value) => {
                  miniGame.mouse!.flipAxisY = value;
                  mark();
                }} />
              </ScalarRow>
            </>
          ) : (
            <ScalarRow label="Mouse">
              <button
                type="button"
                className="forge-btn"
                onClick={() => {
                  miniGame.mouse = {
                    axisX: 0,
                    axisY: 0,
                    flipAxisX: false,
                    flipAxisY: false,
                  };
                  mark();
                }}
              >
                Add Mouse
              </button>
            </ScalarRow>
          )}
          <MiniGameNestedEditors miniGame={miniGame} mark={mark} />
        </>
      )}
</CollapsibleSection>

<CollapsibleSection title="Advanced" defaultOpen={false}>
      <div className="git-instance-properties-editor__hint">Expansion_List is empty on export (structural only).</div></CollapsibleSection>


    </div>
  );
};

const AudioPropertiesEditor = function(props: { tab: TabModuleEditorState }){
  const area = props.tab.module?.area;
  const [, setTick] = useState(0);
  const historyRevision = useHistoryRevision(props.tab);
  if(!area){
    return <div className="git-instance-properties-editor__empty-state">No area loaded.</div>;
  }
  const mark = (coalesceKey?: string) => {
    props.tab.updateFile(coalesceKey
      ? { coalesceKey, label: `Change Audio ${humanizeKey(coalesceKey)}` }
      : { label: 'Edit Audio Properties' });
    setTick((n) => n + 1);
  };
  const propsAudio = area.areaProperties;
  return (
    <div className="git-instance-properties-editor" key={historyRevision}>
      <div className="git-instance-properties-editor__header">Area Audio (GIT)</div>
      <ScalarRow label="Use Templates">
        <BoolField value={area.useTemplate} onChange={(value) => { area.useTemplate = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Music Day">
        <ForgeTwoDAIndexField table="ambientmusic" labelColumn="description" value={propsAudio.musicDay} onChange={(value) => { propsAudio.musicDay = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Music Night">
        <ForgeTwoDAIndexField table="ambientmusic" labelColumn="description" value={propsAudio.musicNight} onChange={(value) => { propsAudio.musicNight = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Music Battle">
        <ForgeTwoDAIndexField table="ambientmusic" labelColumn="description" value={propsAudio.musicBattle} onChange={(value) => { propsAudio.musicBattle = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Music Delay">
        <NumberField value={propsAudio.musicDelay} onChange={(value) => { propsAudio.musicDelay = value; mark("musicDelay"); }} />
      </ScalarRow>
      <ScalarRow label="Ambient Day">
        <ForgeTwoDAIndexField table="ambientsound" value={propsAudio.ambientSndDay} onChange={(value) => { propsAudio.ambientSndDay = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Ambient Night">
        <ForgeTwoDAIndexField table="ambientsound" value={propsAudio.ambientSndNight} onChange={(value) => { propsAudio.ambientSndNight = value; mark(); }} />
      </ScalarRow>
      <ScalarRow label="Day Volume">
        <NumberField value={propsAudio.ambientSndDayVol} onChange={(value) => { propsAudio.ambientSndDayVol = value; mark("dayVol"); }} />
      </ScalarRow>
      <ScalarRow label="Night Volume">
        <NumberField value={propsAudio.ambientSndNitVol} onChange={(value) => { propsAudio.ambientSndNitVol = value; mark("nitVol"); }} />
      </ScalarRow>
      <ScalarRow label="Env Audio">
        <ForgeTwoDAIndexField table="soundeax" value={propsAudio.envAudio} onChange={(value) => { propsAudio.envAudio = value; mark(); }} />
      </ScalarRow>
    </div>
  );
};

const MODULE_SCRIPT_FIELDS: Array<{ key: 'Mod_OnAcquirItem'|'Mod_OnActvtItem'|'Mod_OnClientEntr'|'Mod_OnClientLeav'|'Mod_OnHeartbeat'|'Mod_OnModLoad'|'Mod_OnModStart'|'Mod_OnPlrDeath'|'Mod_OnPlrDying'|'Mod_OnPlrLvlUp'|'Mod_OnPlrRest'|'Mod_OnSpawnBtnDn'|'Mod_OnUnAqreItem'|'Mod_OnUsrDefined'; label: string }> = [
  { key: 'Mod_OnModLoad', label: 'OnModLoad' },
  { key: 'Mod_OnModStart', label: 'OnModStart' },
  { key: 'Mod_OnClientEntr', label: 'OnClientEnter' },
  { key: 'Mod_OnClientLeav', label: 'OnClientLeave' },
  { key: 'Mod_OnHeartbeat', label: 'OnHeartbeat' },
  { key: 'Mod_OnAcquirItem', label: 'OnAcquireItem' },
  { key: 'Mod_OnUnAqreItem', label: 'OnUnAcquireItem' },
  { key: 'Mod_OnActvtItem', label: 'OnActivateItem' },
  { key: 'Mod_OnPlrDeath', label: 'OnPlayerDeath' },
  { key: 'Mod_OnPlrDying', label: 'OnPlayerDying' },
  { key: 'Mod_OnPlrLvlUp', label: 'OnPlayerLevelUp' },
  { key: 'Mod_OnPlrRest', label: 'OnPlayerRest' },
  { key: 'Mod_OnSpawnBtnDn', label: 'OnSpawnBtnDown' },
  { key: 'Mod_OnUsrDefined', label: 'OnUserDefined' },
];

const ModulePropertiesEditor = function(props: { tab: TabModuleEditorState }){
  const module = props.tab.module;
  const [, setTick] = useState(0);
  const historyRevision = useHistoryRevision(props.tab);
  if(!module){
    return <div className="git-instance-properties-editor__empty-state">No module loaded.</div>;
  }
  const mark = (coalesceKey?: string) => {
    props.tab.updateFile(coalesceKey
      ? { coalesceKey, label: `Change Module ${humanizeKey(coalesceKey)}` }
      : { label: 'Edit Module Properties' });
    setTick((n) => n + 1);
  };
  const refreshUi = () => setTick((n) => n + 1);
  const time = module.timeManager;
  const area = module.area;
  const objects: ForgeGameObject[] = area ? [
    ...area.cameras, ...area.creatures, ...area.doors, ...area.encounters,
    ...area.items, ...area.placeables, ...area.sounds, ...area.stores,
    ...area.triggers, ...area.waypoints,
  ] : [];
  const tagCounts = new Map<string, number>();
  objects.forEach((object) => {
    const tag = String((object as any).tag || '').trim().toLowerCase();
    if(tag) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
  });
  const duplicateTags = Array.from(tagCounts.entries()).filter(([, count]) => count > 1);
  const missingTemplates = objects.filter((object) =>
    object.templateResType !== KotOR.ResourceTypes.NA && !String(object.templateResRef || '').trim()
  );
  const layoutRooms = new Set((area?.layout?.rooms || []).map((room) => room.name.toLowerCase()));
  const roomsWithoutLayout = (area?.rooms || []).filter((room) => !layoutRooms.has(room.roomName.toLowerCase()));
  return (
    <div className="git-instance-properties-editor" key={historyRevision}>
      <div className="git-instance-properties-editor__header">Module (IFO)</div>

      <CollapsibleSection title="Diagnostics">
        {duplicateTags.length === 0 && missingTemplates.length === 0 && roomsWithoutLayout.length === 0 ? (
          <div className="git-instance-properties-editor__hint">No module diagnostics.</div>
        ) : (
          <ul>
            {duplicateTags.map(([tag, count]) => <li key={`tag-${tag}`}>Duplicate tag “{tag}” ({count})</li>)}
            {missingTemplates.map((object) => <li key={`template-${object.uuid}`}>{object.getEditorName()}: missing TemplateResRef</li>)}
            {roomsWithoutLayout.map((room) => <li key={`layout-${room.uuid}`}>{room.roomName}: missing layout entry</li>)}
          </ul>
        )}
      </CollapsibleSection>

      <CollapsibleSection title="Identity">
      <ScalarRow label="Name">
        <CExoLocStringEditor value={module.name} onChange={(value) => { module.name = value; mark("mod-name"); }} />
      </ScalarRow>
      <ScalarRow label="Description">
        <CExoLocStringEditor value={module.description} onChange={(value) => { module.description = value; mark("mod-description"); }} />
      </ScalarRow>
      <ScalarRow label="Tag">
        <TextField value={module.tag} onChange={(value) => { module.tag = value; mark("mod-tag"); }} />
      </ScalarRow>
      <ScalarRow label="VO ID">
        <TextField value={module.voId} onChange={(value) => { module.voId = value; mark("voId"); }} />
      </ScalarRow>
      <ScalarRow label="Start Movie">
        <TextField value={module.startMovie} maxLength={16} onChange={(value) => { module.startMovie = value; mark("startMovie"); }} />
      </ScalarRow>
      <ScalarRow label="Entry Area">
        <TextField value={module.entryArea} maxLength={16} onChange={(value) => { module.entryArea = value; mark("entryArea"); }} />
      </ScalarRow>
      <ScalarRow label="XP Scale">
        <NumberField value={module.xpScale} onChange={(value) => { module.xpScale = value; mark("xpScale"); }} />
      </ScalarRow>
      <ScalarRow label="Mod ID">
        <input className="property-editor-input" type="text" readOnly value={bytesToHex(module.id)} title="Toolset GUID (read-only)" />
      </ScalarRow>
      <ScalarRow label="Version">
        <NumberField value={module.version} onChange={(value) => { module.version = value; mark("mod-version"); }} />
      </ScalarRow>
      <ScalarRow label="Creator ID">
        <NumberField value={module.creatorId} onChange={(value) => { module.creatorId = value; mark("mod-creatorId"); }} />
      </ScalarRow>
      <ScalarRow label="Expansion Pack">
        <NumberField value={module.expansionPack} onChange={(value) => { module.expansionPack = value; mark("expansionPack"); }} />
      </ScalarRow>
      <ScalarRow label="Hak">
        <TextField value={module.hak} onChange={(value) => { module.hak = value; mark("hak"); }} />
      </ScalarRow>
      <ScalarRow label="Is Save Game">
        <BoolField value={module.isSaveGame} onChange={(value) => { module.isSaveGame = value; mark(); }} />
      </ScalarRow>
</CollapsibleSection>

<CollapsibleSection title="Calendar">
      <ScalarRow label="Start Year">
        <NumberField value={time.year} onChange={(value) => { time.year = value; mark("startYear"); }} />
      </ScalarRow>
      <ScalarRow label="Start Month">
        <NumberField value={time.month} onChange={(value) => { time.month = value; mark("startMonth"); }} />
      </ScalarRow>
      <ScalarRow label="Start Day">
        <NumberField value={time.day} onChange={(value) => { time.day = value; mark("startDay"); }} />
      </ScalarRow>
      <ScalarRow label="Start Hour">
        <NumberField value={time.hour} onChange={(value) => { time.hour = value; mark("startHour"); }} />
      </ScalarRow>
      <ScalarRow label="Min Per Hour">
        <NumberField value={time.minutesPerHour} onChange={(value) => { time.minutesPerHour = value; mark("minPerHour"); }} />
      </ScalarRow>
      <ScalarRow label="Dawn Hour">
        <NumberField value={module.dawnHour} onChange={(value) => {
          module.dawnHour = value;
          module.timeManager.dawnHour = value;
          mark("dawnHour");
        }} />
      </ScalarRow>
      <ScalarRow label="Dusk Hour">
        <NumberField value={module.duskHour} onChange={(value) => {
          module.duskHour = value;
          module.timeManager.duskHour = value;
          mark("duskHour");
        }} />
      </ScalarRow>
</CollapsibleSection>

<CollapsibleSection title="Entry Point">
      <ScalarRow label="Entry X">
        <NumberField value={module.entryX} step="0.01" onChange={(value) => { module.entryX = value; mark("entryX"); props.tab.updateEntryMarker(); }} />
      </ScalarRow>
      <ScalarRow label="Entry Y">
        <NumberField value={module.entryY} step="0.01" onChange={(value) => { module.entryY = value; mark("entryY"); props.tab.updateEntryMarker(); }} />
      </ScalarRow>
      <ScalarRow label="Entry Z">
        <NumberField value={module.entryZ} step="0.01" onChange={(value) => { module.entryZ = value; mark("entryZ"); props.tab.updateEntryMarker(); }} />
      </ScalarRow>
      <ScalarRow label="Entry Dir X">
        <NumberField value={module.entryDirectionX} step="0.01" onChange={(value) => { module.entryDirectionX = value; mark("entryDirX"); props.tab.updateEntryMarker(); }} />
      </ScalarRow>
      <ScalarRow label="Entry Dir Y">
        <NumberField value={module.entryDirectionY} step="0.01" onChange={(value) => { module.entryDirectionY = value; mark("entryDirY"); props.tab.updateEntryMarker(); }} />
      </ScalarRow>
      <PropertyRow style={{ flexWrap: "wrap", gap: 4 }}>
        <button className="forge-btn" onClick={() => { props.tab.setEntryFromSelection(); mark(); }}>Set entry from selection</button>
        <button className="forge-btn" onClick={() => { props.tab.setEntryFromCamera(); mark(); }}>Set entry from camera</button>
        <button className="forge-btn" onClick={() => { props.tab.focusEntryMarker(); }}>Focus entry</button>
        <button className="forge-btn" onClick={() => { props.tab.placeWaypointAtEntry(); mark(); }}>Place waypoint at entry</button>
      </PropertyRow>
      <PropertyRow style={{ flexWrap: "wrap", gap: 4 }}>
        <button
          className="forge-btn"
          onClick={() => {
            if(!props.tab.setPreviewWarpFromSelection()){
              notifyError("Select a waypoint with a Tag to pin as preview warp.");
            }else{
              refreshUi();
            }
          }}
        >
          Pin preview warp from selection
        </button>
        <button
          className="forge-btn"
          disabled={!props.tab.previewWarpWaypointTag}
          onClick={() => { props.tab.clearPreviewWarp(); refreshUi(); }}
        >
          Clear preview warp
        </button>
      </PropertyRow>
      {props.tab.previewWarpWaypointTag ? (
        <div className="property-editor-hint">Preview warp: {props.tab.previewWarpWaypointTag}</div>
      ) : null}
</CollapsibleSection>

<CollapsibleSection title="Scripts">
      {MODULE_SCRIPT_FIELDS.map((field) => (
        <ScalarRow key={field.key} label={field.label}>
          <ScriptSlotField
            event={field.label}
            owner={module.tag || area?.getLayoutResRef?.() || 'mod'}
            value={module.scriptResRefs.get(field.key) || ""}
            onChange={(value) => { module.scriptResRefs.set(field.key, value); mark(); }}
          />
        </ScalarRow>
      ))}</CollapsibleSection>


    </div>
  );
};