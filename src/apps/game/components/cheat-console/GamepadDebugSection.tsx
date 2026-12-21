import React, { useEffect, useRef, useState } from "react";
import * as KotOR from "@apps/game/KotOR";

const GLYPH_CHOICES: { value: number; label: string }[] = [
  { value: 0, label: 'Auto' },
  { value: 1, label: 'Xbox' },
  { value: 2, label: 'PlayStation' },
  { value: 3, label: 'Switch' },
];

const SIM_CHOICES: { value: KotOR.PadFamily | undefined; label: string }[] = [
  { value: undefined, label: 'Off' },
  { value: 'xbox', label: 'Xbox' },
  { value: 'playstation', label: 'PlayStation' },
  { value: 'nintendo', label: 'Switch' },
];

const STICK_SIZE = 56;

const Stick: React.FC<{ label: string; rawX: number; rawY: number; x: number; y: number }> = ({ label, rawX, rawY, x, y }) => {
  const at = (v: number) => `${((v + 1) / 2) * 100}%`;
  const dz = KotOR.STICK_DEADZONE * STICK_SIZE;
  return (
    <div>
      <div className="console-pad-stick" title={`${label} raw (${rawX.toFixed(2)}, ${rawY.toFixed(2)}) → (${x.toFixed(2)}, ${y.toFixed(2)})`}>
        <span className="deadzone" style={{ width: dz, height: dz, left: (STICK_SIZE - dz) / 2 - 1, top: (STICK_SIZE - dz) / 2 - 1 }} />
        <span className="raw" style={{ left: at(rawX), top: at(rawY) }} />
        <span className="dot" style={{ left: at(x), top: at(y) }} />
      </div>
      <div className="console-pad-caption">{label} {x.toFixed(2)}, {y.toFixed(2)}</div>
    </div>
  );
};

const Trigger: React.FC<{ label: string; value: number }> = ({ label, value }) => (
  <div>
    <div className="console-pad-trigger" title={`${label} ${value.toFixed(2)}`}>
      <span className="fill" style={{ height: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
    <div className="console-pad-caption">{label}</div>
  </div>
);

const LOG_LIMIT = 40;

interface LogEntry {
  id: number;
  time: string;
  text: string;
}

function describeEvent(e: KotOR.PadInputEvent): string {
  const action = e.action ? ` (${e.action})` : '';
  if(e.kind === 'axis'){
    const hat = e.hat ? ` = ${e.hat}` : '';
    return `axis ${e.index} → ${e.value.toFixed(3)}${hat}${action}`;
  }
  return `button ${e.index} ${e.kind === 'press' ? 'pressed' : 'released'} (value ${e.value.toFixed(2)})${action}`;
}

/**
 * Every raw button and axis of the active pad with its index, value and the
 * game action it drives, plus a log of changes. Shows whether the D-pad comes
 * in as buttons 12-15 or as an axis.
 */
const PadInputInspector: React.FC<{ active: KotOR.ActivePadDebugState }> = ({ active }) => {
  const [log, setLog] = useState<LogEntry[]>([]);
  const prev = useRef<{ key: string; pressed?: boolean[]; axes?: number[] }>({ key: '' });
  const nextId = useRef(0);

  useEffect(() => {
    const key = `${active.index}|${active.id}`;
    if(prev.current.key !== key){
      prev.current = { key };
    }
    const { events, axes } = KotOR.diffPadInputs(prev.current.pressed, prev.current.axes, active.buttons, active.axisStates);
    prev.current.pressed = active.buttons.map((b) => b.pressed);
    prev.current.axes = axes;
    if(!events.length) return;
    const time = new Date().toLocaleTimeString(undefined, { hour12: false });
    const added = events.map((e) => ({ id: nextId.current++, time, text: describeEvent(e) }));
    setLog((old) => [...added.reverse(), ...old].slice(0, LOG_LIMIT));
  }, [active]);

  const held = (['up', 'down', 'left', 'right'] as const).filter((d) => active.dpadHeld[d]);
  const nonStandard = active.mapping !== 'standard';

  return (
    <div className="console-pad-inspector">
      <div className="console-submenu-row">
        <span className="console-submenu-label">Input Inspector</span>
      </div>
      <div className="console-pad-meta">
        D-pad read from <b>{active.dpadSourceText}</b> · held {held.length ? held.join(', ') : 'none'}
        <br />Button layout: {active.layoutText}
      </div>
      {nonStandard && active.layoutText === 'standard' && (
        <div className="console-pad-warn">
          The browser has no standard layout for this pad, so button and axis numbers are the pad's own
          and may not match the game actions listed. A D-pad on an axis shows up in the axis table.
        </div>
      )}
      <table className="console-pad-table">
        <thead>
          <tr><th>Btn</th><th>Name</th><th>Held</th><th>Value</th><th>Game action</th></tr>
        </thead>
        <tbody>
          {active.buttons.map((b) => (
            <tr key={b.index} className={b.pressed ? 'held' : ''}>
              <td>{b.index}</td>
              <td>{b.name}</td>
              <td>{b.pressed ? 'yes' : ''}</td>
              <td>{b.value.toFixed(2)}</td>
              <td>{b.action || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="console-pad-table">
        <thead>
          <tr><th>Axis</th><th>Raw value</th><th>Game action</th></tr>
        </thead>
        <tbody>
          {active.axisStates.map((a) => (
            <tr key={a.index} className={Math.abs(a.value) > 0.2 && Math.abs(a.value) <= 1.01 ? 'held' : ''}>
              <td>{a.index}</td>
              <td>{a.value.toFixed(4)}{a.hat !== undefined ? ` (${a.hat})` : ''}</td>
              <td>{a.action || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="console-submenu-row">
        <span className="console-submenu-label">Input Log</span>
        <button type="button" className="console-btn console-btn-small" onClick={() => setLog([])} disabled={!log.length}>
          Clear
        </button>
      </div>
      <div className="console-pad-log" role="log" aria-live="off">
        {log.length === 0
          ? <div className="console-warp-empty">Press buttons or move sticks to log them.</div>
          : log.map((l) => <div key={l.id}><span className="time">{l.time}</span> {l.text}</div>)}
      </div>
    </div>
  );
};

/**
 * Live controller readout for the debug console: connected pads, which one
 * the game reads, held buttons, sticks before and after the dead zone, and
 * the glyph / prompt settings.
 */
export const GamepadDebugSection: React.FC = () => {
  const [snapshot, setSnapshot] = useState<KotOR.GamepadDebugSnapshot>(() => KotOR.getGamepadDebugSnapshot());
  const [rumbleNote, setRumbleNote] = useState('');

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      setSnapshot(KotOR.getGamepadDebugSnapshot());
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const simulateRow = (
    <>
      <div className="console-submenu-row">
        <span className="console-submenu-label" title="Pretend a pad is plugged in so its prompts and button symbols show (padsim)">
          Simulate Pad
        </span>
      </div>
      <div className="debug-tools-btn-row">
        {SIM_CHOICES.map((c) => (
          <button
            key={c.label}
            type="button"
            className={`console-btn console-btn-small console-choice ${snapshot.simulatedFamily === c.value ? 'on' : 'off'}`}
            onClick={() => KotOR.setSimulatedPad(c.value)}
            aria-pressed={snapshot.simulatedFamily === c.value}
          >
            {c.label}
          </button>
        ))}
      </div>
    </>
  );

  if(!snapshot.supported){
    return (
      <>
        <div className="console-warp-empty">This browser does not support gamepads.</div>
        {simulateRow}
      </>
    );
  }

  const active = snapshot.active;
  const family = active?.shownFamily ?? 'xbox';
  const lf = KotOR.glyphName('lt', family);
  const rf = KotOR.glyphName('rt', family);

  const onRumble = () => {
    setRumbleNote('');
    void KotOR.rumbleActivePad(400, 1, 1).then((ok) => {
      if(!ok) setRumbleNote('This pad cannot rumble.');
    });
  };

  return (
    <>
      {simulateRow}
      {snapshot.pads.length === 0 ? (
        <div className="console-warp-empty">No pad seen yet. Press a button on the pad.</div>
      ) : (
        <div className="console-pad-list">
          {snapshot.pads.map((p) => (
            <button
              key={p.index}
              type="button"
              className={`console-btn console-btn-small console-choice console-pad-item ${p.active ? 'on' : 'off'}`}
              onClick={() => KotOR.selectActivePad(p.index)}
              title={`${p.id}\n${p.mapping} mapping, ${p.buttonCount} buttons, ${p.axisCount} axes${p.canRumble ? ', rumble' : ''}`}
              aria-pressed={p.active}
            >
              [{p.index}] {p.id}
              <span className="console-pad-item-meta">
                mapping {p.mapping === 'standard' ? 'standard' : `${p.mapping} (not standard)`} · {p.buttonCount} buttons · {p.axisCount} axes
              </span>
            </button>
          ))}
        </div>
      )}

      {active && (
        <>
          <div className="console-pad-meta">
            {active.family} pad · {active.mapping} mapping · showing {active.shownFamily} symbols · pad input {snapshot.padIsActiveInput ? 'active' : 'idle'}
          </div>
          <div className="console-pad-sticks">
            <Stick label="L" rawX={active.axes[0] ?? 0} rawY={active.axes[1] ?? 0} x={active.leftStick.x} y={active.leftStick.y} />
            <Stick label="R" rawX={active.axes[2] ?? 0} rawY={active.axes[3] ?? 0} x={active.rightStick.x} y={active.rightStick.y} />
            <Trigger label={lf} value={active.leftTrigger} />
            <Trigger label={rf} value={active.rightTrigger} />
          </div>
          <div className="console-pad-buttons">
            {active.buttons.map((b) => (
              <span
                key={b.index}
                className={`console-pad-button${b.pressed ? ' held' : ''}`}
                title={`Button ${b.index}: ${b.value.toFixed(2)}`}
              >
                {b.name}
              </span>
            ))}
          </div>
          <PadInputInspector active={active} />
        </>
      )}

      <div className="console-submenu-row">
        <span className="console-submenu-label">Button Symbols</span>
      </div>
      <div className="debug-tools-btn-row">
        {GLYPH_CHOICES.map((c) => (
          <button
            key={c.value}
            type="button"
            className={`console-btn console-btn-small console-choice ${snapshot.glyphOverride === c.value ? 'on' : 'off'}`}
            onClick={() => KotOR.setGlyphOverride(c.value)}
            aria-pressed={snapshot.glyphOverride === c.value}
          >
            {c.label}
          </button>
        ))}
      </div>
      <div className="console-toggle-list">
        <button
          type="button"
          role="switch"
          className={`console-toggle ${snapshot.promptsEnabled ? 'on' : 'off'}`}
          onClick={() => KotOR.setPromptsEnabled(!snapshot.promptsEnabled)}
          aria-checked={snapshot.promptsEnabled}
          title="On-screen controller button prompts"
        >
          <span className="console-toggle-label">Controller Prompts</span>
          <span className="console-toggle-switch" aria-hidden="true">
            <span className="console-toggle-knob" />
          </span>
        </button>
      </div>
      <div className="debug-tools-btn-row">
        <button
          type="button"
          className="console-btn console-btn-small flex-1"
          onClick={onRumble}
          disabled={!active}
          title="Rumble the active pad (padrumble)"
        >
          Test Rumble
        </button>
        <button
          type="button"
          className="console-btn console-btn-small flex-1"
          onClick={() => KotOR.CheatConsoleManager.padInfo()}
          title="Print pad details to the console (padinfo)"
        >
          Log Pad Info
        </button>
      </div>
      {rumbleNote && <div className="console-warp-empty">{rumbleNote}</div>}
    </>
  );
};
