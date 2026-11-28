import type { GPULogger } from './logger';

export interface ShaderBinding {
  group: number;
  binding: number;
  name: string;
  /** Address space / access, e.g. "uniform", "storage, read" ('' for textures and samplers). */
  addressSpace: string;
  type: string;
}

export interface ShaderVertexInput {
  location: number;
  name: string;
  /** WGSL type, e.g. "vec3<f32>" or "vec3f". */
  type: string;
}

const BINDING_RE = /@group\((\d+)\)\s*@binding\(([^)]+)\)\s*var(?:<([^>]+)>)?\s+(\w+)\s*:\s*([^;]+);/g;
const CONST_RE = /^const\s+(\w+)\s*=\s*(-?\d+)\s*;/gm;
const STRUCT_RE = /struct\s+(\w+)\s*\{([^}]*)\}/g;
const FIELD_RE = /@location\((\d+)\)\s*(?:@interpolate\([^)]*\)\s*)?(\w+)\s*:\s*([\w<>, ]+?)\s*(?:,|$)/gm;
const ENTRY_RE = /@vertex\s+fn\s+(\w+)\s*\(/g;

/** Text between the '(' at `open - 1` and its matching ')'. */
function balancedParams(source: string, open: number): string {
  let depth = 1;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return source.slice(open, i);
  }
  return source.slice(open);
}

/** Split on top-level commas (not those inside parens or angle brackets). */
function splitParams(params: string): string[] {
  const out: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < params.length; i++) {
    const c = params[i];
    if (c === '(' || c === '<') depth++;
    else if (c === ')' || c === '>') depth--;
    else if (c === ',' && depth === 0) { out.push(params.slice(start, i)); start = i + 1; }
  }
  out.push(params.slice(start));
  return out.map((p) => p.trim()).filter(Boolean);
}

/**
 * Reflect the vertex inputs of a vertex entry point: either `@location`
 * parameters or a struct parameter whose fields carry `@location`.
 */
export function reflectVertexInputs(source: string, entryPoint = 'vs_main'): ShaderVertexInput[] {
  const structs = new Map<string, string>();
  for (const m of source.matchAll(STRUCT_RE)) structs.set(m[1], m[2]);

  for (const entry of source.matchAll(ENTRY_RE)) {
    if (entry[1] !== entryPoint) continue;
    const params = splitParams(balancedParams(source, entry.index + entry[0].length));
    const inputs: ShaderVertexInput[] = [];
    for (const p of params) {
      // Direct @location parameter.
      const direct = p.match(/@location\((\d+)\)\s*(?:@interpolate\([^)]*\)\s*)?(\w+)\s*:\s*(.+)$/);
      if (direct) {
        inputs.push({ location: Number(direct[1]), name: direct[2], type: direct[3].trim() });
        continue;
      }
      // Struct parameter (name: StructType).
      const typeName = p.split(':')[1]?.trim();
      const body = typeName && structs.get(typeName);
      if (!body) continue;
      for (const m of (body + ',').matchAll(FIELD_RE)) {
        inputs.push({ location: Number(m[1]), name: m[2], type: m[3].trim() });
      }
    }
    return inputs.sort((a, b) => a.location - b.location);
  }
  return [];
}

/** A binding index: a literal, an integer const, or a sum of them (`MAP_BINDING + 1`). */
function evaluateBinding(expression: string, consts: ReadonlyMap<string, number>): number {
  let total = 0;
  for (const term of expression.split('+')) {
    const t = term.trim();
    const value = /^\d+$/.test(t) ? Number(t) : consts.get(t);
    if (value === undefined) return NaN;
    total += value;
  }
  return total;
}

export function reflectBindings(source: string): ShaderBinding[] {
  const out: ShaderBinding[] = [];
  const consts = new Map<string, number>();
  for (const c of source.matchAll(CONST_RE)) consts.set(c[1], Number(c[2]));
  for (const m of source.matchAll(BINDING_RE)) {
    out.push({ group: Number(m[1]), binding: evaluateBinding(m[2], consts), addressSpace: m[3]?.trim() ?? '', name: m[4], type: m[5].trim() });
  }
  return out;
}

/** A compiled shader module plus its reflected bindings. */
export class Shader {
  readonly module: GPUShaderModule;
  readonly bindings: ShaderBinding[];

  constructor(readonly device: GPUDevice, readonly source: string, readonly label = 'shader') {
    this.module = device.createShaderModule({ label, code: source });
    this.bindings = reflectBindings(source);
  }

  vertexInputs(entryPoint = 'vs_main'): ShaderVertexInput[] {
    return reflectVertexInputs(this.source, entryPoint);
  }

  /** Report compiler errors and warnings with the offending source line. Resolves true if no errors. */
  async check(logger: GPULogger): Promise<boolean> {
    const info = await this.module.getCompilationInfo();
    const lines = this.source.split('\n');
    let ok = true;
    for (const message of info.messages) {
      const where = message.lineNum ? `${this.label}:${message.lineNum}:${message.linePos}` : this.label;
      const text = `${where} ${message.message}\n  ${lines[message.lineNum - 1] ?? ''}`;
      if (message.type === 'error') { ok = false; logger.error(text); }
      else if (message.type === 'warning') logger.warn(text);
    }
    return ok;
  }
}
