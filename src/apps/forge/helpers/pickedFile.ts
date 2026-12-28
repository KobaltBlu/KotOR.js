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

export async function writePickedFile(suggestedName: string, content: string, type: PickedFileType): Promise<void> {
  const bytes = new TextEncoder().encode(content);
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
  if (typeof window !== "undefined" && typeof window.showOpenFilePicker === "function") {
    const [handle] = await window.showOpenFilePicker({
      multiple: false,
      types: [{ description: type.description, accept: { [type.mime]: [type.extension] } }],
    });
    return new Uint8Array(await (await handle.getFile()).arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = type.extension;
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(undefined);
        return;
      }
      file.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
    };
    input.click();
  });
}
