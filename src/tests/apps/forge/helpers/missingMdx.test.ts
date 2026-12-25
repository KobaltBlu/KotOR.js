import { expect, test } from '@jest/globals';
import { missingMdxBytes } from '@apps/forge/helpers/missingMdx';

test('tells when the .mdx a compiled model needs is not there, or cut short', () => {
  const whole = new Uint8Array(24);
  const mdl = whole.subarray(4);
  new DataView(whole.buffer).setUint32(12, 100, true);
  expect(missingMdxBytes(mdl)).toBe(100);
  expect(missingMdxBytes(mdl, new Uint8Array(60))).toBe(40);
  expect(missingMdxBytes(mdl, new Uint8Array(100))).toBe(0);
  expect(missingMdxBytes(new Uint8Array(20))).toBe(0);
});
