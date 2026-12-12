// Fixed provider quotas are separate from the page's operator-controlled cap.
export const WOOP_DAY = 15;
export const BUFFER_DAY = 35;
const BUFFER_DAY_RESERVE = 5;
const BUFFER_MONTH_RESERVE = 20;
export function providerBudget(usage, bufferMonthLimit, available = {woop:true,buffer:true}) {
  const woop = available.woop === true && !usage.woop_cooling && usage.woop_day < WOOP_DAY;
  const buffer = available.buffer === true && !usage.buffer_cooling && usage.buffer_daily < BUFFER_DAY &&
    usage.buffer < bufferMonthLimit;
  return {woop, buffer, bufferRoutine: buffer &&
    usage.buffer_daily < BUFFER_DAY - BUFFER_DAY_RESERVE &&
    usage.buffer < Math.max(0, bufferMonthLimit - BUFFER_MONTH_RESERVE)};
}
export function quotaProvider(preferred, budget, priority) {
  if (preferred === 'buffer' && budget.buffer) return 'buffer';
  if (budget.woop) return 'woop';
  if (priority ? budget.buffer : budget.bufferRoutine) return 'buffer';
  return null;
}
// A submission timeout, generic failure or published receipt never authorizes a replay.
export function woopDailyQuotaDenied(child) {
  return child?.deliveryStatus === 'FAILED' && !child.externalPostId &&
    !child.externalPostUrl &&
    /^Your organization can publish \d+ Facebook posts per 24 hours\. Retry the post later\.$/i.test(String(child.errorMessage||'').trim());
}
