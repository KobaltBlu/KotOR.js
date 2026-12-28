import { movieNotice } from "@engine/multiplayer/movies/movieNotice";
import type { MovieBody } from "@engine/multiplayer/movies/movieNotice";
import type { MovieHooks } from "@engine/multiplayer/multiplayerRole";
import type { Module } from "@engine/module/Module";
import { GameState } from "@engine/runtime/GameState";

/** How long the host waits for the others after their own movie has ended. */
const PATIENCE_MS = 20_000;

interface Cinema {
  /** The host's id, for their own place among the players. */
  self: number;
  /** Everyone who can watch right now. */
  players(): number[];
  /** Some have yet to load the area the host is in. */
  isGathering(): boolean;
  nameOf(player: number): string;
  tell(movie: MovieBody): void;
  /** Everyone has seen or skipped it. */
  over(): void;
}

/**
 * On the host: everyone sees the same movie, each from their own game files. It
 * is over once every player has seen it or wants to skip it.
 */
export class HostMovie implements MovieHooks {
  #movie?: MovieBody;
  #serial = 0;
  #goOn?: () => void;
  #timer?: ReturnType<typeof setTimeout>;

  /** What a script asked for while the others were still loading. */
  #held?: { name: string; module: Module | undefined };

  constructor(private cinema: Cinema){}

  holds(name: string): boolean {
    // One at a time, as when they play at once: the first one asked for.
    const { module } = GameState;
    if(this.#held?.module === module) return true;
    if(!this.cinema.isGathering()) return false;
    this.#held = { name, module };
    return true;
  }

  /** Everyone is there. Returns whether a movie begins now. */
  release(): boolean {
    const held = this.#held;
    this.#held = undefined;
    // It belongs to the area that asked for it.
    if(!held || held.module !== GameState.module) return false;
    const { name } = held;
    GameState.VideoManager.playMovie(name, true).catch((e: unknown) => console.error('Could not play the movie', name, e));
    return true;
  }

  started(name: string, skippable: boolean): void {
    this.#take();
    // The ones from the main menu are the host's own business.
    if(!GameState.module && !GameState.loadingModule) return;
    const audience = this.cinema.players();
    if(audience.length < 2) return;
    this.#movie = { serial: ++this.#serial, name, skippable, playing: true, audience, done: [], skips: [] };
    this.cinema.tell(this.#movie);
  }

  ended(): Promise<void> | undefined {
    if(!this.#movie) return undefined;
    const goOn = new Promise<void>((resolve) => { this.#goOn = resolve; });
    this.#timer = setTimeout(() => this.#end(), PATIENCE_MS);
    this.finished(this.cinema.self, this.#movie.serial);
    return goOn;
  }

  skip(): boolean {
    if(!this.#movie) return false;
    this.wantsToSkip(this.cinema.self, this.#movie.serial);
    return true;
  }

  notice(): string {
    return this.#movie ? movieNotice(this.#movie, this.cinema.self, this.cinema.nameOf) : '';
  }

  finished(player: number, serial: number): void {
    this.#add('done', player, serial);
  }

  wantsToSkip(player: number, serial: number): void {
    if(this.#movie?.skippable) this.#add('skips', player, serial);
  }

  #add(list: 'done' | 'skips', player: number, serial: number): void {
    const movie = this.#movie;
    if(movie?.serial !== serial || !movie.audience.includes(player) || movie[list].includes(player)) return;
    movie[list] = [...movie[list], player];
    this.playersChanged();
    if(this.#movie === movie) this.cinema.tell(movie);
  }

  /** Someone who left is not waited for. */
  playersChanged(): void {
    const movie = this.#movie;
    if(!movie) return;
    const here = this.cinema.players();
    movie.audience = movie.audience.filter((player) => here.includes(player));
    if(movie.audience.every((player) => movie.done.includes(player) || movie.skips.includes(player))) this.#end();
  }

  /** Forgets the movie; returns what waited for it to be over, if anything did. */
  #take(): (() => void) | undefined {
    const goOn = this.#goOn;
    this.#goOn = undefined;
    this.#movie = undefined;
    clearTimeout(this.#timer);
    return goOn;
  }

  #end(): void {
    const movie = this.#movie;
    if(!movie) return;
    const goOn = this.#take();
    this.cinema.tell({ ...movie, playing: false });
    this.cinema.over();
    if(goOn) goOn();
    else GameState.VideoManager.endMovie();
  }

  /** The game is no longer shared: the host watches on alone. */
  close(): void {
    this.#take()?.();
    this.release();
  }
}
