/**
 * Switches for narrowing down GPU trouble on someone else's machine (a hang
 * on an integrated chip, say): add `gpu=` to the page URL with any of these,
 * comma separated, and reload.
 *
 *   noparticles   no particle simulation pass
 *   nocollision   particles don't trace the walkmesh
 *   nograss       no grass
 *   nocull        dynamic draws are culled on the CPU instead of in a compute pass
 *   notimestamps  no GPU timestamp queries
 *
 * e.g. `index.html?key=kotor&gpu=noparticles,nograss`
 */
export type GpuDebugFlag = 'noparticles' | 'nocollision' | 'nograss' | 'nocull' | 'notimestamps';

export const GPU_DEBUG_FLAGS: readonly GpuDebugFlag[] = ['noparticles', 'nocollision', 'nograss', 'nocull', 'notimestamps'];

/** The flags named in a query string's `gpu` parameter. */
export function parseGpuDebugFlags(search: string): ReadonlySet<GpuDebugFlag> {
  const flags = new Set<GpuDebugFlag>();
  let value: string | null = null;
  try {
    value = new URLSearchParams(search).get('gpu');
  } catch {
    return flags;
  }
  for (const token of (value ?? '').split(',')) {
    const name = token.trim().toLowerCase() as GpuDebugFlag;
    if (GPU_DEBUG_FLAGS.includes(name)) flags.add(name);
  }
  return flags;
}

let current: ReadonlySet<GpuDebugFlag> | null = null;

/** The page's flags, read from its URL once. */
export function gpuDebugFlags(): ReadonlySet<GpuDebugFlag> {
  if (!current) current = parseGpuDebugFlags(typeof location === 'undefined' ? '' : location.search);
  return current;
}

export function gpuDebugFlag(flag: GpuDebugFlag): boolean {
  return gpuDebugFlags().has(flag);
}
