/**
 * Read a file the user picks, or write one where they say, apart from the file being edited.
 *
 * @file pickedFile.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface PickedFileType { description: string; mime: string; extension: `.${string}` }

/** Backing out of the file window is no failure. */
export const isPickCancelled = (error: unknown): boolean => (error as { name?: string })?.name === "AbortError";

export async function writePickedFile(suggestedName: string, content: string | Uint8Array, type: PickedFileType): Promise<void> {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content as Uint8Array<ArrayBuffer>;
  if (typeof window !== "undefined" && typeof window.showSaveFilePicker === "function") {
    const handle = await window.showSaveFilePicker({
      suggestedName,
      types: [{ description: type.description, accept: { [type.mime]: [type.extension] } }],
    });
    const writable = await handle.createWritable();
    await writable.write(bytes);
    await writable.close();
    return;
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: type.mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = suggestedName;
  link.click();
  URL.revokeObjectURL(url);
}

/** The bytes of the picked file, or undefined when none was. */
export async function readPickedFile(type: PickedFileType): Promise<Uint8Array | undefined> {
  return (await pickFile([type]))?.bytes;
}

/** A file of one of these types, or undefined when none was picked. */
export async function pickFile(types: PickedFileType[]): Promise<{ name: string; bytes: Uint8Array } | undefined> {
  const read = async (file: File) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
  if (typeof window !== "undefined" && typeof window.showOpenFilePicker === "function") {
    const [handle] = await window.showOpenFilePicker({
      multiple: false,
      types: [{ description: types.map(({ description }) => description).join(" or "), accept: Object.fromEntries(types.map(({ mime, extension }) => [mime, [extension]])) }],
    });
    return read(await handle.getFile());
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = types.map(({ extension }) => extension).join(",");
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(undefined);
        return;
      }
      read(file).then(resolve, reject);
    };
    input.click();
  });
}
