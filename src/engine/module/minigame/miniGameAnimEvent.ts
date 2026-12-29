const CUSTOM_PREFIX = 'custom_';
const LOOP_PREFIX = 'loop';

export type MiniGameAnimEvent = { custom?: string, loop?: boolean };

/**
 * What an animation event means to a minigame object: "custom_" and a name is
 * passed on to scripts, and anything that starts with "loop" ends a lap. TSL
 * minds upper and lower case, K1 does not.
 */
export function readMiniGameAnimEvent(event: string | undefined, game: 'k1' | 'k2'): MiniGameAnimEvent {
  const raw = String(event ?? '');
  const name = game === 'k2' ? raw : raw.toLowerCase();
  if(name.startsWith(CUSTOM_PREFIX)) return { custom: raw.substring(CUSTOM_PREFIX.length) };
  return { loop: name.startsWith(LOOP_PREFIX) };
}
