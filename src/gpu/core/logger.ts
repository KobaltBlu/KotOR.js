/** Minimal logger the GPU layer reports through (the engine can inject its own). */
export interface GPULogger {
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

export const consoleGPULogger: GPULogger = {
  info: (message, ...args) => console.info(`[gpu] ${message}`, ...args),
  warn: (message, ...args) => console.warn(`[gpu] ${message}`, ...args),
  error: (message, ...args) => console.error(`[gpu] ${message}`, ...args),
};
