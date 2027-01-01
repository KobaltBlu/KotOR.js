import React, { useEffect, useId, useRef, useState } from "react";
import { ForgeButton, ForgeInput, ForgeNumberField } from "@apps/forge/components/ui";
import { hexToRgb01, rgb01ToHex } from "@apps/forge/helpers/forgeColor";
import type { Rgb } from "@apps/forge/spell-designer/drawPicture";
import type { Place } from "@apps/forge/spell-designer/editLayers";
import { partsIn, pointOf, type Layer, type LayerSettings } from "@apps/forge/spell-designer/layers";
import { colorsOf, layerAsCame, SETTING_LIMITS, settingsFor, timesOf } from "@apps/forge/spell-designer/layerSettings";
import { lengthFor, reachOf } from "@apps/forge/spell-designer/reach";
import { isBending } from "@apps/forge/spell-designer/parts";
import { PIECE_SOURCES } from "@apps/forge/spell-designer/pieces";
import { keepTemplate, listTemplates, LONGEST_NAME, templateNamed, templateNameProblem } from "@apps/forge/spell-designer/templates";
import { PIECE_TYPES } from "@apps/forge/spell-designer/pieceTypes";
import { askConfirm, askText, notifyError, notifySuccess } from "@apps/forge/messages/ForgeMessages";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

/** A color is drawn into pictures, so it is taken once the picker rests. */
const REST_MS = 200;
/** A slider this near to 100% is there. */
const CATCH = 0.03;

interface LayerProps { tab: TabSpellDesignerState; layer: Layer }

function Row({ label, title, htmlFor, isSet, onReset, children }: { label: string; title?: string; htmlFor: string; isSet: boolean; onReset: () => void; children: React.ReactNode }) {
  return (
    <div className="layer-panel__row" title={title}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      <ForgeButton size="sm" disabled={!isSet} aria-label={`Reset ${label.toLowerCase()}`} title="As it came" onClick={onReset}>Reset</ForgeButton>
    </div>
  );
}

const TIMES = [
  ["size", "Size", "Everything about it grows, and its particles go as far for their size"],
  ["amount", "Amount", "How many particles"],
  ["speed", "Speed", "Less takes longer to do the same"],
  ["length", "Length", "From one end to the other"],
] as const;

function TimesRow({ tab, layer, which, label, title }: LayerProps & { which: typeof TIMES[number][0]; label: string; title: string }) {
  const id = useId();
  const value = layer.settings[which] ?? 1;
  const [least, most] = SETTING_LIMITS[which];
  const set = (next: number | undefined): void => void tab.changeLayer(layer.name, { [which]: next });
  const percent = Math.round(value * 100);
  return (
    <Row label={label} title={title} htmlFor={id} isSet={value !== 1} onReset={() => set(undefined)}>
      {/* As far from half to all as from all to twice. */}
      <input
        id={id} type="range" min={Math.log2(least)} max={Math.log2(most)} step={0.01} value={Math.log2(value)} aria-valuetext={`${percent}%`}
        onChange={(e) => {
          const next = 2 ** Number(e.target.value);
          set(Math.abs(next - 1) < CATCH ? 1 : Number(next.toFixed(3)));
        }}
        onKeyDown={(e) => {
          const way = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -4, PageUp: 4 }[e.key];
          if (!way) return;
          e.preventDefault();
          set(Math.max(least, (percent + way * 5) / 100));
        }}
      />
      <ForgeNumberField className="forge-input" aria-label={`${label}, percent`} min={least * 100} max={most * 100} step="5" value={percent} onCommit={(next) => next > 0 && set(next / 100)} />
      <span>%</span>
    </Row>
  );
}

/** How far a layer's beams go. What a spell plays can't be stretched, so it has to be far enough here. */
function ReachNote({ tab, layer }: LayerProps) {
  const reach = reachOf(tab.odysseyModel, layer);
  if (!reach) return null;
  const { apart, isToSomeone } = tab;
  const [least, most] = SETTING_LIMITS.length;
  const length = Number(Math.min(most, Math.max(least, lengthFor(reach, layer.settings.length ?? 1, apart))).toFixed(3));
  const isThere = Math.abs(reach.to - apart) < 0.05;
  return (
    <div className="layer-panel__reach">
      <span>It goes {Number(reach.to.toFixed(1))} meters forward, however far away the target is.</span>
      {isToSomeone && !isThere && <ForgeButton size="sm" title={`Make it ${apart} meters long`} onClick={() => void tab.changeLayer(layer.name, { length }, true)}>Reach Second Person</ForgeButton>}
    </div>
  );
}

function ColorRow({ tab, layer, which, label, title, came }: LayerProps & { which: "color" | "endColor"; label: string; title: string; came?: Rgb }) {
  const id = useId();
  const value = layer.settings[which];
  const shown = value ?? (which === "endColor" ? layer.settings.color : undefined) ?? came ?? [1, 1, 1];
  const hex = rgb01ToHex({ r: shown[0], g: shown[1], b: shown[2] });
  const [picked, setPicked] = useState<string>();
  const resting = useRef<{ timer: ReturnType<typeof setTimeout>; take: () => void }>(undefined);
  useEffect(() => () => {
    // What was picked last is not lost with the panel.
    if (!resting.current) return;
    clearTimeout(resting.current.timer);
    resting.current.take();
  }, []);

  const pick = (next: string): void => {
    setPicked(next);
    clearTimeout(resting.current?.timer);
    const take = (): void => {
      resting.current = undefined;
      const rgb = hexToRgb01(next);
      if (rgb) void tab.changeLayer(layer.name, { [which]: [rgb.r, rgb.g, rgb.b] }).then(() => setPicked((now) => (now === next ? undefined : now)));
    };
    resting.current = { take, timer: setTimeout(take, REST_MS) };
  };
  return (
    <Row label={label} title={title} htmlFor={id} isSet={!!value} onReset={() => void tab.changeLayer(layer.name, { [which]: undefined })}>
      <input id={id} type="color" value={picked ?? hex} onChange={(e) => pick(e.target.value)} />
      <span className="layer-panel__note">{value || picked ? "" : which === "endColor" && layer.settings.color ? "Same as the color" : "As it came"}</span>
    </Row>
  );
}

function SecondsRow({ tab, layer, which, label, title, value }: LayerProps & { which: "starts" | "lasts"; label: string; title: string; value: number }) {
  const id = useId();
  const [least, most] = SETTING_LIMITS[which];
  return (
    <Row label={label} title={title} htmlFor={id} isSet={layer.settings[which] !== undefined} onReset={() => void tab.changeLayer(layer.name, { [which]: undefined })}>
      <ForgeNumberField id={id} className="forge-input" min={least} max={most} step="0.05" value={Number(value.toFixed(3))} onCommit={(next) => next >= 0 && void tab.changeLayer(layer.name, { [which]: next })} />
      <span className="layer-panel__note">seconds</span>
    </Row>
  );
}

const TURNS = [["turn", "Turned", "Round to one side"], ["tilt", "Tilted", "Over toward the way they face. 90 stands a flat shape up"]] as const;

function DegreesRow({ tab, layer, which, label, title }: LayerProps & { which: typeof TURNS[number][0]; label: string; title: string }) {
  const id = useId();
  const [least, most] = SETTING_LIMITS[which];
  const value = layer.settings[which] ?? 0;
  return (
    <Row label={label} title={title} htmlFor={id} isSet={value !== 0} onReset={() => void tab.changeLayer(layer.name, { [which]: undefined })}>
      <ForgeNumberField id={id} className="forge-input" min={least} max={most} step="5" value={value} onCommit={(next) => void tab.changeLayer(layer.name, { [which]: next || undefined })} />
      <span className="layer-panel__note">degrees</span>
    </Row>
  );
}

const AXES = [["Sideways", "To the right is more"], ["Forward", "Away from who it is on, the way they face"], ["Up", "Less goes into the floor"]] as const;

/** Keep a layer, to add to other effects in any project. */
function SaveAsTemplate({ tab, layer: { name } }: LayerProps) {
  const [isSaving, setSaving] = useState(false);
  const save = async (): Promise<void> => {
    try {
      const all = await listTemplates();
      const typed = await askText({
        title: "Save as Template", message: "It is kept as it is now, with its pictures. Add it from the gallery in any project.", label: "Name", value: name, maxLength: LONGEST_NAME,
        confirmLabel: "Save", problem: templateNameProblem,
      });
      if (typed === undefined) return;
      const wanted = typed.trim();
      const known = templateNamed(wanted, all);
      if (known && !(await askConfirm({ title: `Replace ${known.name}?`, message: "There is a template by that name. Effects that have it stay as they are.", confirmLabel: "Replace", danger: true }))) return;
      setSaving(true);
      await keepTemplate(await tab.takeTemplate(name, wanted), known?.id);
      notifySuccess(`${wanted} is in the gallery now, under ${PIECE_SOURCES.mine}.`);
    } catch (e) {
      console.error("LayerPanel.saveAsTemplate", e);
      notifyError(`The template could not be saved. ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSaving(false);
    }
  };
  return <ForgeButton disabled={isSaving} title="Keep it, to add to other effects in any project" onClick={() => void save()}>{isSaving ? "Saving..." : "Save as Template..."}</ForgeButton>;
}

/** The one layer that is picked: a few settings that mean the same for each. */
export function LayerPanel({ tab, layer }: LayerProps) {
  const id = useId();
  const [refused, setRefused] = useState<string>();
  const [typed, setTyped] = useState(layer.name);
  useEffect(() => setTyped(layer.name), [layer.name]);

  const { odysseyModel: model } = tab;
  const offered = settingsFor(model, layer);
  const colors = colorsOf(layer.came ?? layerAsCame(model, layer));
  const times = timesOf(model, layer);
  const place = tab.placeOfLayer(layer);
  const point = pointOf(model, layer);
  const count = partsIn(model, layer).filter((node) => node !== point).length;
  const rename = (): void => {
    const problem = tab.renameLayer(layer.name, typed);
    setRefused(problem);
    if (problem) setTyped(layer.name);
  };
  const setPlace = (axis: number, value: number): void => tab.placeLayer(layer.name, place.map((each, i) => (i === axis ? value : each)) as unknown as Place);

  return (
    <div className="part-details layer-panel">
      <h2>{PIECE_TYPES[layer.type]}</h2>
      <div className="layer-panel__row is-name">
        <label htmlFor={`${id}-name`}>Name</label>
        <ForgeInput
          id={`${id}-name`} value={typed} maxLength={40} aria-invalid={!!refused} aria-describedby={refused ? `${id}-refused` : undefined}
          onChange={(e) => setTyped(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === "Enter") rename(); }}
        />
      </div>
      {refused && <p id={`${id}-refused`} className="part-details__say tab-spell-builder__warning" role="alert">{refused}</p>}
      <div className="layer-panel__do">
        <ForgeButton title="Another piece in its place, with its time and settings" onClick={() => tab.openGallery(layer.name)}>Swap...</ForgeButton>
        {offered.has("shuffle") && <ForgeButton title="Turn it and change it a little, for another one of the same kind" onClick={() => void tab.changeLayer(layer.name, { shuffle: 1 + Math.floor(Math.random() * SETTING_LIMITS.shuffle[1]) }, true)}>Shuffle</ForgeButton>}
        {layer.settings.shuffle !== undefined && <ForgeButton title="As it came" onClick={() => void tab.changeLayer(layer.name, { shuffle: undefined }, true)}>Undo Shuffle</ForgeButton>}
        <SaveAsTemplate tab={tab} layer={layer} />
        <ForgeButton title="Every value of what it is made of" onClick={() => tab.openParts(layer.name)}>Edit Parts ({count})</ForgeButton>
      </div>

      {(offered.has("color") || offered.has("endColor")) && <h3>Color</h3>}
      {offered.has("color") && <ColorRow tab={tab} layer={layer} which="color" label="Color" title="What it begins as" came={colors.color} />}
      {offered.has("endColor") && <ColorRow tab={tab} layer={layer} which="endColor" label="End color" title="What its particles fade into" came={colors.endColor} />}

      {layer.type === "bend" && !isBending(model) && <p className="part-details__say tab-spell-builder__warning" role="status">This is drawn as a plain picture here. Bend only works in an effect with nothing else in it, which a spell can play along with this one.</p>}
      {TIMES.some(([which]) => offered.has(which)) && <h3>How Much</h3>}
      {TIMES.filter(([which]) => offered.has(which)).map(([which, label, title]) => <TimesRow key={which} tab={tab} layer={layer} which={which} label={label} title={title} />)}
      {offered.has("length") && <ReachNote tab={tab} layer={layer} />}

      <h3>Time</h3>
      {times && offered.has("starts") && <SecondsRow tab={tab} layer={layer} which="starts" label="Starts" title="After the effect begins" value={times.starts} />}
      {times && offered.has("lasts") && <SecondsRow tab={tab} layer={layer} which="lasts" label="Lasts" title="What burns off at once still does. The rest goes on for longer" value={times.lasts} />}
      {tab.lasts ? <p className="part-details__say">A spell says how long this effect lasts, so its layers have no times of their own.</p>
        : !offered.has("starts") ? <p className="part-details__say">It shows nothing while the effect plays.</p>
          : !offered.has("lasts") && <p className="part-details__say">It burns off at its own pace.{offered.has("speed") ? " Speed changes that." : ""}</p>}

      <h3>Place</h3>
      {AXES.map(([label, title], axis) => (
        <Row key={label} label={label} title={title} htmlFor={`${id}-${axis}`} isSet={Math.abs(place[axis]) > 1e-4} onReset={() => setPlace(axis, 0)}>
          <ForgeNumberField id={`${id}-${axis}`} className="forge-input" min={-20} max={20} step="0.1" value={Number(place[axis].toFixed(3))} onCommit={(next) => setPlace(axis, next)} />
          <span className="layer-panel__note">meters</span>
        </Row>
      ))}
      {TURNS.filter(([which]) => offered.has(which)).map(([which, label, title]) => <DegreesRow key={which} tab={tab} layer={layer} which={which} label={label} title={title} />)}
    </div>
  );
}
