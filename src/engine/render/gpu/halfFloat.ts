const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);
/** IEEE half-float bits (round to nearest, overflow to infinity). */
export function toHalf(value: number): number {
  _f32[0] = value;
  const x = _u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = ((x >>> 23) & 0xff) - 127 + 15;
  const mantissa = x & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    const m = (mantissa | 0x800000) >>> (1 - exp);
    return sign | ((m + 0x1000) >>> 13);
  }
  if (exp >= 31) return sign | 0x7c00;
  return (sign | (exp << 10) | (mantissa >>> 13)) + ((mantissa >>> 12) & 1);
}
