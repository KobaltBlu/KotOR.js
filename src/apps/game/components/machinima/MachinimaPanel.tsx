import React, { useCallback, useEffect, useMemo, useState } from "react";
import * as KotOR from "@apps/game/KotOR";
import type { CameraKey, CaptureMode, DirectorStatus, MachinimaTake, MachinimaTrack } from "@apps/game/KotOR";
import "./machinima.scss";

/**
 * Machinima panel: build and save camera tracks, preview them, and record
 * takes with a countdown. A developer tool, so plain HTML rather than game GUI.
 *
 * Ctrl+Shift+M shows / hides it (or open the game with ?machinima=1).
 * While it is open: F9 records, Shift+F9 previews, Esc stops.
 */

const Director = () => KotOR.Machinima;
const EASES: CameraKey['ease'][] = ['linear', 'in', 'out', 'inOut', 'smooth', 'hold'];

function openOnLoad(): boolean {
  try { return new URLSearchParams(window.location.search).get('machinima') === '1'; } catch { return false; }
}

function lookLabel(key: CameraKey): string {
  const look = key.look as Record<string, unknown>;
  if ('tag' in look) return `→ ${look.tag}`;
  if ('point' in look) return '→ point';
  return 'fixed';
}

function fmt(n: number, digits = 2): string {
  return Number.isFinite(n) ? n.toFixed(digits) : '-';
}

function megabytes(bytes: number): string {
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/** Keys typed in the panel must not reach the game's controls. */
const stopKeys = (e: React.KeyboardEvent) => e.stopPropagation();

export const MachinimaPanel: React.FC = () => {
  const [open, setOpen] = useState<boolean>(openOnLoad);
  const [status, setStatus] = useState<DirectorStatus>(() => Director().status());
  const [, setTick] = useState(0);
  const [saved, setSaved] = useState<string[]>([]);
  const [selectedSaved, setSelectedSaved] = useState('');
  const [mode, setMode] = useState<CaptureMode>('builtin');
  const [audio, setAudio] = useState(true);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [newKeyGap, setNewKeyGap] = useState(2);
  const [selectedPreset, setSelectedPreset] = useState('');
  const [travelling, setTravelling] = useState(false);

  const track: MachinimaTrack | null = Director().track;
  const refresh = useCallback(() => setTick((n) => n + 1), []);
  const report = useCallback((error: unknown) => setMessage(String((error as Error)?.message ?? error)), []);

  const reloadSaved = useCallback(() => {
    Director().list().then(setSaved).catch(report);
  }, [report]);

  useEffect(() => Director().onChange((s) => setStatus(s)), []);
  useEffect(() => { if (open) reloadSaved(); }, [open, reloadSaved, status.storeRevision]);

  const busy = status.state === 'countdown' || status.state === 'playing' || status.state === 'preview';
  const duration = status.duration;
  const options = track?.options ?? {};

  const setOption = (key: string, value: unknown) => {
    Director().edit((t) => { t.options = { ...(t.options ?? {}), [key]: value }; });
    refresh();
  };

  const record = useCallback(() => {
    setMessage(null);
    try {
      (document.activeElement as HTMLElement | null)?.blur?.();
      Director().play({ mode, audio }).then((take) => {
        if (take) setMessage(`Recorded ${take.name} (${fmt(take.seconds, 1)} s, ${megabytes(take.blob.size)})`);
        refresh();
      }).catch(report);
    } catch (error) { report(error); }
  }, [mode, audio, refresh, report]);

  const preview = useCallback(() => {
    setMessage(null);
    try {
      (document.activeElement as HTMLElement | null)?.blur?.();
      Director().preview().catch(report);
    } catch (error) { report(error); }
  }, [report]);

  // Hotkeys: Ctrl+Shift+M toggles; F9 / Shift+F9 / Esc while open.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && (e.key === 'M' || e.key === 'm')) {
        e.preventDefault();
        setOpen((v) => !v);
        return;
      }
      if (!open || e.repeat) return;
      if (e.code === 'F9') {
        e.preventDefault();
        if (e.shiftKey) preview(); else record();
      } else if (e.code === 'Escape' && Director().state !== 'idle') {
        e.preventDefault();
        e.stopPropagation();
        Director().stop();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, record, preview]);

  const editKey = (index: number, patch: Partial<CameraKey>) => {
    Director().edit((t) => {
      Object.assign(t.cameraKeys[index], patch);
      if (patch.t !== undefined) t.cameraKeys.sort((a, b) => a.t - b.t);
    });
    refresh();
  };

  const removeKey = (index: number) => {
    Director().edit((t) => { t.cameraKeys.splice(index, 1); });
    refresh();
  };

  const removeCue = (index: number) => {
    Director().edit((t) => { t.cues?.splice(index, 1); });
    refresh();
  };

  const addKey = () => {
    setMessage(null);
    try {
      const keys = Director().track?.cameraKeys ?? [];
      const t = keys.length ? keys[keys.length - 1].t + Math.max(0, newKeyGap) : 0;
      Director().keyFromView(t);
      refresh();
    } catch (error) { report(error); }
  };

  const save = async () => {
    setMessage(null);
    try {
      await Director().save();
      reloadSaved();
      setMessage(`Saved "${Director().track?.name}"`);
    } catch (error) { report(error); }
  };

  const openSaved = async () => {
    if (!selectedSaved) return;
    setMessage(null);
    try { await Director().open(selectedSaved); refresh(); } catch (error) { report(error); }
  };

  const deleteSaved = async () => {
    if (!selectedSaved || !window.confirm(`Delete the saved track "${selectedSaved}"?`)) return;
    try { await Director().remove(selectedSaved); setSelectedSaved(''); reloadSaved(); } catch (error) { report(error); }
  };

  const openJson = () => {
    setJsonText(Director().exportJson() ?? '');
    setJsonOpen(true);
  };

  const applyJson = () => {
    setMessage(null);
    try { Director().importJson(jsonText); setJsonOpen(false); refresh(); } catch (error) { report(error); }
  };

  const downloadJson = () => {
    const json = Director().exportJson();
    if (!json || json === 'null') return;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(track?.name || 'track').replace(/[^\w-]+/g, '_')}.machinima.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const presets: MachinimaTrack[] = useMemo(() => (open ? Director().presets() : []), [open]);
  const presetInfo = presets.find((p) => p.name === selectedPreset)?.description;

  const loadPreset = async (travel: boolean) => {
    if (!selectedPreset) return;
    setMessage(null);
    setTravelling(travel);
    try {
      await Director().loadPreset(selectedPreset, { travel });
      refresh();
      setMessage(travel ? `"${selectedPreset}" is ready: press F9 to record` : `Loaded "${selectedPreset}"`);
    } catch (error) { report(error); }
    finally { setTravelling(false); }
  };

  const importFile = (file: File | undefined) => {
    if (!file) return;
    file.text().then((text) => { Director().importJson(text); refresh(); }).catch(report);
  };

  const takes: MachinimaTake[] = Director().takes;
  const takeHidden = busy && status.mode === 'external';
  const collapsed = busy && !takeHidden;

  const countdownOverlay = status.state === 'countdown' && status.countdown > 0 && (
    <div className="machinima-countdown" aria-live="assertive">
      <div className="machinima-countdown-number">{status.countdown}</div>
      <div className="machinima-countdown-hint">{status.mode === 'external' ? 'Start OBS now' : 'Get ready to move'}</div>
    </div>
  );

  const keys = track?.cameraKeys ?? [];
  const cues = track?.cues ?? [];
  const scrubValue = useMemo(() => Math.min(status.t, duration || 0), [status.t, duration]);

  if (!open) return countdownOverlay || null;

  return (
    <>
      {countdownOverlay}
      {takeHidden ? null : (
        <div className={`machinima-panel${collapsed ? ' collapsed' : ''}`} onKeyDown={stopKeys} onKeyUp={stopKeys} onKeyPress={stopKeys}>
          <div className="machinima-chrome">
            <div className="machinima-title">
              Machinima
              <span className={`machinima-state state-${status.state}`}>
                {status.recording ? '● REC ' : ''}{status.state}
              </span>
            </div>
            <div className="machinima-clock">{fmt(status.t)} / {fmt(duration)} s</div>
            {busy ? (
              <button type="button" className="mbtn danger" onClick={() => Director().stop()} title="Esc">Stop</button>
            ) : (
              <button type="button" className="mbtn" onClick={() => setOpen(false)} title="Ctrl+Shift+M">Close</button>
            )}
          </div>

          {!collapsed && (
            <div className="machinima-body">
              {message && <div className="machinima-message" onClick={() => setMessage(null)}>{message}</div>}
              {status.lastError && <div className="machinima-message error">{status.lastError}</div>}

              {presets.length > 0 && (
                <section>
                  <h4>Presets <span className="mdim">shots that show off the renderer</span></h4>
                  <div className="mrow">
                    <select className="minput grow" value={selectedPreset} onChange={(e) => setSelectedPreset(e.target.value)}>
                      <option value="">Presets ({presets.length})</option>
                      {presets.map((p) => <option key={p.name} value={p.name}>{p.name}{p.module ? ` (${p.module})` : ''}</option>)}
                    </select>
                    <button type="button" className="mbtn" onClick={() => loadPreset(false)} disabled={!selectedPreset || travelling}>Load</button>
                    <button type="button" className="mbtn" onClick={() => loadPreset(true)} disabled={!selectedPreset || travelling} title="Load it, travel to its module and stand on its mark">
                      {travelling ? 'Travelling…' : 'Go there'}
                    </button>
                  </div>
                  {presetInfo && <div className="mdim mnote">{presetInfo}</div>}
                </section>
              )}

              <section>
                <h4>Track</h4>
                <div className="mrow">
                  <input
                    className="minput grow"
                    value={track?.name ?? ''}
                    placeholder="Track name"
                    onChange={(e) => { const name = e.target.value; Director().edit((t) => { t.name = name; }); refresh(); }}
                  />
                  <button type="button" className="mbtn" onClick={() => { Director().create('Untitled'); refresh(); }}>New</button>
                  <button type="button" className="mbtn" onClick={save} disabled={!track}>Save</button>
                </div>
                <div className="mrow">
                  <select className="minput grow" value={selectedSaved} onChange={(e) => setSelectedSaved(e.target.value)}>
                    <option value="">Saved tracks ({saved.length})</option>
                    {saved.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                  <button type="button" className="mbtn" onClick={openSaved} disabled={!selectedSaved}>Open</button>
                  <button type="button" className="mbtn" onClick={deleteSaved} disabled={!selectedSaved}>Delete</button>
                </div>
                <div className="mrow">
                  <button type="button" className="mbtn" onClick={openJson}>Edit JSON</button>
                  <button type="button" className="mbtn" onClick={downloadJson} disabled={!track}>Export</button>
                  <label className="mbtn">
                    Import
                    <input type="file" accept=".json,application/json" hidden onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                </div>
                {jsonOpen && (
                  <div className="machinima-json">
                    <textarea className="minput" value={jsonText} onChange={(e) => setJsonText(e.target.value)} spellCheck={false} />
                    <div className="mrow">
                      <button type="button" className="mbtn" onClick={applyJson}>Apply</button>
                      <button type="button" className="mbtn" onClick={() => setJsonOpen(false)}>Cancel</button>
                    </div>
                  </div>
                )}
              </section>

              <section>
                <h4>Camera keys <span className="mdim">frame shots with F8 (fly camera)</span></h4>
                <div className="mrow">
                  <button type="button" className="mbtn grow" onClick={addKey}>+ Key from current view</button>
                  <label className="mdim">gap</label>
                  <input className="minput num" type="number" min={0} step={0.5} value={newKeyGap} onChange={(e) => setNewKeyGap(Number(e.target.value))} />
                  <span className="mdim">s</span>
                </div>
                {keys.length === 0 && <div className="mdim">No keys yet.</div>}
                {keys.length > 0 && (
                  <table className="mtable">
                    <thead><tr><th>t</th><th>aim</th><th>fov</th><th>ease</th><th /></tr></thead>
                    <tbody>
                      {keys.map((key, i) => (
                        <tr key={i}>
                          <td><input className="minput num" type="number" step={0.1} min={0} value={key.t} onChange={(e) => editKey(i, { t: Number(e.target.value) })} /></td>
                          <td title={JSON.stringify(key.pos)}>{lookLabel(key)}</td>
                          <td><input className="minput num" type="number" step={1} min={5} max={170} value={key.fov ?? 55} onChange={(e) => editKey(i, { fov: Number(e.target.value) })} /></td>
                          <td>
                            <select className="minput" value={key.ease ?? 'linear'} onChange={(e) => editKey(i, { ease: e.target.value as CameraKey['ease'] })}>
                              {EASES.map((ease) => <option key={ease} value={ease}>{ease}</option>)}
                            </select>
                          </td>
                          <td className="mactions">
                            <button type="button" className="mbtn small" title="View this key" onClick={() => { try { Director().scrub(key.t); } catch (err) { report(err); } }}>◉</button>
                            <button type="button" className="mbtn small" title="Remove" onClick={() => removeKey(i)}>✕</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>

              {cues.length > 0 && (
                <section>
                  <h4>Cues <span className="mdim">add or edit in JSON</span></h4>
                  <table className="mtable">
                    <tbody>
                      {cues.map((cue, i) => (
                        <tr key={i}>
                          <td>{fmt(cue.t)}</td>
                          <td>{cue.type}</td>
                          <td className="mdim" title={JSON.stringify(cue)}>{'tag' in cue ? String(cue.tag) : ''}</td>
                          <td className="mactions"><button type="button" className="mbtn small" onClick={() => removeCue(i)}>✕</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}

              <section>
                <h4>Timeline</h4>
                <div className="mrow">
                  <input
                    className="grow"
                    type="range"
                    min={0}
                    max={duration || 1}
                    step={0.01}
                    value={scrubValue}
                    disabled={!keys.length}
                    onChange={(e) => { try { Director().scrub(Number(e.target.value)); } catch (err) { report(err); } }}
                  />
                  <button type="button" className="mbtn" onClick={() => Director().release()} disabled={status.state !== 'scrub'}>Release</button>
                </div>
                <div className="mrow">
                  <button type="button" className="mbtn grow" onClick={preview} disabled={!keys.length} title="Shift+F9">▶ Preview</button>
                </div>
              </section>

              <section>
                <h4>Start mark</h4>
                <div className="mrow">
                  <button type="button" className="mbtn grow" onClick={() => { try { Director().setMarkFromPlayer(); refresh(); } catch (err) { report(err); } }}>Set mark here</button>
                  <button type="button" className="mbtn grow" onClick={() => { if (!Director().placeOnMark()) setMessage('No mark set'); }} disabled={!track?.mark}>Put PC on mark</button>
                </div>
                <div className="mdim">{track?.mark ? `(${track.mark.pos.map((n) => fmt(n, 1)).join(', ')}) — each take starts here` : 'No mark: takes start wherever the PC stands.'}</div>
              </section>

              <section>
                <h4>Take</h4>
                <div className="mrow">
                  <label className="mdim">countdown</label>
                  <input className="minput num" type="number" min={0} max={30} value={options.countdown ?? 5} onChange={(e) => setOption('countdown', Number(e.target.value))} />
                  <label className="mdim">fps</label>
                  <input className="minput num" type="number" min={1} max={240} value={options.fps ?? 60} onChange={(e) => setOption('fps', Number(e.target.value))} />
                  <label className="mdim">tail</label>
                  <input className="minput num" type="number" min={0} step={0.5} value={options.tail ?? 0.5} onChange={(e) => setOption('tail', Number(e.target.value))} />
                </div>
                <div className="mrow">
                  <select className="minput grow" value={mode} onChange={(e) => setMode(e.target.value as CaptureMode)}>
                    <option value="builtin">Record the game canvas (WebM)</option>
                    <option value="external">Countdown + camera only (OBS)</option>
                  </select>
                </div>
                <div className="mrow">
                  <label className="mcheck"><input type="checkbox" checked={options.hideHud ?? true} onChange={(e) => setOption('hideHud', e.target.checked)} /> Hide HUD</label>
                  <label className="mcheck"><input type="checkbox" checked={audio} disabled={mode !== 'builtin'} onChange={(e) => setAudio(e.target.checked)} /> Game audio</label>
                </div>
                <div className="mrow">
                  <button type="button" className="mbtn rec grow" onClick={record} disabled={!keys.length} title="F9">● {mode === 'builtin' ? 'Record' : 'Start take'}</button>
                </div>
              </section>

              {takes.length > 0 && (
                <section>
                  <h4>Takes</h4>
                  <table className="mtable">
                    <tbody>
                      {takes.map((take) => (
                        <tr key={take.id}>
                          <td>{take.name}</td>
                          <td className="mdim">{fmt(take.seconds, 1)} s · {megabytes(take.blob.size)}</td>
                          <td className="mactions">
                            <a className="mbtn small" href={take.url} target="_blank" rel="noreferrer" title="Watch">▶</a>
                            <button type="button" className="mbtn small" title="Save" onClick={() => Director().download(take).catch(report)}>⤓</button>
                            <button type="button" className="mbtn small" title="Discard" onClick={() => { Director().discardTake(take.id); refresh(); }}>✕</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}

              <div className="mdim mfoot">F9 record · Shift+F9 preview · Esc stop · Ctrl+Shift+M hide</div>
            </div>
          )}
        </div>
      )}
    </>
  );
};
