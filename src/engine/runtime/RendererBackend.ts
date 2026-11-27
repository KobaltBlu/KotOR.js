/**
 * Which renderer drives the game. 'three' is the WebGL2 path; 'webgpu' is the
 * @gpu renderer, which coexists with three until it reaches parity.
 */
export type RendererBackendName = 'three' | 'webgpu';

/**
 * Read the backend from a query string (`?renderer=webgpu`), falling back to
 * 'three'. Unknown values fall back too.
 */
export function resolveRendererBackend(search: string | undefined): RendererBackendName {
  if (!search) return 'three';
  const value = new URLSearchParams(search).get('renderer')?.trim().toLowerCase();
  return value === 'webgpu' ? 'webgpu' : 'three';
}
