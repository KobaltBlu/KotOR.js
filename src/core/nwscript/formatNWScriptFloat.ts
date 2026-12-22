/**
 * FloatToString / PrintFloat formatting, as the game does it: printf
 * "%<width>.<decimals>f\n" on the float. Width is clamped to [0, 18] (default
 * 18) and pads with spaces; decimals to [0, 9] (default 9).
 *
 * The result always ends in a newline. Scripts rely on it: the swoop race
 * builds its speed meter name as "meter" + FloatToString(v, 1, 0) and drops
 * the last character, which is that newline.
 */
export function formatNWScriptFloat(
  value: number,
  width: number = 18,
  decimals: number = 9,
): string {
  const wRaw = width == null || Number.isNaN(Number(width)) ? 18 : (width | 0);
  const dRaw = decimals == null || Number.isNaN(Number(decimals)) ? 9 : (decimals | 0);
  const w = Math.max(0, Math.min(18, wRaw));
  const d = Math.max(0, Math.min(9, dRaw));
  const n = Math.fround(Number(value));
  if(!Number.isFinite(n)){
    return String(value) + '\n';
  }
  let text = n.toFixed(d);
  // printf keeps the sign of a negative value that rounds to zero.
  if(n < 0 && !text.startsWith('-')) text = '-' + text;
  return text.padStart(w, ' ') + '\n';
}
