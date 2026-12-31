import { notifyError } from "@apps/forge/messages/ForgeMessages";
import { PropertyRow } from "@apps/forge/components/PropertyRow";
import React, { useState } from "react";
import { TabModelViewerState, TabModelViewerStateEventListenerTypes } from "@apps/forge/states/tabs";
import { useEffectOnce } from "@apps/forge/helpers/useEffectOnce";

import { SceneGraphTreeView } from "@apps/forge/components/SceneGraphTreeView";
import type { SceneGraphNode } from "@apps/forge/SceneGraphNode";
import type { ContextMenuItem } from "@apps/forge/components/common/ContextMenu";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import { NodePropertiesPanel } from "@apps/forge/components/tabs/tab-model-viewer/panels/NodePropertiesPanel";
import { ModelSection } from "@apps/forge/components/tabs/tab-model-viewer/panels/ModelSection";
import { CutSection } from "@apps/forge/components/tabs/tab-model-viewer/panels/CutSection";

import * as KotOR from "@apps/forge/KotOR";
import { ForgeSelect, ForgeInput } from "@apps/forge/components/ui";
import { UI3DRenderer } from "@apps/forge/UI3DRenderer";

export const ModelViewerSidebarComponent = function(props: any){
  const tab: TabModelViewerState = props.tab as TabModelViewerState;

  const [layouts, setLayouts] = useState<KotOR.IKEYEntry[]>([]);
  const [selectedLayout, setSelectedLayout] = useState<number>(tab.selectedLayoutIndex);

  const [cameraSpeed, setCameraSpeed] = useState<number>(UI3DRenderer.CameraMoveSpeed);

  const [selectedNode, setSelectedNode] = useState<KotOR.GpuOdysseyNode | undefined>(undefined);
  const [selectedModelNode, setSelectedModelNode] = useState<KotOR.OdysseyModelNode | undefined>(undefined);

  const [cameras, setCameras] = useState<{ name: string; camera: KotOR.Gpu.PerspectiveCamera; isMain: boolean }[]>([]);
  const [selectedCameraIndex, setSelectedCameraIndex] = useState<number>(0);
  const [cameraFov, setCameraFov] = useState<number>(tab.ui3DRenderer.camera?.fov ?? 50);
  const [keyframeEditorEnabled, setKeyframeEditorEnabled] = useState<boolean>(tab.keyframeEditorEnabled);
  const [trackOptions, setTrackOptions] = useState(tab.getEditableTracks());
  const [selectedTrackId, setSelectedTrackId] = useState<string>(tab.selectedTrack?.id ?? '');
  const [selectedKeyIndex, setSelectedKeyIndex] = useState<number>(tab.selectedKey?.keyIndex ?? -1);
  const [followCameraHook, setFollowCameraHook] = useState<boolean>(tab.followCameraHook);
  const [selectedCameraHookNode, setSelectedCameraHookNode] = useState<string>('');
  /** Bumped by each edit, so the panels show the model as it now stands. */
  const [, setEditCount] = useState(0);
  const onModelEdited = () => setEditCount((n) => n + 1);

  const onNodeSelect = function(node: KotOR.GpuOdysseyNode | undefined, modelNode: KotOR.OdysseyModelNode | undefined){
    setSelectedNode(node);
    setSelectedModelNode(modelNode);
  };

  const onEditorFileLoad = function(){
    const available = tab.getAvailableCameras();
    setCameras(available);
    setSelectedCameraIndex(0);
    setCameraFov(available[0]?.camera.fov ?? 50);
  };

  const onCameraChange = function(camera: KotOR.Gpu.PerspectiveCamera){
    setCameraFov(camera.fov);
  };

  const onKeyframeEditorChange = function(){
    const tracks = tab.getEditableTracks();
    setTrackOptions(tracks);
    setKeyframeEditorEnabled(tab.keyframeEditorEnabled);
    setSelectedTrackId(tab.selectedTrack?.id ?? '');
    setSelectedKeyIndex(tab.selectedKey?.keyIndex ?? -1);
    setFollowCameraHook(tab.followCameraHook);
  };

  useEffectOnce( () => {
    let keys: KotOR.IKEYEntry[] = [];
    let res_list = KotOR.KEYManager.Key.getFilesByResType(KotOR.ResourceTypes['lyt']);
    res_list.forEach( (res, index) => {
      keys.push(
        KotOR.KEYManager.Key.getFileKeyByRes(res)
      );
    });
    setLayouts(keys);

    tab.addEventListener<TabModelViewerStateEventListenerTypes>('onNodeSelect', onNodeSelect);
    tab.addEventListener('onEditorFileLoad', onEditorFileLoad);
    tab.addEventListener('onEditorFileLoad', onModelEdited);
    tab.addEventListener<TabModelViewerStateEventListenerTypes>('onModelEdited', onModelEdited);
    tab.addEventListener<TabModelViewerStateEventListenerTypes>('onCameraChange', onCameraChange);
    tab.addEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', onKeyframeEditorChange);
    tab.addEventListener<TabModelViewerStateEventListenerTypes>('onTrackSelectionChange', onKeyframeEditorChange);
    tab.addEventListener<TabModelViewerStateEventListenerTypes>('onKeySelectionChange', onKeyframeEditorChange);
    tab.addEventListener<TabModelViewerStateEventListenerTypes>('onKeyFramesChange', onKeyframeEditorChange);
    tab.addEventListener<TabModelViewerStateEventListenerTypes>('onAnimationChange', onKeyframeEditorChange);

    return () => {
      tab.removeEventListener('onNodeSelect', onNodeSelect);
      tab.removeEventListener('onEditorFileLoad', onEditorFileLoad);
      tab.removeEventListener('onCameraChange', onCameraChange);
      tab.removeEventListener('onEditorFileLoad', onModelEdited);
      tab.removeEventListener('onModelEdited', onModelEdited);
      tab.removeEventListener('onKeyframeEditorChange', onKeyframeEditorChange);
      tab.removeEventListener('onTrackSelectionChange', onKeyframeEditorChange);
      tab.removeEventListener('onKeySelectionChange', onKeyframeEditorChange);
      tab.removeEventListener('onKeyFramesChange', onKeyframeEditorChange);
      tab.removeEventListener('onAnimationChange', onKeyframeEditorChange);
    };
  });

  const onCameraSpeedChange = function(e: React.ChangeEvent<HTMLInputElement>){
    let value = parseFloat(e.target.value);
    if(isNaN(value)) value = 10;
    setCameraSpeed(value);
    UI3DRenderer.CameraMoveSpeed = value;
  };

  const onCameraSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const idx = parseInt(e.target.value);
    setSelectedCameraIndex(idx);
    const entry = cameras[idx];
    if (entry) {
      tab.setCamera(entry.camera);
      setCameraFov(entry.camera.fov);
    }
  };

  const onCameraFovChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseFloat(e.target.value);
    if (isNaN(value)) return;
    setCameraFov(value);
    const entry = cameras[selectedCameraIndex];
    if (entry) {
      tab.setCameraFov(entry.camera, value);
    }
  };

  const onLayoutSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const value = parseInt(e.target.value);
    tab.selectedLayoutIndex = value;
    setSelectedLayout(value);
  };

  const onBtnLoadLayout = (e: React.MouseEvent<HTMLButtonElement>) => {
    tab.loadLayout( layouts.find( key => key.resId == selectedLayout ) );
  };

  const onBtnDisposeLayout = (e: React.MouseEvent<HTMLButtonElement>) => {
    tab.disposeLayout();
  };

  const isMainCamera = cameras[selectedCameraIndex]?.isMain ?? true;
  const selectedTrack = trackOptions.find((track) => track.id === selectedTrackId);
  const selectedKey = selectedTrack && selectedKeyIndex >= 0 ? selectedTrack.keys[selectedKeyIndex] : undefined;

  const onFollowCameraHookChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const enabled = e.target.checked;
    setFollowCameraHook(enabled);
    tab.setFollowCameraHook(enabled);
  };

  /** The model node a scene row shows, if it's one of the edited model's own. */
  const ownNode = (row: SceneGraphNode): KotOR.OdysseyModelNode | undefined => {
    const modelNode = row?.data?.odysseyModelNode as KotOR.OdysseyModelNode | undefined;
    return tab.isOwnNode(modelNode) ? modelNode : undefined;
  };
  const report = (error: string | undefined) => { if (error) notifyError(error); };

  const nodeMenu = (row: SceneGraphNode): ContextMenuItem[] | undefined => {
    const node = ownNode(row);
    if (!node) return undefined;
    const isRoot = node === tab.odysseyModel?.rootNode;
    const kinds: [KotOR.NewNodeKind, string][] = [['dummy', 'Dummy'], ['light', 'Light'], ['emitter', 'Emitter'], ['reference', 'Reference']];
    return [
      { id: 'add', label: 'Add Child', submenu: kinds.map(([kind, label]) => ({ id: `add-${kind}`, label, onClick: () => report(tab.addNode(node, kind)) })) },
      { id: 'duplicate', label: 'Duplicate', disabled: isRoot, onClick: () => report(tab.duplicateNode(node)) },
      { id: 'sep1', separator: true },
      { id: 'cut', label: 'Cut', disabled: isRoot, onClick: () => report(tab.cutNode(node)) },
      { id: 'copy', label: 'Copy', disabled: isRoot, onClick: () => report(tab.copyNode(node)) },
      { id: 'paste', label: 'Paste as Child', disabled: !TabModelViewerState.nodeClipboard, onClick: () => report(tab.pasteNode(node)) },
      { id: 'sep2', separator: true },
      { id: 'delete', label: 'Delete', disabled: isRoot, onClick: () => report(tab.deleteNode(node)) },
    ];
  };

  const nodeDrag = {
    canDrag: (row: SceneGraphNode) => { const node = ownNode(row); return !!node && node !== tab.odysseyModel?.rootNode; },
    canDrop: (dragged: SceneGraphNode, target: SceneGraphNode) => {
      const node = ownNode(dragged);
      const parent = ownNode(target);
      return !!node && !!parent && !KotOR.isWithin(parent, node) && node.parent !== parent;
    },
    drop: (dragged: SceneGraphNode, target: SceneGraphNode) => {
      const node = ownNode(dragged);
      const parent = ownNode(target);
      if (node && parent) report(tab.reparentNode(node, parent));
    },
  };

  return (
    <div className="mvp-sidebar">
      <div className="mvp-scene-outliner">
        <div className="toolbar-header">
          <b>Scene</b>
        </div>
        <SceneGraphTreeView
          manager={tab.ui3DRenderer.sceneGraphManager}
          listStyle={{ height: '200px', overflow: 'auto' }}
          nodeMenu={nodeMenu}
          nodeDrag={nodeDrag}
        />
      </div>
      <div className="mvp-properties-scroll">
        <ModelSection tab={tab} />
        <CutSection tab={tab} />
        {selectedNode && selectedModelNode ? (
          <NodePropertiesPanel
            node={selectedNode}
            modelNode={selectedModelNode}
            tab={tab}
          />
        ) : (
          <div className="mvp-no-selection">
            <span>Select a node to view properties</span>
          </div>
        )}

        <SectionContainer name="Camera" collapsible>
          <ForgeSelect size="sm" aria-label="Camera" value={selectedCameraIndex} onChange={onCameraSelectChange}>
            {cameras.map((entry, index) => (
              <option key={index} value={index}>{entry.name}</option>
            ))}
            {cameras.length === 0 && <option value={0}>Main</option>}
          </ForgeSelect>
          <PropertyRow>
            <span className="property-editor-label">Speed</span>
            <ForgeInput size="sm" type="number" min={1} max={250} value={cameraSpeed} onChange={onCameraSpeedChange} />
          </PropertyRow>
          {!isMainCamera && (
            <PropertyRow>
              <span className="property-editor-label">FOV</span>
              <ForgeInput size="sm" type="number" min={1} max={179} value={Math.round(cameraFov)} onChange={onCameraFovChange} />
            </PropertyRow>
          )}
        </SectionContainer>

        <SectionContainer name="Utilities" collapsible>
          <PropertyRow>
            <span className="property-editor-label">Layout</span>
          </PropertyRow>
          <ForgeSelect size="sm" aria-label="Layout" value={selectedLayout} onChange={onLayoutSelectChange}>
            <option value={-1}>None</option>
            {
              layouts.map( (lytKEY) => {
                return <option key={lytKEY.resId} value={lytKEY.resId}>{lytKEY.resRef}</option>
              })
            }
          </ForgeSelect>
          <div className="button-group">
            <button className="forge-btn forge-btn--sm" onClick={onBtnLoadLayout}>Load</button>
            <button className="forge-btn forge-btn--sm" onClick={onBtnDisposeLayout}>Dispose</button>
          </div>
        </SectionContainer>

        <SectionContainer name="Keyframe Inspector" collapsible>
          <PropertyRow>
            <span className="property-editor-label">Edit Mode</span>
            <span>{keyframeEditorEnabled ? 'On' : 'Off'}</span>
          </PropertyRow>
          <PropertyRow>
            <span className="property-editor-label">Track</span>
            <span>{selectedTrack?.label ?? 'None selected'}</span>
          </PropertyRow>
          <PropertyRow>
            <span className="property-editor-label">Key Index</span>
            <span>{selectedKeyIndex >= 0 ? selectedKeyIndex : 'None selected'}</span>
          </PropertyRow>
          {selectedKey && selectedTrack && (
            <KeyFields tab={tab} track={selectedTrack} keyframe={selectedKey} />
          )}
          {!!selectedTrack?.isCameraHook && (
            <>
              <PropertyRow>
                <span className="property-editor-label">Follow Hook Cam</span>
                <input type="checkbox" checked={followCameraHook} onChange={onFollowCameraHookChange} />
              </PropertyRow>
            </>
          )}
        </SectionContainer>
      </div>
    </div>
  );
}

/** The selected key's time and values, editable on the model's own animations. */
function KeyFields(props: { tab: TabModelViewerState; track: { id: string; nodeName: string; nodeType: number; controllerType: number }; keyframe: KotOR.IOdysseyControllerFrameGeneric }) {
  const { tab, track, keyframe } = props;
  const count = KotOR.keyValueCount(track.controllerType, tab.odysseyModel?.nodes.get(track.nodeName.toLowerCase())?.nodeType ?? track.nodeType);
  const fields: { label: string; prop: 'time' | 'x' | 'y' | 'z' | 'w' | 'value' }[] = [{ label: 'Time', prop: 'time' }];
  if (count === 1) fields.push({ label: 'Value', prop: (keyframe as any).value !== undefined ? 'value' : 'x' });
  else {
    const isColor = count === 3 && track.controllerType !== KotOR.OdysseyModelControllerType.Position;
    const names = isColor ? ['R', 'G', 'B'] : ['X', 'Y', 'Z', 'W'];
    (['x', 'y', 'z', 'w'] as const).slice(0, count).forEach((prop, i) => fields.push({ label: names[i], prop }));
  }
  const editable = tab.canEditAnimation;
  return (
    <>
      {fields.map((field) => (
        <PropertyRow key={field.prop}>
          <span className="property-editor-label">{field.label}</span>
          <ForgeInput
            type="number"
            step={field.prop === 'time' ? 1 / 30 : 0.01}
            disabled={!editable}
            title={editable ? undefined : 'Animations from a supermodel are read-only'}
            value={Number(((keyframe as any)[field.prop] ?? 0).toFixed(4))}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (Number.isFinite(v)) tab.setKeyValues(track.id, keyframe, { [field.prop]: v } as any);
            }}
          />
        </PropertyRow>
      ))}
    </>
  );
}
