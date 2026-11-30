export type ShaderDefineValue = string | number | boolean;
export type ShaderDefines = Readonly<Record<string, ShaderDefineValue>>;

/**
 * Assembles WGSL from chunks.
 *
 * - `#include <name>` splices a registered chunk (recursively, cycle-checked).
 *   Includes in a dropped `#ifdef` branch are skipped, so a feature's chunk
 *   need only be registered where that feature is used.
 * - `#ifdef NAME` / `#ifndef NAME` / `#else` / `#endif` keep or drop lines by
 *   whether NAME is defined and truthy. Use these only for code that changes
 *   bindings or interfaces; prefer WGSL `override` constants otherwise.
 * - Defines are also emitted as `const NAME = value;` (booleans as bool,
 *   integers as i32 literals unless the value is a string).
 */
export class ShaderComposer {
  private readonly chunks = new Map<string, string>();

  constructor(initial: Readonly<Record<string, string>> = {}) {
    for (const [name, source] of Object.entries(initial)) this.chunks.set(name, source);
  }

  register(name: string, source: string): this {
    this.chunks.set(name, source);
    return this;
  }

  has(name: string): boolean {
    return this.chunks.has(name);
  }

  compose(source: string, defines: ShaderDefines = {}): string {
    const header = Object.entries(defines)
      .map(([name, value]) => `const ${name} = ${literal(value)};`)
      .join('\n');
    const body = this.expand(source, defines, []);
    return header ? `${header}\n${body}` : body;
  }

  /** Preprocess `text`, splicing in the chunks its kept lines include. */
  private expand(text: string, defines: ShaderDefines, stack: string[]): string {
    return preprocess(text, defines, (name) => {
      if (stack.includes(name)) throw new Error(`Circular shader include: ${[...stack, name].join(' -> ')}`);
      const chunk = this.chunks.get(name);
      if (chunk === undefined) throw new Error(`Unknown shader chunk: ${name}`);
      return this.expand(chunk, defines, [...stack, name]);
    });
  }
}

const INCLUDE = /^[ \t]*#include\s+[<"]([^>"]+)[>"]\s*$/;

function literal(value: ShaderDefineValue): string {
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

function isDefined(defines: ShaderDefines, name: string): boolean {
  const value = defines[name];
  return value !== undefined && value !== false && value !== 0;
}

function preprocess(text: string, defines: ShaderDefines, include: (name: string) => string): string {
  const out: string[] = [];
  // Each frame: [this branch active, parent active, else seen].
  const stack: Array<{ active: boolean; parent: boolean; sawElse: boolean }> = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const directive = line.match(/^\s*#(ifdef|ifndef|else|endif)\b\s*(\w+)?/);
    const active = stack.length ? stack[stack.length - 1].active : true;
    if (!directive) {
      if (!active) continue;
      const included = line.match(INCLUDE);
      out.push(included ? include(included[1]) : line);
      continue;
    }
    const [, kind, name] = directive;
    if (kind === 'ifdef' || kind === 'ifndef') {
      if (!name) throw new Error(`#${kind} without a name at line ${i + 1}`);
      const test = isDefined(defines, name) === (kind === 'ifdef');
      stack.push({ active: active && test, parent: active, sawElse: false });
    } else if (kind === 'else') {
      const top = stack[stack.length - 1];
      if (!top || top.sawElse) throw new Error(`Unexpected #else at line ${i + 1}`);
      top.sawElse = true;
      top.active = top.parent && !top.active;
    } else {
      if (!stack.pop()) throw new Error(`Unexpected #endif at line ${i + 1}`);
    }
  }
  if (stack.length) throw new Error('Unterminated #ifdef');
  return out.join('\n');
}
