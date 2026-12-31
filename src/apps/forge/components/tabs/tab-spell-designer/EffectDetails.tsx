import React, { useEffect, useId, useState } from "react";
import { TextureCanvas } from "@apps/forge/components/texture-canvas/TextureCanvas";
import { ForgeInput } from "@apps/forge/components/ui";
import * as KotOR from "@apps/forge/KotOR";
import { picturesOf } from "@apps/forge/spell-designer/parts";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

const LONGEST = 60;

/** How long an animation goes on. Taken when typing is done, since a shorter one loses what comes after its end. */
function LengthRow({ tab, animation }: { tab: TabSpellDesignerState; animation: KotOR.OdysseyModelAnimation }) {
  const id = useId();
  const length = String(Number(animation.length.toFixed(3)));
  const [typed, setTyped] = useState(length);
  useEffect(() => setTyped(length), [length]);
  const commit = (): void => {
    const seconds = Number(typed);
    if (!typed.trim() || !(seconds > 0) || seconds > LONGEST) return setTyped(length);
    if (typed !== length) tab.editModel(`length:${animation.name}`, `Length of ${animation.name}`, () => KotOR.setAnimationTiming(animation, { length: seconds }), "none");
  };
  return (
    <div className="tab-spell-builder__field">
      <label htmlFor={id}>{animation.name}</label>
      <ForgeInput
        id={id} type="number" min={0.1} max={LONGEST} step={0.1} value={typed} title="Shorter drops what comes after the new end"
        onChange={(e) => setTyped(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); }}
      />
      <span>seconds</span>
    </div>
  );
}

/** What there is to say about the effect as a whole. */
export function EffectDetails({ tab }: { tab: TabSpellDesignerState }) {
  const model = tab.odysseyModel;
  const pictures = picturesOf(model);
  return (
    <div className="tab-spell-builder__details">
      <h2>{KotOR.modelName(model)}</h2>
      <p>{tab.lasts ? "Lasts for as long as a spell says." : "Plays once."} Pick a part on the left to change it.</p>
      {model.animations.length > 0 && <h3>Length</h3>}
      {model.animations.map((animation) => <LengthRow key={animation.name} tab={tab} animation={animation} />)}
      <h3>Pictures</h3>
      {pictures.length ? (
        <ul className="effect-pictures">
          {pictures.map((name) => <li key={name}><TextureCanvas key={tab.pictureEdits} texture={name} width={64} height={64} /><span>{name}</span></li>)}
        </ul>
      ) : <p className="tab-spell-builder__note">It draws with none yet.</p>}
    </div>
  );
}
