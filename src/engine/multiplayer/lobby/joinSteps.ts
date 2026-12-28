/** How far someone who joins has come. */
export enum JoinStep {
  Find,
  Connect,
  Check,
  Ask,
}

export interface Joining {
  step: JoinStep;
  /** Without an invite code there is no game to look up. */
  hasCode: boolean;
  /** Empty until the host has answered. */
  hostName: string;
  /** The link was lost, and this is the way back. */
  isReturning: boolean;
}

interface StepText {
  next: string;
  now: (host: string) => string;
  done: string;
  help: (host: string) => string;
}

const STEPS: Record<JoinStep, StepText> = {
  [JoinStep.Find]: { next: 'Find the game', now: () => 'Looking for the game...', done: 'Found the game', help: () => 'Asking the lobby service whose game has this invite code.' },
  [JoinStep.Connect]: { next: 'Connect', now: () => 'Connecting...', done: 'Connected', help: () => 'Looking for a direct route between your computers. This can take half a minute.' },
  [JoinStep.Check]: { next: 'Check game files', now: () => 'Checking game files...', done: 'Game files match', help: () => 'You both need the same mods, as far as they change more than looks and sounds.' },
  [JoinStep.Ask]: { next: 'Ask the host', now: (host) => `Waiting for ${host}...`, done: 'The host let you in', help: (host) => `${host} is being asked to let you in. They may be in the middle of something.` },
};

/** What the joining player reads, one line for each step, and more about the one they are at. */
export function joinSteps({ step, hasCode, hostName, isReturning }: Joining): { lines: string[]; help: string } {
  const host = hostName || 'the host';
  const steps = [JoinStep.Find, JoinStep.Connect, JoinStep.Check, JoinStep.Ask]
    // Their place is kept, so nobody is asked again.
    .filter((s) => (hasCode || s !== JoinStep.Find) && (!isReturning || s !== JoinStep.Ask || step === s));
  const help = STEPS[step].help(hostName || 'The host');
  return {
    lines: steps.map((s) => s < step ? STEPS[s].done : s === step ? STEPS[s].now(host) : STEPS[s].next),
    help: isReturning ? `The connection was lost. Trying to get back into the game.\n\n${help}` : help,
  };
}
