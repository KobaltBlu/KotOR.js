/**
 * Errors that stop a running script, as the retail interpreter reports them. The script ends
 * where it is: anything it already queued (DelayCommand, AssignCommand) still runs, and it
 * leaves no return value.
 */
export type NWScriptVMErrorCode =
  | 'ZERO_DIVISION_ERROR'
  | 'INVALID_INSTRUCTION_TYPE'
  | 'UNKNOWN_INSTRUCTION'
  | 'TOO_MANY_INSTRUCTIONS'
  /** INT_MIN / -1, which faults the processor in the retail game. */
  | 'INTEGER_DIVIDE_FAULT';

export class NWScriptVMError extends Error {
  constructor(readonly code: NWScriptVMErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'NWScriptVMError';
  }
}
