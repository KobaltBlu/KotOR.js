/**
 * The time a TSL save was made, as the game keeps it: the player's clock on
 * the wall, with no time zone, in tenths of a microsecond since 1601. KotOR's
 * saves have no time.
 *
 * In a Date, that clock is read with the getUTC methods, so a save shows the
 * same time wherever it is opened.
 *
 * @file saveTime.ts
 */

const EPOCH_1601_MS = Date.UTC(1601, 0, 1);
const TICKS_PER_MS = 10000n;

/** What the player's clock says at `at`. */
export function saveTimeAt(at: Date = new Date()): Date {
  return new Date(Date.UTC(
    at.getFullYear(), at.getMonth(), at.getDate(),
    at.getHours(), at.getMinutes(), at.getSeconds(), at.getMilliseconds(),
  ));
}

export function saveTimeToTicks(time: Date): bigint {
  return BigInt(time.getTime() - EPOCH_1601_MS) * TICKS_PER_MS;
}

/** undefined for zero: no time was recorded. */
export function saveTimeFromTicks(ticks: bigint): Date | undefined {
  return ticks ? new Date(Number(ticks / TICKS_PER_MS) + EPOCH_1601_MS) : undefined;
}
