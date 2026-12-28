import * as fs from 'fs';

let writes = 0;

/** Reasons a new file can't be put in the old one's place, though the old one may still be written to. */
const CANNOT_REPLACE = new Set(['EPERM', 'EACCES', 'EBUSY', 'EXDEV']);

/** The code of a file error. One that reaches the page from Electron keeps its message but not its code. */
export function fileErrorCode(e: unknown): string | undefined {
  const err = e as { code?: string; message?: string } | null;
  return err?.code ?? /^(?:Error: )?(E[A-Z]+):/.exec(err?.message ?? '')?.[1];
}

/**
 * Write a file on disk (desktop app) so that a crash or a full disk halfway
 * leaves the old one whole: the bytes go to a file beside it, which then takes
 * its place. The folder must exist.
 *
 * A file that other names are linked to is written to in place, or those names
 * would keep the old contents.
 */
export async function writeFileSafely(filepath: string, data: Uint8Array): Promise<void> {
  // Follow a link to the file it stands for.
  const target = await fs.promises.realpath(filepath).then(String, () => filepath);
  const linked = await fs.promises.stat(target).then((stats) => stats.nlink > 1, (): boolean => false);
  if(linked){
    await fs.promises.writeFile(target, data);
    return;
  }

  const temp = `${target}.${Date.now().toString(36)}${(writes++).toString(36)}.tmp`;
  try{
    await fs.promises.writeFile(temp, data, { flush: true });
    await fs.promises.rename(temp, target);
  }catch(e: any){
    await fs.promises.unlink(temp).catch((): void => undefined);
    if(!CANNOT_REPLACE.has(fileErrorCode(e) ?? '')) throw e;
    await fs.promises.writeFile(target, data);
  }
}
