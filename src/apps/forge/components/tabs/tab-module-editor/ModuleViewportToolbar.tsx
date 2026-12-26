import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { EditorAidLayer, TabModuleEditorState } from "@apps/forge/states/tabs/TabModuleEditorState";
import { TabModuleEditorControlMode } from "@apps/forge/states/tabs/TabModuleEditorTypes";
import { ModuleEditorTabMode } from "@apps/forge/enum/ModuleEditorTabMode";
import { forgeModuleSettings } from "@apps/forge/settings/forgeEditorsSettings";
import { focusFirstMenuItem, moveMenuFocus } from "@apps/forge/components/common/menuFocus";
import { EditorTool } from "@apps/forge/module-editor/kernel/EditorMode";
import { CAMERA_VIEW_PRESETS, ObjectType } from "@apps/forge/UI3DRenderer";

export interface ModuleViewportToolbarProps {
  tab: TabModuleEditorState;
  controlMode: TabModuleEditorControlMode;
}

const TOOLS: { id: EditorTool; mode: TabModuleEditorControlMode; label: string; shortcut: string; icon: string }[] = [
  { id: EditorTool.SELECT, mode: TabModuleEditorControlMode.SELECT, label: "Select", shortcut: "Q", icon: "fa-arrow-pointer" },
  { id: EditorTool.TRANSLATE, mode: TabModuleEditorControlMode.TRANSFORM_CONTROL, label: "Move", shortcut: "W", icon: "fa-arrows-up-down-left-right" },
  { id: EditorTool.ROTATE, mode: TabModuleEditorControlMode.ROTATE_CONTROL, label: "Rotate", shortcut: "E", icon: "fa-arrows-rotate" },
  { id: EditorTool.PLACE, mode: TabModuleEditorControlMode.ADD_GAME_OBJECT, label: "Place", shortcut: "A", icon: "fa-square-plus" },
  { id: EditorTool.PATH, mode: TabModuleEditorControlMode.PATH_EDIT, label: "Path", shortcut: "R", icon: "fa-route" },
  { id: EditorTool.PAINT, mode: TabModuleEditorControlMode.WALKMESH_PAINT, label: "Paint Walkmesh", shortcut: "B", icon: "fa-fill-drip" },
];

/** Move snap increments in metres, and rotate snap increments in degrees. */
const POSITION_STEPS = [0.05, 0.1, 0.25, 0.5, 1, 2];
const ANGLE_STEPS = [1, 5, 15, 30, 45, 90];

const LAYER_TOGGLES: { type: ObjectType; label: string }[] = [
  { type: ObjectType.ROOM, label: "Rooms" },
  { type: ObjectType.WALKMESH, label: "Walkmeshes" },
  { type: ObjectType.CREATURE, label: "Creatures" },
  { type: ObjectType.DOOR, label: "Doors" },
  { type: ObjectType.PLACEABLE, label: "Placeables" },
  { type: ObjectType.ITEM, label: "Items" },
  { type: ObjectType.TRIGGER, label: "Triggers" },
  { type: ObjectType.ENCOUNTER, label: "Encounters" },
  { type: ObjectType.WAYPOINT, label: "Waypoints" },
  { type: ObjectType.SOUND, label: "Sounds" },
  { type: ObjectType.STORE, label: "Stores" },
  { type: ObjectType.CAMERA, label: "Cameras" },
];

/** Editor aids, listed under the object layers. */
const AID_TOGGLES: { layer: EditorAidLayer; label: string }[] = [
  { layer: "grid", label: "Ground Grid" },
  { layer: "entry", label: "Entry Point" },
  { layer: "paths", label: "Path Points" },
];

/** How the toolbar fits its width: full labels, icons only, then icons over two rows. */
enum ToolbarFit { FULL = 0, ICONS = 1, WRAP = 2 }

/**
 * Steps the toolbar down (labels off, then wrapping) while its buttons
 * overflow, and back up once it is as wide as the step above needed.
 */
function useToolbarFit(): [React.RefObject<HTMLDivElement>, ToolbarFit] {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(ToolbarFit.FULL);
  const [, setWidthTick] = useState(0);
  // The width each step needed when it overflowed.
  const needed = useRef<number[]>([]);

  // After every render: overflowing steps down before it paints.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || fit === ToolbarFit.WRAP) return;
    if (el.scrollWidth > el.clientWidth + 1) {
      needed.current[fit] = el.scrollWidth;
      setFit(fit + 1);
    }
  });

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      setFit((current) => {
        let next = current;
        while (next > ToolbarFit.FULL && el.clientWidth >= (needed.current[next - 1] ?? Infinity)) next--;
        return next;
      });
      // Re-render so a narrower toolbar is checked for overflow.
      setWidthTick((n) => n + 1);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return [ref, fit];
}

export const ModuleViewportToolbar: React.FC<ModuleViewportToolbarProps> = ({ tab, controlMode }) => {
  const [toolbarRef, fit] = useToolbarFit();
  const [space, setSpace] = useState(tab.toolService.getSpace());
  const [snap, setSnap] = useState(tab.toolService.getSnap());
  const [followFloor, setFollowFloor] = useState(forgeModuleSettings.get().followFloor);
  const [viewOpen, setViewOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [snapOpen, setSnapOpen] = useState(false);
  const [, setVisibilityTick] = useState(0);
  const viewMenuRef = useRef<HTMLDivElement>(null);
  const layersMenuRef = useRef<HTMLDivElement>(null);
  const snapMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onSpace = () => setSpace(tab.toolService.getSpace());
    const onSnap = () => setSnap(tab.toolService.getSnap());
    const onVisibility = () => setVisibilityTick((n) => n + 1);
    const onSettings = () => setFollowFloor(forgeModuleSettings.get().followFloor);
    forgeModuleSettings.addListener(onSettings);
    tab.toolService.addEventListener("onSpaceChanged", onSpace);
    tab.toolService.addEventListener("onSnapChanged", onSnap);
    tab.addEventListener("onVisibilityChanged", onVisibility);
    tab.visibilityService.addEventListener("onVisibilityChanged", onVisibility);
    return () => {
      forgeModuleSettings.removeListener(onSettings);
      tab.toolService.removeEventListener("onSpaceChanged", onSpace);
      tab.toolService.removeEventListener("onSnapChanged", onSnap);
      tab.removeEventListener("onVisibilityChanged", onVisibility);
      tab.visibilityService.removeEventListener("onVisibilityChanged", onVisibility);
    };
  }, [tab]);

  useEffect(() => {
    if (!viewOpen && !layersOpen && !snapOpen) return;
    const onDoc = (event: MouseEvent) => {
      const target = event.target as Node;
      if (viewOpen && viewMenuRef.current && !viewMenuRef.current.contains(target)) {
        setViewOpen(false);
      }
      if (layersOpen && layersMenuRef.current && !layersMenuRef.current.contains(target)) {
        setLayersOpen(false);
      }
      if (snapOpen && snapMenuRef.current && !snapMenuRef.current.contains(target)) {
        setSnapOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [viewOpen, layersOpen, snapOpen]);

  // An open menu takes focus, so its keys work without a click in it first.
  useEffect(() => {
    const root = snapOpen ? snapMenuRef : viewOpen ? viewMenuRef : layersOpen ? layersMenuRef : null;
    focusFirstMenuItem(root?.current?.querySelector('[role="menu"]'));
  }, [viewOpen, layersOpen, snapOpen]);

  /** Close the View menu once one is picked, with focus back on its button. */
  const closeViewMenu = () => {
    setViewOpen(false);
    viewMenuRef.current?.querySelector<HTMLElement>('[aria-haspopup="menu"]')?.focus();
  };

  /** Keys for one menu and its button: the arrows open it and move in it, Escape closes it. */
  const menuKeys = (open: boolean, setOpen: (open: boolean) => void) => (e: React.KeyboardEvent<HTMLDivElement>) => {
    const root = e.currentTarget;
    const menu = root.querySelector('[role="menu"]');
    if (open && menu) {
      if (e.key === "Escape") {
        setOpen(false);
        root.querySelector<HTMLElement>('[aria-haspopup="menu"]')?.focus();
      } else if (e.key === "Enter" || e.key === " ") {
        // The button takes these itself; they aren't the viewport's.
        e.stopPropagation();
        return;
      } else if (!moveMenuFocus(menu, e.key)) {
        return;
      }
    } else if (e.key === "ArrowDown" && (e.target as HTMLElement).getAttribute("aria-haspopup") === "menu") {
      setViewOpen(false);
      setLayersOpen(false);
      setSnapOpen(false);
      setOpen(true);
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const toggleSpace = useCallback(() => {
    const next = tab.toolService.toggleSpace();
    forgeModuleSettings.set({ transformSpace: next });
  }, [tab]);

  if (!forgeModuleSettings.get().showViewportToolbar) {
    return null;
  }

  return (
    <div
      ref={toolbarRef}
      className={`module-viewport-toolbar${fit >= ToolbarFit.ICONS ? " is-icons" : ""}${fit >= ToolbarFit.WRAP ? " is-wrapped" : ""}`}
      role="toolbar"
      aria-label="Module viewport tools"
    >
      {TOOLS.map((tool) => (
        <button
          key={tool.id}
          type="button"
          className={`module-viewport-toolbar__btn${controlMode === tool.mode ? " is-active" : ""}`}
          title={`${tool.label} (${tool.shortcut})`}
          aria-pressed={controlMode === tool.mode}
          onClick={() => tool.mode === TabModuleEditorControlMode.PATH_EDIT ? tab.editAreaPath() : tab.setControlMode(tool.mode)}
        >
          <i className={`fa-solid ${tool.icon}`} aria-hidden />
          <span>{tool.label}</span>
        </button>
      ))}
      <div className="module-viewport-toolbar__sep" />
      <button
        type="button"
        className="module-viewport-toolbar__btn"
        title="Toggle local / world transform space"
        onClick={toggleSpace}
      >
        <i className="fa-solid fa-cube" aria-hidden />
        <span>{space === "local" ? "Local" : "World"}</span>
      </button>
      <div className="module-viewport-toolbar__dropdown module-viewport-toolbar__split" ref={snapMenuRef} onKeyDown={menuKeys(snapOpen, setSnapOpen)}>
        <button
          type="button"
          className={`module-viewport-toolbar__btn${snap.positionEnabled ? " is-active" : ""}`}
          title="Toggle move snap (hold Ctrl to invert while dragging)"
          aria-pressed={snap.positionEnabled}
          onClick={() => {
            forgeModuleSettings.set({ snapPosition: !snap.positionEnabled });
          }}
        >
          <i className="fa-solid fa-border-all" aria-hidden />
          <span>Snap</span>
        </button>
        <button
          type="button"
          className={`module-viewport-toolbar__btn module-viewport-toolbar__btn--value${snapOpen ? " is-active" : ""}`}
          title="Snap increments"
          aria-haspopup="menu"
          aria-expanded={snapOpen}
          onClick={() => {
            setSnapOpen((open) => !open);
            setViewOpen(false);
            setLayersOpen(false);
          }}
        >
          <span>{snap.positionStep}m · {snap.angleStep}°</span>
          <i className="fa-solid fa-caret-down module-viewport-toolbar__caret" aria-hidden />
        </button>
        {snapOpen ? (
          <div className="module-viewport-toolbar__menu" role="menu" aria-label="Snap increments">
            <button
              type="button"
              className={`module-viewport-toolbar__menu-item${snap.positionEnabled ? " is-checked" : ""}`}
              role="menuitemcheckbox"
              aria-checked={snap.positionEnabled}
              onClick={() => forgeModuleSettings.set({ snapPosition: !snap.positionEnabled })}
            >
              <span>Snap Move</span>
              <i className={`fa-solid ${snap.positionEnabled ? "fa-square-check" : "fa-square"}`} aria-hidden />
            </button>
            <div className="module-viewport-toolbar__menu-steps" role="group" aria-label="Move increment">
              {POSITION_STEPS.map((step) => (
                <button
                  key={step}
                  type="button"
                  className={`module-viewport-toolbar__step${snap.positionStep === step ? " is-checked" : ""}`}
                  role="menuitemradio"
                  aria-checked={snap.positionStep === step}
                  onClick={() => forgeModuleSettings.set({ snapPositionStep: step, snapPosition: true })}
                >
                  {step}
                </button>
              ))}
            </div>
            <div className="module-viewport-toolbar__menu-sep" role="separator" />
            <button
              type="button"
              className={`module-viewport-toolbar__menu-item${snap.angleEnabled ? " is-checked" : ""}`}
              role="menuitemcheckbox"
              aria-checked={snap.angleEnabled}
              onClick={() => forgeModuleSettings.set({ snapAngle: !snap.angleEnabled })}
            >
              <span>Snap Rotate</span>
              <i className={`fa-solid ${snap.angleEnabled ? "fa-square-check" : "fa-square"}`} aria-hidden />
            </button>
            <div className="module-viewport-toolbar__menu-steps" role="group" aria-label="Rotate increment">
              {ANGLE_STEPS.map((step) => (
                <button
                  key={step}
                  type="button"
                  className={`module-viewport-toolbar__step${snap.angleStep === step ? " is-checked" : ""}`}
                  role="menuitemradio"
                  aria-checked={snap.angleStep === step}
                  onClick={() => forgeModuleSettings.set({ snapAngleStep: step, snapAngle: true })}
                >
                  {step}°
                </button>
              ))}
            </div>
            <div className="module-viewport-toolbar__menu-note">Hold Ctrl while dragging to invert</div>
            <div className="module-viewport-toolbar__menu-sep" role="separator" />
            <button
              type="button"
              className={`module-viewport-toolbar__menu-item${followFloor ? " is-checked" : ""}`}
              role="menuitemcheckbox"
              aria-checked={followFloor}
              title="Objects on the floor stay on it while you move them across. End drops the selection to the floor."
              onClick={() => forgeModuleSettings.set({ followFloor: !followFloor })}
            >
              <span>Follow Floor</span>
              <i className={`fa-solid ${followFloor ? "fa-square-check" : "fa-square"}`} aria-hidden />
            </button>
          </div>
        ) : null}
      </div>
      <button
        type="button"
        className="module-viewport-toolbar__btn"
        title="Frame selection (F)"
        onClick={() => {
          tab.focusSelection();
        }}
      >
        <i className="fa-solid fa-crosshairs" aria-hidden />
        <span>Frame</span>
      </button>
      <div className="module-viewport-toolbar__dropdown" ref={viewMenuRef} onKeyDown={menuKeys(viewOpen, setViewOpen)}>
        <button
          type="button"
          className={`module-viewport-toolbar__btn${viewOpen ? " is-active" : ""}`}
          title="Camera view presets (1–7, 0)"
          aria-haspopup="menu"
          aria-expanded={viewOpen}
          onClick={() => {
            setViewOpen((open) => !open);
            setLayersOpen(false);
            setSnapOpen(false);
          }}
        >
          <i className="fa-solid fa-camera" aria-hidden />
          <span>View</span>
          <i className="fa-solid fa-caret-down module-viewport-toolbar__caret" aria-hidden />
        </button>
        {viewOpen ? (
          <div className="module-viewport-toolbar__menu" role="menu" aria-label="Camera views">
            <button
              type="button"
              className="module-viewport-toolbar__menu-item"
              role="menuitem"
              onClick={() => {
                tab.ui3DRenderer.frameAll();
                closeViewMenu();
              }}
            >
              <span>Fit Scene</span>
              <kbd>Shift+F</kbd>
            </button>
            <div className="module-viewport-toolbar__menu-sep" role="separator" />
            {CAMERA_VIEW_PRESETS.map((preset) => (
              <button
                key={preset.view}
                type="button"
                className="module-viewport-toolbar__menu-item"
                role="menuitem"
                onClick={() => {
                  tab.ui3DRenderer.reorientCamera(preset.view);
                  closeViewMenu();
                }}
              >
                <span>{preset.label}</span>
                <kbd>{preset.shortcut}</kbd>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="module-viewport-toolbar__dropdown" ref={layersMenuRef} onKeyDown={menuKeys(layersOpen, setLayersOpen)}>
        <button
          type="button"
          className={`module-viewport-toolbar__btn${layersOpen ? " is-active" : ""}`}
          title="Toggle visibility by object type"
          aria-haspopup="menu"
          aria-expanded={layersOpen}
          onClick={() => {
            setLayersOpen((open) => !open);
            setViewOpen(false);
            setSnapOpen(false);
          }}
        >
          <i className="fa-solid fa-layer-group" aria-hidden />
          <span>Layers</span>
          <i className="fa-solid fa-caret-down module-viewport-toolbar__caret" aria-hidden />
        </button>
        {layersOpen ? (
          <div className="module-viewport-toolbar__menu" role="menu" aria-label="Object layers">
            {LAYER_TOGGLES.map((layer) => {
              const visible = tab.isObjectTypeVisible(layer.type);
              return (
                <button
                  key={layer.type}
                  type="button"
                  className={`module-viewport-toolbar__menu-item${visible ? " is-checked" : ""}`}
                  role="menuitemcheckbox"
                  aria-checked={visible}
                  onClick={() => {
                    tab.toggleObjectTypeVisible(layer.type);
                  }}
                >
                  <span>{layer.label}</span>
                  <i className={`fa-solid ${visible ? "fa-eye" : "fa-eye-slash"}`} aria-hidden />
                </button>
              );
            })}
            <div className="module-viewport-toolbar__menu-sep" role="separator" />
            {AID_TOGGLES.map((aid) => {
              const visible = tab.isSceneLayerVisible(aid.layer);
              return (
                <button
                  key={aid.layer}
                  type="button"
                  className={`module-viewport-toolbar__menu-item${visible ? " is-checked" : ""}`}
                  role="menuitemcheckbox"
                  aria-checked={visible}
                  onClick={() => {
                    tab.setSceneLayerVisible(aid.layer, !visible);
                  }}
                >
                  <span>{aid.label}</span>
                  <i className={`fa-solid ${visible ? "fa-eye" : "fa-eye-slash"}`} aria-hidden />
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
      <button
        type="button"
        className="module-viewport-toolbar__btn"
        title="Validate module"
        onClick={() => void tab.validateModule()}
      >
        <i className="fa-solid fa-triangle-exclamation" aria-hidden />
        <span>Validate</span>
      </button>
      <div className="module-viewport-toolbar__sep" />
      <button
        type="button"
        className={`module-viewport-toolbar__btn${tab.tabMode === ModuleEditorTabMode.PREVIEW ? " is-active" : ""}`}
        title="Preview Module (P)"
        aria-pressed={tab.tabMode === ModuleEditorTabMode.PREVIEW}
        onClick={() => tab.setPreviewMode(tab.tabMode !== ModuleEditorTabMode.PREVIEW)}
      >
        <i className={`fa-solid ${tab.tabMode === ModuleEditorTabMode.PREVIEW ? "fa-stop" : "fa-play"}`} aria-hidden />
        <span>{tab.tabMode === ModuleEditorTabMode.PREVIEW ? "Exit" : "Preview"}</span>
      </button>
    </div>
  );
};
