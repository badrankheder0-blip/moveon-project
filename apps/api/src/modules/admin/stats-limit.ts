/**
 * The most orders Statistics computes from. It used to stop at 5,000 without
 * saying so, which a year of a busy business can pass, and every figure then
 * came out low. Now the cap is far above that, and the answer says when it
 * was reached (`truncated`) so the page can say its figures are partial.
 */
export const STATS_ORDER_LIMIT = 50_000;
