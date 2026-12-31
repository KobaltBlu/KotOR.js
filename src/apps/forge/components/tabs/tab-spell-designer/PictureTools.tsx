import React, { useState } from "react";
import { PictureBrowser } from "@apps/forge/components/tabs/tab-spell-designer/PictureBrowser";
import { PictureDialog } from "@apps/forge/components/tabs/tab-spell-designer/PictureDialog";
import { ForgeButton } from "@apps/forge/components/ui";
import { isPickCancelled, pickFile } from "@apps/forge/helpers/pickedFile";
import { nameFromFile, readPicture, type Pixels, type PictureUse } from "@apps/forge/spell-designer/pictures";
import { loadShape, readShape, SHAPE_EXT, type OpenShape } from "@apps/forge/spell-designer/shapes";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

const PICTURE_FILES = [
  { description: "PNG", mime: "image/png", extension: ".png" },
  { description: "TGA", mime: "image/x-tga", extension: ".tga" },
  { description: "shape", mime: "application/json", extension: `.${SHAPE_EXT}` },
] as const;

type Open = "browse" | "make" | { brought: { name: string; picture: Pixels } } | { shape: OpenShape; isCopy?: boolean };

interface PictureToolsProps {
  tab: TabSpellDesignerState;
  name: string;
  isShape: boolean;
  onUse: (picture: PictureUse) => void;
}

/** The ways to give a part another picture. */
export function PictureTools({ tab, name, isShape, onUse }: PictureToolsProps) {
  const [open, setOpen] = useState<Open>();
  const [problem, setProblem] = useState<string>();
  const close = (): void => setOpen(undefined);
  const use = (picture: PictureUse): void => {
    close();
    onUse(picture);
  };

  const bringIn = async (): Promise<void> => {
    setProblem(undefined);
    try {
      const file = await pickFile([...PICTURE_FILES]);
      if (!file) return;
      const named = nameFromFile(file.name);
      if (file.name.toLowerCase().endsWith(`.${SHAPE_EXT}`)) setOpen({ shape: { ...readShape(new TextDecoder().decode(file.bytes)), name: named, isOutdated: false }, isCopy: true });
      else setOpen({ brought: { name: named, picture: await readPicture(file.bytes, file.name) } });
    } catch (e) {
      if (isPickCancelled(e)) return;
      console.error("PictureTools.bringIn", e);
      setProblem(`The file could not be read. ${e instanceof Error ? e.message : ""}`);
    }
  };

  const change = async (): Promise<void> => {
    setProblem(undefined);
    try {
      const shape = await loadShape(name);
      if (shape) setOpen({ shape });
      else setProblem(`The project no longer has ${name}.${SHAPE_EXT}.`);
    } catch (e) {
      console.error("PictureTools.change", e);
      setProblem(`${name}.${SHAPE_EXT} could not be read. ${e instanceof Error ? e.message : ""}`);
    }
  };

  return (
    <div className="part-tool part-tool__buttons">
      <ForgeButton size="sm" onClick={() => setOpen("browse")}>Pick...</ForgeButton>
      <ForgeButton size="sm" onClick={() => setOpen("make")}>Make...</ForgeButton>
      {tab.shapes.has(name) && <ForgeButton size="sm" title="Change the shape this picture was drawn from" onClick={change}>Change...</ForgeButton>}
      <ForgeButton size="sm" title="From a PNG, TGA or shape file" onClick={bringIn}>Bring In...</ForgeButton>
      {problem && <p role="alert" className="picture-dialog__problem">{problem}</p>}
      {open === "browse" && (
        <PictureBrowser
          current={name} onHide={close}
          onPick={async (picture, source) => { if (source !== "forge" || (await tab.putPictures([picture.name]))) use(picture); }}
        />
      )}
      {open && open !== "browse" && <PictureDialog {...(open !== "make" && open)} isShape={isShape} onUse={use} onHide={close} />}
    </div>
  );
}
