// Fixed provider quotas are separate from the page's operator-controlled cap.
export const WOOP_DAY = 15;
export const BUFFER_DAY = 35;
// Official Zernio rate limits: https://docs.zernio.com/guides/rate-limits (checked 2026-12-12).
export const ZERNIO_PAGE_DAY = 250;
export const ZERNIO_PAGE_HOUR = 25;
// Default Business allowance until a written Publer exemption is verified.
export const PUBLER_DAY = 36;
const BUFFER_DAY_RESERVE = 5;
const BUFFER_MONTH_RESERVE = 20;
export function providerBudget(usage, bufferMonthLimit, available = {woop:true,buffer:true}) {
  // PostZen is an independent, explicitly enabled route for first submissions only.
  // Never use it to bypass the shared cooldown or an active primary page cap.
  const postzen=available.postzen===true&&usage.page_cooling===false&&!usage.postzen_cooling&&
    Number.isInteger(usage.postzen_month)&&usage.postzen_month>=0&&usage.postzen_month<20&&
    Number.isInteger(usage.page_hour)&&usage.page_hour>=0&&usage.page_hour<25;
  const optionalPostZen=enabled=>available.postzen===true?{postzen:enabled}:{};
  // Zernio is the permanent default. Fail closed for page limits, authorization and ambiguous health.
  if(available.publerConfigured===true){
    const valid=n=>Number.isInteger(n)&&n>=0;
    const open=usage.page_cooling===false&&valid(usage.z_day)&&valid(usage.z_hour)&&valid(usage.publer_day);
    const full=open&&(usage.z_day>=ZERNIO_PAGE_DAY||usage.z_hour>=ZERNIO_PAGE_HOUR);
    const zernio=open&&!full&&available.zernio===true&&available.zernioOutage!==true;
    const reserve=open&&available.publerState==='ready'&&usage.publer_day<PUBLER_DAY;
    const publer=reserve&&!zernio&&(available.zernioOutage===true||(full&&available.zernio===true));
    return {zernio,publer,album:reserve&&(zernio||publer),woop:false,buffer:false,bufferRoutine:false,postzen:false};
  }
  // Opt-in replacement, not an extra quota pool. Count all page attempts, not just Zernio.
  if (available.zernioPrimary === true) {
    const zernio = available.zernio === true && !usage.page_cooling &&
      Number.isInteger(usage.daily) && usage.daily >= 0 && usage.daily < ZERNIO_PAGE_DAY &&
      Number.isInteger(usage.page_hour) && usage.page_hour >= 0 && usage.page_hour < ZERNIO_PAGE_HOUR;
    return {woop:false,buffer:false,bufferRoutine:false,zernio,...optionalPostZen(false)};
  }
  const woop = available.woop === true && !usage.woop_cooling && usage.woop_day < WOOP_DAY;
  const buffer = available.buffer === true && !usage.buffer_cooling && usage.buffer_daily < BUFFER_DAY &&
    usage.buffer < bufferMonthLimit;
  return {...optionalPostZen(postzen),woop, buffer, bufferRoutine: buffer &&
    usage.buffer_daily < BUFFER_DAY - BUFFER_DAY_RESERVE &&
    usage.buffer < Math.max(0, bufferMonthLimit - BUFFER_MONTH_RESERVE)};
}
export function quotaProvider(preferred, budget, priority, firstSubmission=false) {
  if (budget.publer === true) return 'publer';
  if (budget.zernio === true) return 'zernio';
  if(firstSubmission===true&&budget.postzen===true)return 'postzen';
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

// One-way cutover: never rotate back to another provider when Zernio hits a quota.
export function primaryTransition({mode,activated,credentialReady,usage,legacyInflight,zernioConfigured}){
 if(mode==='zernio')return {primary:true,activate:false};
 if(mode!=='zernio_auto')return {primary:false,activate:false};
 if(activated)return {primary:true,activate:false};
 const ready=zernioConfigured===true&&credentialReady===true&&legacyInflight===0&&
  usage.page_cooling===false&&Number.isInteger(usage.daily)&&usage.daily>=0&&usage.daily<ZERNIO_PAGE_DAY&&
  Number.isInteger(usage.page_hour)&&usage.page_hour>=0&&usage.page_hour<ZERNIO_PAGE_HOUR;
 return {primary:ready,activate:ready};
}
