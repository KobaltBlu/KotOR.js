/** What a message is. Numbers are part of the protocol: never reuse or renumber one. */
export enum MessageKind {
  Hello = 1,
  Welcome = 2,
  Refused = 3,
  Lobby = 4,
  SetReady = 5,
  Chat = 6,
  SnapshotStart = 7,
  SnapshotChunk = 8,
  SnapshotLoaded = 9,
  World = 10,
  Move = 11,
  MoveResult = 12,
  Command = 13,
  CommandRefused = 14,
  PauseRequest = 15,
  Pause = 16,
  WorldEvent = 17,
  Ping = 18,
  Pong = 19,
  Bye = 20,
  /** A save of the guest's own, made from the host's. */
  SaveStart = 21,
  SaveChunk = 22,
  /** A movie everyone watches, and who is done with it. */
  Movie = 23,
  MovieAnswer = 24,
  /** The host has no character for this guest yet. */
  HeroAsked = 25,
  Hero = 26,
  /** The guest opened or left the character creation screens. */
  MakingHero = 27,
  /** The host's multiplayer mods, which come before anything is loaded. */
  ModsStart = 28,
  ModsChunk = 29,
  /** The picture of the save the host is about to load, for the lobby. */
  PictureStart = 30,
  PictureChunk = 31,
  /** The files match, and the host is asked whether to let this player in. */
  Asking = 32,
}
