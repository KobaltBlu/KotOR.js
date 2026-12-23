type Fields = Record<string, unknown>;

/**
 * What an object carries from one frame to the next (its history textures, the
 * last camera), kept once more for a second camera drawn in the same frame, so
 * that neither sees the other's frames. `fresh` gives the values of a camera
 * nothing has been drawn from yet, by field name; `borrowed` names those that
 * are someone else's to free.
 *
 * The object always works on its own fields; {@link swap} trades them with the
 * ones put aside.
 */
export class ViewHistory {
  private aside: Fields;

  constructor(private readonly owner: object, private readonly fresh: () => Fields, private readonly borrowed: readonly string[] = []) {
    this.aside = fresh();
  }

  /** Work on the other camera's frames from now on. */
  swap(): void {
    const owner = this.owner as Fields;
    for (const name of Object.keys(this.aside)) {
      const value = owner[name];
      owner[name] = this.aside[name];
      this.aside[name] = value;
    }
  }

  /** Free what is put aside and forget it. */
  release(): void {
    for (const [name, value] of Object.entries(this.aside)) {
      if (this.borrowed.includes(name)) continue;
      for (const one of Array.isArray(value) ? value : [value]) free(one);
    }
    this.aside = this.fresh();
  }
}

/** Something that keeps a history for each of two cameras. */
export interface TwoViews { readonly views: ViewHistory }

function free(value: unknown): void {
  const held = value as { dispose?: () => void; destroy?: () => void } | null | undefined;
  if (typeof held?.dispose === 'function') held.dispose();
  else if (typeof held?.destroy === 'function') held.destroy();
}
