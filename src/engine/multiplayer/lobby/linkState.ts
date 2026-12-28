import type { Connection } from "@engine/multiplayer/session/Connection";

/** How the link to another player is doing. */
export type LinkState = 'good' | 'slow' | 'silent' | 'loading' | 'lost';

/** Beyond this others visibly lag behind. */
const SLOW_MS = 250;

/** `isLoading`: they can't answer while an area loads, which is no cause for worry. */
export function linkState(connection: Pick<Connection, 'isSilent' | 'latencyMs'> | undefined, isLoading: boolean): LinkState {
  if(!connection) return 'lost';
  if(isLoading) return 'loading';
  if(connection.isSilent) return 'silent';
  return connection.latencyMs > SLOW_MS ? 'slow' : 'good';
}

export const LINK_WORDS: Record<LinkState, string> = {
  good: 'Connected', slow: 'Slow Connection', silent: 'Not Responding', loading: 'Loading', lost: 'Lost Connection',
};
