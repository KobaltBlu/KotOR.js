import React, { useEffect, useRef, useState } from "react";
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import { TabBIKPlayerState, type MovieStatus } from "@apps/forge/states/tabs/TabBIKPlayerState";
import { ensureYUVWebGL, drawYUVFrame, type YUVWebGLState } from "@apps/forge/components/tabs/tab-bik-player/yuvWebGL";
import { ForgeButton } from "@apps/forge/components/ui";
import "@/apps/forge/components/tabs/tab-bik-player/TabBIKPlayer.scss";

const STATUS_TEXT: Record<MovieStatus, string> = {
  loading: "Loading",
  playing: "Playing",
  paused: "Paused",
  seeking: "Seeking",
  ended: "Ended",
  stopped: "Stopped",
  error: "Can't be played",
};

/** Format seconds as M:SS or H:MM:SS. */
function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export const TabBIKPlayer = function (props: BaseTabProps) {
  const tab = props.tab as TabBIKPlayerState;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const webglRef = useRef<YUVWebGLState | null>(null);
  const [videoSize, setVideoSize] = useState<{ w: number; h: number } | null>(null);
  const [status, setStatus] = useState<MovieStatus>(tab.status);
  /** To a tenth of a second, so the page isn't drawn again for every frame. */
  const [playbackTime, setPlaybackTime] = useState<number>(0);
  const [totalTime, setTotalTime] = useState<number>(tab.duration);
  const [volume, setVolume] = useState<number>(tab.muted ? 0 : tab.volume);

  useEffect(() => {
    const bik = tab.bikObject;
    const canvas = canvasRef.current;
    if (!bik || !canvas) return;

    webglRef.current = null;
    let raf = 0;
    let lastTime = 0;
    let lastFrame: unknown = null;

    const tick = (time: number) => {
      const delta = lastTime ? (time - lastTime) / 1000 : 0;
      lastTime = time;

      if (bik.isPlaying && !bik.disposed) bik.update(delta);
      const frame = bik.getCurrentFrame();
      if (frame && frame !== lastFrame) {
        lastFrame = frame;
        if (canvas.width !== frame.width || canvas.height !== frame.height || !webglRef.current) {
          canvas.width = frame.width;
          canvas.height = frame.height;
          setVideoSize({ w: frame.width, h: frame.height });
        }
        webglRef.current = ensureYUVWebGL(canvas, frame, webglRef.current);
        if (webglRef.current) drawYUVFrame(webglRef.current, frame);
      }
      setStatus(tab.status);
      setTotalTime(tab.duration);
      setPlaybackTime(Math.round(Math.max(0, Math.min(tab.duration, bik.playbackPosition ?? 0)) * 10) / 10);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [tab]);

  const playing = status === "playing";
  const playLabel = playing ? "Pause" : status === "ended" ? "Play again" : "Play";

  return (
    <div className="tab-bik-player">
      <div className="tab-bik-player__stage">
        <canvas ref={canvasRef} className="tab-bik-player__canvas" />
        {status === "error" ? (
          <div className="tab-bik-player__error" role="alert">This movie can't be played. {tab.error}</div>
        ) : null}
      </div>
      <div className="tab-bik-player__controls">
        <ForgeButton variant="ghost" title={playLabel} aria-label={playLabel} disabled={status === "loading"} onClick={() => tab.togglePlay()}>
          <i className={`fa-solid ${playing ? "fa-pause" : "fa-play"}`} aria-hidden />
        </ForgeButton>
        <ForgeButton variant="ghost" title="Stop" aria-label="Stop" disabled={status === "stopped" || status === "loading"} onClick={() => tab.stop()}>
          <i className="fa-solid fa-stop" aria-hidden />
        </ForgeButton>
        <span className="tab-bik-player__time">{formatTime(playbackTime)}</span>
        <input
          className="tab-bik-player__seek"
          type="range"
          min={0}
          max={totalTime || 0}
          step={0.1}
          value={Math.min(playbackTime, totalTime || 0)}
          disabled={!totalTime || status === "loading" || status === "error"}
          aria-label="Playback position"
          aria-valuetext={`${formatTime(playbackTime)} of ${formatTime(totalTime)}`}
          onChange={(e) => tab.seek(Number(e.target.value))}
        />
        <span className="tab-bik-player__time">{formatTime(totalTime)}</span>
        <ForgeButton
          variant="ghost"
          title={volume === 0 ? "Unmute" : "Mute"}
          aria-label={volume === 0 ? "Unmute" : "Mute"}
          onClick={() => {
            if (!tab.muted && tab.volume === 0) tab.setVolume(1);
            else tab.toggleMute();
            setVolume(tab.muted ? 0 : tab.volume);
          }}
        >
          <i className={`fa-solid ${volume === 0 ? "fa-volume-xmark" : "fa-volume-high"}`} aria-hidden />
        </ForgeButton>
        <input
          className="tab-bik-player__volume"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          aria-label="Volume"
          onChange={(e) => {
            tab.setVolume(Number(e.target.value));
            setVolume(tab.volume);
          }}
        />
        <span className="tab-bik-player__status">
          {STATUS_TEXT[status]}
          {videoSize ? ` · ${videoSize.w}×${videoSize.h}` : ""}
        </span>
      </div>
    </div>
  );
};
