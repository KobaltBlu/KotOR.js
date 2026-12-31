import React, { useState } from "react";
import { PictureBrowser } from "@apps/forge/components/tabs/tab-spell-designer/PictureBrowser";
import { PictureDialog, type PictureDialogProps } from "@apps/forge/components/tabs/tab-spell-designer/PictureDialog";
import { ForgeButton } from "@apps/forge/components/ui";
import { isPickCancelled, pickFile } from "@apps/forge/helpers/pickedFile";
import { nameFromFile, readPicture, type PictureUse } from "@apps/forge/spell-designer/pictures";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

const PICTURE_FILES = [
  { description: "PNG", mime: "image/png", extension: ".png" },
  { description: "TGA", mime: "image/x-tga", extension: ".tga" },
] as const;

interface PictureToolsProps {
  tab: TabSpellDesignerState;
  name: string;
  isShape: boolean;
  onUse: (picture: PictureUse) => void;
}

/** The ways to give a part another picture. */
export function PictureTools({ tab, name, isShape, onUse }: PictureToolsProps) {
  const [open, setOpen] = useState<"browse" | "make" | NonNullable<PictureDialogProps["brought"]>>();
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
      if (file) setOpen({ name: nameFromFile(file.name), picture: await readPicture(file.bytes, file.name) });
    } catch (e) {
      if (isPickCancelled(e)) return;
      console.error("PictureTools.bringIn", e);
      setProblem(`The file could not be read. ${e instanceof Error ? e.message : ""}`);
    }
  };

  return (
    <div className="part-tool part-tool__buttons">
      <ForgeButton size="sm" onClick={() => setOpen("browse")}>Pick...</ForgeButton>
      <ForgeButton size="sm" onClick={() => setOpen("make")}>{tab.recipes.has(name) ? "Change..." : "Make..."}</ForgeButton>
      <ForgeButton size="sm" title="From a PNG or TGA file" onClick={bringIn}>Bring In...</ForgeButton>
      {problem && <p role="alert" className="picture-dialog__problem">{problem}</p>}
      {open === "browse" && (
        <PictureBrowser
          current={name} onHide={close}
          onPick={async (picture, source) => { if (source !== "forge" || (await tab.putPictures([picture.name]))) use(picture); }}
        />
      )}
      {open && open !== "browse" && <PictureDialog tab={tab} brought={open === "make" ? undefined : open} current={name} isShape={isShape} onUse={use} onHide={close} />}
    </div>
  );
}
