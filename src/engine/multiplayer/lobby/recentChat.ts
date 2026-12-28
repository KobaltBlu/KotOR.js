const SHOWN_LINES = 3;

let lines: string[] = [];

/** The last things players said, for screens with little room. */
export const recentChat = (): string[] => lines;

export function addRecentChat(line: string): void {
  lines = [...lines, line].slice(-SHOWN_LINES);
}

export function clearRecentChat(): void {
  lines = [];
}
