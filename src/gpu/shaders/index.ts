import common from './chunks/common.wgsl';
import unlit from './unlit.wgsl';
import { ShaderComposer } from './ShaderComposer';

export * from './ShaderComposer';

/** Chunks every renderer shader can #include. */
export const shaderChunks = { common } as const;

export const shaderSources = { unlit } as const;

/** A composer preloaded with the built-in chunks. */
export function createShaderComposer(): ShaderComposer {
  return new ShaderComposer(shaderChunks);
}
