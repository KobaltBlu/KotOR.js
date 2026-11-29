/**
 * Golden values for parity tests: expected results recorded once from a
 * reference implementation and stored beside the tests as JSON, so the
 * tests compare against fixed numbers with no reference library installed.
 *
 * Values are read back in the order a test asks for them, per test name.
 * NaN and ±Infinity survive the round trip.
 */
import * as fs from 'fs';
import * as path from 'path';
import { expect } from '@jest/globals';

type Golden = number | string | boolean | null | Golden[] | { [key: string]: Golden };

const NAN = '__NaN__', POS_INF = '__+Inf__', NEG_INF = '__-Inf__';

function encode(value: unknown): Golden {
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return NAN;
    if (value === Infinity) return POS_INF;
    if (value === -Infinity) return NEG_INF;
    return value;
  }
  if (Array.isArray(value) || ArrayBuffer.isView(value)) return Array.from(value as ArrayLike<unknown>, encode);
  if (value && typeof value === 'object') {
    const out: { [key: string]: Golden } = {};
    for (const [k, v] of Object.entries(value)) out[k] = encode(v);
    return out;
  }
  return value as Golden;
}

function decode(value: Golden): unknown {
  if (value === NAN) return NaN;
  if (value === POS_INF) return Infinity;
  if (value === NEG_INF) return -Infinity;
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = decode(v);
    return out;
  }
  return value;
}

/** The golden values stored as `__golden__/<name>.json` next to this folder's tests. */
export function golden(name: string): { <T = any>(): T } {
  const file = path.join(__dirname, '..', '__golden__', `${name}.json`);
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, Golden[]>;
  const cursors = new Map<string, number>();
  return <T = any>(): T => {
    const test = expect.getState().currentTestName ?? '';
    const values = data[test];
    if (!values) throw new Error(`no golden values for "${test}" in ${name}.json`);
    const index = cursors.get(test) ?? 0;
    if (index >= values.length) throw new Error(`golden value ${index} missing for "${test}" in ${name}.json`);
    cursors.set(test, index + 1);
    return decode(values[index]) as T;
  };
}

/** Recording side: what a test computes with the reference, in order, per test name. */
export function goldenRecorder(name: string): { <T>(compute: () => T): T; save(): void } {
  const file = path.join(__dirname, '..', '__golden__', `${name}.json`);
  const data: Record<string, Golden[]> = {};
  const record = <T>(compute: () => T): T => {
    const value = compute();
    const test = expect.getState().currentTestName ?? '';
    (data[test] ??= []).push(encode(value));
    return value;
  };
  record.save = (): void => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data));
  };
  return record;
}
