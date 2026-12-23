import React, { useEffect, useState } from "react";

export type StillPage = 'taris' | 'malachor' | 'community' | 'buy';

/** Phones and tablets, and windows as narrow as one. */
const MOBILE = '(pointer: coarse), (max-width: 640px)';

/** Whether to show stills: a moving scene costs a phone too much battery for a backdrop. */
export function useStillBackdrop(): boolean {
  const [still, setStill] = useState(() => window.matchMedia(MOBILE).matches);
  useEffect(() => {
    const query = window.matchMedia(MOBILE);
    const onChange = () => setStill(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return still;
}

/**
 * A page's backdrop as one picture, rendered from the planet scenes. The planets
 * have one for each way a phone is held; the other two are square and fit both.
 */
export const StillBackdrop = function({ page }: { page?: StillPage }){
  if(!page) return null;
  const planet = page === 'taris' || page === 'malachor';
  return (
    <picture className="still-backdrop" key={page}>
      {planet && <source media="(orientation: landscape)" srcSet={`./images/still-${page}-wide.webp`} />}
      <img src={`./images/still-${page}.webp`} alt="" />
    </picture>
  );
};
