import React, { useEffect, useRef, useState } from "react";
import { AstralEmblem } from "@/apps/common/components/loading-screen/AstralEmblem";
import "@/apps/common/components/loading-screen/LoadingScreen.scss";

export interface ILoadingScreenProps {
  active?: boolean;
  message?: string;
  /** 0 to 1, or null (the default) while the amount of work left isn't known. */
  progress?: number | null;
  tsl?: boolean;
}

const FADE_MS = 1000;
const STATUS_SWAP_MS = 150;

interface StatusLine {
  id: number;
  text: string;
}

/** The current loading step; a new step fades in while the old one fades out. */
const LoadingStatus = ({ message }: { message: string }) => {
  const [current, setCurrent] = useState<StatusLine>({ id: 0, text: message });
  const [leaving, setLeaving] = useState<StatusLine | null>(null);
  const swapTimeout = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (message === current.text) return;
    setLeaving(current);
    setCurrent({ id: current.id + 1, text: message });
    clearTimeout(swapTimeout.current);
    swapTimeout.current = setTimeout(() => setLeaving(null), STATUS_SWAP_MS);
  }, [message]);

  useEffect(() => () => clearTimeout(swapTimeout.current), []);

  return (
    <div className="app-loader-status">
      {leaving && (
        <span key={leaving.id} className="app-loader-status-line app-loader-status-line--leave" aria-hidden="true">
          {leaving.text}
        </span>
      )}
      <span key={current.id} className="app-loader-status-line" role="status" aria-live="polite">
        {current.text}
      </span>
    </div>
  );
};

const PRE_LOADER_FADE_MS = 600;

/**
 * Fades out the page's own pre-loader (game page only) once this loader has painted beneath it,
 * so the two emblems crossfade instead of swapping in a single frame.
 */
const releasePagePreLoader = () => {
  const preLoader = document.querySelector<HTMLElement>('body > .page-pre-loader');
  if (!preLoader || preLoader.classList.contains('is-leaving')) return;
  // Two frames: one for this loader to paint, one for the fade to start from a painted state.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    preLoader.classList.add('is-leaving');
    setTimeout(() => preLoader.remove(), PRE_LOADER_FADE_MS);
  }));
};

export const LoadingScreen = (props: ILoadingScreenProps) => {
  // Up from the first frame when mounted active: it takes over from the page's pre-loader.
  const [visible, setVisible] = useState<boolean>(!!props.active);
  const [fading, setFading] = useState<'in' | 'out' | null>(null);
  const fadeOutTimeout = useRef<ReturnType<typeof setTimeout>>(undefined);
  const mounted = useRef(false);

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      if (props.active) return;
    }
    clearTimeout(fadeOutTimeout.current);
    if (props.active) {
      setFading('in');
      setVisible(true);
    } else {
      setFading('out');
      // Unmount after the fade so nothing keeps animating behind the app.
      fadeOutTimeout.current = setTimeout(() => setVisible(false), FADE_MS);
    }
  }, [props.active]);

  useEffect(() => {
    releasePagePreLoader();
    return () => clearTimeout(fadeOutTimeout.current);
  }, []);

  const known = props.progress !== undefined && props.progress !== null;
  // Close the ring as the screen fades out on finished work.
  const progress = known ? (fading === 'out' ? 1 : props.progress as number) : null;

  const classes = ['app-loader'];
  if (visible) classes.push('active');
  if (fading) classes.push(`fade-${fading}`);
  if (props.tsl) classes.push('app-loader--tsl');

  return (
    <div className={classes.join(' ')}>
      {visible && (
        <div className="app-loader-content">
          <AstralEmblem tsl={props.tsl} progress={progress} />
          <LoadingStatus message={props.message || ''} />
        </div>
      )}
    </div>
  );
};
