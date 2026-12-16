import {createHash,timingSafeEqual} from 'node:crypto';
import {prepare,verifyReceipt,projectArticle,selfTest} from './independent-transport-v1.mjs';
import {cleanArticle,cleanNews} from './independent-publication-policy-v1.mjs';
const HASH=Buffer.from('344360038b466a6b39d89798a971db7699e207500d3419df5e17d05e36d1e53d','hex');
const DB='https://ixgdzgkzdacqqwvttylc.supabase.co/functions/v1/midan-independent-delivery-v1';
const RENDER='https://midan-native-card-renderer.onrender.com/v1/render';
const chat=-1004321446340;
const sha=b=>createHash('sha256').update(b).digest('hex');
let busy=false;
const validKey=k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k)&&timingSafeEqual(Buffer.from(sha(k),'hex'),HASH);
async function db(key,body,ms=12000){
 const r=await fetch(DB,{method:'POST',headers:{'content-type':'application/json','x-midan-independent':key},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(ms)});
 const j=await r.json();if(!r.ok||j.ok!==true)throw Error('database_response');return j;
}
async function tg(token,method,body,headers={'content-type':'application/json'},timeout=12000){
 const r=await fetch('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(timeout)});
 const j=await r.json();
 if(!r.ok||j.ok!==true||!j.result){const e=Error('telegram_rejected');e.definite=j.ok===false&&j.error_code===r.status&&[400,401,403,429].includes(r.status);e.http=r.status;e.retry=Number.isSafeInteger(j.parameters?.retry_after)?j.parameters.retry_after:null;throw e;}return j.result;
}
async function readiness(token){
 if(!/^\d{5,16}:[A-Za-z0-9_-]{20,}$/.test(token||''))return {ok:false,stage:'missing_bot'};
 try{
 const me=await tg(token,'getMe','{}');const correctBot=me.is_bot===true&&String(me.username||'').toLowerCase()==='midan_alkhabar_bot';
 if(!correctBot)return {ok:false,stage:'bot_identity',correctBot};
 const c=await tg(token,'getChat',JSON.stringify({chat_id:chat}));
 const correctChannel=c.id===chat&&c.type==='channel'&&String(c.username||'').toLowerCase()==='maydan_alkhabar';
 if(!correctChannel)return {ok:false,stage:'channel_identity',correctBot,correctChannel};
 const member=await tg(token,'getChatMember',JSON.stringify({chat_id:chat,user_id:me.id}));
 const canPost=member.status==='creator'||(member.status==='administrator'&&member.can_post_messages===true);
 return {ok:canPost,correctBot,correctChannel,canPost};
 }catch{return {ok:false,stage:'telegram_readiness'}}
}
async function photo(url){
 const u=new URL(url);
 if(u.protocol!=='https:'||u.port||u.username||u.password||!/(^|\.)(telegram-cdn\.org|telesco\.pe|telegram\.org|cdn-telegram\.org)$/i.test(u.hostname)||u.href.length>2048)throw Error('media_unavailable');
 const r=await fetch(u,{headers:{accept:'image/jpeg,image/png,image/webp','user-agent':'Mozilla/5.0',referer:'https://t.me/'},redirect:'error',signal:AbortSignal.timeout(10000)});
 const mime=(r.headers.get('content-type')||'').split(';')[0];
 if(!r.ok||!r.body||!['image/jpeg','image/png','image/webp'].includes(mime)||Number(r.headers.get('content-length'))>4194304){await r.body?.cancel();throw Error('media_unavailable')}
 const parts=[];let n=0;for await(const b of r.body){n+=b.length;if(n>4194304)throw Error('media_unavailable');parts.push(Buffer.from(b))}
 const bytes=Buffer.concat(parts);
 if(bytes.length<100||!(mime==='image/jpeg'&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255||mime==='image/png'&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||mime==='image/webp'&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'))throw Error('media_unavailable');
 return bytes;
}
async function cards(key,a){
 const refs=a.regionalPhotoRefs;if(!Array.isArray(refs)||refs.length>30||new Set(refs).size!==refs.length)throw Error('packet_invalid');
 const output=[];let total=0;
 for(let i=0;i<refs.length;i++){
 const bytes=await photo(refs[i]);total+=bytes.length;if(total>18*1024*1024)throw Error('media_unavailable');
 const item={title:cleanNews(a.title,true)||'خبر',fullText:i===0&&a.fullText.length<=450?cleanNews(a.fullText,true):'',source:a.source,date:a.publishedAt,sourceUrl:a.sourceUrl,position:i,total:refs.length};
 const r=await fetch(RENDER,{method:'POST',headers:{'content-type':'application/json','x-midan-independent':key},body:JSON.stringify({item,photo:{base64:bytes.toString('base64'),sha256:sha(bytes)}}),redirect:'error',signal:AbortSignal.timeout(22000)});
 if(!r.ok||r.headers.get('content-type')!=='image/jpeg'||Number(r.headers.get('content-length'))>1350000){await r.body?.cancel();throw Error('render_unavailable')}
 const list=[];let n=0;for await(const b of r.body){n+=b.length;if(n>1350000)throw Error('render_unavailable');list.push(Buffer.from(b))}
 const jpg=Buffer.concat(list),h=sha(jpg);if(jpg.length<100||jpg[0]!==255||jpg[1]!==216||r.headers.get('x-card-sha256')!==h)throw Error('render_unavailable');
 output.push({sha256:h,blob:new Blob([jpg],{type:'image/jpeg'})});
 }
 return output;
}
function transportOk(p){
 if(p.state!=='prepared'||!['sendMessage','sendPhoto','sendRichMessage'].includes(p.transport?.method)||p.article?.hasOriginalVideo===true)return false;
 const body=p.transport.body;
 if(typeof body==='string'){const x=JSON.parse(body);return x.chat_id==='@maydan_alkhabar'&&x.allow_paid_broadcast===false}
 if(body instanceof FormData)return body.get('chat_id')==='@maydan_alkhabar'&&body.get('allow_paid_broadcast')==='false';
 return false;
}
export async function handleIndependentSender(req,res,env,readBody,reply){
 if(req.method!=='POST'||!validKey(req.headers['x-midan-independent']))return reply(res,404,{error:'not_found'});
 let p;try{p=JSON.parse((await readBody(req)).toString('utf8'));if(Object.keys(p).length!==1||!['probe','dry','run'].includes(p.mode))throw Error()}catch{return reply(res,400,{error:'invalid'})}
 if(busy)return reply(res,503,{ok:false,stage:'busy'});busy=true;
 try{
 const token=env.MIDAN_MT_BOT_TOKEN||'';
 const r=await readiness(token);if(!r.ok)return reply(res,503,r);
 if(p.mode==='probe'){const test=await selfTest();return reply(res,200,{...r,transportPassed:test.passed.length,transportNegative:test.checks.length})}
 const key=req.headers['x-midan-independent'],c=(await db(key,{mode:'candidate'})).candidate;if(!c)return reply(res,200,{ok:true,state:'idle'});
 const a=cleanArticle(c.approved_draft);let prepared;
 try{
 const sourcePhotos=await cards(key,a);
 prepared=prepare({source_key:c.source_key,source_url:c.source_url,rights_basis:c.rights_basis,article_draft:JSON.stringify(c.approved_draft)},{references:[],cards:[],sourcePhotos,requireRegionalPhotos:true},Date.now());
 if(!transportOk(prepared))throw Error('packet_invalid');
 }catch(e){if(p.mode==='run')await db(key,{mode:'defer',key:c.source_key,digest:c.digest,reason:['media_unavailable','render_unavailable','packet_invalid'].includes(e?.message)?e.message:'packet_invalid'}).catch(()=>{});return reply(res,503,{ok:false,stage:['media_unavailable','render_unavailable','packet_invalid'].includes(e?.message)?e.message:'packet_invalid'})}
 if(p.mode==='dry')return reply(res,200,{ok:true,state:'dry_prepared',method:prepared.transport.method,photos:prepared.finalCardHashes.length});
 const grant=await db(key,{mode:'authorize',key:c.source_key,digest:c.digest});if(!grant.attempt)return reply(res,200,{ok:true,state:'not_authorized'});
 const attempt=grant.attempt,method=prepared.transport.method;
 let raw;
 try{raw=await tg(token,method,prepared.transport.body,prepared.transport.headers,18000);}
 catch(e){if(e?.definite)await db(key,{mode:'reject',attempt,key:c.source_key,status:e.http,retry:e.retry}).catch(()=>{});return reply(res,503,{ok:false,state:e?.definite?'definite_rejection':'uncertain_transport'})}
 // No send retry: preserve an observed receipt even when validation or indexing later fails.
 await db(key,{mode:'raw',attempt,key:c.source_key,method,raw}).catch(()=>{});
 const receipt=await verifyReceipt(prepared,raw);if(!receipt)return reply(res,503,{ok:false,state:'uncertain_receipt'});
 const article=projectArticle(prepared.article,receipt);
 try{const j=await db(key,{mode:'receipt',attempt,key:c.source_key,method,raw,receipt,article});return reply(res,200,{ok:true,state:j.state,messageId:j.messageId})}
 catch{return reply(res,503,{ok:false,state:'receipt_index_pending'})}
 }catch{return reply(res,503,{ok:false,stage:'delivery_runtime'})}finally{busy=false}
}
