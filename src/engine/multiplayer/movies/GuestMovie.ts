import { movieNotice } from "@engine/multiplayer/movies/movieNotice";
import type { MovieBody } from "@engine/multiplayer/movies/movieNotice";
import type { MovieHooks } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";

interface Seat {
  self(): number;
  nameOf(player: number): string;
  /** Tells the host that this player has seen the movie, or wants to skip it. */
  answer(serial: number, skip: boolean): void;
}

/** On a guest: plays what the host plays, and goes on when the host says it is over. */
export class GuestMovie implements MovieHooks {
  #movie?: MovieBody;
  #goOn?: () => void;

  constructor(private seat: Seat){}

  started(): void {}

  ended(): Promise<void> | undefined {
    if(!this.#movie) return undefined;
    const goOn = new Promise<void>((resolve) => { this.#goOn = resolve; });
    this.seat.answer(this.#movie.serial, false);
    return goOn;
  }

  skip(): boolean {
    if(!this.#movie) return false;
    this.seat.answer(this.#movie.serial, true);
    return true;
  }

  notice(): string {
    return this.#movie ? movieNotice(this.#movie, this.seat.self(), this.seat.nameOf) : '';
  }

  receive(movie: MovieBody): void {
    const isNew = movie.serial !== this.#movie?.serial;
    if(!movie.playing){
      if(!isNew) this.close();
      return;
    }
    if(!isNew){
      this.#movie = movie;
      return;
    }
    this.close();
    // Someone who came in after it began has nothing to see.
    if(!movie.audience.includes(this.seat.self())) return;
    this.#movie = movie;
    GameState.VideoManager.playMovie(movie.name, movie.skippable).catch((e: unknown) => {
      console.error('Could not play the movie', movie.name, e);
      if(this.#movie?.serial === movie.serial) this.seat.answer(movie.serial, false);
    });
  }

  /** The movie is over, or there is no host any more. */
  close(): void {
    if(!this.#movie) return;
    this.#movie = undefined;
    const goOn = this.#goOn;
    this.#goOn = undefined;
    if(goOn) goOn();
    else if(GameState.VideoManager.isMoviePlaying()) GameState.VideoManager.endMovie();
  }
}
