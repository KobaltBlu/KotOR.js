import { Shader, type ShaderVertexInput } from '../core/Shader';
import type { GPULogger } from '../core/logger';
import { createShaderComposer, shaderSources, type ShaderComposer, type ShaderDefines } from '../shaders';

export interface ShaderProgram {
  shader: Shader;
  vertexInputs: ShaderVertexInput[];
  key: string;
}

/**
 * Named material shaders, composed and compiled once per define set.
 * Compiler errors are logged once per program.
 */
export class ShaderLibrary {
  readonly composer: ShaderComposer = createShaderComposer();
  private readonly sources = new Map<string, string>();
  private readonly programs = new Map<string, ShaderProgram>();

  constructor(readonly device: GPUDevice, readonly logger: GPULogger) {
    this.register('basic', shaderSources.basic);
  }

  register(name: string, source: string): this {
    this.sources.set(name, source);
    for (const key of [...this.programs.keys()]) if (key.startsWith(`${name}|`)) this.programs.delete(key);
    return this;
  }

  has(name: string): boolean {
    return this.sources.has(name);
  }

  get(name: string, defines: ShaderDefines): ShaderProgram {
    const defineKey = Object.keys(defines).sort().map((k) => `${k}=${defines[k]}`).join(',');
    const key = `${name}|${defineKey}`;
    let program = this.programs.get(key);
    if (program) return program;
    const source = this.sources.get(name);
    if (source === undefined) throw new Error(`Unknown shader: ${name}`);
    const shader = new Shader(this.device, this.composer.compose(source, defines), key);
    void shader.check(this.logger);
    program = { shader, vertexInputs: shader.vertexInputs('vs_main'), key };
    this.programs.set(key, program);
    return program;
  }
}
