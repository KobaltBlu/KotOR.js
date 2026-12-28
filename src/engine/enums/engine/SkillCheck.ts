/** Talk table ids of the skill checks that are told to the player. */
export enum SkillCheckName {
  FLAG_MINE = 0,
  DEMOLITIONS = 0x144,
  SECURITY = 0x149,
  TREAT_INJURY = 0x14a,
  DISABLE_MINE = 0x5f9,
  SET_MINE = 0x5fa,
  RECOVER_MINE = 0x5fb,
  EXAMINE_MINE = 0x5fc,
}

/** How a skill check went. */
export enum SkillCheckResult {
  FAILURE = 0,
  SUCCESS = 1,
  /** Failed by enough to set the mine off. */
  SET_OFF = 2,
  /** Even the best roll is not enough. */
  SKILL_TOO_LOW = 3,
  /** The party's own mine needs no check. */
  OWN_MINE = 4,
  /** Nobody could do it. */
  IMPOSSIBLE = 5,
}
