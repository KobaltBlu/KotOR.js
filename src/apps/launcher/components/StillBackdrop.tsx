import React, { useEffect, useState } from "react";

export type StillPage = 'taris' | 'malachor' | 'community' | 'buy';

/**
 * Phones and tablets, and windows as narrow as one. A laptop with a touchscreen can
 * give touch as its main pointer, so a mouse or trackpad beside it means a computer.
 * A phone with a stylus has a fine pointer too, and is told by its height on its side.
 */
const MOBILE = [
  '(max-width: 640px)',
  '(pointer: coarse) and (max-height: 500px)',
  '(pointer: coarse) and (not (any-pointer: fine))',
].join(', ');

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
 * With cover it only stands in for the live scene, until that has been built.
 */
export const StillBackdrop = function({ page, cover }: { page?: StillPage; cover?: 'shown' | 'leaving' }){
  if(!page) return null;
  const planet = page === 'taris' || page === 'malachor';
  return (
    <picture className={`still-backdrop ${cover ? `cover ${cover}` : ''}`} key={page}>
      {planet && <source media="(orientation: landscape)" srcSet={`./images/still-${page}-wide.webp`} />}
      <img src={`./images/still-${page}.webp`} alt="" />
    </picture>
  );
};
