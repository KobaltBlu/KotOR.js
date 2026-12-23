import React, { useEffect, useRef, useState } from "react";
import * as KotOR from "@apps/game/KotOR";
import type { ImageClip, PicturePlace, TitleClip, TitleFont, Vec3Tuple } from "@apps/game/KotOR";
import { ColorField, NumberField, Section, Segmented, Slider, Switch } from "./controls";
import { IconUpload } from "./icons";

/** The clip editor's fields for titles and images: what they show and where it goes. */

/** Set a field of the clip, or remove it when `value` is undefined. */
type SetField = (field: string, value: unknown) => void;

const percent = (n: number) => `${Math.round(n * 1000) / 10}%`;
const PLACE_NAMES: Record<PicturePlace, string> = {
  topLeft: 'Top left', top: 'Top', topRight: 'Top right', left: 'Left', center: 'Centre', right: 'Right',
  bottomLeft: 'Bottom left', bottom: 'Bottom', bottomRight: 'Bottom right',
};

export const TitleFields: React.FC<{ clip: TitleClip; set: SetField; typing: boolean; onTyping: () => void }> = ({ clip, set, typing, onTyping }) => (
  <>
    <Section title="Words">
      <label className="mfield mfield-wide">
        <span className="mfield-label">Text</span>
        <span className="mfield-box"><textarea rows={2} value={clip.text} autoFocus={typing} onFocus={(e) => { if (typing) { e.target.select(); onTyping(); } }} onChange={(e) => set('text', e.target.value)} /></span>
      </label>
      <label className="mfield mfield-wide">
        <span className="mfield-label">Smaller, under it</span>
        <span className="mfield-box"><textarea rows={1} value={clip.second ?? ''} placeholder="none" onChange={(e) => set('second', e.target.value || undefined)} /></span>
      </label>
    </Section>
    <Section title="Letters">
      <Segmented size="sm" label="Font" value={clip.font ?? 'trajan'} onChange={(font) => set('font', font === 'trajan' ? undefined : font)}
        options={KotOR.TITLE_FONT_IDS.map((id: TitleFont) => ({ id, label: KotOR.TITLE_FONTS[id].label }))} />
      <Slider label="Size" hint="Of the picture's height" value={clip.size} min={0.02} max={0.3} step={0.005} text={percent(clip.size)} onChange={(v) => set('size', v)} />
      <Slider label="Opacity" value={clip.opacity ?? 1} min={0} max={1} step={0.01} text={percent(clip.opacity ?? 1)} onChange={(v) => set('opacity', v === 1 ? undefined : v)} />
      <ColorField label="Colour" value={clip.color ?? [1, 1, 1]} onChange={(c: Vec3Tuple) => set('color', c.every((v) => v === 1) ? undefined : c)} />
      <Switch label="Shadow" hint="Keeps them readable over a bright picture" checked={clip.shadow !== false} onChange={(on) => set('shadow', on ? undefined : false)} />
    </Section>
  </>
);

/** The images a clip can show, looked up again after one is added. */
function useImages(name: string): { names: string[]; missing: boolean; reload: () => void } {
  const [names, setNames] = useState<string[]>([]);
  const [missing, setMissing] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    KotOR.imageNames().then((list) => { if (current) setNames(list); }, () => { /* no storage: only what is in use shows */ });
    KotOR.loadImage(name).then((found) => { if (current) setMissing(!found); });
    return () => { current = false; };
  }, [name, round]);
  return { names, missing, reload: () => setRound((n) => n + 1) };
}

export const ImageFields: React.FC<{ clip: ImageClip; set: SetField; onError: (error: unknown) => void }> = ({ clip, set, onError }) => {
  const { names, missing, reload } = useImages(clip.image);
  const add = (file: File | undefined) => {
    if (file) KotOR.addImage(file).then((name) => { set('image', name); reload(); }, onError);
  };
  return (
    <Section title="Image">
      <label className="mfield mfield-wide">
        <span className="mfield-label">Shows</span>
        <span className="mfield-box">
          <select value={clip.image} onChange={(e) => set('image', e.target.value)}>
            {[...new Set([...names, clip.image])].map((name) => <option key={name} value={name}>{KotOR.imageLabel(name)}</option>)}
          </select>
        </span>
      </label>
      {missing && <div className="mclip-problems" role="alert">This browser has no image called {clip.image}. Pick another, or add the file again.</div>}
      <div className="mrow">
        <label className="mbtn mbtn-ghost mbtn-sm mgrow" title="PNG, WebP, JPEG or SVG. An SVG stays sharp at any size">
          <IconUpload size={12} /> Use another image
          <input type="file" accept="image/*" hidden onChange={(e) => { add(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </div>
      <Slider label="Width" hint="Of the picture's width" value={clip.size} min={0.02} max={1} step={0.005} text={percent(clip.size)} onChange={(v) => set('size', v)} />
      <Slider label="Opacity" value={clip.opacity ?? 1} min={0} max={1} step={0.01} text={percent(clip.opacity ?? 1)} onChange={(v) => set('opacity', v === 1 ? undefined : v)} />
    </Section>
  );
};

/** The whole picture, live and small: the studio's own panes cover its edges, where titles and logos go. */
export const Monitor: React.FC = () => {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const canvas = KotOR.GpuAreaView.instance?.canvas;
    const video = ref.current;
    if (!canvas?.captureStream || !video) return undefined;
    const stream = canvas.captureStream(15);
    video.srcObject = stream;
    video.play().catch(() => { /* it was closed before it started */ });
    return () => { video.srcObject = null; stream.getTracks().forEach((track) => track.stop()); };
  }, []);
  return <video ref={ref} className="mmonitor" muted playsInline aria-label="The whole picture" />;
};

const ALIGNS = [{ id: 'left', label: 'Left' }, { id: 'center', label: 'Centre' }, { id: 'right', label: 'Right' }] as const;

/** Where a title or image goes in the picture. */
export const PlaceFields: React.FC<{ clip: TitleClip | ImageClip; set: SetField; guides: boolean; onGuides: (on: boolean) => void }> = ({ clip, set, guides, onGuides }) => {
  const place = clip.place ?? 'center';
  const [right, down] = clip.offset ?? [0, 0];
  const move = (x: number, y: number) => set('offset', x || y ? [x, y] : undefined);
  const part = (v: number) => Math.round(v * 10) / 1000;
  return (
    <Section title="Place" aside={<span className="mval">{PLACE_NAMES[place]}</span>}>
      <div className="mplace-row">
        <div className="mplace" role="radiogroup" aria-label="Place in the picture">
          {KotOR.PICTURE_PLACES.map((id: PicturePlace) => (
            <button key={id} type="button" role="radio" aria-checked={id === place} aria-label={PLACE_NAMES[id]} title={PLACE_NAMES[id]} className={id === place ? 'is-on' : ''} onClick={() => set('place', id)} />
          ))}
        </div>
        <div className="mgrow">
          <Slider label="Margin" hint="Room to the edges, of the picture's height" value={clip.margin ?? KotOR.DEFAULT_MARGIN} min={0} max={0.25} step={0.005} text={percent(clip.margin ?? KotOR.DEFAULT_MARGIN)} onChange={(v) => set('margin', v)} />
          <div className="mgrid2">
            <NumberField label="Right by" unit="%" step={1} value={Math.round(right * 1000) / 10} onChange={(v) => move(part(v), down)} />
            <NumberField label="Down by" unit="%" step={1} value={Math.round(down * 1000) / 10} onChange={(v) => move(right, part(v))} />
          </div>
        </div>
      </div>
      {clip.type === 'title' && (
        <Segmented size="sm" label="Lines" value={clip.align ?? (/left$/i.test(place) ? 'left' : /right$/i.test(place) ? 'right' : 'center')} onChange={(align) => set('align', align)}
          options={ALIGNS.map(({ id, label }) => ({ id, label, hint: `Lines up on the ${label.toLowerCase()}` }))} />
      )}
      <div className="mswitches">
        <Switch label="Keep off black bars" hint="Placed in the picture they leave" checked={!!clip.insideBars} onChange={(on) => set('insideBars', on || undefined)} />
        <Switch label="Show safe margins" hint="While editing only" checked={guides} onChange={onGuides} />
      </div>
    </Section>
  );
};
