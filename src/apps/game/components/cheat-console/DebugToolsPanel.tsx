import React, { useEffect, useMemo, useState } from "react";
import { useApp } from "@apps/game/context/AppContext";
import * as KotOR from "@apps/game/KotOR";
import { GamepadDebugSection } from "./GamepadDebugSection";
import { TouchHudDebugSection } from "./TouchHudDebugSection";
import { FramePacingDebugSection } from "./FramePacingDebugSection";

const EngineDebugType = KotOR.EngineDebugType;
type EngineDebugType = KotOR.EngineDebugType;

type SectionId = 'tools' | 'warp' | 'general' | 'walkmesh' | 'combat' | 'lighting' | 'gamepad' | 'touch' | 'pacing';

const DEBUG_GROUPS: { id: SectionId; label: string; types: EngineDebugType[] }[] = [
  {
    id: 'general',
    label: 'General',
    types: [
      EngineDebugType.OBJECT_LABELS,
      EngineDebugType.PATH_FINDING,
    ],
  },
  {
    id: 'walkmesh',
    label: 'Walkmesh',
    types: [
      EngineDebugType.ROOM_WALKMESH,
      EngineDebugType.DOOR_WALKMESH,
      EngineDebugType.PLACEABLE_WALKMESH,
      EngineDebugType.COLLISION_HELPERS,
    ],
  },
];

const LIGHTING_DEBUG_TYPES: EngineDebugType[] = [
  EngineDebugType.LIGHT_HELPERS,
  EngineDebugType.LIGHT_HELPERS_BOUND_ONLY,
  EngineDebugType.SHADOW_LIGHTS,
];

const DEBUG_LABEL_OVERRIDES: Partial<Record<EngineDebugType, string>> = {
  [EngineDebugType.LIGHT_HELPERS_BOUND_ONLY]: 'Bound lights only',
};

const PC_DAMAGE_SCALE_PRESETS = [1, 0.5, 0.25, 0.1, 0];

const DEFAULT_OPEN: Record<SectionId, boolean> = {
  tools: true,
  warp: false,
  general: true,
  walkmesh: false,
  combat: false,
  lighting: false,
  gamepad: false,
  touch: false,
  pacing: false,
};

/** Sections left open when the menu last closed, kept until the page reloads. */
let rememberedSections: Record<SectionId, boolean> = DEFAULT_OPEN;

function formatDebugLabel(label: string) {
  return label.replace(/_/g, ' ');
}

function debugToggleLabel(type: EngineDebugType) {
  return DEBUG_LABEL_OVERRIDES[type] ?? formatDebugLabel(type);
}

interface ConsoleToggleProps {
  active: boolean;
  onClick: () => void;
  title?: string;
  className?: string;
  disabled?: boolean;
  children: React.ReactNode;
}

/** Boolean setting row with a sliding switch (distinct from action buttons). */
const ConsoleToggle: React.FC<ConsoleToggleProps> = ({
  active,
  onClick,
  title,
  className,
  disabled,
  children,
}) => (
  <button
    type="button"
    role="switch"
    className={`console-toggle ${active ? 'on' : 'off'}${className ? ` ${className}` : ''}`}
    onClick={onClick}
    title={title}
    aria-checked={active}
    disabled={disabled}
  >
    <span className="console-toggle-label">{children}</span>
    <span className="console-toggle-switch" aria-hidden="true">
      <span className="console-toggle-knob" />
    </span>
  </button>
);

interface NumberFieldProps {
  id: string;
  className: string;
  value: number;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  step?: number | 'any';
  disabled?: boolean;
}

/**
 * A number field that keeps what is typed while it has focus, so it can be
 * cleared and retyped. Each finite number is passed on as it is typed; on
 * blur the field shows the current value again.
 */
const NumberField: React.FC<NumberFieldProps> = ({ value, onCommit, ...rest }) => {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...rest}
      type="number"
      value={draft ?? String(value)}
      onChange={(e) => {
        setDraft(e.target.value);
        const next = parseFloat(e.target.value);
        if(Number.isFinite(next)){ onCommit(next); }
      }}
      onBlur={() => setDraft(null)}
    />
  );
};

interface CollapsibleSectionProps {
  id: SectionId;
  title: string;
  open: boolean;
  onToggle: (id: SectionId) => void;
  children: React.ReactNode;
}

const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  id,
  title,
  open,
  onToggle,
  children,
}) => (
  <div className={`debug-tools-section ${open ? 'open' : ''}`}>
    <button
      type="button"
      className="debug-tools-section-header"
      onClick={() => onToggle(id)}
      aria-expanded={open}
    >
      <span className="debug-tools-section-title">{title}</span>
      <span className="debug-tools-section-chevron">{open ? '▼' : '▶'}</span>
    </button>
    {open && (
      <div className="debug-tools-section-body">
        {children}
      </div>
    )}
  </div>
);

export const DebugToolsPanel: React.FC = () => {
  const appContext = useApp();
  const [appState] = appContext.appState;
  const [, setShowCheatConsole] = appContext.showCheatConsole;
  const [debugTick, setDebugTick] = useState(0);
  const [openSections, setOpenSections] = useState<Record<SectionId, boolean>>(() => rememberedSections);
  const [modules, setModules] = useState<string[]>([]);
  const [modulesLoading, setModulesLoading] = useState(false);
  const [modulesLoaded, setModulesLoaded] = useState(false);
  const [warpFilter, setWarpFilter] = useState('');

  useEffect(() => {
    if(modulesLoaded){ return; }
    let cancelled = false;
    setModulesLoading(true);
    KotOR.CheatConsoleManager.listModules().then((list) => {
      if(cancelled){ return; }
      setModules(list);
      setModulesLoaded(true);
      setModulesLoading(false);
    }).catch((e) => {
      console.error(e);
      if(cancelled){ return; }
      setModulesLoaded(true);
      setModulesLoading(false);
    });
    return () => { cancelled = true; };
  }, [modulesLoaded]);

  const filteredModules = useMemo(() => {
    const query = warpFilter.trim().toLowerCase();
    if(!query){ return modules; }
    return modules.filter((name) => name.includes(query));
  }, [modules, warpFilter]);

  const currentModule = (KotOR.GameState.module?.filename || '').toLowerCase();
  const moduleSubtitle = KotOR.GameState.module?.filename
    || KotOR.GameState.module?.area?.name
    || 'No module loaded';

  const bumpDebug = () => setDebugTick((t) => t + 1);

  const onToggleSection = (id: SectionId) => {
    setOpenSections((prev) => rememberedSections = { ...prev, [id]: !prev[id] });
  };

  const onClose = () => {
    setShowCheatConsole(false);
  };

  const onToggleDebugger = () => {
    appState.toggleDebugger();
    setShowCheatConsole(false);
  };

  const onTogglePerformanceMonitor = () => {
    appState.togglePerformanceMonitor();
    setShowCheatConsole(false);
  };

  const onReloadLastSave = () => {
    appState.reloadLastSave();
    setShowCheatConsole(false);
  };

  const onToggleDebugState = (type: EngineDebugType) => {
    KotOR.EngineDebugController.ToggleDebugState(type);
    bumpDebug();
  };

  const onWarpModule = (name: string) => {
    if(!cheats){ return; }
    appState.consoleCommand(`warp ${name}`);
    setShowCheatConsole(false);
  };

  const onSetPcDamageScale = (value: number) => {
    if(!cheats){ return; }
    const next = Number.isFinite(value) ? Math.max(0, value) : 1;
    KotOR.GameState.DEBUG_PC_DAMAGE_SCALE = next;
    // Taking less damage is a cheat.
    if(next !== 1) KotOR.GameState.PartyManager.CheatUsed = true;
    bumpDebug();
  };

  const onSetLightingDebug = (key: KotOR.OdysseyLightingDebugKey, value: number) => {
    if(!Number.isFinite(value)){ return; }
    KotOR.OdysseyLightingDebug.set(key, value);
    bumpDebug();
  };

  const onResetLightingDebug = () => {
    KotOR.OdysseyLightingDebug.reset();
    bumpDebug();
  };

  const onToggleFloatyAllAttackers = () => {
    KotOR.GameState.DEBUG_COMBAT_FLOATY_ALL_ATTACKERS = !KotOR.GameState.DEBUG_COMBAT_FLOATY_ALL_ATTACKERS;
    bumpDebug();
  };

  const onToggleShipBuild = () => {
    if(!cheats){ return; }
    appState.consoleCommand('shipbuild');
    bumpDebug();
  };

  const onToggleCheats = () => {
    KotOR.gameConsole().setCheatsEnabled(!cheats);
    bumpDebug();
  };

  const onTogglePointerLock = () => {
    KotOR.Mouse.setPointerLockEnabled(!KotOR.Mouse.isPointerLockEnabled());
    bumpDebug();
  };

  // Touch debugTick so toggles re-render.
  void debugTick;

  const pointerLock = KotOR.Mouse.isPointerLockEnabled();
  const cheats = KotOR.gameConsole().cheatsEnabled;

  const pcDamageScale = KotOR.GameState.DEBUG_PC_DAMAGE_SCALE;
  const floatyAllAttackers = KotOR.GameState.DEBUG_COMBAT_FLOATY_ALL_ATTACKERS;
  const shipBuild = KotOR.GameState.shipBuild;
  const lastSave = KotOR.SaveGame.lastLoaded();

  return (
    <div className="debug-tools-panel">
      <div className="debug-tools-chrome">
        <div className="debug-tools-chrome-text">
          <div className="debug-tools-title">Debug Console</div>
          <div className="debug-tools-subtitle" title={moduleSubtitle}>{moduleSubtitle}</div>
        </div>
        <button type="button" className="debug-tools-close" onClick={onClose}>Close</button>
      </div>

      <div className="debug-tools-body">
        <CollapsibleSection
          id="tools"
          title="Tools"
          open={openSections.tools}
          onToggle={onToggleSection}
        >
          <div className="debug-tools-btn-row">
            <button type="button" className="console-btn console-btn-small" onClick={onToggleDebugger}>
              Dev Tools
            </button>
            <button type="button" className="console-btn console-btn-small" onClick={onTogglePerformanceMonitor}>
              Toggle Stats
            </button>
            <button
              type="button"
              className="console-btn console-btn-small"
              onClick={onReloadLastSave}
              disabled={!lastSave}
              title={lastSave ? `Load ${lastSave.folderName} again` : 'No save has been loaded yet'}
            >
              Reload Last Save
            </button>
          </div>
          <ConsoleToggle
            active={cheats}
            onClick={onToggleCheats}
            title="EnableCheats in the INI. On: the console key (left of 1) opens the command line, and warping, Ship Build and the damage scale work. Using a cheat marks the save."
          >
            Cheats
          </ConsoleToggle>
          <ConsoleToggle
            active={pointerLock}
            onClick={onTogglePointerLock}
            title="Keep the mouse in the game after a click (Esc releases it). Off: the mouse only locks while dragging the camera."
          >
            Pointer Lock
          </ConsoleToggle>
        </CollapsibleSection>

        <CollapsibleSection
          id="warp"
          title="Warp"
          open={openSections.warp}
          onToggle={onToggleSection}
        >
          {!cheats && (
            <div className="console-warp-empty">Turn on Cheats to warp.</div>
          )}
          <input
            className="console-filter-input"
            type="text"
            placeholder="Filter modules..."
            value={warpFilter}
            onChange={(e) => setWarpFilter(e.target.value)}
          />
          <div className="console-warp-list">
            {modulesLoading && (
              <div className="console-warp-empty">Loading modules...</div>
            )}
            {!modulesLoading && filteredModules.length === 0 && (
              <div className="console-warp-empty">No modules found</div>
            )}
            {!modulesLoading && filteredModules.map((name) => {
              const isCurrent = currentModule === name;
              return (
                <button
                  key={name}
                  type="button"
                  className={`console-warp-item${isCurrent ? ' current' : ''}`}
                  onClick={() => onWarpModule(name)}
                  disabled={!cheats}
                  title={`warp ${name}`}
                  aria-current={isCurrent ? 'location' : undefined}
                >
                  <span className="console-warp-item-name">{name}</span>
                  {isCurrent && <span className="console-warp-item-badge">Current</span>}
                </button>
              );
            })}
          </div>
          <div className="console-warp-count">
            {modulesLoading ? '…' : `${filteredModules.length} / ${modules.length}`}
          </div>
        </CollapsibleSection>

        {DEBUG_GROUPS.map((group) => (
          <CollapsibleSection
            key={group.id}
            id={group.id}
            title={group.label}
            open={openSections[group.id]}
            onToggle={onToggleSection}
          >
            <div className="console-toggle-list">
              {group.types.map((type) => (
                <ConsoleToggle
                  key={type}
                  active={KotOR.EngineDebugController.GetDebugState(type)}
                  onClick={() => onToggleDebugState(type)}
                >
                  {debugToggleLabel(type)}
                </ConsoleToggle>
              ))}
              {group.id === 'general' && (
                <ConsoleToggle
                  active={shipBuild}
                  onClick={onToggleShipBuild}
                  disabled={!cheats}
                  title="When on (default), NWScript ShipBuild() returns TRUE (shipping build). Off = debug-capable build."
                >
                  Ship Build
                </ConsoleToggle>
              )}
            </div>
          </CollapsibleSection>
        ))}

        <CollapsibleSection
          id="combat"
          title="Combat"
          open={openSections.combat}
          onToggle={onToggleSection}
        >
          <div className="console-submenu-row">
            <label className="console-submenu-label" htmlFor="pc-damage-scale">
              PC Damage Scale
            </label>
            <NumberField
              id="pc-damage-scale"
              className="console-number-input"
              min={0}
              max={10}
              step={0.05}
              value={pcDamageScale}
              disabled={!cheats}
              onCommit={onSetPcDamageScale}
            />
          </div>
          <div className="debug-tools-btn-row">
            {PC_DAMAGE_SCALE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`console-btn console-btn-small console-choice ${pcDamageScale === preset ? 'on' : 'off'}`}
                onClick={() => onSetPcDamageScale(preset)}
                disabled={!cheats}
                aria-pressed={pcDamageScale === preset}
              >
                {preset}
              </button>
            ))}
          </div>
          <div className="console-toggle-list">
            <ConsoleToggle
              active={floatyAllAttackers}
              onClick={onToggleFloatyAllAttackers}
              title="When on, combat floaties show for any attacker (legacy). Off = player attacker only."
            >
              Floaty All Attackers
            </ConsoleToggle>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          id="lighting"
          title="Lighting"
          open={openSections.lighting}
          onToggle={onToggleSection}
        >
          <div className="console-toggle-list console-lighting-toggles">
            {LIGHTING_DEBUG_TYPES.map((type) => (
              <ConsoleToggle
                key={type}
                active={KotOR.EngineDebugController.GetDebugState(type)}
                onClick={() => onToggleDebugState(type)}
              >
                {debugToggleLabel(type)}
              </ConsoleToggle>
            ))}
          </div>
          <div className="console-lighting-tunables">
            {KotOR.ODYSSEY_LIGHTING_DEBUG_KEYS.map((key) => (
              <div key={key} className="console-submenu-row">
                <label className="console-submenu-label" htmlFor={`lighting-${key}`} title={key}>
                  {key}
                </label>
                <NumberField
                  id={`lighting-${key}`}
                  className="console-number-input console-number-input-wide"
                  step="any"
                  value={KotOR.OdysseyLightingDebug.get(key)}
                  onCommit={(value) => onSetLightingDebug(key, value)}
                />
              </div>
            ))}
          </div>
          <div className="debug-tools-btn-row">
            <button
              type="button"
              className="console-btn console-btn-small flex-1"
              onClick={onResetLightingDebug}
              title="Reset all lighting knobs to defaults (lightreset)"
            >
              Reset Lighting
            </button>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          id="gamepad"
          title="Gamepad"
          open={openSections.gamepad}
          onToggle={onToggleSection}
        >
          <GamepadDebugSection />
        </CollapsibleSection>

        <CollapsibleSection
          id="touch"
          title="Touch"
          open={openSections.touch}
          onToggle={onToggleSection}
        >
          <TouchHudDebugSection />
        </CollapsibleSection>

        <CollapsibleSection
          id="pacing"
          title="Frame Pacing"
          open={openSections.pacing}
          onToggle={onToggleSection}
        >
          <FramePacingDebugSection />
        </CollapsibleSection>
      </div>
    </div>
  );
};
