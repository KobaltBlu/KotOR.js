/** Where the host is, as far as guests who wait for them need to know. */
export enum HostStage {
  /** In the lobby or a menu. */
  Idle,
  MakingHero,
  /** Their character is done, and they wait for the others. */
  Waiting,
  Loading,
  Playing,
}
