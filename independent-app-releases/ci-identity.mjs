// Read-only CI identity gate. No APK data or credentials exposed.
const ISS='https://token.actions.githubusercontent.com';
const AUD='https://midan-app-releases.midan-khabar.workers.dev/ci-release-v1';
const REPO='ahmadalali010119991-web/Shamna-AI-Android';
const REF='refs/heads/independent-app-releases-v1-20261130';
const WORKFLOW=REPO+'/.github/workflows/independent-release-ci-auth.yml@'+REF;
const utf8=new TextEncoder();
function decode(s){
 if(typeof s!=='string'||s.length>16000||!/^[A-Za-z0-9_-]+$/.test(s)||s.length%4===1)throw Error('invalid_encoding');
 return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
}
function object(s){const o=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decode(s)));if(!o||typeof o!=='object'||Array.isArray(o))throw Error('invalid_object');return o}
export function claimsAllowed(c,now){
 return c?.iss===ISS&&c.aud===AUD&&c.repository===REPO&&String(c.repository_id)==='1407097751'&&String(c.repository_owner_id)==='338544445'&&c.ref===REF&&c.workflow_ref===WORKFLOW&&c.event_name==='push'&&c.runner_environment==='github-hosted'&&Number.isInteger(c.iat)&&Number.isInteger(c.nbf)&&Number.isInteger(c.exp)&&c.iat<=now+30&&c.nbf<=now+30&&c.exp>now&&c.exp-c.iat>0&&c.exp-c.iat<=600&&c.iat>=now-600;
}
let cached=null,expires=0;
async function getKeys(fetcher,now){
 if(cached&&expires>now)return cached;
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);
 try{
  let r;
  try{r=await fetcher(ISS+'/.well-known/jwks',{redirect:'manual',headers:{'accept':'application/json','user-agent':'Midan-Release-Identity/1.0'},signal:ctl.signal})}catch{throw Error('issuer_connection_failed')}
  if(!r.ok||!r.body)throw Error('issuer_http_'+String(r.status));
  const rd=r.body.getReader(),dec=new TextDecoder();let n=0,s='';
  try{for(;;){const x=await rd.read();if(x.done)break;n+=x.value.length;if(n>65536){await rd.cancel();throw Error('issuer_payload_size')}s+=dec.decode(x.value,{stream:true})}s+=dec.decode()}finally{rd.releaseLock()}
  let data;try{data=JSON.parse(s)}catch{throw Error('issuer_invalid_json')}
  if(!Array.isArray(data.keys)||data.keys.length<1||data.keys.length>30)throw Error('issuer_invalid_keys');
  cached=data.keys;expires=now+300;return cached;
 }finally{clearTimeout(timer)}
}
export async function ciIdentityResult(request,fetcher=fetch,now=Math.floor(Date.now()/1000)){
 let phase='malformed';
 try{
  const header=request.headers.get('authorization')||'';
  if(header.length>16384||!/^Bearer [A-Za-z0-9_.-]+$/.test(header))return 'malformed';
  const p=header.slice(7).split('.');if(p.length!==3)return 'malformed';
  const h=object(p[0]),c=object(p[1]);if(h.alg!=='RS256'||typeof h.kid!=='string'||h.kid.length>200||h.crit!==undefined||!claimsAllowed(c,now))return 'claims_rejected';
  phase='issuer_unavailable';
  const keys=await getKeys(fetcher,now),matches=keys.filter(k=>k.kid===h.kid&&k.kty==='RSA'&&(k.alg===undefined||k.alg==='RS256')&&(k.use===undefined||k.use==='sig')&&typeof k.n==='string'&&k.n.length>=342&&k.n.length<=1024&&typeof k.e==='string');
  if(matches.length!==1)return 'key_not_matched';
  phase='key_import_failed';
  const k=matches[0],key=await crypto.subtle.importKey('jwk',{kty:'RSA',n:k.n,e:k.e,alg:'RS256',ext:true},{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  phase='signature_rejected';
  return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(p[2]),utf8.encode(p[0]+'.'+p[1]))?'verified':'signature_rejected';
 }catch(e){const code=String(e?.message||'');return phase==='issuer_unavailable'&&/^issuer_(?:connection_failed|http_[1-5][0-9]{2}|payload_size|invalid_json|invalid_keys)$/.test(code)?code:phase}
}
export async function ciAuthorized(request,fetcher=fetch,now=Math.floor(Date.now()/1000)){
 return (await ciIdentityResult(request,fetcher,now))==='verified';
}
