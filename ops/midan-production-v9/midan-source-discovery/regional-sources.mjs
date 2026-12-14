import {enrichArticleRows} from './article-link.mjs';
const ARTICLE_FORWARD_FROM = Date.parse('2026-12-13T20:00:00Z');
const sources=[['nahermedia','nahermedia'],['d24net','D24net'],['euphrats-post','Euphrats_post'],['alkhabour','alkhabour'],['alekhbariahsy','AlekhbariahSY'],['anadolu-telegram','aa_arabic'],['suhebb0','suhebb0']];
const memory=new Map();
async function mark(id){const v=memory.get(id);if(v&&v.until>Date.now())return v;try{const r=await caches.default.match('https://discovery.internal/_regional-source-v2/'+id);return r?await r.json():null}catch{return null}}
async function save(id,v){v={...v,until:Date.now()+3600000};memory.set(id,v);try{await caches.default.put('https://discovery.internal/_regional-source-v2/'+id,Response.json(v,{headers:{'cache-control':'max-age=3600'}}))}catch{}}
async function recoverEmbedVideos(rows,channel,now){
 const missing=rows.filter(row=>row.kind==='video'&&row.media.length===0);
 if(!missing.length)return;
 const start= Math.floor(now/60000)%missing.length;
 await Promise.all(Array.from({length:Math.min(missing.length,2)},async (_,i)=>{
  const row=missing[(start+i)%missing.length];
  try{
   for(const url of ['https://t.me/'+channel+'/'+row.mid+'?embed=1','https://t.me/s/'+channel+'?before='+(Number(row.mid)+1),'https://t.me/'+channel+'/'+row.mid+'?embed=1&mode=tme']){try{const response=await fetch(url,{headers:{accept:'text/html','user-agent':'Mozilla/5.0'},redirect:'manual',signal:AbortSignal.timeout(3500)});const page=await readPage(response,'tgme_widget_message');const data=await parsePage(page,channel,now);const match=data.rows.find(other=>other.mid===row.mid&&other.at===row.at&&other.kind==='video');if(match?.media.length){row.media=match.media;break;}}catch{}}
  }catch{}
 }));
}

async function readPage(r,marker='tgme_channel_history'){if(!r.ok||!String(r.headers.get('content-type')).includes('text/html'))throw Error('unavailable');const rd=r.body?.getReader();if(!rd)throw Error('empty');let n=0;const dec=new TextDecoder('utf-8',{fatal:true});let html='';try{for(;;){const x=await rd.read();if(x.done)break;n+=x.value.length;if(n>1500000){await rd.cancel();throw Error('too_large')}html+=dec.decode(x.value,{stream:true});}html+=dec.decode();}finally{rd.releaseLock()}if(!html.includes(marker))throw Error('identity');return html;}

function safeLink(raw,media=false){try{const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.port||u.href.length>2048)return null;if(media&&!/(^|\.)(telegram-cdn\.org|telesco\.pe|telegram\.org|cdn-telegram\.org)$/i.test(u.hostname))return null;u.hash='';return u.href;}catch{return null;}}
async function parsePage(html,channel,now){
 let cur=null,observed=0,foreign=0;const rows=[],root='.tgme_widget_message[data-post]';
 const add=(x,raw,isMedia)=>{const u=safeLink(raw,isMedia),a=isMedia?x.media:x.links;if(!u){if(isMedia)x.unsupported=true;return;}if(!a.includes(u)){if(a.length>=30)x.unsupported=true;else a.push(u);}};
 const addVideo=(x,raw)=>{const u=safeLink(raw?.replace(/&amp;/g,'&'),true);if(u&&!x.videoRefs.includes(u)&&x.videoRefs.length<30)x.videoRefs.push(u);};
 const rw=new HTMLRewriter().on(root,{element(e){if(cur){cur.invalid=true;return;}const a=e.getAttribute('data-post')?.split('/');if(!a||a.length!==2||a[0].toLowerCase()!==channel.toLowerCase()||!/^[1-9][0-9]{0,11}$/.test(a[1])){foreign++;return;}observed++;const x={mid:a[1],at:null,photo:false,video:false,unsupported:false,invalid:false,body:'',media:[],videoRefs:[],links:[],textNodes:0};cur=x;e.onEndTag(()=>{if(cur!==x)return;cur=null;const at=Date.parse(x.at);if(!x.invalid&&Number.isFinite(at)&&at>=now-6*3600000&&at<=now+60000){const body=x.body.trim();if(x.photo||x.video){if(!x.media.length)x.unsupported=true;}if(x.textNodes>1)x.unsupported=true;rows.push({mid:x.mid,at:new Date(at).toISOString(),kind:x.video?'video':x.unsupported?'unsupported':x.photo?'photo':body?'text':'unsupported',body,media:x.video?x.videoRefs:x.media,links:x.links});}})}})
 .on(root+' time[datetime]',{element(e){if(cur){const at=e.getAttribute('datetime');if(cur.at&&cur.at!==at)cur.invalid=true;else cur.at=at;}}})
 .on(root+' .tgme_widget_message_text',{element(){if(cur)cur.textNodes++;},text(t){if(cur){cur.body+=t.text;if(cur.body.length>30000)cur.invalid=true;}}})
 .on(root+' .tgme_widget_message_text br',{element(){if(cur)cur.body+='\n';}})
 .on(root+' .tgme_widget_message_text a,'+root+' .tgme_widget_message_forwarded_from a',{element(e){if(cur){const u=e.getAttribute('href');if(u)add(cur,u,false);}}})
 .on(root+' .tgme_widget_message_photo_wrap',{element(e){if(!cur)return;cur.photo=true;const s=e.getAttribute('style')||'',m=s.match(/background-image\s*:\s*url\(\s*['"]?([^'")]+)['"]?\s*\)/i);if(m)add(cur,m[1].trim().replace(/&amp;/g,'&'),true);else cur.unsupported=true;}})
 .on(root+' video,'+root+' .tgme_widget_message_video,'+root+' .tgme_widget_message_video_player,'+root+' .tgme_widget_message_roundvideo_player,'+root+' .tgme_widget_message_video_wrap',{element(e){if(!cur)return;cur.video=true;for(const key of ['src','data-video','data-src','data-video-url','data-mp4']){const u=e.getAttribute(key);if(u)addVideo(cur,u);}}})
 .on(root+' video source',{element(e){if(cur){cur.video=true;const u=e.getAttribute('src')||e.getAttribute('data-src');if(u)addVideo(cur,u);}}})
 .on(root+' .tgme_widget_message_document_wrap,'+root+' .tgme_widget_message_voice_player,'+root+' .tgme_widget_message_audio_player,'+root+' .tgme_widget_message_poll,'+root+' .tgme_widget_message_sticker_wrap',{element(){if(cur)cur.unsupported=true;}});
 await rw.transform(new Response(html,{headers:{'content-type':'text/html; charset=utf-8'}})).body.pipeTo(new WritableStream({write(){}}));if(!observed||observed>100||foreign||cur)throw Error('identity');
 return {observed,rows:[...new Map(rows.map(x=>[x.mid,x])).values()].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,30)};
}
async function fetchRegionalShard(env,id,headers){
 if(id==='anadolu-telegram')return null;
 const fail=async(reason)=>{try{await env.OUTAGE_BUFFER.put('regional-shard-routing:'+id,JSON.stringify({reason,at:new Date().toISOString()}),{expirationTtl:1800});}catch{}return null;};
 let config;
 try{config=JSON.parse(env.REGIONAL_SHARDS||'{}')[id];}catch{return fail('binding-json');}
 if(!env.REGIONAL_SHARDS)return fail('binding-missing');
 if(typeof config?.url!=='string'||!config.url.startsWith('https://')||!config.url.endsWith('.workers.dev/regional/v1')||!/^[a-f0-9]{64}$/.test(config.key||''))return fail('binding-source');
 try{
  const r=await fetch(config.url,{headers:{...headers,'x-midan-fetch-key':config.key},redirect:'manual',signal:AbortSignal.timeout(13500)});
  if(!r.ok||Number(r.headers.get('content-length'))>2800000){await r.body?.cancel();return fail('worker-http-'+r.status);}
  const raw=await r.text();if(raw.length>1400000)return fail('worker-size');
  let p;try{p=JSON.parse(raw);}catch{return fail('worker-json');}
  if(p?.source!==id)return fail('worker-source');
  if(!(p.state==='observed'&&p.status===200||p.state==='not_modified'&&p.status===304))return fail('telegram-http-'+Number(p.status));
  if(!Number.isSafeInteger(p.observed)||p.observed<0||p.observed>100||!Array.isArray(p.rows)||p.rows.length>30)return fail('worker-schema');
  return p;
 }catch(e){return fail('worker-fetch-'+(e?.name==='TimeoutError'?'timeout':'error'));}
}

const government=[["isfmoisy","ISFMOISY"],["sypresidency","SyPresidency"],["syrianmoi","syrianmoi"],["syrianmofaex1","syrianmofaex1"],["syrmoff","SyrMOfF"],["symofe","SyMOfE"],["syrmofh","SyrMOfh"],["syrmoegov","SyrMOEgov"]];
export async function discoverRegionalNative(env,scheduled){
 const slot=Math.floor(scheduled/60000);
 await Promise.allSettled([scanOne(env,sources[slot%sources.length],false),scanOne(env,government[slot%government.length],true)]);
}
async function scanOne(env,[id,channel],official){
 const old=await mark(id),now=Date.now();if(old?.retryAt>now)return;
 const report={source:id,status:null,state:'unavailable',observed:0,rows:[]};let next=0;let r,remote=null;
 try{const headers={accept:'text/html','user-agent':'Mozilla/5.0'};if(old?.etag)headers['if-none-match']=old.etag;if(old?.modified)headers['if-modified-since']=old.modified;remote=official?null:await fetchRegionalShard(env,id,headers);if(remote){Object.assign(report,{status:remote.status,state:remote.state,observed:remote.observed,rows:remote.rows,fetchRoute:'secondary'});}else{report.fetchRoute='primary';r=await fetch('https://t.me/s/'+channel,{headers,redirect:'manual',signal:AbortSignal.timeout(12000)});report.status=r.status;
 if(r.status===304){await r.body?.cancel();report.state='not_modified';}
 else if(r.ok){const p=await parsePage(await readPage(r),channel,now);report.state='observed';report.observed=p.observed;report.rows=p.rows;}
 else{await r.body?.cancel();next=now+([403,429].includes(r.status)?3600000:300000);}}
 }catch{next=now+300000;}
 if(report.state==='observed'&&['nahermedia','d24net','euphrats-post','alkhabour','suhebb0','isfmoisy'].includes(id))await recoverEmbedVideos(report.rows,channel,now);
 if(id==='suhebb0')report.rows=report.rows.filter(x=>x.kind==='video');
 let articleForward={pending:false,ready:0,held:0};
 if(report.state==='observed'&&now>=ARTICLE_FORWARD_FROM&&['alkhabour','d24net'].includes(id)){
  articleForward=await enrichArticleRows(id,report.rows,{activation:ARTICLE_FORWARD_FROM,now,read:mark,write:save});
  report.rows=articleForward.rows;
 }
 try{const v=await env.PG_INTAKE.fetch('https://midan-postgres-intake.internal/regional-content-snapshot',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(report)});if(!v.ok)throw Error('intake');const j=await v.json();if(id==="anadolu-telegram"&&report.state==="observed")await resolveAnadoluAliases(env,report.rows);await save(id,{retryAt:next,etag:articleForward.pending?'':report.state==='observed'?(remote?.etag||r?.headers.get('etag')||''):old?.etag||'',modified:articleForward.pending?'':report.state==='observed'?(remote?.modified||r?.headers.get('last-modified')||''):old?.modified||''});console.log(JSON.stringify({job:'midan-regional-source-v1',source:id,fetchRoute:report.fetchRoute,state:report.state,status:report.status,observed:report.observed,fresh:report.rows.length,inserted:j.inserted,contentSaved:j.contentSaved,excluded:j.excluded,articleEnriched:articleForward.ready,articleHeld:articleForward.held,articleRetry:articleForward.pending}));}catch{await save(id,{retryAt:now+60000});}
}

async function resolveAnadoluAliases(env,rows){
 const out=[];let budget=2;
 for(const row of rows){for(const short of row.links||[]){if(!/^https:\/\/v\.aa\.com\.tr\/[A-Za-z0-9_-]{1,80}\/?$/.test(short))continue;
 const key='alias-v1-'+row.mid+'-'+short.split('/').filter(Boolean).at(-1),old=await mark(key);if(old?.done||old?.retryAt>Date.now()||budget<=0)continue;budget--;
 try{const r=await fetch(short,{redirect:'manual',headers:{accept:'text/html'},signal:AbortSignal.timeout(5000)});const loc=r.headers.get('location');await r.body?.cancel();if(r.status<300||r.status>=400||!loc)throw Error('no_redirect');const u=new URL(loc,short);if(u.protocol!=='https:'||!['aa.com.tr','www.aa.com.tr'].includes(u.hostname)||u.username||u.password||u.port||!u.pathname.startsWith('/ar/')||u.pathname.length<10)throw Error('target');u.search='';u.hash='';out.push({key:'anadolu-telegram:'+row.mid,short,canonical:u.href,cacheKey:key});}
 catch{await save(key,{retryAt:Date.now()+1800000});}
 }}
 if(!out.length)return;try{const r=await env.PG_INTAKE.fetch('https://midan-postgres-intake.internal/anadolu-link-alias',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(out.map(({cacheKey,...a})=>a))});if(!r.ok){await r.body?.cancel();return;}const j=await r.json();for(const a of out)await save(a.cacheKey,{done:true});console.log(JSON.stringify({job:'midan-anadolu-alias',resolved:out.length,saved:j.saved}));}catch{}
}
