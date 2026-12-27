/** The larger the amount, the bigger the steps, so any sum is a few clicks away. */
const stepAt = (amount: number): number => amount < 10 ? 1 : 5 * 10 ** (String(amount).length - 2);

/** The next amount up. After everything it starts again at one. */
export function moreCredits(amount: number, most: number): number {
  if(amount >= most) return 1;
  const step = stepAt(amount);
  return Math.min(most, (Math.floor(amount / step) + 1) * step);
}

/** The next amount down. After one comes everything. */
export function fewerCredits(amount: number, most: number): number {
  if(amount <= 1) return most;
  const step = stepAt(amount - 1);
  return Math.max(1, (Math.ceil(amount / step) - 1) * step);
}
