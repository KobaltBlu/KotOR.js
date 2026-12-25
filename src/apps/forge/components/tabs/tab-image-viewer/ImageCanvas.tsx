/**
 * 2D document canvas with pointer tools, or a WebGPU 3D preview of the image with its TXI.
 *
 * @file ImageCanvas.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { useCallback, useEffect, useRef } from "react";
import * as KotOR from "@apps/forge/KotOR";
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

/** One channel of the picture as grey. */
function drawChannel(ctx: CanvasRenderingContext2D, tab: TabImageViewerState, width: number, height: number): void {
  const image = ctx.createImageData(width, height);
  const src = tab.composite;
  const channel = "rgba".indexOf(tab.viewChannel);
  for (let i = 0; i < src.length; i += 4) {
    image.data[i] = image.data[i + 1] = image.data[i + 2] = src[i + channel];
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}

/** The document on a turning quad with the game's model material, so its TXI shows as in game. */
function TexturePreview3D(props: { tab: TabImageViewerState; txi: string }) {
  const { tab, txi } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<KotOR.GpuTexturePreview | null>(null);
  const showRef = useRef<() => void>(() => {});
  showRef.current = () => previewRef.current?.show({ pixels: tab.composite, width: tab.document.width, height: tab.document.height, txi });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    const attach = (): void => {
      // A lost device: drop the preview and draw the document again on a new one.
      const recover = (): void => {
        try { previewRef.current?.dispose(); } catch { /* the device is already gone */ }
        previewRef.current = null;
        if (!disposed) attach();
      };
      void KotOR.GpuTexturePreview.attach(canvas, recover).then((preview) => {
        if (!preview) return;
        if (disposed) { preview.dispose(); return; }
        previewRef.current = preview;
        showRef.current();
      });
    };
    attach();
    return () => {
      disposed = true;
      previewRef.current?.dispose();
      previewRef.current = null;
    };
  }, []);

  useEffect(() => { showRef.current(); }, [tab.compositeVersion, tab.document.width, tab.document.height, txi]);

  return <canvas ref={canvasRef} className="image-canvas-preview-3d" />;
}

export function ImageCanvas(props: { tab: TabImageViewerState; txiPreview: string }) {
  const tab = props.tab;
  const doc = tab.document;
  const [imagePrefs] = useForgeSettings(forgeImageSettings);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  /** The channel the canvas shows, once it shows anything. */
  const drawnChannelRef = useRef<string | null>(null);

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
      drawnChannelRef.current = null;
    }
    const ctx = canvas.getContext("2d");
    const octx = overlay.getContext("2d");
    if (!ctx || !octx) return;
    const undrawn = tab.takeUndrawn();
    const all = undrawn === "all" || drawnChannelRef.current !== tab.viewChannel;
    drawnChannelRef.current = tab.viewChannel;
    if (tab.viewChannel === "rgba") {
      const whole = new ImageData(tab.composite as Uint8ClampedArray<ArrayBuffer>, width, height);
      if (all) ctx.putImageData(whole, 0, 0);
      else if (undrawn) ctx.putImageData(whole, 0, 0, undrawn.x, undrawn.y, undrawn.w, undrawn.h);
    } else if (all || undrawn) {
      drawChannel(ctx, tab, width, height);
    }
    if (undrawn && undrawn !== "all" && tab.dragKind === "stroke") return;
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
  }, [doc, tab.compositeVersion, tab.viewChannel, tab.liveRect, tab.dragKind, tab.canvasScale]);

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
        style={{ display: tab.preview3D ? "none" : "flex" }}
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
      {tab.preview3D ? (
        <div className="image-canvas-wrap image-canvas-wrap--3d">
          <TexturePreview3D tab={tab} txi={props.txiPreview} />
        </div>
      ) : null}
    </>
  );
}
