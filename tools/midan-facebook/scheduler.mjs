// Separate account, no Facebook/API credentials. One signed request per minute.
const target="https://midan-facebook-tick-gateway.midan-khabar.workers.dev/internal/tick";
const enc=new TextEncoder();
const base64url=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export default {
 async scheduled(controller,env,ctx){
  ctx.waitUntil((async()=>{
   const ts=controller.scheduledTime;
   if(!Number.isSafeInteger(ts)||Math.abs(Date.now()-ts)>90000)return;
   const body=JSON.stringify({slot:Math.floor(ts/60000),ts});
   const key=await crypto.subtle.importKey('jwk',JSON.parse(env.TICK_SIGNING_PRIVATE_JWK),{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
   const sig=base64url(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,enc.encode("midan-facebook-tick-v1\n"+body)));
   const r=await fetch(target,{method:'POST',headers:{'content-type':'application/json','x-midan-signature':sig},body,redirect:'error',signal:AbortSignal.timeout(55000)});
   await r.body?.cancel();
   console.log(JSON.stringify({job:'midan-facebook-signed-tick',status:r.status}));
  })().catch(()=>console.log('midan-facebook-tick-deferred')));
 },
 async fetch(){return new Response(null,{status:404})}
};
