/**
 * 2D document canvas with pointer tools.
 *
 * @file ImageCanvas.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { useCallback, useEffect, useRef } from "react";
import type { TabImageViewerState } from "@apps/forge/states/tabs/TabImageViewerState";
import { useForgeSettings } from "@apps/forge/settings/useForgeSettings";
import { forgeImageSettings } from "@apps/forge/settings/forgeEditorsSettings";

function clampScale(value: number): number {
  if (value < 0.1) return 0.1;
  if (value > 16) return 16;
  return value;
}

function eventPixel(e: React.PointerEvent<HTMLCanvasElement>, width: number, height: number): { x: number; y: number } {
  const rect = e.currentTarget.getBoundingClientRect();
  const x = Math.floor(((e.clientX - rect.left) / rect.width) * width);
  const y = Math.floor(((e.clientY - rect.top) / rect.height) * height);
  return {
    x: Math.max(0, Math.min(width - 1, x)),
    y: Math.max(0, Math.min(height - 1, y)),
  };
}

export function ImageCanvas(props: { tab: TabImageViewerState }) {
  const tab = props.tab;
  const doc = tab.document;
  const [imagePrefs] = useForgeSettings(forgeImageSettings);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    if (!canvas || !overlay) return;
    const width = doc.width;
    const height = doc.height;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      overlay.width = width;
      overlay.height = height;
    }
    const ctx = canvas.getContext("2d");
    const octx = overlay.getContext("2d");
    if (!ctx || !octx) return;
    const image = ctx.createImageData(width, height);
    const src = tab.composite;
    for (let i = 0; i < src.length; i += 4) {
      let r = src[i];
      let g = src[i + 1];
      let b = src[i + 2];
      let a = src[i + 3];
      if (tab.viewChannel === "r") { g = r; b = r; a = 255; }
      else if (tab.viewChannel === "g") { r = g; b = g; a = 255; }
      else if (tab.viewChannel === "b") { r = b; g = b; a = 255; }
      else if (tab.viewChannel === "a") { r = a; g = a; b = a; a = 255; }
      image.data[i] = r;
      image.data[i + 1] = g;
      image.data[i + 2] = b;
      image.data[i + 3] = a;
    }
    ctx.putImageData(image, 0, 0);
    octx.clearRect(0, 0, width, height);
    if (doc.selection) {
      const sel = octx.createImageData(width, height);
      for (let i = 0; i < doc.selection.length; i++) {
        if (!doc.selection[i]) continue;
        const o = i * 4;
        sel.data[o] = 40;
        sel.data[o + 1] = 140;
        sel.data[o + 2] = 255;
        sel.data[o + 3] = 56;
      }
      octx.putImageData(sel, 0, 0);
    }
    const rect = tab.liveRect;
    if (rect && rect.w > 0 && rect.h > 0) {
      octx.strokeStyle = tab.dragKind === "crop" ? "#ffcc66" : "#4da3ff";
      octx.lineWidth = Math.max(1, 1 / tab.canvasScale);
      octx.setLineDash([4, 3]);
      octx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.w, rect.h);
      octx.setLineDash([]);
    }
  }, [doc, tab.composite, tab.viewChannel, tab.liveRect, tab.dragKind, tab.canvasScale]);

  useEffect(() => { draw(); }, [draw]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      tab.canvasScale = clampScale(tab.canvasScale + delta);
      tab.notifyUi();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [tab]);

  useEffect(() => {
    if (imagePrefs.defaultZoom !== "fit") {
      return;
    }
    const el = containerRef.current;
    if (!el) {
      return;
    }
    let applied = false;
    const applyFit = () => {
      if (applied || el.clientWidth < 8 || el.clientHeight < 8 || !doc.width || !doc.height) {
        return;
      }
      applied = true;
      const pad = 32;
      tab.canvasScale = clampScale(Math.min((el.clientWidth - pad) / doc.width, (el.clientHeight - pad) / doc.height));
      tab.notifyUi();
    };
    applyFit();
    const observer = new ResizeObserver(applyFit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [doc.width, doc.height, imagePrefs.defaultZoom, tab]);

  const displayW = Math.max(1, Math.round(doc.width * tab.canvasScale));
  const displayH = Math.max(1, Math.round(doc.height * tab.canvasScale));

  return (
    <>
      <div
        ref={containerRef}
        className="image-canvas-wrap"
      >
        <div
          className={`image-canvas-stack${imagePrefs.checkerboard ? " checkerboard" : ""} image-canvas-stack--${imagePrefs.filter}`}
          style={{ width: displayW, height: displayH }}
        >
          <canvas
            ref={canvasRef}
            className="tab-image-viewer-canvas"
            style={{ width: displayW, height: displayH }}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const p = eventPixel(e, doc.width, doc.height);
              tab.pointerDown(p.x, p.y, e.button);
            }}
            onPointerMove={(e) => {
              const p = eventPixel(e, doc.width, doc.height);
              tab.pointerMove(p.x, p.y, e.buttons);
            }}
            onPointerUp={() => tab.pointerUp()}
          />
          <canvas
            ref={overlayRef}
            style={{ position: "absolute", left: 0, top: 0, width: displayW, height: displayH, pointerEvents: "none" }}
          />
        </div>
      </div>
    </>
  );
}
