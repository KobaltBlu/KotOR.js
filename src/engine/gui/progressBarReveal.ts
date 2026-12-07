/**
 * UVs that reveal part of a vertical progress bar's fill.
 *
 * The party bars clip their fill rather than squash it: the texture stays at
 * full size and only the filled part shows. That keeps curved bars (the Xbox
 * HUD arcs, the TSL party bars) on their curve as they drain.
 *
 * `uvs` are the quad's corner UVs (TL, TR, BL, BR as u,v pairs). A bar that
 * starts from the top keeps the top of the texture; otherwise it keeps the
 * bottom. Both corners on the moving edge change together so the texture is
 * not sheared.
 *
 * @file progressBarReveal.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export function revealVerticalUvs(uvs: ArrayLike<number>, fraction: number, startFromTop: boolean): number[] {
  const out = Array.from(uvs);
  const f = Math.min(Math.max(fraction, 0), 1);
  const topV = out[1];
  const bottomV = out[5];
  if(startFromTop){
    const v = topV + (bottomV - topV) * f;
    out[5] = v;
    out[7] = v;
  }else{
    const v = bottomV + (topV - bottomV) * f;
    out[1] = v;
    out[3] = v;
  }
  return out;
}
