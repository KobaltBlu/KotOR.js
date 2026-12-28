/** A message that is malformed, truncated or larger than allowed. The sender is not to be trusted further. */
export class ProtocolError extends Error {
  constructor(message: string){
    super(message);
    this.name = 'ProtocolError';
  }
}

/** The other player's program speaks another version of multiplayer. */
export class VersionError extends ProtocolError {
  readonly isNewer: boolean;

  constructor(theirs: number, ours: number){
    super(`Protocol version ${theirs}, expected ${ours}`);
    this.isNewer = theirs > ours;
  }
}
