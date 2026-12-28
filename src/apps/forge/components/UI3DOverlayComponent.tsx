import React, { useEffect, useState } from "react"
import { UI3DRenderer } from "@apps/forge/UI3DRenderer";
import type * as KotOR from "@apps/forge/KotOR";
import type { TabModuleEditorState } from "@apps/forge/states/tabs/TabModuleEditorState";
import { TabModuleEditorControlMode } from "@apps/forge/states/tabs/TabModuleEditorTypes";
import { ModuleEditorTabMode } from "@apps/forge/enum/ModuleEditorTabMode";
import { ForgeWaypoint } from "@apps/forge/module-editor/ForgeWaypoint";

/** Fly speed for the status strip: one decimal below 10 m/s, whole numbers above. */
function formatFlySpeed(speed: number): string {
  return speed < 10 ? speed.toFixed(1) : String(Math.round(speed));
}

export const UI3DOverlayComponent = function(props: { context: UI3DRenderer; tab?: TabModuleEditorState }){
  const ui3DRenderer = props.context;
  const tab = props.tab;
  const [camera, setCamera] = useState<KotOR.Gpu.PerspectiveCamera>(ui3DRenderer?.currentCamera);
  const [, refresh] = useState(0);

  const onAfterRender = () => {
    setCamera(ui3DRenderer.currentCamera);
  };

  useEffect(() => {
    if(tab){
      const update = () => refresh((value) => value + 1);
      tab.addEventListener('onSelectionChanged', update);
      tab.addEventListener('onControlModeChange', update);
      tab.addEventListener('onPreviewModeChange', update);
      tab.addEventListener('onPlaceStickyChange', update);
      tab.addEventListener('onKeymapHelpChange', update);
      tab.addEventListener('onPreviewSpawnModeChange', update);
      tab.addEventListener('onCursorChanged', update);
      tab.addEventListener('onPathChanged', update);
      ui3DRenderer.addEventListener('onMouseMove', update);
      ui3DRenderer.addEventListener('onFlyChange', update);
      tab.toolService.addEventListener('onSnapChanged', update);
      // The unsaved note follows the module's files, which undo and save change too.
      const files = [tab.file, tab.areFile, tab.gitFile].filter((file) => !!file?.addEventListener);
      files.forEach((file) => file.addEventListener('onSaveStateChanged', update));
      return () => {
        files.forEach((file) => file.removeEventListener('onSaveStateChanged', update));
        tab.removeEventListener('onSelectionChanged', update);
        tab.removeEventListener('onControlModeChange', update);
        tab.removeEventListener('onPreviewModeChange', update);
        tab.removeEventListener('onPlaceStickyChange', update);
        tab.removeEventListener('onKeymapHelpChange', update);
        tab.removeEventListener('onPreviewSpawnModeChange', update);
        tab.removeEventListener('onCursorChanged', update);
        tab.removeEventListener('onPathChanged', update);
        ui3DRenderer.removeEventListener('onMouseMove', update);
        ui3DRenderer.removeEventListener('onFlyChange', update);
        tab.toolService.removeEventListener('onSnapChanged', update);
      };
    }
    ui3DRenderer.addEventListener('onAfterRender', onAfterRender);
    return () => ui3DRenderer.removeEventListener('onAfterRender', onAfterRender);
  }, [tab, ui3DRenderer]);

  if(tab){
    const modeLabels: Record<number, string> = {
      [TabModuleEditorControlMode.SELECT]: 'Select (Q)',
      [TabModuleEditorControlMode.TRANSFORM_CONTROL]: 'Translate (W)',
      [TabModuleEditorControlMode.ROTATE_CONTROL]: 'Rotate (E)',
      [TabModuleEditorControlMode.ADD_GAME_OBJECT]: 'Place Object',
      [TabModuleEditorControlMode.PATH_EDIT]: 'Path (R)',
      [TabModuleEditorControlMode.WALKMESH_PAINT]: 'Paint Walkmesh (B)',
    };
    const pathing = tab.controlMode === TabModuleEditorControlMode.PATH_EDIT;
    const path = tab.module?.area?.path;
    const placing = tab.controlMode === TabModuleEditorControlMode.ADD_GAME_OBJECT;
    const previewing = tab.tabMode === ModuleEditorTabMode.PREVIEW;
    const multiCount = tab.selectedGameObjects.length;
    const snap = tab.toolService.getSnap();
    const snapParts = [
      snap.positionEnabled ? `${snap.positionStep}m` : '',
      snap.angleEnabled ? `${snap.angleStep}°` : '',
    ].filter(Boolean);
    const snapLabel = snapParts.length ? snapParts.join(' / ') : 'off';
    const cursor = tab.cursorWorld;
    // Each file that differs from the last save (a path-only edit reads "PTH").
    const unsaved: string[] = tab.file?.unsaved_changes || tab.areFile?.unsaved_changes || tab.gitFile?.unsaved_changes
      ? tab.unsavedFileTypes()
      : [];
    const spawnLabel = tab.previewSpawnMode === 'camera'
      ? 'Camera'
      : tab.previewSpawnMode === 'waypoint'
        ? (tab.previewWarpWaypointTag || tab.getPreviewSpawnWaypointTag() || 'Waypoint')
        : 'Entry';
    const spawnTitle = tab.previewSpawnMode === 'waypoint'
      ? (tab.previewWarpWaypointTag
        ? `Preview warp: ${tab.previewWarpWaypointTag} (click to cycle spawn mode)`
        : 'Spawn at selected waypoint (pin a warp for a stable tag)')
      : 'Cycle preview spawn (entry / camera / waypoint)';
    const canPinWarp = tab.selectedGameObject instanceof ForgeWaypoint
      && !!String(tab.selectedGameObject.tag || '').trim();
    return (
      <div className="info-overlay module-editor-overlay">
        <b>{previewing ? 'Playable Preview (Esc to exit)' : modeLabels[tab.controlMode]}</b><br />
        {previewing && <span>GameState.module is live — walk and interact in the area</span>}
        {!previewing && placing && !tab.hasPlacementChoice() && (
          <>
            <span>Pick a blueprint in Assets to place</span><br />
            <span>Esc: cancel</span>
          </>
        )}
        {!previewing && placing && tab.hasPlacementChoice() && (
          <>
            <span>{tab.selectedGameObjectType}{tab.selectedBlueprintResRef ? `: ${tab.selectedBlueprintResRef}` : ''}</span><br />
            {tab.previewAimed ? (
              <span style={{ color: tab.previewValid ? '#66ff88' : '#ff6666' }}>
                {tab.previewValid ? 'Valid placement' : 'Invalid placement'}
              </span>
            ) : (
              <span>Point at the floor to place</span>
            )}<br />
            <span>
              Sticky place: {tab.placeSticky ? 'ON' : 'OFF'} (T) · Shift+click places one
            </span><br />
            <span>Esc: cancel</span>
          </>
        )}
        {!previewing && pathing && (
          <>
            <span>
              {path ? `${path.points.length} points · ${path.links.length} links` : 'No path'}
              {tab.selectedPathPoint >= 0 ? ` · Point ${tab.selectedPathPoint}` : ''}
            </span><br />
            <span>Click floor: add point{tab.selectedPathPoint >= 0 ? ' linked to the selected one' : ''} · Ctrl+click: add unlinked</span><br />
            <span>Click point: select · Shift+click point: link / unlink · Drag handle: move</span><br />
            <span>Delete: remove point · Esc: deselect, then exit · Module &gt; Generate Area Path: build from the walkmesh</span>
            {tab.pathNotice && (<><br /><span>{tab.pathNotice}</span></>)}
          </>
        )}
        {!previewing && !placing && !pathing && multiCount > 1 && (
          <span>{multiCount} objects selected</span>
        )}
        {!previewing && !placing && !pathing && multiCount <= 1 && tab.selectedGameObject && (
          <span>{tab.selectedGameObject.getEditorName()}</span>
        )}
        {!previewing && (
          <div className="module-editor-status-strip">
            {ui3DRenderer.orbitControls?.flying
              ? `Flying ${formatFlySpeed(ui3DRenderer.orbitControls.flySpeed)} m/s (wheel to change) · `
              : ''}
            {cursor ? (
              <span className="module-editor-status-strip__cursor" title="Floor point under the cursor (metres)">
                {`X ${cursor.x.toFixed(2)}  Y ${cursor.y.toFixed(2)}  Z ${cursor.z.toFixed(2)} · `}
              </span>
            ) : null}
            Snap {snapLabel} · Sel {Math.max(multiCount, tab.selectedGameObject ? 1 : 0)}
            {placing && tab.placeSticky ? ' · Sticky' : ''}
            {unsaved.length ? ` · Unsaved ${unsaved.join('/')}` : ''}
            {' · '}
            <button
              type="button"
              className="module-editor-status-strip__link"
              onClick={() => tab.cyclePreviewSpawnMode()}
              title={spawnTitle}
            >
              {tab.previewWarpWaypointTag && tab.previewSpawnMode === 'waypoint'
                ? `Warp ${spawnLabel}`
                : `Spawn ${spawnLabel}`}
            </button>
            {canPinWarp ? (
              <>
                {' · '}
                <button
                  type="button"
                  className="module-editor-status-strip__link"
                  onClick={() => tab.setPreviewWarpFromSelection()}
                  title="Pin selected waypoint as non-permanent preview warp"
                >
                  Pin warp
                </button>
              </>
            ) : null}
            {tab.previewWarpWaypointTag ? (
              <>
                {' · '}
                <button
                  type="button"
                  className="module-editor-status-strip__link"
                  onClick={() => tab.clearPreviewWarp()}
                  title="Clear pinned preview warp waypoint"
                >
                  Clear warp
                </button>
              </>
            ) : null}
            {' · ? help'}
          </div>
        )}
        {tab.showKeymapHelp && !previewing && (
          <div className="module-editor-keymap-help">
            <div><b>Keymap</b></div>
            <div>Q Select · W Move · E Rotate · A Place · R Path</div>
            <div>P Preview · Shift+P Play from camera · T Sticky place · F Focus · Shift+F Fit</div>
            <div>Right-click floor → Play From Here</div>
            <div>1–7 / 0 Camera views · Esc Deselect / Cancel / Exit preview</div>
            <div>Delete Remove · Ctrl+D Duplicate · Ctrl+C/X/V Copy/Cut/Paste</div>
            <div>Ctrl+A Select all · Ctrl+Click Toggle select · End Drop to floor</div>
            <div>[ / ] Rotate by the snap angle · Shift+[ / ] Rotate 90°</div>
            <div>H Hide selection · Alt+H Show all hidden · Scene tree eye / lock per object</div>
            <div>Shift+Click additive select / one-shot place</div>
            <div>LMB Select/Marquee · Alt+LMB Orbit · MMB Pan · Wheel Zoom</div>
            <div>Hold RMB: fly · WASD move · Q/E down/up · Shift faster · Wheel speed</div>
            <div>? Toggle this help</div>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      {
        camera ? (
          <div className="info-overlay">
            <b>Camera</b><br />
            <span>Position - x: {camera.position.x.toFixed(4)}, y: {camera.position.y.toFixed(4)}, z: {camera.position.z.toFixed(4)}</span><br/>
            <span>Rotation - x: {camera.quaternion.x.toFixed(4)}, y: {camera.quaternion.y.toFixed(4)}, z: {camera.quaternion.z.toFixed(4)}, w: {camera.quaternion.w.toFixed(4)}</span><br/>
          </div>
        ) : <></>
      }
    </>
  )
}
