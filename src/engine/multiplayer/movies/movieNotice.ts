import { listNames } from "@engine/multiplayer/shared/ConversationSeat";
import type { MessageKind } from "@engine/multiplayer/wire/MessageKind";
import type { MessageBody } from "@engine/multiplayer/wire/messages";

export type MovieBody = MessageBody<MessageKind.Movie>;

/** What a player is told over the movie about the others. */
export function movieNotice(movie: MovieBody, self: number, nameOf: (player: number) => string): string {
  if(!movie.playing) return '';
  const { audience, done, skips } = movie;
  const missing = audience.filter((player) => player !== self && !done.includes(player) && !skips.includes(player));
  if(done.includes(self)) return missing.length ? `Waiting for ${listNames(missing.map(nameOf))}.` : '';
  if(skips.includes(self)) return missing.length ? `Waiting for ${listNames(missing.map(nameOf))} to skip the movie.` : '';
  if(!skips.length) return '';
  return `${listNames(skips.map(nameOf))} ${skips.length > 1 ? 'want' : 'wants'} to skip the movie.`;
}
