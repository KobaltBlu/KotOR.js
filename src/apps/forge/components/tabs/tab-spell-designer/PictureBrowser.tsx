import React, { useEffect, useId, useRef, useState } from "react";
import { TextureCanvas } from "@apps/forge/components/texture-canvas/TextureCanvas";
import { ForgeButton, ForgeDialog, ForgeInput } from "@apps/forge/components/ui";
import { listPictures, PICTURE_SOURCES, type PictureSource } from "@apps/forge/spell-designer/loadPictures";
import type { PictureUse } from "@apps/forge/spell-designer/pictures";
import { FORGE_PICTURES } from "@apps/forge/spell-designer/startEffect";

const SIDE = 88;
/** More than anyone looks through. Searching finds the rest. */
const MOST = 400;

/** A picture that is read once it is near being seen. */
function Thumb({ name }: { name: string }) {
  const place = useRef<HTMLSpanElement>(null);
  const [isNear, setNear] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver((entries) => {
      if (!entries.some((each) => each.isIntersecting)) return;
      setNear(true);
      watch.disconnect();
    }, { rootMargin: "200px" });
    if (place.current) watch.observe(place.current);
    return () => watch.disconnect();
  }, []);
  return <span ref={place} className="picture-browser__thumb">{isNear && <TextureCanvas texture={name} width={SIDE} height={SIDE} />}</span>;
}

/** The game's, the project's and Forge's pictures, by sight. */
export function PictureBrowser({ current, onPick, onHide }: { current: string; onPick: (picture: PictureUse, source: PictureSource) => void; onHide: () => void }) {
  const id = useId();
  const [source, setSource] = useState<PictureSource>("effects");
  const [search, setSearch] = useState("");
  const [pictures, setPictures] = useState<PictureUse[]>();
  const [hasFailed, setFailed] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    setPictures(undefined);
    setFailed(false);
    listPictures(source).then((found) => { if (isCurrent) setPictures(found); }, (e) => {
      console.error("PictureBrowser", e);
      if (isCurrent) setFailed(true);
    });
    return () => { isCurrent = false; };
  }, [source]);

  const wanted = search.trim().toLowerCase();
  const found = pictures?.filter(({ name }) => name.includes(wanted)) ?? [];
  const shown = found.slice(0, MOST);
  const count = found.length > MOST ? `The first ${MOST} of ${found.length}. Search to find the others.` : `${found.length} picture${found.length === 1 ? "" : "s"}`;
  return (
    <ForgeDialog show onHide={onHide} size="xl" className="picture-browser">
      <ForgeDialog.Header closeButton><ForgeDialog.Title>Pick a Picture</ForgeDialog.Title></ForgeDialog.Header>
      <ForgeDialog.Body>
        <div className="picture-browser__find">
          <label htmlFor={`${id}-source`}>Show</label>
          <select id={`${id}-source`} className="input" value={source} onChange={(e) => setSource(e.target.value as PictureSource)}>
            {Object.entries(PICTURE_SOURCES).map(([each, name]) => <option key={each} value={each}>{name}</option>)}
          </select>
          <label htmlFor={`${id}-search`}>Search</label>
          <ForgeInput id={`${id}-search`} type="search" value={search} autoFocus onChange={(e) => setSearch(e.target.value)} />
          <span role="status">{hasFailed ? "The pictures could not be listed." : pictures ? count : "Looking for pictures..."}</span>
        </div>
        <div className="picture-browser__all">
          {pictures && !found.length && <p>{wanted ? "None is called that." : "There are none here yet."}</p>}
          {shown.map((picture) => {
            const { name, columns = 1, rows = 1 } = picture;
            const isSheet = columns * rows > 1;
            const url = source === "forge" ? FORGE_PICTURES.find((each) => each.name === name)?.url : undefined;
            return (
              <button key={`${source}:${name}`} type="button" aria-pressed={name === current} title={isSheet ? `${name}, a sheet of ${columns} by ${rows}` : name} onClick={() => onPick(picture, source)}>
                {url ? <img src={url} width={SIDE} height={SIDE} alt="" /> : <Thumb name={name} />}
                <span>{name}</span>
                <span className="picture-browser__sheet">{isSheet ? `${columns} by ${rows}` : ""}</span>
              </button>
            );
          })}
        </div>
      </ForgeDialog.Body>
      <ForgeDialog.Footer><ForgeButton onClick={onHide}>Cancel</ForgeButton></ForgeDialog.Footer>
    </ForgeDialog>
  );
}
