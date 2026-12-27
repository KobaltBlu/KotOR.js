/** The clips a room plays from the start, forever: animloop1, animloop2 and animloop3, and no other number. */
export function startsWithRoom(clipName: string | undefined): boolean {
  return /^animloop[123]$/i.test(clipName ?? '');
}
