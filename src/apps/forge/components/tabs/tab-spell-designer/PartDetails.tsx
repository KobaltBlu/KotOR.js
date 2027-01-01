import React, { useLayoutEffect, useRef } from "react";
import { PictureTools } from "@apps/forge/components/tabs/tab-spell-designer/PictureTools";
import { MotionTools, SpinRow } from "@apps/forge/components/tabs/tab-spell-designer/MotionTools";
import { PropRow, TextProp } from "@apps/forge/components/tabs/tab-model-viewer/panels/ModelFields";
import { AllSettings } from "@apps/forge/components/tabs/tab-spell-designer/AllSettings";
import { Fold } from "@apps/forge/components/tabs/tab-spell-designer/Fold";
import { LifeGraph } from "@apps/forge/components/tabs/tab-spell-designer/LifeGraph";
import { ChangeList, ValueField, ValueInput, type ValueFieldProps } from "@apps/forge/components/tabs/tab-spell-designer/ValueField";
import { TextureCanvas } from "@apps/forge/components/texture-canvas/TextureCanvas";
import { ForgeButton, ForgeNumberField } from "@apps/forge/components/ui";
import * as KotOR from "@apps/forge/KotOR";
import { BEGINS, burstsOf, PART_KINDS, readValue, setBurst, setRestValue, type EffectPart } from "@apps/forge/spell-designer/parts";
import { setSheet, sheetOf, usePictureIn, type PictureUse } from "@apps/forge/spell-designer/pictures";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

const { OdysseyModelControllerType: Values } = KotOR;
const DEGREES = 180 / Math.PI;
/** The files hold the area that particles come from in centimeters. */
const METERS = 0.01;

const GLOWS: Record<string, string> = { "Normal": "Covers what is behind it", "Lighten": "Glows", "Punch-Through": "Has hard edges" };
const FACES: Record<string, string> = {
  Normal: "Faces the camera",
  Motion_Blur: "Streaks along its path",
  Aligned_to_Particle_Dir: "Points along its path",
  Billboard_to_World_Z: "Lies flat",
  Billboard_to_Local_Z: "Turns with the part",
  Aligned_to_World_Z: "Stands upright",
  Linked: "Joins up into a ribbon",
};

interface PartProps { tab: TabSpellDesignerState; part: EffectPart }

function Choice({ label, value, options, onChange }: { label: string; value: string; options: Record<string, string>; onChange: (value: string) => void }) {
  const known = Object.keys(options).find((each) => each.toLowerCase() === value.toLowerCase());
  return (
    <PropRow label={label}>
      <select className="input" value={known ?? value} onChange={(e) => onChange(e.target.value)}>
        {!known && <option value={value}>{value || "Not set"}</option>}
        {Object.entries(options).map(([each, name]) => <option key={each} value={each}>{name}</option>)}
      </select>
    </PropRow>
  );
}

function Picture({ tab, name, isShape = false, onUse }: { tab: TabSpellDesignerState; name: string; isShape?: boolean; onUse: (picture: PictureUse) => string | undefined }) {
  const hasOne = !!name && name.toLowerCase() !== "null";
  return (
    <>
      <TextProp
        label="Picture" value={hasOne ? name : ""} editable maxLength={16}
        onCommit={(typed) => {
          const next = typed.toLowerCase();
          return next && !KotOR.isResRef(next) ? "Use letters, digits and underscores, 16 at the most." : onUse({ name: next });
        }}
      />
      {hasOne && <div className="mvp-texture-preview"><TextureCanvas key={tab.pictureEdits} texture={name} width={64} height={64} /></div>}
      <PictureTools tab={tab} name={hasOne ? name.toLowerCase() : ""} isShape={isShape} onUse={onUse} />
    </>
  );
}

/** When the bursts go off. All of an effect's do at once. */
function BurstTimes({ tab }: { tab: TabSpellDesignerState }) {
  const model = tab.odysseyModel;
  const bursts = burstsOf(model);
  const begins = model.animations.find(({ name }) => name.toLowerCase() === BEGINS);
  if (!bursts.length) {
    return (
      <PropRow label="Goes off">
        {begins ? <ForgeButton size="sm" onClick={() => tab.editModel("burst", "Set off bursts", () => setBurst({ animation: begins }, 0), "none")}>Set Off at the Start</ForgeButton> : "Never: the effect has nothing that plays once"}
      </PropRow>
    );
  }
  return (
    <>
      {bursts.map((burst, i) => (
        <PropRow key={i} label="Goes off at (s)" title="Every burst of the effect goes off then">
          <ForgeNumberField
            min={0} max={burst.animation.length} step="0.1" value={Number(burst.time.toFixed(3))}
            onCommit={(time) => tab.editModel(`burst:${burst.animation.name}:${i}`, "Time of the bursts", () => setBurst(burst, time), "none")}
          />
        </PropRow>
      ))}
    </>
  );
}

const AGES = ["New", "Midway", "At the end"];
type AgeRow = { label: string; types: number[]; otherwise: number[] } & Pick<ValueFieldProps, "isColor" | "scale" | "min" | "max" | "step">;
const AGE_ROWS: AgeRow[] = [
  { label: "Color", types: [Values.ColorStart, Values.ColorMid, Values.ColorEnd], otherwise: [1, 1, 1], isColor: true },
  { label: "Size (m)", types: [Values.SizeStart, Values.SizeMid, Values.SizeEnd], otherwise: [0], min: 0, step: 0.01 },
  { label: "Opacity (%)", types: [Values.AlphaStart, Values.AlphaMid, Values.AlphaEnd], otherwise: [0], scale: 100, min: 0, max: 100, step: 5 },
];

/** How a particle looks as it is born, in between, and as it goes. */
function Ages({ tab, node }: { tab: TabSpellDesignerState; node: KotOR.OdysseyModelNode }) {
  const changing: { label: string; type: number; how: Omit<AgeRow, "label" | "types" | "otherwise"> }[] = [];
  return (
    <Fold name="Over a particle's life">
      <LifeGraph tab={tab} node={node} />
      <table className="part-ages">
        <thead><tr><td />{AGES.map((age) => <th key={age} scope="col">{age}</th>)}</tr></thead>
        <tbody>
          {AGE_ROWS.map(({ label, types, otherwise, ...how }) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {types.map((type, i) => {
                const { rest, changes } = readValue(tab.odysseyModel, node, type);
                const name = `${label}, ${AGES[i].toLowerCase()}`;
                if (changes.length) {
                  changing.push({ label: name, type, how });
                  return <td key={type}>Changes</td>;
                }
                return (
                  <td key={type}>
                    <ValueInput
                      name={name} values={rest ?? otherwise} {...how}
                      onCommit={(values) => tab.editModel(`rest:${type}:${node.uuid}`, `${name} of ${node.name}`, () => setRestValue(node, type, values), "look", node)}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="part-details__say">Color tints the picture, so a white or gray picture takes it best.</p>
      {changing.map(({ label, type, how }) => <ChangeList key={type} tab={tab} node={node} type={type} label={label} {...how} />)}
    </Fold>
  );
}

function EmitterControls({ tab, part }: PartProps) {
  const { kind } = part;
  const node = part.node as KotOR.OdysseyModelNodeEmitter;
  const value = { tab, node };
  const set = (key: "blendMode" | "renderMode", label: string, next: string) =>
    tab.editModel(`${key}:${node.uuid}`, `${label} of ${node.name}`, () => { node[key] = next; }, "look", node);
  return (
    <>
      <Picture
        tab={tab} name={node.textureResRef}
        onUse={(picture) => tab.editModel(`textureResRef:${node.uuid}`, `Picture of ${node.name}`, () => usePictureIn(node, picture), "look", node)}
      />
      <Choice label="Look" value={node.blendMode} options={GLOWS} onChange={(next) => set("blendMode", "Look", next)} />
      {kind !== "lightning" && <Choice label="Each one" value={node.renderMode} options={FACES} onChange={(next) => set("renderMode", "Shape", next)} />}
      {node.renderMode === "Motion_Blur" && <ValueField {...value} type={Values.BlurLength} label="Streak length" min={0} step={0.01} />}
      <Ages {...value} />
      <Frames {...value} />
      {kind === "lightning" ? <BoltControls {...value} /> : <Fold name="How many">
      {kind === "burst" && <BurstTimes tab={tab} />}
      <ValueField
        {...value} type={Values.BirthRate} min={0} step={1}
        label={kind === "burst" ? "At once" : kind === "single" ? "Shown" : "Each second"}
        title={kind === "single" ? "0 hides it, anything more shows it" : undefined}
      />
      {kind === "stream" && <ValueField {...value} type={Values.RandomBirthRate} label="At random, up to" min={0} step={1} title="More than this many a second are added now and then" />}
      <ValueField {...value} type={Values.LifeExp} label="Lives for" unit="s" min={-1} otherwise={[-1]} title="-1 for as long as the effect" />
      <ValueField {...value} type={Values.ParticleRot} label="Each one turns" unit="°/s" scale={DEGREES} step={5} title="Less than 0 turns the other way" />
      </Fold>}
      {kind !== "single" && kind !== "lightning" && (
        <Fold name="Where from and where to">
          <ValueField {...value} type={Values.XSize} label="Area, width" unit="m" scale={METERS} min={0} />
          <ValueField {...value} type={Values.YSize} label="Area, depth" unit="m" scale={METERS} min={0} />
          <ValueField {...value} type={Values.Velocity} label="Speed" unit="m/s" />
          <ValueField {...value} type={Values.RandomVelocity} label="Faster by up to" unit="m/s" />
          <ValueField {...value} type={Values.Spread} label="Spread" unit="°" scale={DEGREES} min={0} max={360} step={5} title="0 goes straight up from the part, 360 goes everywhere" />
          <ValueField {...value} type={Values.Mass} label="Weight" title="More falls sooner. Less than 0 rises" />
          <ValueField {...value} type={Values.Drag} label="Slows down" min={0} />
        </Fold>
      )}
    </>
  );
}

/** A picture that is a sheet of smaller ones: how many it has, and which are shown when. */
function Frames({ tab, node }: { tab: TabSpellDesignerState; node: KotOR.OdysseyModelNodeEmitter }) {
  const sheet = sheetOf(node);
  const frames = sheet.columns * sheet.rows;
  const value = { tab, node };
  const side = (label: string, key: keyof typeof sheet) => (
    <PropRow label={label} title="1 each way is one picture and no sheet">
      <ForgeNumberField
        aria-label={`Sheet, ${label.toLowerCase()}`} min={1} max={16} step="1" value={sheet[key]}
        onCommit={(next) => tab.editModel(`sheet:${key}:${node.uuid}`, `Sheet of ${node.name}`, () => setSheet(node, { ...sheet, [key]: Math.min(16, Math.max(1, Math.round(next))) }), "look", node)}
      />
    </PropRow>
  );
  return (
    <Fold name="Sheet of pictures" isOpen={false}>
      {side("Columns", "columns")}
      {side("Rows", "rows")}
      {frames > 1 && (
        <>
          <ValueField {...value} type={Values.FrameStart} label="First" min={0} max={frames - 1} step={1} title="0 is the one at the top left" />
          <ValueField {...value} type={Values.FrameEnd} label="Last" min={0} max={frames - 1} step={1} title={`${frames - 1} is the one at the bottom right`} />
          <ValueField {...value} type={Values.FPS} label="Pictures a second" min={0} step={1} title="0 keeps each particle at the one it began with" />
          <PropRow label="Each begins with">
            <select
              className="input" aria-label="Each begins with" value={node.flags?.isRandom ? "any" : "first"}
              onChange={(e) => {
                const isAny = e.target.value === "any";
                tab.editModel(`anyFrame:${node.uuid}`, `Sheet of ${node.name}`, () => KotOR.setEmitterFlag(node, KotOR.OdysseyModelEmitterFlag.RANDOM, isAny), "look", node);
              }}
            >
              <option value="first">The first</option>
              <option value="any">Any of them</option>
            </select>
          </PropRow>
        </>
      )}
    </Fold>
  );
}

/** What makes a bolt of lightning crooked. How wide it is comes from the size above, and where it goes from its far end. */
function BoltControls({ tab, node }: { tab: TabSpellDesignerState; node: KotOR.OdysseyModelNodeEmitter }) {
  const value = { tab, node };
  return (
    <Fold name="The bolt">
      <p className="part-details__say">It goes to the Far end under it in the list. Its size is how wide it is, and with no size it is off.</p>
      <ValueField {...value} type={Values.LightningRadius} label="Jagged by up to" unit="m" min={0} step={0.05} />
      <ValueField {...value} type={Values.LightningDelay} label="Jumps every" unit="s" min={0} step={0.01} />
      <ValueField {...value} type={Values.LightningSubDiv} label="Corners each meter" min={0} step={1} />
      <ValueField {...value} type={Values.ControlPTRadius} label="Bends by up to" unit="m" min={0} step={0.05} />
      <ValueField {...value} type={Values.ControlPTDelay} label="Bends anew every" unit="s" min={0} step={0.01} />
    </Fold>
  );
}

const SIDES = ["Width", "Depth", "Height"];

/** How big a shape was made, in meters. */
function ShapeSides({ tab, node }: { tab: TabSpellDesignerState; node: KotOR.OdysseyModelNodeMesh }) {
  const sides = [0, 1, 2].map((axis) => {
    const along = Array.from(node.vertices ?? []).filter((_, i) => i % 3 === axis);
    return along.reduce((most, each) => Math.max(most, each), -Infinity) - along.reduce((least, each) => Math.min(least, each), Infinity);
  });
  return (
    <>
      {sides.map((side, axis) => side > 1e-4 && (
        <PropRow key={axis} label={`${SIDES[axis]} (m)`} title="While its size is 1">
          <ForgeNumberField
            aria-label={SIDES[axis]} min={0.01} step="0.1" value={Number(side.toFixed(3))}
            onCommit={(next) => next > 0 && tab.editModel(`side:${axis}:${node.uuid}`, `${SIDES[axis]} of ${node.name}`, () => {
              const by = [1, 1, 1];
              by[axis] = next / side;
              KotOR.scaleMesh(node, { x: by[0], y: by[1], z: by[2] }, tab.odysseyModel);
            }, "look", node)}
          />
        </PropRow>
      ))}
    </>
  );
}

/** How its picture runs over a shape. */
function Flow({ tab, node }: { tab: TabSpellDesignerState; node: KotOR.OdysseyModelNodeMesh }) {
  const speed = (key: "fUVDirectionX" | "fUVDirectionY", label: string, title: string) => {
    const value = node.nAnimateUV ? node[key] ?? 0 : 0;
    return (
      <PropRow label={label} title={title}>
        <ForgeNumberField
          aria-label={label} step="0.1" min={-20} max={20} value={Number(value.toFixed(3))}
          onCommit={(next) => tab.editModel(`flow:${key}:${node.uuid}`, `Flow of ${node.name}`, () => {
            const other = key === "fUVDirectionX" ? "fUVDirectionY" : "fUVDirectionX";
            const beside = node.nAnimateUV ? node[other] ?? 0 : 0;
            node[key] = next;
            node[other] = beside;
            node.nAnimateUV = next !== 0 || beside !== 0;
          }, "look", node)}
        />
      </PropRow>
    );
  };
  return (
    <>
      {speed("fUVDirectionX", "Flows along (/s)", "How many lengths of its picture go by each second, from side to side. Less than 0 goes the other way")}
      {speed("fUVDirectionY", "Flows up (/s)", "How many heights of its picture go by each second. Less than 0 goes the other way")}
    </>
  );
}

function ShapeControls({ tab, part }: PartProps) {
  const node = part.node as KotOR.OdysseyModelNodeMesh;
  return (
    <>
      <Picture
        tab={tab} name={node.textureMap1} isShape
        onUse={({ name }) => tab.editModel(`textureMap1:${node.uuid}`, `Picture of ${node.name}`, () => { node.textureMap1 = name; }, "look", node)}
      />
      <p className="part-details__say">A shape that glows has the colors of its picture. The games ignore any other.</p>
      <ValueField tab={tab} node={node} type={Values.Alpha} label="Opacity" unit="%" scale={100} min={0} max={100} step={5} otherwise={[1]} />
      <ValueField tab={tab} node={node} type={Values.Scale} label="Size" min={0} otherwise={[1]} title="1 is as it was made" />
      <ShapeSides tab={tab} node={node} />
      <Flow tab={tab} node={node} />
    </>
  );
}

function LightControls({ tab, part: { node } }: PartProps) {
  return (
    <>
      <ValueField tab={tab} node={node} type={Values.Color} label="Color" isColor otherwise={[1, 1, 1]} />
      <ValueField tab={tab} node={node} type={Values.Radius} label="Reaches" unit="m" min={0} />
      <ValueField tab={tab} node={node} type={Values.Multiplier} label="Strength" min={0} otherwise={[1]} />
    </>
  );
}

/** What a part hangs on, and goes along with. */
function HangsOn({ tab, part: { node, kind }, part }: PartProps) {
  const { layer, odysseyModel: model } = tab;
  const isUnder = (each: KotOR.OdysseyModelNode | undefined): boolean => !!each && (each === node || isUnder(each.parent));
  // A layer's own point holds all of it, and the far end of a bolt belongs to that.
  if (kind === "end" || (layer?.isGrouped && layer.parts.includes(node.name))) return null;
  const points = tab.shownParts.filter((each) => (each.kind === "point" || each.node === node.parent) && !isUnder(each.node));
  const isInLayer = !!layer?.isGrouped;
  return (
    <PropRow label="Hangs on" title="It goes along with that, and stays where it is now">
      <select className="input" aria-label="Hangs on" value={node.parent?.name} onChange={(e) => tab.movePart(part, model.nodes.get(e.target.value.toLowerCase())!)}>
        {!isInLayer && <option value={model.rootNode.name}>{layer ? "The layer" : "The effect"}</option>}
        {points.map((each) => <option key={each.node.uuid} value={each.node.name}>{isInLayer && each === points[0] ? "The layer" : each.node.name}</option>)}
      </select>
    </PropRow>
  );
}

/** How far down the last part was looked at, so that the next one shows the same settings. */
let lastScroll = 0;

/** A part in plain words, and below that everything the file has of it. */
export function PartDetails({ tab, part }: PartProps) {
  const { node, kind } = part;
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { ref.current!.scrollTop = lastScroll; }, []);
  return (
    <div className="part-details mvp-node-properties" ref={ref} onScroll={(e) => { lastScroll = e.currentTarget.scrollTop; }}>
      <h2>{PART_KINDS[kind]}</h2>
      <TextProp label="Name" value={node.name} editable maxLength={32} onCommit={(name) => tab.renameNode(node, name)} />
      {kind === "shape" ? <ShapeControls tab={tab} part={part} />
        : kind === "light" ? <LightControls tab={tab} part={part} />
          : kind === "point" ? <p className="part-details__say">Shows nothing itself. The parts under it go where it goes.</p>
            : kind === "end" ? <p className="part-details__say">Where the lightning goes. Move it on the stage, or here below.</p>
              : kind !== "other" && <EmitterControls tab={tab} part={part} />}
      <h3>Place</h3>
      <HangsOn tab={tab} part={part} />
      <ValueField tab={tab} node={node} type={Values.Position} label="From its parent" unit="m" title="X is to the side, Y is forward and Z is up" />
      {(kind === "shape" || kind === "point") && <SpinRow tab={tab} node={node} />}
      <MotionTools key={node.uuid} tab={tab} part={part} />
      <AllSettings tab={tab} part={part} />
    </div>
  );
}
