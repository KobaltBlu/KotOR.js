import { pressable } from "@apps/forge/helpers/pressable";
import React, { useEffect, useMemo, useState } from "react";
import MonacoEditor from "react-monaco-editor";
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import { TabLYTEditorState, LYTRoomEntry } from "@apps/forge/states/tabs/TabLYTEditorState";
import { ModelViewerLayerKey } from "@apps/forge/states/tabs";
import { useEffectOnce } from "@apps/forge/helpers/useEffectOnce";
import { LayoutContainerProvider } from "@apps/forge/context/LayoutContainerContext";
import { LayoutContainer } from "@apps/forge/components/layout-container/LayoutContainer";
import { UI3DRendererView } from "@apps/forge/components/UI3DRendererView";
import { EditorMenu } from "@apps/forge/components/common/EditorMenu";
import type { ForgeMenuItem as MenuItem } from "@apps/forge/components/common/forgeMenuItem";
import { CameraView } from "@apps/forge/UI3DRenderer";

import { ForgeInput } from "@apps/forge/components/ui";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import * as monacoEditor from "monaco-editor/esm/vs/editor/editor.api";
import {
  addForgeThemeChangeListener,
  getMonacoThemeForLanguage,
  removeForgeThemeChangeListener,
} from "@apps/forge/settings/forgeTheme";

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

export const TabLYTEditor = function (props: BaseTabProps) {
  const tab = props.tab as TabLYTEditorState;
  const [code, setCode] = useState<string>(tab.code);
  const [layerMenuGen, setLayerMenuGen] = useState(0);
  const [monacoTheme, setMonacoTheme] = useState(() => getMonacoThemeForLanguage("lyt"));

  const onEditorFileLoad = () => {
    setCode(tab.code);
  };

  const onCodeChanged = (newCode: string) => {
    setCode(newCode);
  };

  useEffectOnce(() => {
    tab.addEventListener('onEditorFileLoad', onEditorFileLoad);
    tab.addEventListener('onCodeChanged', onCodeChanged);
    return () => {
      tab.removeEventListener('onEditorFileLoad', onEditorFileLoad);
      tab.removeEventListener('onCodeChanged', onCodeChanged);
    };
  });

  useEffect(() => {
    const onLayers = () => setLayerMenuGen((g) => g + 1);
    tab.addEventListener('onModelViewerLayersChange', onLayers);
    return () => tab.removeEventListener('onModelViewerLayersChange', onLayers);
  }, [tab]);

  useEffect(() => {
    const onTheme = () => {
      const next = getMonacoThemeForLanguage("lyt");
      setMonacoTheme(next);
      if (tab.monaco) {
        tab.monaco.editor.setTheme(next);
      }
    };
    addForgeThemeChangeListener(onTheme);
    return () => removeForgeThemeChangeListener(onTheme);
  }, [tab]);

  const onMonacoChange = (newValue: string) => {
    setCode(newValue);
    tab.setCode(newValue);
  };

  const editorDidMount = (editor: monacoEditor.editor.IStandaloneCodeEditor, monaco: typeof monacoEditor) => {
    tab.setEditor(editor);
    tab.setMonaco(monaco);
  };

  const editorOptions: monacoEditor.editor.IStandaloneEditorConstructionOptions = {
    automaticLayout: true,
    minimap: { enabled: false },
    lineNumbers: 'on',
    scrollBeyondLastLine: false,
    tabSize: 2,
  };

  const layerToggle = (key: ModelViewerLayerKey): MenuItem => ({
    label: MODEL_VIEWER_LAYER_LABELS[key],
    checked: tab.modelViewerLayerVisibility[key],
    onClick: () => tab.toggleLayerVisibility(key),
  });

  const menuItems: MenuItem[] = useMemo(() => [
    {
      label: 'File',
      children: [
        {
          label: 'Extract Layout Assets',
          onClick: () => tab.extractLayoutAssets(),
        },
      ],
    },
    {
      label: 'Edit',
      children: [
        { label: 'Undo', shortcut: 'Ctrl+Z', onClick: () => tab.undo() },
        { label: 'Redo', shortcut: 'Ctrl+Y', onClick: () => tab.redo() },
      ],
    },
    {
      label: 'View',
      children: [
        {
          label: 'Wind Power',
          children: [
            { label: 'Off (0)', checked: tab.ui3DRenderer.windowPower === 0, onClick: () => tab.setWindPower(0) },
            { label: 'Weak (1)', checked: tab.ui3DRenderer.windowPower === 1, onClick: () => tab.setWindPower(1) },
            { label: 'Strong (2)', checked: tab.ui3DRenderer.windowPower === 2, onClick: () => tab.setWindPower(2) },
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

  const eastPanel = <LYTSidebarComponent tab={tab} />;

  const southPanel = (
    <div style={{ width: '100%', height: '100%' }}>
      <MonacoEditor
        width="100%"
        height="100%"
        language="lyt"
        theme={monacoTheme}
        value={code}
        options={editorOptions}
        onChange={onMonacoChange}
        editorDidMount={editorDidMount}
      />
    </div>
  );

  return (
    <LayoutContainerProvider>
      <LayoutContainer eastContent={eastPanel} eastSize={260} southContent={southPanel} southSize={180}>
        <EditorMenu tab={tab} items={menuItems} />
        <UI3DRendererView context={tab.ui3DRenderer} />
      </LayoutContainer>
    </LayoutContainerProvider>
  );
};

const PropRow = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 4px', fontSize: '12px' }}>
    <span style={{ color: 'var(--forge-text-muted)' }}>{label}</span>
    <span>{value}</span>
  </div>
);

const LYTSidebarComponent = function (props: { tab: TabLYTEditorState }) {
  const tab = props.tab;
  const [rooms, setRooms] = useState<LYTRoomEntry[]>(tab.roomEntries);
  const [selectedIndex, setSelectedIndex] = useState<number>(tab.selectedRoomIndex);
  const [, forceUpdate] = useState({});

  const onRoomsLoaded = () => {
    setRooms([...tab.roomEntries]);
  };

  const onRoomSelected = (index: number) => {
    setSelectedIndex(index);
  };

  const onRoomPositionChanged = () => {
    forceUpdate({});
  };

  useEffectOnce(() => {
    tab.addEventListener('onRoomsLoaded', onRoomsLoaded);
    tab.addEventListener('onRoomSelected', onRoomSelected);
    tab.addEventListener('onRoomPositionChanged', onRoomPositionChanged);
    tab.addEventListener('onEditorFileLoad', onRoomsLoaded);
    return () => {
      tab.removeEventListener('onRoomsLoaded', onRoomsLoaded);
      tab.removeEventListener('onRoomSelected', onRoomSelected);
      tab.removeEventListener('onRoomPositionChanged', onRoomPositionChanged);
      tab.removeEventListener('onEditorFileLoad', onRoomsLoaded);
    };
  });

  const selectedEntry = rooms[selectedIndex];

  const onPositionChange = (axis: 'x' | 'y' | 'z', value: string) => {
    if (selectedIndex < 0 || !selectedEntry) return;
    const num = parseFloat(value);
    if (isNaN(num)) return;
    const pos = selectedEntry.lytRoom.position;
    const x = axis === 'x' ? num : pos.x;
    const y = axis === 'y' ? num : pos.y;
    const z = axis === 'z' ? num : pos.z;
    tab.updateRoomPosition(selectedIndex, x, y, z);
  };

  return (
    <div style={{ height: '100%', overflowY: 'auto', fontSize: '12px' }}>
      <SectionContainer name="Rooms" slim={true}>
        <div style={{ maxHeight: '300px', overflowY: 'auto' }}>
          {rooms.map((entry, i) => (
            <div
              key={i}
              {...pressable(() => tab.selectRoom(i), { pressed: i === selectedIndex })}
              style={{
                padding: '3px 6px',
                cursor: 'pointer',
                backgroundColor: i === selectedIndex ? 'var(--forge-bg-active)' : 'transparent',
                borderLeft: i === selectedIndex ? '2px solid var(--forge-accent)' : '2px solid transparent',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {entry.lytRoom.name}
            </div>
          ))}
          {rooms.length === 0 && (
            <div style={{ padding: '6px', color: 'var(--forge-text-muted)' }}>No rooms</div>
          )}
        </div>
      </SectionContainer>

      {selectedEntry && (
        <SectionContainer name="Properties" slim={true}>
          <PropRow label="Name" value={selectedEntry.lytRoom.name} />
          <PropRow label="Index" value={selectedIndex} />
          <div style={{ padding: '4px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '3px' }}>
              <span style={{ width: '14px', color: 'light-dark(#c62828, #ff6b6b)' }}>X</span>
              <ForgeInput
                type="number"
                size="sm"
                step="0.1"
                value={selectedEntry.lytRoom.position.x}
                onChange={(e) => onPositionChange('x', e.target.value)}
                style={{ fontSize: '11px', padding: '2px 4px' }}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '3px' }}>
              <span style={{ width: '14px', color: 'light-dark(#256b29, #44ff44)' }}>Y</span>
              <ForgeInput
                type="number"
                size="sm"
                step="0.1"
                value={selectedEntry.lytRoom.position.y}
                onChange={(e) => onPositionChange('y', e.target.value)}
                style={{ fontSize: '11px', padding: '2px 4px' }}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '14px', color: 'light-dark(#1f5fc4, #6ea2ff)' }}>Z</span>
              <ForgeInput
                type="number"
                size="sm"
                step="0.1"
                value={selectedEntry.lytRoom.position.z}
                onChange={(e) => onPositionChange('z', e.target.value)}
                style={{ fontSize: '11px', padding: '2px 4px' }}
              />
            </div>
          </div>
        </SectionContainer>
      )}

      {tab.lyt && (
        <SectionContainer name="Layout Info" slim={true}>
          <PropRow label="Rooms" value={tab.lyt.rooms.length} />
          <PropRow label="Door Hooks" value={tab.lyt.doorhooks.length} />
          <PropRow label="Tracks" value={tab.lyt.tracks.length} />
          <PropRow label="Obstacles" value={tab.lyt.obstacles.length} />
        </SectionContainer>
      )}
    </div>
  );
};
