/** The save being written, if any. */
let writing: Promise<void> | undefined;

/** Whether a save is being written. The game stands still until it is done. */
export function isSaving(): boolean {
  return !!writing;
}

/** Waits for the save being written, if any. */
export async function whenSaved(): Promise<void> {
  while(writing) await writing;
}

/** Writes a save on its own, after any other one. */
export async function saveAlone(write: () => Promise<void>): Promise<void> {
  await whenSaved();
  let done = () => {};
  writing = new Promise<void>((resolve) => { done = resolve; });
  try{
    await write();
  }finally{
    writing = undefined;
    done();
  }
}
