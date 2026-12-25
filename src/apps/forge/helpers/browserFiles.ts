/**
 * Open and Save As for browsers that have no file pickers a page can keep
 * using (Firefox, Safari). Files open through a plain file input; saving
 * downloads them.
 *
 * @file browserFiles.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { askText, notifyError, notifyInfo } from "@apps/forge/messages/ForgeMessages";

export const NO_FOLDERS_MESSAGE =
  "This browser can't give Forge a folder. Keep the project in the browser (Virtual folder) and take it out with Project > Export Project as ZIP, or use Chrome, Edge or the desktop app.";

function download(file: Blob, name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/**
 * Stands in for the browser's own file handle. It can't be kept between
 * visits, and writing to it downloads a new copy.
 */
export class PickedFileHandle {
  readonly kind = "file" as const;
  /** For {@link isPickedFile}: a file opened this way is kept by its bytes. */
  readonly pickedFile = true;
  #file: Blob;

  constructor(readonly name: string, file: Blob = new Blob([])) {
    this.#file = file;
  }

  async getFile(): Promise<File> {
    return new File([this.#file], this.name);
  }

  async queryPermission(): Promise<PermissionState> {
    return "granted";
  }

  async requestPermission(): Promise<PermissionState> {
    return "granted";
  }

  async isSameEntry(other: unknown): Promise<boolean> {
    return other === this;
  }

  async createWritable() {
    const parts: BlobPart[] = [];
    return {
      write: async (part: BlobPart) => { parts.push(part); },
      abort: async () => { parts.length = 0; },
      close: async () => {
        this.#file = new Blob(parts, { type: "application/octet-stream" });
        download(this.#file, this.name);
        notifyInfo(`${this.name} is in your downloads. This browser can't save to a place you choose.`);
      },
    };
  }
}

export const isPickedFile = (handle: unknown): boolean => !!(handle as PickedFileHandle | undefined)?.pickedFile;

const cancelled = () => new DOMException("Cancelled", "AbortError");

type PickerTypes = Array<{ accept?: Record<string, string | string[]> }> | undefined;
const extensionsOf = (types: PickerTypes): string[] => [...new Set((types ?? []).flatMap((type) => Object.values(type.accept ?? {}).flat()))];

function openWithInput(options: { multiple?: boolean; types?: PickerTypes } = {}): Promise<PickedFileHandle[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = !!options.multiple;
    input.accept = extensionsOf(options.types).join(",");
    input.hidden = true;
    input.addEventListener("change", () => {
      input.remove();
      resolve(Array.from(input.files ?? []).map((file) => new PickedFileHandle(file.name, file)));
    }, { once: true });
    input.addEventListener("cancel", () => {
      input.remove();
      reject(cancelled());
    }, { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

async function saveAsDownload(options: { suggestedName?: string; types?: PickerTypes } = {}): Promise<PickedFileHandle> {
  const extensions = extensionsOf(options.types);
  const name = await askText({
    title: "Save As",
    message: extensions.length > 1 && extensions.length <= 8 ? `The ending decides the format: ${extensions.join(", ")}.` : undefined,
    label: "File name",
    value: options.suggestedName ?? "",
    confirmLabel: "Download",
    problem: (value) => (!value.trim() || /[\\/:*?"<>|]/.test(value) ? "A file can't have this name." : undefined),
  });
  if (!name) throw cancelled();
  return new PickedFileHandle(name.trim());
}

/** Fill in the pickers this browser lacks. Does nothing where they exist. */
export function installFilePickers(target: any = window): void {
  if (typeof target.showOpenFilePicker !== "function") target.showOpenFilePicker = openWithInput;
  if (typeof target.showSaveFilePicker !== "function") target.showSaveFilePicker = saveAsDownload;
}

/**
 * True when the game folder can only be read. What is written to it then
 * stays in this browser, where the game played here finds it.
 */
export function gameFolderIsReadOnly(): boolean {
  return typeof (ApplicationProfile.directoryHandle as any)?.existsInInstall === "function";
}

/** Whether folders can be chosen. Says so to the user when they can't. */
export function canPickFolders(): boolean {
  if (typeof window.showDirectoryPicker === "function") return true;
  notifyError(NO_FOLDERS_MESSAGE);
  return false;
}
