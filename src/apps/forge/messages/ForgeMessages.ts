/**
 * Everything Forge tells or asks the user outside a tab: short notices, yes/no
 * questions and one-line prompts. ForgeMessagesHost draws them. Until it is on
 * screen (startup, or a failure before it) the browser's own dialogs are used,
 * so nothing is ever lost.
 *
 * @file ForgeMessages.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export type NoticeKind = "info" | "success" | "error";

export interface NoticeAction {
  label: string;
  run: () => unknown;
}

export interface Notice {
  id: number;
  kind: NoticeKind;
  text: string;
  action?: NoticeAction;
}

export interface QuestionChoice {
  id: string;
  label: string;
  variant?: "primary" | "secondary" | "danger";
}

export interface Question {
  id: number;
  title: string;
  message?: string;
  choices: QuestionChoice[];
  /** Set when the answer is typed. */
  input?: {
    label: string;
    value: string;
    maxLength?: number;
    /** What is wrong with a value, or undefined when it can be used. */
    problem?: (value: string) => string | undefined;
  };
  /** The choice made, with what was typed; undefined when dismissed. */
  answer: (choice?: string, value?: string) => void;
}

/** How long a notice stays, in milliseconds. Errors stay until closed. */
export const NOTICE_LIFETIME = 5000;
const MAX_NOTICES = 4;

let nextId = 1;
let hosts = 0;
let notices: Notice[] = [];
let questions: Question[] = [];
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function changed(): void {
  listeners.forEach((listener) => listener());
}

export const ForgeMessages = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },

  getNotices: (): Notice[] => notices,
  /** Questions are asked one at a time, in order. */
  getQuestion: (): Question | undefined => questions[0],

  /** Called by the component that draws the messages, while it is on screen. */
  attachHost(): () => void {
    hosts++;
    return () => { hosts--; };
  },

  dismiss(id: number): void {
    const timer = timers.get(id);
    if (timer) clearTimeout(timer);
    timers.delete(id);
    notices = notices.filter((notice) => notice.id !== id);
    changed();
  },
};

function notify(kind: NoticeKind, text: string, action?: NoticeAction): void {
  if (!hosts) {
    if (kind === "error") window.alert(text);
    else console.info(text);
    return;
  }
  // Saying the same thing twice shows it once.
  const same = notices.find((notice) => notice.kind === kind && notice.text === text);
  if (same) ForgeMessages.dismiss(same.id);
  const notice: Notice = { id: nextId++, kind, text, action };
  // Make room by dropping the oldest notice that would have gone by itself.
  if (notices.length >= MAX_NOTICES) {
    ForgeMessages.dismiss((notices.find((n) => n.kind !== "error") ?? notices[0]).id);
  }
  notices = [...notices, notice];
  if (kind !== "error") {
    timers.set(notice.id, setTimeout(() => ForgeMessages.dismiss(notice.id), NOTICE_LIFETIME));
  }
  changed();
}

export const notifyInfo = (text: string, action?: NoticeAction): void => notify("info", text, action);
export const notifySuccess = (text: string, action?: NoticeAction): void => notify("success", text, action);
export const notifyError = (text: string, action?: NoticeAction): void => notify("error", text, action);

function ask(question: Omit<Question, "id" | "answer">): Promise<{ choice?: string; value?: string }> {
  return new Promise((resolve) => {
    const entry: Question = {
      ...question,
      id: nextId++,
      answer: (choice, value) => {
        if (!questions.includes(entry)) return;
        questions = questions.filter((q) => q !== entry);
        changed();
        resolve({ choice, value });
      },
    };
    questions = [...questions, entry];
    changed();
  });
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  /** What the button does, as a verb ("Delete", "Replace"). */
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
}

/** True when the user picks the confirming button. */
export async function askConfirm(options: ConfirmOptions): Promise<boolean> {
  if (!hosts) {
    return window.confirm([options.title, options.message].filter(Boolean).join("\n\n"));
  }
  const { choice } = await ask({
    title: options.title,
    message: options.message,
    choices: [
      { id: "cancel", label: options.cancelLabel ?? "Cancel" },
      { id: "ok", label: options.confirmLabel, variant: options.danger ? "danger" : "primary" },
    ],
  });
  return choice === "ok";
}

export type UnsavedAnswer = "save" | "discard" | "cancel";

/** Whether to save before something that would lose unsaved work. */
export async function askSaveChanges(options: { title: string; message?: string; saveLabel?: string; discardLabel?: string }): Promise<UnsavedAnswer> {
  const { title, message, saveLabel = "Save", discardLabel = "Don't Save" } = options;
  if (!hosts) {
    return window.confirm(`${title}\n\nContinue without saving?`) ? "discard" : "cancel";
  }
  const { choice } = await ask({
    title,
    message,
    choices: [
      { id: "cancel", label: "Cancel" },
      { id: "discard", label: discardLabel, variant: "danger" },
      { id: "save", label: saveLabel, variant: "primary" },
    ],
  });
  return choice === "save" || choice === "discard" ? choice : "cancel";
}

export type OverwriteAnswer = "overwrite" | "elsewhere" | "cancel";

/** Whether to save over files that something else has changed since they were opened. */
export async function askOverwriteChanged(names: string[], options: { elsewhere?: boolean } = {}): Promise<OverwriteAnswer> {
  const [it, was] = names.length === 1 ? ["it", "was"] : ["them", "were"];
  const title = `Overwrite ${names.join(", ")}?`;
  const message = `${names.length === 1 ? "The file" : "These files"} ${was} changed outside this tab since you opened ${it}. `
    + `Overwriting loses those changes.`;
  if (!hosts) return window.confirm(`${title}\n\n${message}`) ? "overwrite" : "cancel";
  const { choice } = await ask({
    title,
    message,
    choices: [
      { id: "cancel", label: "Cancel" },
      ...(options.elsewhere ? [{ id: "elsewhere", label: "Save As..." }] : []),
      { id: "overwrite", label: "Overwrite", variant: "danger" as const },
    ],
  });
  return choice === "overwrite" || choice === "elsewhere" ? choice : "cancel";
}

export type DeleteLineAnswer = "all" | "one" | "cancel";

/** Whether to delete the lines under a deleted one that nothing leads to any more. */
export async function askDeleteLines(options: { title: string; message: string; stranded: number }): Promise<DeleteLineAnswer> {
  const { title, message, stranded } = options;
  if (!hosts) return window.confirm(`${title}\n\n${message}`) ? "one" : "cancel";
  const { choice } = await ask({
    title,
    message,
    choices: [
      { id: "cancel", label: "Cancel" },
      { id: "one", label: "Delete Only This Line" },
      { id: "all", label: `Delete All ${stranded + 1}`, variant: "danger" },
    ],
  });
  return choice === "all" || choice === "one" ? choice : "cancel";
}

export type RecoveryAnswer = "restore" | "discard" | "later";

/** What to do with unsaved work that was left when Forge last closed. */
export async function askRecovery(files: { name: string; savedAt: number }[]): Promise<RecoveryAnswer> {
  const shown = files.slice(0, 8).map(({ name, savedAt }) => `${name}, ${new Date(savedAt).toLocaleString()}`);
  if (files.length > shown.length) shown.push(`and ${files.length - shown.length} more`);
  const title = `Restore unsaved changes to ${files.length === 1 ? files[0].name : `${files.length} files`}?`;
  const message = `Forge closed before these were saved:\n\n${shown.join("\n")}\n\n`
    + "Restored files open with the changes still unsaved.";
  if (!hosts) return window.confirm(`${title}\n\n${message}`) ? "restore" : "later";
  const { choice } = await ask({
    title,
    message,
    choices: [
      { id: "later", label: "Ask Next Time" },
      { id: "discard", label: "Discard Changes", variant: "danger" },
      { id: "restore", label: "Restore", variant: "primary" },
    ],
  });
  return choice === "restore" || choice === "discard" ? choice : "later";
}

export interface PromptOptions {
  title: string;
  message?: string;
  label: string;
  value?: string;
  confirmLabel?: string;
  maxLength?: number;
  problem?: (value: string) => string | undefined;
}

/**
 * Offer to save a file that has no place of its own (new, or out of an
 * archive) in the open project, under a name the user can change.
 */
export async function askSaveInProject(options: {
  message: string;
  value: string;
  problem?: (value: string) => string | undefined;
}): Promise<{ name: string } | "elsewhere" | undefined> {
  // The browser's own dialogs can't offer three ways out: go on to Save As, as before.
  if (!hosts) return "elsewhere";
  const { choice, value } = await ask({
    title: "Save to the project?",
    message: options.message,
    input: { label: "File name", value: options.value, problem: options.problem },
    choices: [
      { id: "cancel", label: "Cancel" },
      { id: "elsewhere", label: "Save Elsewhere..." },
      { id: "ok", label: "Save to Project", variant: "primary" },
    ],
  });
  if (choice === "elsewhere") return "elsewhere";
  return choice === "ok" && value ? { name: value.trim() } : undefined;
}

/** What the user typed, or undefined when they cancelled. */
export async function askText(options: PromptOptions): Promise<string | undefined> {
  if (!hosts) {
    const typed = window.prompt(options.label, options.value ?? "");
    if (typed == null) return undefined;
    const problem = options.problem?.(typed);
    if (problem) {
      window.alert(problem);
      return undefined;
    }
    return typed;
  }
  const { choice, value } = await ask({
    title: options.title,
    message: options.message,
    input: {
      label: options.label,
      value: options.value ?? "",
      maxLength: options.maxLength,
      problem: options.problem,
    },
    choices: [
      { id: "cancel", label: "Cancel" },
      { id: "ok", label: options.confirmLabel ?? "OK", variant: "primary" },
    ],
  });
  return choice === "ok" ? value : undefined;
}
