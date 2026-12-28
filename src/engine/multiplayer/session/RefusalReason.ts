/** Why a host turned a player away. Sent as a number: never renumber one. */
export enum RefusalReason {
  WrongGame = 1,
  // 2 was a different version of the program.
  WrongContent = 3,
  Full = 4,
  Declined = 5,
  Removed = 6,
}
