/**
 * Text posted to the screen at a column and row for a while, as the game's
 * console and AurPostString do. The screen is a grid of 10 × 14 pixel cells,
 * rows counted down from the top. A string posted to a row replaces any
 * string already on that row that it overlaps.
 *
 * @file PostedStrings.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Width and height of a text cell in screen pixels. */
export const POST_CELL_WIDTH = 10;
export const POST_CELL_HEIGHT = 14;

export interface PostedString {
  text: string;
  column: number;
  row: number;
  /** Seconds left; strings with no life (0) stay until replaced. */
  remaining: number;
  life: number;
}

export class PostedStrings {
  readonly posts: PostedString[] = [];

  /** Show `text` at `column`, `row` for `life` seconds. */
  post(text: string, column: number, row: number, life: number){
    for(let i = this.posts.length - 1; i >= 0; i--){
      const old = this.posts[i];
      if(old.row !== row) continue;
      const overlaps = column <= old.column + old.text.length && old.column <= column + text.length;
      if(overlaps) this.posts.splice(i, 1);
    }
    this.posts.push({ text, column, row, remaining: life, life });
  }

  /** Age every string by `delta` seconds, dropping those whose time is up. */
  tick(delta: number){
    for(let i = this.posts.length - 1; i >= 0; i--){
      const post = this.posts[i];
      post.remaining -= delta;
      if(post.life > 0 && post.remaining < 0) this.posts.splice(i, 1);
    }
  }

  clear(){
    this.posts.length = 0;
  }
}

/** What the console and its commands have posted to the screen. */
export const consolePosts = new PostedStrings();
