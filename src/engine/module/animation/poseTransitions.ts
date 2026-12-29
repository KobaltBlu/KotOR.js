import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';

/** animations.2da rows of the one-shot clips around a pose that is held. */
interface PoseTransition {
  enter?: number[];
  leave?: number[];
  /** The way out is the way in, played backwards. */
  leaveReversed?: boolean;
}

const KNEEL: PoseTransition = { enter: [23], leave: [23], leaveReversed: true };
const KNEEL_TO_TALK: PoseTransition = { enter: [383], leave: [383], leaveReversed: true };
const SIT_DOWN: PoseTransition = { enter: [20] };

const TRANSITIONS: Partial<Record<ModuleCreatureAnimState, PoseTransition>> = {
  [ModuleCreatureAnimState.MEDITATE]: KNEEL,
  [ModuleCreatureAnimState.WORSHIP]: KNEEL,
  [ModuleCreatureAnimState.PRONE]: { enter: [85], leave: [86] },
  [ModuleCreatureAnimState.KID_TALK_ANGRY]: KNEEL_TO_TALK,
  [ModuleCreatureAnimState.KID_TALK_SAD]: KNEEL_TO_TALK,
  [ModuleCreatureAnimState.MEDITATE_SIT]: { enter: [456] },
  [ModuleCreatureAnimState.SIT_CHAIR]: SIT_DOWN,
  [ModuleCreatureAnimState.SIT_CHAIR_DRUNK]: SIT_DOWN,
  [ModuleCreatureAnimState.SIT_CHAIR_PAZAAK]: SIT_DOWN,
  [ModuleCreatureAnimState.SIT_CHAIR_COMP1]: SIT_DOWN,
  [ModuleCreatureAnimState.SIT_CHAIR_COMP2]: SIT_DOWN,
  [ModuleCreatureAnimState.COLLAPSE_LP]: { enter: [559] },
  // Each fall has its own way back up.
  [ModuleCreatureAnimState.KNOCKED_DOWN]: { leave: [381] },
  [ModuleCreatureAnimState.KNOCKED_DOWN2]: { leave: [382] },
  // Dropped by the whirlwind, then back up.
  [ModuleCreatureAnimState.WHIRLWIND]: { leave: [85, 86] },
};

/** Creatures without the human moves have one fall and one way back up. */
const SIMPLE_TRANSITIONS: typeof TRANSITIONS = {
  [ModuleCreatureAnimState.KNOCKED_DOWN]: { leave: [273] },
  [ModuleCreatureAnimState.KNOCKED_DOWN2]: { leave: [273] },
  [ModuleCreatureAnimState.WHIRLWIND]: { leave: [272, 273] },
};

/** The clips played before `to` is held, when it follows `from`. */
export function poseTransitionRows(
  from: ModuleCreatureAnimState | undefined | null,
  to: ModuleCreatureAnimState,
  simple: boolean,
): { rows: number[]; reversed: boolean } | undefined {
  if(from === to) return undefined;
  const table = simple ? SIMPLE_TRANSITIONS : TRANSITIONS;
  const enter = table[to]?.enter;
  if(enter) return { rows: enter, reversed: false };
  const left = from ? table[from] : undefined;
  return left?.leave ? { rows: left.leave, reversed: !!left.leaveReversed } : undefined;
}
