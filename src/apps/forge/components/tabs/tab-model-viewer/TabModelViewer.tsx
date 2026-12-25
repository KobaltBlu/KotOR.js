import { pressable } from "@apps/forge/helpers/pressable";
import React, { useEffect, useMemo, useState } from "react";
import { LayoutContainerProvider } from "@apps/forge/context/LayoutContainerContext";
import { LayoutContainer } from "@apps/forge/components/layout-container/LayoutContainer";
import {
  TabModelViewerControlMode,
  TabModelViewerState,
  type ModelViewerLayerKey,
  type ModelTransformTarget,
} from "@apps/forge/states/tabs";
import { KeyFrameTimelineComponent } from "@apps/forge/components/KeyFrameTimelineComponent";
import { ModelViewerSidebarComponent } from "@apps/forge/components/ModelViewerSidebarComponent";
import { UI3DOverlayComponent } from "@apps/forge/components/UI3DOverlayComponent";
import { UI3DRendererView } from "@apps/forge/components/UI3DRendererView";
import { EditorMenu } from "@apps/forge/components/common/EditorMenu";
import type { ForgeMenuItem as MenuItem } from "@apps/forge/components/common/forgeMenuItem";
import { CameraView } from "@apps/forge/UI3DRenderer";

const MODEL_VIEWER_LAYER_LABELS: Record<ModelViewerLayerKey, string> = {
  lights: 'Lights',
  emitters: 'Emitters',
  walkmeshes: 'Walkmeshes (AABB)',
  trimesh: 'Static meshes',
  skin: 'Skin meshes',
  dangly: 'Dangly meshes',
  saber: 'Lightsaber meshes',
  childModels: 'Child / reference models',
  layout: 'Layout (rooms)',
  ground: 'Ground grid',
  hiddenMeshes: 'Hidden meshes (render off)',
  bones: 'Bones',
  cameraHook: 'Camera hook view',
};

export const TabModelViewer = function(props: any){
  const tab: TabModelViewerState = props.tab as TabModelViewerState;
  const [layerMenuGen, setLayerMenuGen] = useState(0);
  const [controlMode, setControlMode] = useState<TabModelViewerControlMode>(tab.controlMode);
  const [transformTarget, setTransformTarget] = useState<ModelTransformTarget>(tab.transformTarget);

  useEffect(() => {
    const onLayers = () => setLayerMenuGen((g) => g + 1);
    tab.addEventListener('onModelViewerLayersChange', onLayers);
    return () => tab.removeEventListener('onModelViewerLayersChange', onLayers);
  }, [tab]);

  useEffect(() => {
    const onControlMode = () => setControlMode(tab.controlMode);
    tab.addEventListener('onControlModeChange', onControlMode);
    return () => tab.removeEventListener('onControlModeChange', onControlMode);
  }, [tab]);

  useEffect(() => {
    const onTarget = () => setTransformTarget(tab.transformTarget);
    tab.addEventListener('onTransformTargetChange', onTarget);
    return () => tab.removeEventListener('onTransformTargetChange', onTarget);
  }, [tab]);

  const layerToggle = (key: ModelViewerLayerKey): MenuItem => ({
    label: MODEL_VIEWER_LAYER_LABELS[key],
    checked: tab.modelViewerLayerVisibility[key],
    onClick: () => tab.toggleLayerVisibility(key),
  });

  const menuItems: MenuItem[] = useMemo(() => [
    {
      label: 'File',
      children: [
        { label: 'Save', shortcut: 'Ctrl+S', onClick: () => { void tab.save(); } },
        { label: 'Save As…', onClick: () => { void tab.saveAs(); } },
        { separator: true },
        {
          label: 'Extract Model Assets',
          onClick: () => tab.extractModelAssets(),
        },
        {
          label: 'Export MDL as ASCII…',
          onClick: () => tab.exportOdysseyModelAscii(),
        },
        {
          label: 'Export MDL/MDX…',
          onClick: () => tab.exportOdysseyModelBinary(),
        },
      ],
    },
    {
      label: 'Edit',
      children: [
        { label: 'Undo', shortcut: 'Ctrl+Z', onClick: () => tab.undo(), disabled: !tab.canUndo },
        { label: 'Redo', shortcut: 'Ctrl+Y', onClick: () => tab.redo(), disabled: !tab.canRedo },
      ],
    },
    {
      label: 'View',
      children: [
        {
          label: 'Wind Power',
          children: [
            {
              label: 'Off (0)',
              checked: tab.ui3DRenderer.windowPower === 0,
              onClick: () => tab.setWindPower(0),
            },
            {
              label: 'Weak (1)',
              checked: tab.ui3DRenderer.windowPower === 1,
              onClick: () => tab.setWindPower(1),
            },
            {
              label: 'Strong (2)',
              checked: tab.ui3DRenderer.windowPower === 2,
              onClick: () => tab.setWindPower(2),
            },
          ],
        },
        {
          label: 'Show',
          children: [
            layerToggle('lights'),
            layerToggle('emitters'),
            layerToggle('walkmeshes'),
            { separator: true },
            layerToggle('trimesh'),
            layerToggle('skin'),
            layerToggle('dangly'),
            layerToggle('saber'),
            layerToggle('hiddenMeshes'),
            layerToggle('bones'),
            layerToggle('cameraHook'),
            { separator: true },
            layerToggle('childModels'),
            layerToggle('layout'),
            layerToggle('ground'),
          ],
        },
        {
          label: 'Camera',
          children: [
            { label: 'Fit Camera to Scene', onClick: () => tab.ui3DRenderer.fitCameraToScene() },
            { separator: true },
            { label: 'Top View', onClick: () => tab.ui3DRenderer.reorientCamera(CameraView.Top) },
            { label: 'Bottom View', onClick: () => tab.ui3DRenderer.reorientCamera(CameraView.Bottom) },
            { label: 'Left View', onClick: () => tab.ui3DRenderer.reorientCamera(CameraView.Left) },
            { label: 'Right View', onClick: () => tab.ui3DRenderer.reorientCamera(CameraView.Right) },
            { label: 'Front View', onClick: () => tab.ui3DRenderer.reorientCamera(CameraView.Front) },
            { label: 'Back View', onClick: () => tab.ui3DRenderer.reorientCamera(CameraView.Back) },
            { label: 'Isometric View', onClick: () => tab.ui3DRenderer.reorientCamera(CameraView.Orthogonal) },
            { label: 'Default View', onClick: () => tab.ui3DRenderer.reorientCamera(CameraView.Default) },
          ],
        },
      ],
    },
  ], [tab, layerMenuGen]);

  const southPanel = (
    <KeyFrameTimelineComponent tab={tab} />
  );

  const eastPanel = (
    <ModelViewerSidebarComponent tab={tab} />
  );

  return (
    <LayoutContainerProvider>
      <LayoutContainer southContent={southPanel} southSize={260} eastContent={eastPanel} eastSize={340}>
        <EditorMenu tab={tab} items={menuItems} />
        <UI3DRendererView context={tab.ui3DRenderer}>
          <UI3DOverlayComponent context={tab.ui3DRenderer}></UI3DOverlayComponent>
        </UI3DRendererView>
        <div className="UI3DToolPalette" style={{ marginTop: '8px' }}>
          <ul role="toolbar" aria-label="Tools">
            <li className={controlMode === TabModelViewerControlMode.SELECT ? 'selected' : ''} title="Select Mode" {...pressable(() => tab.setControlMode(TabModelViewerControlMode.SELECT), { label: 'Select Mode', pressed: controlMode === TabModelViewerControlMode.SELECT })}>
              <i className="fa-solid fa-arrow-pointer" aria-hidden />
            </li>
            <li className={controlMode === TabModelViewerControlMode.TRANSLATE ? 'selected' : ''} title="Translate Mode" {...pressable(() => tab.setControlMode(TabModelViewerControlMode.TRANSLATE), { label: 'Translate Mode', pressed: controlMode === TabModelViewerControlMode.TRANSLATE })}>
              <i className="fa-solid fa-up-down-left-right" aria-hidden />
            </li>
            <li className={controlMode === TabModelViewerControlMode.ROTATE ? 'selected' : ''} title="Rotate Mode" {...pressable(() => tab.setControlMode(TabModelViewerControlMode.ROTATE), { label: 'Rotate Mode', pressed: controlMode === TabModelViewerControlMode.ROTATE })}>
              <i className="fa-solid fa-rotate" aria-hidden />
            </li>
          </ul>
          <ul role="toolbar" aria-label="What to edit">
            <li className={transformTarget === 'model' ? 'selected' : ''} title="Edit the model: move and rotate nodes where they rest" {...pressable(() => tab.setTransformTarget('model'), { label: 'Edit the model: move and rotate nodes where they rest', pressed: transformTarget === 'model' })}>
              <i className="fa-solid fa-cube" aria-hidden />
            </li>
            <li className={transformTarget === 'animation' ? 'selected' : ''} title="Animate: move and rotate nodes as keys of the current animation" {...pressable(() => tab.setTransformTarget('animation'), { label: 'Animate: move and rotate nodes as keys of the current animation', pressed: transformTarget === 'animation' })}>
              <i className="fa-solid fa-film" aria-hidden />
            </li>
          </ul>
        </div>
      </LayoutContainer>
    </LayoutContainerProvider>
  );
}
