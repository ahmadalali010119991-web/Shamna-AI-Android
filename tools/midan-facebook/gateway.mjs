// Public gateway accepts signed scheduling calls only. No provider keys or news data.
const enc=new TextEncoder();
const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),x=>x.charCodeAt(0));
export default{async fetch(req,env){
 const u=new URL(req.url);
 if(req.method!=='POST'||u.pathname!=='/internal/tick'||u.search)return new Response(null,{status:404});
 const signature=req.headers.get('x-midan-signature')||'';
 if(!/^[A-Za-z0-9_-]{86}$/.test(signature))return new Response(null,{status:403});
 try{
  const reader=req.body?.getReader();if(!reader)return new Response(null,{status:400});
  const chunks=[];let n=0;try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>256){await reader.cancel();return new Response(null,{status:413})}chunks.push(value)}}finally{reader.releaseLock()}
  const body=await new Blob(chunks).text();const j=JSON.parse(body);
  if(!Number.isSafeInteger(j.ts)||!Number.isSafeInteger(j.slot)||j.slot!==Math.floor(j.ts/60000)||Math.abs(Date.now()-j.ts)>90000)return new Response(null,{status:403});
  const key=await crypto.subtle.importKey('jwk',JSON.parse(env.TICK_VERIFY_PUBLIC_JWK),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,decode(signature),enc.encode("midan-facebook-tick-v1\n"+body)))return new Response(null,{status:403});
  const r=await env.FACEBOOK_PUBLISHER.fetch('https://midan-facebook.internal/internal/tick',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({slot:j.slot})});
  await r.body?.cancel();return new Response(null,{status:r.status===200?204:503});
 }catch{return new Response(null,{status:503})}
}};
