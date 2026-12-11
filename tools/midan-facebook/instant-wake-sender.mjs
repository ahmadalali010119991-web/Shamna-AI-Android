// Internal event notification; a wake-up failure never affects Telegram delivery.
// The named RPC target reads only its own confirmed-item ledger.
export async function wakeFacebook(env,messageId){
 const mid=String(messageId);
 if(!/^[1-9]\d{0,14}$/.test(mid)||!env.FACEBOOK_WAKE)return false;
 try{
  const result=await env.FACEBOOK_WAKE.wake(mid);
  return result?.accepted===true;
 }catch{return false}
}
