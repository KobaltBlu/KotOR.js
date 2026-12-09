/**
 * Rooms by module, each drawn from above: its walkable floor, with its
 * doorways in green.
 *
 * @file ModalRoomBrowser.tsx
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { BaseModalProps } from "@apps/forge/interfaces/modal/BaseModalProps";
import { ForgeButton, ForgeDialog, ForgeInput } from "@apps/forge/components/ui";
import { useEffectOnce } from "@apps/forge/helpers/UseEffectOnce";
import type { ModalRoomBrowserState } from "@apps/forge/states/modal/ModalRoomBrowserState";
import {
  roomCatalogModules,
  roomCatalogRooms,
  roomOutline,
  type CatalogRoom,
  type RoomOutline,
} from "@apps/forge/module-editor/room/roomCatalog";
import "@/apps/forge/components/modal/ModalScriptBrowser.scss";
import "@/apps/forge/components/modal/ModalRoomBrowser.scss";

const THUMB = 132;

function drawOutline(canvas: HTMLCanvasElement, outline: RoomOutline): void {
  const ctx = canvas.getContext("2d");
  if(!ctx) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = THUMB * ratio;
  canvas.height = THUMB * ratio;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, THUMB, THUMB);
  const pad = 8;
  const w = Math.max(outline.max.x - outline.min.x, 0.01), h = Math.max(outline.max.y - outline.min.y, 0.01);
  const scale = (THUMB - pad * 2) / Math.max(w, h);
  const ox = (THUMB - w * scale) / 2, oy = (THUMB - h * scale) / 2;
  // North up: area +Y is drawn toward the top.
  const px = (x: number) => ox + (x - outline.min.x) * scale;
  const py = (y: number) => THUMB - (oy + (y - outline.min.y) * scale);
  ctx.fillStyle = "rgba(120, 150, 210, 0.55)";
  ctx.beginPath();
  const f = outline.floor;
  for(let i = 0; i + 5 < f.length; i += 6){
    ctx.moveTo(px(f[i]), py(f[i + 1]));
    ctx.lineTo(px(f[i + 2]), py(f[i + 3]));
    ctx.lineTo(px(f[i + 4]), py(f[i + 5]));
    ctx.closePath();
  }
  ctx.fill();
  ctx.strokeStyle = "#33ff77";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  const d = outline.doorways;
  for(let i = 0; i + 3 < d.length; i += 4){
    ctx.moveTo(px(d[i]), py(d[i + 1]));
    ctx.lineTo(px(d[i + 2]), py(d[i + 3]));
  }
  ctx.stroke();
}

function RoomCard(props: { room: CatalogRoom; taken: boolean; onPick: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "none">("loading");
  useEffect(() => {
    let live = true;
    setState("loading");
    void roomOutline(props.room.name).then((outline) => {
      if(!live) return;
      if(outline && canvas.current){
        drawOutline(canvas.current, outline);
        setState("ready");
      }else{
        setState("none");
      }
    });
    return () => { live = false; };
  }, [props.room.name]);
  const title = props.taken
    ? `${props.room.name} is already in this area`
    : `Add ${props.room.name}${state === "none" ? " (it has no walkmesh)" : ""}`;
  return (
    <button
      type="button"
      className={`room-browser-card${props.taken ? " room-browser-card--taken" : ""}`}
      disabled={props.taken}
      title={title}
      onClick={props.onPick}
    >
      <canvas ref={canvas} style={{ width: THUMB, height: THUMB }} />
      {state !== "ready" ? (
        <span className="room-browser-card__note">{state === "loading" ? "…" : "No walkmesh"}</span>
      ) : null}
      <span className="room-browser-card__name">{props.room.name}</span>
    </button>
  );
}

export const ModalRoomBrowser = (props: BaseModalProps) => {
  const modal = props.modal as ModalRoomBrowserState;
  const [show, setShow] = useState(modal.visible);
  const modules = useMemo(() => roomCatalogModules(), []);
  const [moduleQuery, setModuleQuery] = useState("");
  const [module, setModule] = useState<string>(() => {
    const wanted = modal.options.module?.toLowerCase();
    return wanted && modules.includes(wanted) ? wanted : (modules[0] ?? "");
  });
  const [rooms, setRooms] = useState<CatalogRoom[] | null>(null);
  const [roomQuery, setRoomQuery] = useState("");

  useEffectOnce(() => {
    const onHide = () => setShow(false);
    const onShow = () => setShow(true);
    modal.addEventListener("onHide", onHide);
    modal.addEventListener("onShow", onShow);
    return () => {
      modal.removeEventListener("onHide", onHide);
      modal.removeEventListener("onShow", onShow);
    };
  });

  useEffect(() => {
    let live = true;
    setRooms(null);
    if(module) void roomCatalogRooms(module).then((list) => { if(live) setRooms(list); });
    return () => { live = false; };
  }, [module]);

  const shownModules = modules.filter((name) => name.includes(moduleQuery.trim().toLowerCase()));
  const shownRooms = (rooms ?? []).filter((room) => room.name.includes(roomQuery.trim().toLowerCase()));

  return (
    <ForgeDialog show={show} onHide={() => modal.close()} backdrop="static" keyboard={true} size="xl" className="modal-room-browser">
      <ForgeDialog.Header closeButton>
        <ForgeDialog.Title>{modal.title}</ForgeDialog.Title>
      </ForgeDialog.Header>
      <ForgeDialog.Body>
        <div className="room-browser">
          <div className="room-browser__modules">
            <ForgeInput type="search" placeholder="Modules…" value={moduleQuery} onChange={(e) => setModuleQuery(e.target.value)} aria-label="Search modules" />
            <div className="room-browser__module-list" role="listbox" aria-label="Modules">
              {shownModules.map((name) => (
                <button
                  key={name}
                  type="button"
                  role="option"
                  aria-selected={name === module}
                  className={`room-browser__module${name === module ? " room-browser__module--active" : ""}`}
                  onClick={() => setModule(name)}
                >{name}</button>
              ))}
            </div>
          </div>
          <div className="room-browser__rooms">
            <ForgeInput type="search" placeholder="Rooms…" value={roomQuery} onChange={(e) => setRoomQuery(e.target.value)} aria-label="Search rooms" autoFocus />
            <div className="room-browser__hint">
              A room goes in beside the area; drag a doorway (green) up to another room's and it snaps into place.
            </div>
            {rooms === null ? (
              <div className="script-browser-empty">Loading…</div>
            ) : !shownRooms.length ? (
              <div className="script-browser-empty">{rooms.length ? "No rooms match" : "This module has no layout"}</div>
            ) : (
              <div className="room-browser__grid">
                {shownRooms.map((room) => (
                  <RoomCard
                    key={`${room.module}:${room.name}`}
                    room={room}
                    taken={modal.options.inArea.has(room.name)}
                    onPick={() => modal.select(room)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </ForgeDialog.Body>
      <ForgeDialog.Footer>
        {modal.options.onByName ? (
          <ForgeButton onClick={() => { modal.close(); modal.options.onByName?.(); }}>By Model Name…</ForgeButton>
        ) : null}
        <ForgeButton onClick={() => modal.close()}>Close</ForgeButton>
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
};
