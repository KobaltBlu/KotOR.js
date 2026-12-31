import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { ForgeButton, ForgeDialog, ForgeInput, ForgeNumberField } from "@apps/forge/components/ui";
import { hexToRgb01, rgb01ToHex } from "@apps/forge/helpers/forgeColor";
import { canVary, drawPicture, FIRST_RECIPE, MOST_RAYS, PICTURE_SIZES, SHAPES, SHEET_SIDES, type PictureRecipe, type PictureShape, type RecipePart, type Rgb } from "@apps/forge/spell-designer/drawPicture";
import { gamePictures, projectPictures } from "@apps/forge/spell-designer/loadPictures";
import { fitSize, freePictureName, isSeeThrough, PICTURE_LOOKS, pictureNameProblem, resize, type PictureLook, type PictureUse, type Pixels, type Sheet } from "@apps/forge/spell-designer/pictures";
import { saveToProject, type OpenShape } from "@apps/forge/spell-designer/shapes";

export interface PictureDialogProps {
  /** One from a file, and what to call it. */
  brought?: { name: string; picture: Pixels };
  /** One drawn before, to change. Without this or one from a file, a new one is made. */
  shape?: OpenShape;
  /** The shape is from outside the project, so it goes in as another. */
  isCopy?: boolean;
  /** For a part that is a shape itself. It shows the whole of its picture, so a sheet is no use to it. */
  isShape: boolean;
  /** Told once it is saved, to use it. */
  onUse?: (picture: PictureUse) => void;
  /** Told once it is saved, when nothing is to use it. */
  onSaved?: () => void;
  onHide: () => void;
}

const AMOUNTS: Partial<Record<RecipePart, string>> = { thick: "Thickness", soft: "Softness", uneven: "Unevenness" };
const SHADES = ["Faint", "Middle", "Bright"];
const howMany = (across: number): string => (across === 1 ? "One" : `${across * across} on a sheet`);
const MOST_FRAMES = 16;

function Row({ label, children }: { label: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return <div className="picture-dialog__row"><label htmlFor={id}>{label}</label>{children(id)}</div>;
}

/** The picture over black and over grey, as it would be in the game, with the lines of its sheet. */
function Preview({ picture: { width, height, pixels }, look, sheet }: { picture: Pixels; look: PictureLook; sheet: Sheet }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const image = context.createImageData(width, height);
    image.data.set(pixels);
    if (look === "hard") for (let i = 3; i < pixels.length; i += 4) image.data[i] = pixels[i] < 128 ? 0 : 255;
    context.putImageData(image, 0, 0);
  }, [width, height, pixels, look]);
  const lines = (count: number, to: string): string => `repeating-linear-gradient(to ${to}, transparent 0 calc(100% / ${count} - 1px), rgb(255 255 255 / 45%) 0 calc(100% / ${count}))`;
  return (
    <div className="picture-dialog__preview">
      <div className="picture-dialog__stage" style={{ aspectRatio: `${width} / ${height}`, width: `${Math.min(1, width / height) * 100}%` }}>
        <canvas ref={canvas} width={width} height={height} className={look === "glows" ? "is-light" : undefined} role="img" aria-label="How the picture looks" />
        {sheet.columns * sheet.rows > 1 && <span className="picture-dialog__lines" style={{ backgroundImage: `${lines(sheet.columns, "right")}, ${lines(sheet.rows, "bottom")}` }} />}
      </div>
    </div>
  );
}

function RecipeControls({ recipe, isShape, onChange }: { recipe: PictureRecipe; isShape: boolean; onChange: (change: Partial<PictureRecipe>) => void }) {
  const { uses } = SHAPES[recipe.shape];
  return (
    <>
      <Row label="Shape">{(id) => (
        <select id={id} className="input" autoFocus value={recipe.shape} onChange={(e) => onChange({ shape: e.target.value as PictureShape })}>
          {Object.entries(SHAPES).map(([shape, { name }]) => <option key={shape} value={shape}>{name}</option>)}
        </select>
      )}</Row>
      {uses.includes("points") && <Row label="Rays">{(id) => <ForgeNumberField id={id} min={2} max={MOST_RAYS} step="1" value={recipe.points} onCommit={(points) => onChange({ points: Math.min(MOST_RAYS, Math.max(2, Math.round(points))) })} />}</Row>}
      {uses.map((part) => AMOUNTS[part] && (
        <Row key={part} label={AMOUNTS[part]!}>{(id) => <input id={id} type="range" min={0} max={1} step={0.05} value={recipe[part]} onChange={(e) => onChange({ [part]: Number(e.target.value) })} />}</Row>
      ))}
      {SHADES.map((shade, i) => (
        <Row key={shade} label={shade}>{(id) => {
          const [r, g, b] = recipe.colors[i];
          return (
            <input
              id={id} type="color" value={rgb01ToHex({ r, g, b })}
              onChange={(e) => {
                const picked = hexToRgb01(e.target.value);
                if (picked) onChange({ colors: recipe.colors.map((each, at): Rgb => (at === i ? [picked.r, picked.g, picked.b] : each)) as [Rgb, Rgb, Rgb] });
              }}
            />
          );
        }}</Row>
      ))}
      <Row label="Pixels">{(id) => (
        <select id={id} className="input" value={recipe.size} onChange={(e) => onChange({ size: Number(e.target.value) })}>
          {PICTURE_SIZES.map((size) => <option key={size} value={size}>{size} by {size}</option>)}
        </select>
      )}</Row>
      {canVary(recipe) && (
        <>
          {(!isShape || recipe.across > 1) && (
            <Row label="How many">{(id) => (
              <select id={id} className="input" value={recipe.across} title="Each particle gets any one of them" onChange={(e) => onChange({ across: Number(e.target.value) })}>
                {SHEET_SIDES.map((across) => <option key={across} value={across}>{howMany(across)}</option>)}
              </select>
            )}</Row>
          )}
          <Row label="Seed">{(id) => (
            <span className="picture-dialog__seed">
              <ForgeNumberField id={id} min={1} step="1" value={recipe.seed} onCommit={(seed) => onChange({ seed: Math.max(1, Math.round(seed)) })} />
              <ForgeButton size="sm" onClick={() => onChange({ seed: recipe.seed + 1 })}>Try Another</ForgeButton>
            </span>
          )}</Row>
        </>
      )}
    </>
  );
}

/** Draw a simple picture, or settle how one from a file is used. Either is saved into the project. */
export function PictureDialog({ brought, shape, isCopy = false, isShape, onUse, onSaved, onHide }: PictureDialogProps) {
  const [recipe, setRecipe] = useState<PictureRecipe>(shape?.recipe ?? FIRST_RECIPE);
  const [look, setLook] = useState<PictureLook>(() => shape?.look ?? (brought && isSeeThrough(brought.picture) ? "covers" : "glows"));
  const [broughtSheet, setSheet] = useState<Sheet>({ columns: 1, rows: 1 });
  const [name, setName] = useState("");
  const [own, setOwn] = useState<ReadonlySet<string>>();
  const [game] = useState(gamePictures);
  const [problem, setProblem] = useState<string>();
  const [isSaving, setSaving] = useState(false);
  const nameId = useId();

  useEffect(() => {
    let isCurrent = true;
    void projectPictures().then((names) => {
      if (!isCurrent) return;
      const mine = new Set(names);
      setOwn(mine);
      setName((typed) => typed || (shape && !isCopy ? shape.name : freePictureName((brought ?? shape)?.name ?? "fx_mine", new Set([...mine, ...game]))));
    });
    return () => { isCurrent = false; };
  }, []);

  const picture = useMemo((): Pixels => (brought ? resize(brought.picture, fitSize(brought.picture)) : { width: recipe.size, height: recipe.size, pixels: drawPicture({ ...recipe, glows: look === "glows" }) }), [brought, recipe, look]);
  const across = canVary(recipe) ? recipe.across : 1;
  const sheet = brought ? broughtSheet : { columns: across, rows: across };
  const wrongName = name ? pictureNameProblem(name, game) : undefined;
  const isThere = !!own?.has(name.toLowerCase());
  const isChanging = !!shape && !isCopy && name.toLowerCase() === shape.name;
  const isOtherSheet = isChanging && !onUse && across !== (canVary(shape.recipe) ? shape.recipe.across : 1);
  const isResized = !!brought && (brought.picture.width !== picture.width || brought.picture.height !== picture.height);
  const isSquare = !!brought && look !== "glows" && !isSeeThrough(brought.picture);
  const frame = (label: string, key: keyof Sheet) => (
    <Row label={label}>{(id) => <ForgeNumberField id={id} min={1} max={MOST_FRAMES} step="1" value={broughtSheet[key]} onCommit={(next) => setSheet({ ...broughtSheet, [key]: Math.min(MOST_FRAMES, Math.max(1, Math.round(next))) })} />}</Row>
  );

  const save = async (): Promise<void> => {
    if (!name || wrongName || isSaving) return;
    setSaving(true);
    try {
      await saveToProject(name, look, picture, brought ? undefined : { ...recipe, glows: look === "glows" });
    } catch (e) {
      console.error("PictureDialog.save", e);
      setProblem(e instanceof Error ? e.message : String(e));
      setSaving(false);
      return;
    }
    onUse?.({ name: name.toLowerCase(), look, ...(!isShape && sheet) });
    onSaved?.();
  };

  return (
    <ForgeDialog show onHide={onHide} backdrop="static" size="xl" className="picture-dialog">
      <ForgeDialog.Header closeButton><ForgeDialog.Title>{brought || isCopy ? "Bring In a Picture" : shape ? "Change a Picture" : "Make a Picture"}</ForgeDialog.Title></ForgeDialog.Header>
      <ForgeDialog.Body>
        <div className="picture-dialog__sides">
          <Preview picture={picture} look={look} sheet={sheet} />
          <form id={`${nameId}-form`} onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {!brought && <RecipeControls recipe={recipe} isShape={isShape} onChange={(change) => setRecipe((was) => ({ ...was, ...change }))} />}
            <Row label="Look">{(id) => (
              <select id={id} className="input" autoFocus={!!brought} value={look} onChange={(e) => setLook(e.target.value as PictureLook)}>
                {(Object.keys(PICTURE_LOOKS) as PictureLook[]).map((each) => <option key={each} value={each}>{PICTURE_LOOKS[each].name}</option>)}
              </select>
            )}</Row>
            {brought && !isShape && frame("Columns", "columns")}
            {brought && !isShape && frame("Rows", "rows")}
            <Row label="Name">{(id) => <ForgeInput id={id} value={name} maxLength={16} disabled={!own} aria-invalid={!!wrongName} aria-describedby={nameId} onChange={(e) => { setName(e.target.value); setProblem(undefined); }} />}</Row>
            <div id={nameId} className="picture-dialog__say" role="status">
              {(problem ?? wrongName) && <p className="picture-dialog__problem">{problem ?? wrongName}</p>}
              {!wrongName && isThere && <p>{isChanging ? "" : "The project has one called that. "}This replaces it wherever it is used, and undo does not bring it back.</p>}
              {isChanging && shape.isOutdated && <p>Its picture was changed after it was drawn here. Saving draws over that. To keep it, give this another name.</p>}
              {isOtherSheet && <p>Parts that use it need {across} {across === 1 ? "column and 1 row" : `columns and ${across} rows`} to match.</p>}
              {!brought && !wrongName && name && <p>Its shape is kept in {name.toLowerCase()}.shape, which opens it here again.</p>}
              {isResized && <p>It is {brought!.picture.width} by {brought!.picture.height}. The games need sides like 128 or 256, so it is saved as {picture.width} by {picture.height}.</p>}
              {isSquare && <p>None of it is see-through, so all of the square will show.</p>}
            </div>
          </form>
        </div>
      </ForgeDialog.Body>
      <ForgeDialog.Footer>
        <ForgeButton onClick={onHide}>Cancel</ForgeButton>
        <ForgeButton variant="primary" type="submit" form={`${nameId}-form`} disabled={!name || !!wrongName || isSaving}>{isSaving ? "Saving..." : `${isThere && !isChanging ? "Replace" : "Save"}${onUse ? " and Use" : ""}`}</ForgeButton>
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
}
